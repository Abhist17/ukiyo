"use client";

import { useAccount, useReadContract, useReadContracts } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { decodeEventLog, formatEther, maxUint256, type Hex } from "viem";
import { autopilotAbi, vaultAbi } from "@/lib/abi";
import type { Live } from "@/lib/useUkiyo";
import { CHAIN, CHAIN_LABEL, DEP, short } from "@/lib/chain";
import { INDEXER } from "@/lib/vaultEvents";

type Move = { block: bigint; name: "Evacuated" | "Moved"; user: string; from: string; a0: bigint; a1: bigint };

/** The autopilot's recent moves, from the block indexer (one request; empty if it is unavailable). */
function useMoves() {
  const ap = DEP?.autopilot;
  const api = INDEXER[CHAIN.id];
  return useQuery({
    queryKey: ["autopilot-moves", ap],
    enabled: !!ap && !!api,
    refetchInterval: 60_000,
    queryFn: async (): Promise<Move[]> => {
      const res = await fetch(`${api}?module=logs&action=getLogs&address=${ap}&fromBlock=${DEP!.deployBlock}&toBlock=latest`);
      const body = (await res.json()) as { status: string; result: { blockNumber: Hex; data: Hex; topics: Hex[] }[] };
      if (body.status !== "1") return [];
      const out: Move[] = [];
      for (const l of body.result) {
        try {
          const ev = decodeEventLog({ abi: autopilotAbi, data: l.data, topics: l.topics as [Hex, ...Hex[]] });
          const a = ev.args as Record<string, unknown>;
          if (ev.eventName === "Evacuated")
            out.push({ block: BigInt(l.blockNumber), name: "Evacuated", user: a.user as string, from: a.from as string, a0: 0n, a1: 0n });
          if (ev.eventName === "Moved")
            out.push({ block: BigInt(l.blockNumber), name: "Moved", user: a.user as string, from: a.from as string, a0: a.amount0 as bigint, a1: a.amount1 as bigint });
        } catch {
          // a plan change
        }
      }
      return out.reverse().slice(0, 6);
    },
  });
}
import { useTx } from "./useTx";
import { TxStatus } from "./TxStatus";

/**
 * Autopilot: opt in once, and the moment one of your curators is locked out (an Edge drawdown or a used-up bond),
 * anyone can move your shares out; at that vault's next settlement the money is re-deposited across your other curators
 * by their skill tests, in your name. UkiyoAutopilot never pools funds and has no admin.
 */
export function AutopilotCard({ live }: { live: Live }) {
  const { address, isConnected, chainId } = useAccount();
  const ready = isConnected && chainId === CHAIN.id;
  const ap = DEP?.autopilot;
  const tx = useTx();
  const vaults = live.vaults.map((v) => v.address);

  const { data: plan } = useReadContract({
    chainId: CHAIN.id,
    address: ap,
    abi: autopilotAbi,
    functionName: "plan",
    args: [address!],
    query: { enabled: !!ap && !!address, refetchInterval: 10_000 },
  });
  const { data: per } = useReadContracts({
    contracts: vaults.flatMap((v) => [
      { chainId: CHAIN.id, address: v, abi: vaultAbi, functionName: "allowance", args: [address!, ap!] } as const,
      { chainId: CHAIN.id, address: ap!, abi: autopilotAbi, functionName: "exits", args: [address!, v] } as const,
    ]),
    query: { enabled: !!ap && !!address, refetchInterval: 10_000 },
  });
  const moves = useMoves();
  if (!ap) return null;
  const nameOf = (a: string) => live.vaults.find((v) => v.address.toLowerCase() === a.toLowerCase())?.name ?? short(a as Hex);

  const on = (plan?.length ?? 0) > 0;
  const approved = (i: number) => ((per?.[2 * i]?.result as bigint | undefined) ?? 0n) > 0n;
  const exit = (i: number) => per?.[2 * i + 1]?.result as readonly [bigint, bigint] | undefined;
  const moving = live.vaults.filter((_, i) => (exit(i)?.[1] ?? 0n) > 0n);
  const locked = live.vaults.filter((v) => v.onProbation);

  async function turnOn() {
    const r = await tx.send("Turn on autopilot", { address: ap!, abi: autopilotAbi, functionName: "setPlan", args: [vaults] });
    if (!r) return;
    for (const [i, v] of live.vaults.entries()) {
      if (!approved(i)) {
        const ok = await tx.send(`Let autopilot move your ${v.symbol}`, { address: v.address, abi: vaultAbi, functionName: "approve", args: [ap!, maxUint256] });
        if (!ok) return;
      }
    }
  }

  return (
    <div className="panel narrow">
      <div className="panel-head">
        <h2>Autopilot</h2>
        <span className={`tag ${on ? "" : "warn"}`}>{on ? "on" : "off"}</span>
      </div>
      <p className="fine">
        Capital follows the scoreboard without you watching it. Turn it on once: the moment one of your curators is locked
        out (its Edge index fell past its drawdown limit, or losses used up its bond), anyone can move your shares out of
        that vault, and at its next settlement the money goes to your other curators by their skill tests, as shares in
        your name. No pooled fund, no admin: it can only act on a lock the vault itself reports.
      </p>
      {on && (
        <p className="fine">
          Watching {plan!.length} curators.{" "}
          {moving.length > 0
            ? `Moving you out of ${moving.map((v) => v.name).join(", ")}: it completes after that vault's epoch.`
            : locked.length > 0
              ? `${locked.map((v) => v.name).join(", ")} ${locked.length === 1 ? "is" : "are"} locked: any keeper can move you out now.`
              : "Every curator is in good standing."}
        </p>
      )}
      {on ? (
        <button className="btn ghost" disabled={!ready || tx.state.status === "pending"}
          onClick={() => tx.send("Turn off autopilot", { address: ap, abi: autopilotAbi, functionName: "setPlan", args: [[]] })}>
          Turn off
        </button>
      ) : (
        <button className="btn" disabled={!ready || tx.state.status === "pending"} onClick={turnOn}>
          Turn on autopilot
        </button>
      )}
      {(moves.data?.length ?? 0) > 0 && (
        <div className="history">
          <p className="label-sm">Recent moves, read from the chain</p>
          <ol>
            {moves.data!.map((m, k) => (
              <li key={`${m.block}-${k}`}>
                <span className="h-icon">{m.name === "Evacuated" ? "⇠" : "⇢"}</span>
                <span className={m.name === "Moved" ? "pos" : ""}>
                  {m.name === "Evacuated"
                    ? `${short(m.user as Hex)} moved out of locked ${nameOf(m.from)}`
                    : `${short(m.user as Hex)} re-deposited by skill: ${Number(formatEther(m.a0)).toFixed(3)} tBTC + ${Number(formatEther(m.a1)).toLocaleString("en-US", { maximumFractionDigits: 0 })} tUSD`}
                </span>
                <span className="h-block mono">#{m.block.toString()}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {!ready && <p className="fine">Connect a wallet on {CHAIN_LABEL} to turn it on.</p>}
      <TxStatus s={tx.state} />
    </div>
  );
}
