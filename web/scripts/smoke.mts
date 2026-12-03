// The judge's path, end to end, on the live deployment, from a brand-new wallet: faucet, a normal swap and a tipped
// one (and how the hook classified each), a vault deposit until its shares are minted, then a redemption until it is
// claimed. Every step is the same call the app makes. Prints PASS or FAIL per step.
//
//   SMOKE_KEY=0x… node --env-file=../.env scripts/smoke.mts
//
// SMOKE_KEY is a fresh wallet holding a little test ETH (0.001 is plenty). Epochs settle every few minutes (the replay
// bot settles them; anyone can), so the whole path takes two epochs.
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, parseEther, parseEventLogs, formatEther, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { unichainSepolia } from "viem/chains";
import { hookAbi, vaultAbi, tokenAbi, routerAbi } from "../src/lib/abi.ts";

const dep = JSON.parse(readFileSync(new URL("../src/deployments/1301.json", import.meta.url), "utf8"));
const key = process.env.SMOKE_KEY as Hex | undefined;
if (!key) throw new Error("set SMOKE_KEY to a fresh wallet with a little test ETH");
const rpc = process.env.RPC_URL || unichainSepolia.rpcUrls.default.http[0];
const pc = createPublicClient({ chain: unichainSepolia, transport: http(rpc, { retryCount: 5 }), pollingInterval: 1000 });
const me = privateKeyToAccount(key);
const w = createWalletClient({ account: me, chain: unichainSepolia, transport: http(rpc, { retryCount: 5 }) });

let failed = 0;
const ok = (step: string, pass: boolean, detail = "") => {
  if (!pass) failed++;
  console.log(`${pass ? "PASS" : "FAIL"}  ${step}${detail ? `  (${detail})` : ""}`);
};
const send = async (p: Parameters<typeof w.writeContract>[0]) => pc.waitForTransactionReceipt({ hash: await w.writeContract(p) });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

console.log(`wallet ${me.address}, ${formatEther(await pc.getBalance({ address: me.address }))} ETH, hook ${dep.hook}`);

// 1. faucet
for (const [t, amt] of [[dep.btc, "1"], [dep.usd, "100000"]] as const) {
  const r = await send({ address: t, abi: tokenAbi, functionName: "mint", args: [me.address, parseEther(amt)] });
  ok(`mint ${amt} ${t === dep.btc ? "tBTC" : "tUSD"}`, r.status === "success");
}

// 2. two swaps, as the Trade tab sends them: no tip, then twice the threshold
const key0 = { currency0: dep.token0, currency1: dep.token1, fee: dep.fee, tickSpacing: dep.tickSpacing, hooks: dep.hook };
for (const t of [dep.btc, dep.usd]) await send({ address: t, abi: tokenAbi, functionName: "approve", args: [dep.router, parseEther("1000000000")] });
const usdIs1 = dep.token1.toLowerCase() === dep.usd.toLowerCase();
for (const tipped of [false, true]) {
  const block = await pc.getBlock();
  const tip = tipped ? BigInt(dep.threshold) * 2n : 0n;
  const zeroForOne = !usdIs1; // sell tUSD
  const r = await send({
    address: dep.router,
    abi: routerAbi,
    functionName: "swap",
    args: [key0, { zeroForOne, amountSpecified: -parseEther("500"), sqrtPriceLimitX96: zeroForOne ? 4295128740n : 1461446703485210103287273052203988822378723970341n }, { takeClaims: false, settleUsingBurn: false }, "0x"],
    maxPriorityFeePerGas: tip,
    maxFeePerGas: (block.baseFeePerGas ?? 0n) * 2n + tip + 1n,
    gas: 600_000n,
  });
  const ev = parseEventLogs({ abi: hookAbi, logs: r.logs, eventName: "SwapClassified" })[0];
  ok(`${tipped ? "tipped" : "normal"} swap booked as ${tipped ? "arbitrage" : "user flow"}`, r.status === "success" && ev?.args.isArbitrage === tipped, `tip ${ev?.args.priorityFeePerGas} wei`);
}

// 3. deposit into the first vault, wait for its shares
const v = dep.vaults[0].address as Hex;
for (const t of [dep.btc, dep.usd]) await send({ address: t, abi: tokenAbi, functionName: "approve", args: [v, parseEther("1000000000")] });
const [h0, h1] = await pc.readContract({ address: v, abi: vaultAbi, functionName: "holdings" });
// in the vault's own mix (as the app does), about 2,000 tUSD worth
const want1 = parseEther("1000");
const want0 = h1 > 0n ? (h0 * want1) / h1 : parseEther("0.02");
const amounts: [bigint, bigint] = [want0 > parseEther("0.5") ? parseEther("0.5") : want0 + 1n, want1];
const r1 = await send({ address: v, abi: vaultAbi, functionName: "requestDeposit", args: amounts });
const e0 = await pc.readContract({ address: v, abi: vaultAbi, functionName: "epoch" });
ok("deposit requested", r1.status === "success", `epoch ${e0}`);
const waitEpoch = async (after: bigint) => {
  for (let i = 0; i < 120; i++) {
    if ((await pc.readContract({ address: v, abi: vaultAbi, functionName: "epoch" })) > after) return true;
    await sleep(15_000);
  }
  return false;
};
ok("epoch settled", await waitEpoch(e0));
const shares = await pc.readContract({ address: v, abi: vaultAbi, functionName: "balanceOf", args: [me.address] });
ok("shares minted", shares > 0n, formatEther(shares));

// 4. redeem half, wait, claim
const r2 = await send({ address: v, abi: vaultAbi, functionName: "requestRedeem", args: [shares / 2n] });
const e1 = await pc.readContract({ address: v, abi: vaultAbi, functionName: "epoch" });
ok("redemption requested", r2.status === "success", `epoch ${e1}`);
ok("epoch settled", await waitEpoch(e1));
const r3 = await send({ address: v, abi: vaultAbi, functionName: "claimRedemption", args: [e1] });
// read the balances at the claim's own block and the one before (a load-balanced RPC can answer from a node behind)
// and a node that has not seen the claim's block yet answers "block not found", so wait for it
const bal = async (t: Hex, blockNumber: bigint) => {
  for (let i = 0; ; i++) {
    try {
      return await pc.readContract({ address: t, abi: tokenAbi, functionName: "balanceOf", args: [me.address], blockNumber });
    } catch (e) {
      if (i >= 10) throw e;
      await sleep(3_000);
    }
  }
};
const got0 = (await bal(dep.btc, r3.blockNumber)) - (await bal(dep.btc, r3.blockNumber - 1n));
const got1 = (await bal(dep.usd, r3.blockNumber)) - (await bal(dep.usd, r3.blockNumber - 1n));
ok("redemption claimed", r3.status === "success" && got0 + got1 > 0n, `+${formatEther(got0)} tBTC, +${formatEther(got1)} tUSD`);

console.log(failed ? `\n${failed} step(s) FAILED` : "\nEvery step of the judge's path works on the live deployment.");
process.exit(failed ? 1 : 0);
