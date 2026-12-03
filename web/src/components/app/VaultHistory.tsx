"use client";

import { useVaultLogs, type VaultLog } from "@/lib/logs";
import { num, tickToPrice, usd } from "@/lib/chain";
import type { VaultLive } from "@/lib/useUkiyo";

const SHOWN: VaultLog["name"][] = ["EpochSettled", "PerformanceFee", "BondPenalty", "Rebalanced", "BondExhausted", "BondRestored", "SafeMode"];

function line(l: VaultLog): { icon: string; tone: "pos" | "neg" | ""; text: string } {
  const a = l.args;
  switch (l.name) {
    case "EpochSettled": {
      const e = num(a.edgeDelta as bigint);
      return { icon: "◷", tone: e >= 0 ? "pos" : "neg", text: `Epoch ${a.epoch} settled · Edge ${e >= 0 ? "+" : ""}${usd(e)}` };
    }
    case "PerformanceFee":
      return { icon: "★", tone: "pos", text: `Curator earned its fee · ${usd(num(a.value as bigint))} in shares` };
    case "BondPenalty":
      return { icon: "⚑", tone: "neg", text: `Bond paid depositors ${usd(num(a.penalty as bigint))} (loss over budget)` };
    case "BondExhausted":
      return { icon: "⛔", tone: "neg", text: `Bond used up: curator locked out until it posts ${usd(num(a.required as bigint))} back` };
    case "SafeMode":
      return { icon: "⛨", tone: "", text: "Safe mode: moved to a passive full-range position" };
    case "BondRestored":
      return { icon: "✓", tone: "pos", text: `Bond posted back (${usd(num(a.bond as bigint))}): curator managing again` };
    case "Rebalanced": {
      const p1 = tickToPrice(Number(a.tickLower));
      const p2 = tickToPrice(Number(a.tickUpper));
      return { icon: "⇄", tone: "", text: `Range moved to ${usd(Math.min(p1, p2))} – ${usd(Math.max(p1, p2))}` };
    }
    default:
      return { icon: "·", tone: "", text: l.name };
  }
}

/** The vault's track record, newest first: settlements and their Edge, fees earned, bond payouts, range moves. */
export function VaultHistory({ v }: { v: VaultLive }) {
  const { data } = useVaultLogs();
  const all = (data?.logs ?? []).filter((l) => SHOWN.includes(l.name) && l.vault.toLowerCase() === v.address.toLowerCase());
  // what a depositor most needs to see (a lockout, safe mode, a bond paid or posted back, a range move) stays in view,
  // however many routine settlements came after it
  const routine = (l: VaultLog) => l.name === "EpochSettled" || l.name === "PerformanceFee";
  // a bond payout under a cent is dust from a tiny vault; it must not push a lockout out of view
  const dust = (l: VaultLog) => l.name === "BondPenalty" && num(l.args.penalty as bigint) < 0.01;
  const notable = all.filter((l) => !routine(l) && !dust(l)).slice(-6);
  const recent = all.filter(routine).slice(-(9 - notable.length));
  const mine = [...notable, ...recent].sort((a, b) => (a.block < b.block ? 1 : a.block > b.block ? -1 : 0));
  if (mine.length === 0) return null;
  return (
    <div className="history">
      <p className="label-sm">Track record</p>
      <ol>
        {mine.map((l, k) => {
          const x = line(l);
          return (
            <li key={`${l.block}-${k}`}>
              <span className="h-icon">{x.icon}</span>
              <span className={x.tone}>{x.text}</span>
              <span className="h-block mono">#{l.block.toString()}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
