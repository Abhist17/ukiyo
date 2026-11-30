// The vault events the app reads, shared by the browser sync (logs.ts) and the deploy-time snapshot
// (scripts/history.mts). Free of app imports so a Node script can load it directly.
import { decodeEventLog, parseAbi, type Address, type Hex } from "viem";

export const VAULT_EVENTS = parseAbi([
  "event EpochSettled(uint256 indexed epoch, int256 edgeDelta, uint256 sharesMinted, uint256 sharesBurned, uint128 liquidityAfter)",
  "event PerformanceFee(uint256 indexed epoch, uint256 shares, uint256 value)",
  "event BondPenalty(uint256 indexed epoch, uint256 overshoot, uint256 penalty)",
  "event RedeemRequested(uint256 indexed epoch, address indexed user, uint256 shares)",
  "event Rebalanced(int24 tickLower, int24 tickUpper, uint128 liquidity)",
  "event BondExhausted(uint256 indexed epoch, uint256 required)",
  "event BondRestored(uint256 bond)",
  "event SafeMode(uint256 indexed epoch, int24 tickLower, int24 tickUpper, uint128 liquidity)",
]);

/** Where the deploy-time snapshot of vault events is served from, per chain. */
export const historyPath = (chainId: number) => `/history-${chainId}.json`;

/** JSON with bigints, as {"$b": "…"}, both ways. */
export const encodeBig = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? { $b: x.toString() } : x));
export const decodeBig = <T>(s: string): T =>
  JSON.parse(s, (_, x) => (x && typeof x === "object" && "$b" in x ? BigInt(x.$b) : x)) as T;

/** Blockscout's log API per chain: no block-range cap, so the history since deployment takes a few requests. */
export const INDEXER: Record<number, string> = { 1301: "https://unichain-sepolia.blockscout.com/api" };

/** One decoded vault event. */
export type IndexedLog = { vault: Address; block: bigint; name: string; args: Record<string, unknown> };

/** Every vault event of one address from `from` to `to`, from the indexer, a page of up to 1,000 at a time. Throws if
 *  the indexer refuses, so callers can fall back to the RPC. */
export async function indexerLogs(api: string, address: Address, from: bigint, to: bigint): Promise<IndexedLog[]> {
  const out: IndexedLog[] = [];
  for (let f = from; f <= to; ) {
    const url = `${api}?module=logs&action=getLogs&address=${address}&fromBlock=${f}&toBlock=${to}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`indexer ${res.status}`);
    const body = (await res.json()) as { status: string; message: string; result: { blockNumber: Hex; data: Hex; topics: (Hex | null)[] }[] };
    if (body.status !== "1") {
      if (/no logs/i.test(body.message)) break;
      throw new Error(`indexer: ${body.message}`);
    }
    let last = f;
    for (const l of body.result) {
      const block = BigInt(l.blockNumber);
      if (block > last) last = block;
      try {
        const topics = l.topics.filter((t): t is Hex => !!t) as [Hex, ...Hex[]];
        const ev = decodeEventLog({ abi: VAULT_EVENTS, data: l.data, topics });
        out.push({ vault: address, block, name: ev.eventName, args: ev.args as Record<string, unknown> });
      } catch {
        // a share transfer or another event the app does not read
      }
    }
    if (body.result.length < 1000) break;
    if (last === f) {
      f = last + 1n; // a whole page in one block: nothing more to split, move on
      continue;
    }
    // a full page: carry on from its last block, dropping that block's logs first so none are read twice
    const keep = out.filter((l) => l.block < last);
    out.length = 0;
    out.push(...keep);
    f = last;
  }
  return out;
}
