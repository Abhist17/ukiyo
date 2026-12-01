#!/usr/bin/env node
// The `ukiyo` command: Ukiyo's scoreboard and accounting from a terminal. Run `ukiyo help`.
import { parseArgs } from "node:util";
import { createPublicClient, http, isHash, parseAbiItem, type Address, type Chain, type Hex } from "viem";
import { unichain } from "viem/chains";
import { createUkiyo, toNumber, type Row, type Scoreboard } from "./client.ts";
import { CHAINS, DEFAULT_CHAIN_ID, DEPLOYMENTS } from "./deployments.ts";
import { impactCredit, priceToSqrt, rebalancingLoss, mulDiv } from "./math.ts";
import { METRICS, misranked, positions, rank, type RankBy } from "./rank.ts";

const HELP = `ukiyo: an honest scoreboard for curated liquidity, from your terminal

Usage
  ukiyo scoreboard [--rank edge|index|tstat|fees] [--block N]   every curator's Edge, ranked
  ukiyo explain <txHash|latest|latest-user|latest-arb>         how the hook booked a transaction, and why
  ukiyo edge <sleeveId> --from N [--to N]                     Edge a curator earned between two blocks
  ukiyo watch [--edge]                                         follow swaps, marks and Edge live
  ukiyo cost --range LO:HI --from P0 --to P1 [--liquidity L]   what a price move costs a range (the hook's maths)
  ukiyo pool [--pool ID] [--hours H] [--threshold WEI]          Ukiyo's rules on any real Unichain v4 pool, read-only
  ukiyo info                                                   the deployment this talks to

Options
  --rpc URL       RPC endpoint (default: the chain's public one)
  --chain ID      chain id (default ${DEFAULT_CHAIN_ID}, Unichain Sepolia)
  --hook ADDR     another Ukiyo hook (default: the known deployment)
  --lens ADDR     UkiyoLens to read it through
  --json          machine-readable output (bigints as strings)
`;

type Flags = Record<string, string | boolean | undefined>;
const CLASSIFIED = parseAbiItem("event SwapClassified(uint256 indexed blockNumber, bool isArbitrage, uint256 priorityFeePerGas)");

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    rpc: { type: "string" },
    chain: { type: "string" },
    hook: { type: "string" },
    lens: { type: "string" },
    json: { type: "boolean" },
    rank: { type: "string" },
    block: { type: "string" },
    from: { type: "string" },
    to: { type: "string" },
    range: { type: "string" },
    liquidity: { type: "string" },
    edge: { type: "boolean" },
    pool: { type: "string" },
    hours: { type: "string" },
    threshold: { type: "string" },
    decimals: { type: "string" },
    help: { type: "boolean", short: "h" },
  },
}) as { values: Flags; positionals: string[] };

const json = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x), 2);
const die = (msg: string): never => {
  console.error(`ukiyo: ${msg}`);
  process.exit(1);
};
const big = (s: string | boolean | undefined, name: string): bigint | undefined => {
  if (s === undefined) return undefined;
  if (typeof s !== "string" || !/^\d+$/.test(s)) die(`--${name} must be a block number`);
  return BigInt(s as string);
};
const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code: number) => (s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
const red = paint(31);
const green = paint(32);
const dim = paint(2);
const bold = paint(1);
const signed = (v: number, f: (n: number) => string) => (v > 0 ? green("+" + f(v)) : v < 0 ? red("−" + f(-v)) : f(0));
const fmt = (n: number, d = 2) => n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const gwei = (wei: bigint) => `${(Number(wei) / 1e9).toLocaleString("en-US", { maximumSignificantDigits: 3 })} gwei`;
// ANSI codes take no columns, so pad on the visible text
const visible = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");
const pad = (s: string, w: number, right = false) => {
  const gap = " ".repeat(Math.max(0, w - visible(s).length));
  return right ? gap + s : s + gap;
};

function table(head: string[], rows: string[][], rightFrom = 1) {
  const w = head.map((h, i) => Math.max(visible(h).length, ...rows.map((r) => visible(r[i]).length)));
  const line = (r: string[]) => r.map((c, i) => pad(c, w[i], i >= rightFrom)).join("  ");
  console.log(dim(line(head)));
  for (const r of rows) console.log(line(r));
}

function connect() {
  const id = flags.chain ? Number(flags.chain) : DEFAULT_CHAIN_ID;
  const chain: Chain | undefined = CHAINS[id];
  const rpc = (flags.rpc as string | undefined) ?? chain?.rpcUrls.default.http[0];
  if (!rpc) die(`no public RPC known for chain ${id}; pass --rpc`);
  const client = createPublicClient({
    chain: chain ?? ({ id, name: `chain ${id}`, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [rpc!] } } } as Chain),
    transport: http(rpc, { batch: true, retryCount: 3 }),
  });
  rpcClient = client;
  return createUkiyo({ client, hook: flags.hook as Address | undefined, lens: flags.lens as Address | undefined });
}

/** The client the last `connect()` made, for the CLI's own reads. */
let rpcClient: ReturnType<typeof createPublicClient>;

async function scoreboard() {
  const by = ((flags.rank as string) ?? "edge") as RankBy;
  if (!(by in METRICS)) die(`--rank must be one of ${Object.keys(METRICS).join(", ")}`);
  const u = connect();
  const sb: Scoreboard = await u.scoreboard(big(flags.block, "block"));
  if (flags.json) return console.log(json(sb));
  const d = sb.token1.decimals;
  const m = (raw: bigint) => toNumber(raw, d);
  const feeRank = positions(sb.rows, "fees");
  console.log(
    bold("Ukiyo scoreboard") +
      dim(` · block ${sb.blockNumber} · ${fmt(sb.pool.price)} ${sb.token1.symbol}/${sb.token0.symbol} · ranked by ${METRICS[by].label} · money in ${sb.token1.symbol}`),
  );
  const ranked = rank(sb.rows, by);
  table(
    ["#", "Curator", "Edge", "User fees", "Impact", "Arb loss", "Arb fees", "Index", "t-stat", "Fee rank"],
    ranked.map((r: Row, i) => [
      String(i + 1),
      r.name + (r.onProbation ? red(" (probation)") : "") + (r.hasSkill ? green(" ✓skill") : ""),
      signed(m(r.edge), fmt),
      fmt(m(r.ledger.userFees)),
      fmt(m(r.ledger.userImpact)),
      red(fmt(m(r.ledger.arbLoss))),
      dim(fmt(m(r.ledger.arbFees))),
      r.isVault ? fmt(toNumber(r.edgeIndex, 18), 4) : "–",
      r.isVault && r.edgeEpochs >= 2n ? fmt(toNumber(r.edgeTStat, 18), 1) : "–",
      String(feeRank.get(r.sleeveId)),
    ]),
    2,
  );
  const wrong = misranked(sb.rows);
  if (wrong.length) {
    const w = wrong[0];
    console.log(
      dim(
        `\nA fee-APR dashboard would put ${w.row.name} #${w.feeRank}; its Edge is #${w.edgeRank}, because arbitrage took ${fmt(m(w.row.ledger.arbLoss))} ${sb.token1.symbol} from it.`,
      ),
    );
  }
  console.log(dim(`Edge = user fees + user impact − arbitrage loss. Arbitrage fees are shown, never counted.`));
}

async function explain() {
  let hash = positionals[1];
  const u = connect();
  if (hash === "latest" || hash === "latest-user" || hash === "latest-arb") {
    // the newest swap through the hook (or the newest of one kind), so a demo needs no hash pasted
    const want = hash === "latest-user" ? false : hash === "latest-arb" ? true : undefined;
    const head = await rpcClient.getBlockNumber();
    const logs = await rpcClient.getLogs({ address: u.hook, event: CLASSIFIED, fromBlock: head - 999n, toBlock: head });
    const pick = logs.filter((l) => want === undefined || l.args.isArbitrage === want).at(-1);
    if (!pick) die("no swap through the hook in the last 1,000 blocks");
    hash = pick!.transactionHash!;
  }
  if (!hash || !isHash(hash)) die("usage: ukiyo explain <txHash | latest | latest-user | latest-arb>");
  const ex = await u.explain(hash as `0x${string}`);
  if (flags.json) return console.log(json(ex));
  console.log(bold(`Transaction ${hash.slice(0, 10)}…`) + dim(` · block ${ex.blockNumber} · from ${ex.from}`));
  for (const line of ex.narrative) console.log("  " + line);
  for (const s of ex.swaps) {
    const rows = s.sleeveFees.filter((f) => f.fee > 0n);
    if (!rows.length) continue;
    console.log(dim(`\n  Fee by sleeve for ${s.isArbitrage ? "this arbitrage swap (reported, not counted)" : "this user swap (counted)"}:`));
    for (const f of rows) {
      const name = ex.block.find((b) => b.sleeveId === f.sleeveId)?.name ?? `Sleeve ${f.sleeveId}`;
      console.log(`    ${pad(name, 22)} ${fmt(toNumber(f.fee, ex.token1.decimals), 6)} ${ex.token1.symbol}`);
    }
  }
}

async function edge() {
  const id = Number(positionals[1]);
  if (!Number.isInteger(id) || id < 0) die("usage: ukiyo edge <sleeveId> --from N [--to N]");
  const from = big(flags.from, "from") ?? die("--from is required");
  const u = connect();
  const [r, meta] = await Promise.all([u.edgeBetween(id, from, big(flags.to, "to")), u.poolMeta()]);
  if (flags.json) return console.log(json(r));
  const m = (raw: bigint) => toNumber(raw, meta.token1.decimals);
  console.log(bold(`Sleeve ${id}, blocks ${from} → ${flags.to ?? "latest"}`) + dim(` · ${meta.token1.symbol}`));
  table(
    ["", "amount"],
    [
      ["User fees", fmt(m(r.userFees), 4)],
      ["User impact", fmt(m(r.userImpact), 4)],
      ["Arbitrage loss", red("−" + fmt(m(r.arbLoss), 4))],
      [bold("Edge"), signed(m(r.edge), (n) => fmt(n, 4))],
      [dim("Arbitrage fees (not counted)"), dim(fmt(m(r.arbFees), 4))],
    ],
  );
}

async function watch() {
  const u = connect();
  const { token1 } = await u.poolMeta();
  console.log(dim(`Watching ${u.hook} · Ctrl-C to stop`));
  u.watch({
    withEdge: !!flags.edge,
    onError: (e) => console.error(dim(`  (rpc: ${(e as Error).message.split("\n")[0]})`)),
    onBlock: (b) => {
      if (flags.json) return console.log(JSON.stringify(b, (_, x) => (typeof x === "bigint" ? x.toString() : x)));
      const kinds = b.swaps.map((s) => (s.isArbitrage ? red(`arb(${gwei(s.tip)})`) : green("user"))).join(" ");
      let line = `block ${b.blockNumber}  ${kinds}`;
      if (b.price !== undefined) line += dim(`  mark ${fmt(b.price)}`);
      if (b.spikeNetted) line += dim("  spike netted");
      console.log(line);
      for (const d of b.edgeDelta ?? [])
        if (d.delta !== 0n) console.log(`    ${pad(d.name, 22)} Edge ${signed(toNumber(d.delta, token1.decimals), (n) => fmt(n, 4))}`);
    },
  });
}

function cost() {
  const range = typeof flags.range === "string" ? flags.range.split(":").map(Number) : [];
  const p0 = Number(flags.from);
  const p1 = Number(flags.to);
  if (range.length !== 2 || !(range[0] > 0 && range[1] > range[0]) || !(p0 > 0) || !(p1 > 0))
    die("usage: ukiyo cost --range LO:HI --from P0 --to P1 [--liquidity L]   (prices in token1 per token0)");
  const l = BigInt(typeof flags.liquidity === "string" ? flags.liquidity : "1000000000000000000000");
  const [lo, hi] = [priceToSqrt(range[0]), priceToSqrt(range[1])];
  const s0 = priceToSqrt(p0);
  const s1 = priceToSqrt(p1);
  const loss = rebalancingLoss(l, s0, s1, lo, hi);
  const credit = impactCredit(l, s0, s1, lo, hi);
  const half = priceToSqrt(p0 + (p1 - p0) / 2);
  const halfLoss = rebalancingLoss(l, s0, half, lo, hi);
  if (flags.json) return console.log(json({ liquidity: l, loss, credit, halfMoveLoss: halfLoss }));
  const n = (v: bigint) => fmt(toNumber(v), 6);
  console.log(bold(`A move ${p0} → ${p1} on range ${range[0]}–${range[1]}, liquidity ${l}`));
  console.log(`  If arbitrage made the move:   arbitrage loss ${red(n(loss))}  (l·(c1 − c0)²/c0, rounded up)`);
  console.log(`  If users made it and it reverts: impact credit ${green(n(credit))}  (same form, rounded down)`);
  if (halfLoss > 0n)
    console.log(dim(`  Half the move costs ${n(halfLoss)}: ${(Number(loss) / Number(halfLoss)).toFixed(2)}× less. The loss is quadratic in the move.`));
  console.log(dim(`  Raw token1 units shown as 18-decimal amounts; the bigint maths is the hook's, to the wei (ukiyo-sdk/math).`));
}

function info() {
  const id = flags.chain ? Number(flags.chain) : DEFAULT_CHAIN_ID;
  const d = DEPLOYMENTS[id];
  if (!d) die(`no deployment known on chain ${id}`);
  if (flags.json) return console.log(json(d));
  console.log(bold(`Ukiyo on ${CHAINS[id]?.name ?? `chain ${id}`}`) + dim(` (since block ${d.deployBlock})`));
  table(
    ["contract", "address"],
    [
      ["UkiyoHook", d.hook],
      ["UkiyoLens", d.lens ?? "–"],
      ["UkiyoFactory", d.factory ?? "–"],
      ["UkiyoSkillRouter", d.skillRouter ?? "–"],
      ["UkiyoAutopilot", d.autopilot ?? "–"],
      ["EdgeIncentives (example)", d.incentives ?? "–"],
      ["PoolManager", d.poolManager],
      ...d.vaults.map((v) => [`vault ${v.sleeveId}: ${v.name}`, v.address]),
    ],
    9,
  );
  console.log(dim(`pool fee ${d.fee / 1e4}% · tick spacing ${d.tickSpacing} · arbitrage tip threshold ${gwei(BigInt(d.threshold))}`));
}


// ---------------------------------------------------------------------------------------------------------------------
// ukiyo pool: Ukiyo's rules on a real pool that has no Ukiyo hook
// ---------------------------------------------------------------------------------------------------------------------

/** Unichain mainnet's PoolManager and its busiest 0.05% ETH/USDC pool (no hook). */
const MAINNET_PM: Address = "0x1f98400000000000000000000000000000000004";
const ETH_USDC_5 = "0x3258f413c7a88cda2fa8709a589d221a80f6574f63df5a5b6774485d8acc39d9";
const V4_SWAP = parseAbiItem(
  "event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)",
);

/** Runs `f` over `items`, `n` at a time. */
async function pooled<T, R>(items: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await f(items[i]);
      }
    }),
  );
  return out;
}

/**
 * Books static LP positions in a real Unichain v4 pool with the hook's own rules and maths, from the pool's swaps and
 * each transaction's real priority fee: tip >= threshold is arbitrage; the price right after each block's first swap is
 * the mark; arbitrage loss and impact credit are EdgeMath's, to the wei; LP fees go to user or arbitrage by the tip.
 * Read-only: nothing needs to move into a Ukiyo pool to be measured.
 */
async function pool() {
  const rpc = (flags.rpc as string | undefined) ?? unichain.rpcUrls.default.http[0];
  const client = createPublicClient({ chain: unichain, transport: http(rpc, { batch: { batchSize: 10 }, retryCount: 6 }) });
  const id = ((flags.pool as string | undefined) ?? ETH_USDC_5) as Hex;
  const hours = Number(flags.hours ?? 1);
  const threshold = BigInt((flags.threshold as string | undefined) ?? "1");
  const [dec0, dec1] = ((flags.decimals as string | undefined) ?? "18:6").split(":").map(Number);
  const head = (await client.getBlockNumber()) - 20n;
  const start = head - BigInt(Math.round(hours * 3600));
  const logs: { block: bigint; tx: Hex; a0: bigint; a1: bigint; s: bigint; L: bigint; fee: number }[] = [];
  for (let f = start; f <= head; ) {
    const t = f + 999n > head ? head : f + 999n;
    const got = await client.getLogs({ address: MAINNET_PM, event: V4_SWAP, args: { id }, fromBlock: f, toBlock: t });
    for (const l of got)
      logs.push({ block: l.blockNumber, tx: l.transactionHash, a0: l.args.amount0!, a1: l.args.amount1!, s: l.args.sqrtPriceX96!, L: l.args.liquidity!, fee: l.args.fee! });
    if (!flags.json) process.stderr.write(`\r${dim(`reading swaps: block ${t} of ${head}, ${logs.length} found`)}`);
    f = t + 1n;
  }
  if (logs.length === 0) die("no swaps in that window");
  const blocks = [...new Set(logs.map((l) => l.block))];
  const base = new Map<bigint, bigint>();
  await pooled(blocks, 3, async (b) => base.set(b, (await client.getBlock({ blockNumber: b })).baseFeePerGas ?? 0n));
  const txs = [...new Set(logs.map((l) => l.tx))];
  const tips = new Map<Hex, bigint>();
  let read = 0;
  await pooled(txs, 3, async (h) => {
    const t = await client.getTransaction({ hash: h });
    const bf = base.get(t.blockNumber!) ?? 0n;
    const tip = t.maxPriorityFeePerGas !== undefined ? (t.maxFeePerGas! - bf < t.maxPriorityFeePerGas ? t.maxFeePerGas! - bf : t.maxPriorityFeePerGas) : t.gasPrice! - bf;
    tips.set(h, tip > 0n ? tip : 0n);
    if (!flags.json && ++read % 20 === 0) process.stderr.write(`\r${dim(`reading tips: ${read} of ${txs.length}`)}            `);
  });
  if (!flags.json) process.stderr.write("\n");

  const Q96 = 1n << 96n;
  const s0 = logs[0].s;
  const p0 = (Number(s0) / 2 ** 96) ** 2;
  const price = (s: bigint) => (Number(s) / 2 ** 96) ** 2 * 10 ** (dec0 - dec1);
  const book = (width: number | null) => {
    const lo = width === null ? 4295128739n : BigInt(Math.floor(Number(s0) * Math.sqrt(1 - width)));
    const hi = width === null ? 1461446703485210103287273052203988822378723970341n : BigInt(Math.floor(Number(s0) * Math.sqrt(1 + width)));
    // liquidity worth $10,000 of token1 at the first price
    const sf = Number(s0) / 2 ** 96, sa = Number(lo) / 2 ** 96, sb = Number(hi) / 2 ** 96;
    const perL = p0 * (1 / sf - 1 / sb) + (sf - sa);
    const l = BigInt(Math.floor((10_000 * 10 ** dec1) / perL));
    let userFees = 0n, arbFees = 0n, loss = 0n, credit = 0n, mark = 0n, close = 0n, last = -1n, prev = s0;
    for (const x of logs) {
      if (x.block !== last) {
        if (mark !== 0n) credit += impactCredit(l, mark, close, lo, hi);
        if (mark !== 0n) loss += rebalancingLoss(l, mark, x.s, lo, hi);
        mark = x.s;
        last = x.block;
      }
      close = x.s;
      const mid = (prev + x.s) / 2n;
      if (mid >= lo && mid <= hi && x.L > 0n) {
        // the swapper pays the fee on its input, the negative side of the pool's delta to it
        const fee1 = x.a0 < 0n ? mulDiv(mulDiv(-x.a0 * BigInt(x.fee), mid, Q96), mid, Q96) / 1_000_000n : (-x.a1 * BigInt(x.fee)) / 1_000_000n;
        const share = mulDiv(fee1, l, x.L + l);
        if ((tips.get(x.tx) ?? 0n) >= threshold) arbFees += share;
        else userFees += share;
      }
      prev = x.s;
    }
    const usd = (v: bigint) => Number(v) / 10 ** dec1;
    return {
      range: width === null ? "full" : `±${width * 100}%`,
      allFees: usd(userFees + arbFees),
      userFees: usd(userFees),
      arbFees: usd(arbFees),
      impact: usd(credit),
      arbLoss: usd(loss),
      edge: usd(userFees + credit - loss),
      feesMinusLvr: usd(userFees + arbFees - loss),
    };
  };
  const rows = [0.005, 0.01, 0.02, 0.05, 0.1, null].map(book);
  const tipped = logs.filter((x) => (tips.get(x.tx) ?? 0n) >= threshold).length;
  const out = { pool: id, fromBlock: start, toBlock: head, swaps: logs.length, tippedSwaps: tipped, priceFirst: price(logs[0].s), priceLast: price(logs[logs.length - 1].s), positionUsd: 10_000, positions: rows };
  if (flags.json) return console.log(json(out));
  console.log(bold(`Ukiyo's rules on Unichain pool ${id.slice(0, 10)}…`) + dim(` · blocks ${start}–${head} (${hours} h) · ${logs.length} swaps, ${tipped} tipped ≥ ${threshold} wei`));
  console.log(dim(`price ${out.priceFirst.toFixed(2)} → ${out.priceLast.toFixed(2)} · each position worth $10,000 at the start, static range`));
  const f = (v: number) => (v >= 0 ? " " : "") + v.toFixed(2);
  table(["range", "all fees", "user fees", "arb fees", "impact", "arb loss", "Edge", "fees − LVR"],
    rows.map((r) => [r.range, f(r.allFees), f(r.userFees), f(r.arbFees), f(r.impact), f(-r.arbLoss), f(r.edge), f(r.feesMinusLvr)]));
  console.log(dim("Fee APR counts 'all fees'. Edge counts what users paid and left, minus what arbitrage took; arbitrage fees are never income."));
  if (tipped > logs.length * 0.9)
    console.log(dim(`Most swaps tip: on Unichain wallets add default tips (250,000 and 1,000,000 wei are common), so at ${threshold} wei nearly everything counts as arbitrage. Try --threshold 10000000 to count only bids above the defaults. Fees and arbitrage loss do not depend on the cutoff.`));
}

const commands: Record<string, () => unknown> = { scoreboard, explain, edge, watch, cost, info, pool };
const cmd = positionals[0];
if (!cmd || flags.help || cmd === "help") console.log(HELP);
else if (!commands[cmd]) die(`unknown command "${cmd}". Run \`ukiyo help\`.`);
else
  Promise.resolve(commands[cmd]()).catch((e: Error) => die((e as { shortMessage?: string }).shortMessage ?? e.message));
