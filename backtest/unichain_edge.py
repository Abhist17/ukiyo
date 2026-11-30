"""Ukiyo's rules on real flow: Edge for LP positions in a real Unichain mainnet v4 pool, from its own swaps and tips.

Question: on real Unichain trading, does fee income tell the same story as Edge? The backtest answers this with real
prices and simulated traders; this script uses real traders. It reads every swap of one v4 pool over a span of blocks,
with each transaction's real priority fee, and books hypothetical LP positions exactly as the hook would:

  - classify: a swap whose tip (effective priority fee per gas) is at least `--threshold` wei is arbitrage
  - mark: the price right after each block's first swap in the pool, s*_k
  - arbitrage loss: l * (s*_{k+1} - s*_k)^2 / s*_k between consecutive marks, clipped to the range (EdgeMath)
  - impact credit: l * (c_k - s*_k)^2 / s*_k, where c_k is the block's close, clipped to the range
  - user fees: each user swap's LP fee times the position's share of the active liquidity, if in range
  - arbitrage fees: the same for arbitrage swaps, reported but never counted (they are inside the measured loss)

Positions are static ranges centred on the first price, each worth $10,000 then, too small to move the pool. The pool's
own active liquidity comes from the Swap events, so shares are what a real LP of that size would have earned.

Not modelled, so this is Ukiyo's rule set in its simplest form: spike netting, liquidity changes inside a block, and
the protocol fee (the pool's LP fee is used as is). Stdlib only. The public RPC caps batches at 10 calls.

    python unichain_edge.py                       # ETH/USDC 0.05%, the last 24 hours
    python unichain_edge.py --hours 6
Writes results/unichain_edge.json and caches raw data in results/unichain_edge_cache.json (re-runs resume from it).
"""
import argparse
import json
import math
import os
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

RPC = "https://mainnet.unichain.org"
POOL_MANAGER = "0x1f98400000000000000000000000000000000004"
V4_SWAP = "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f"
# native ETH / USDC, 0.05%, tick spacing 10, no hook: the busiest 5 bps pool in our Unichain sample
ETH_USDC_5 = "0x3258f413c7a88cda2fa8709a589d221a80f6574f63df5a5b6774485d8acc39d9"
DEC0, DEC1 = 18, 6
BATCH = 10
HERE = os.path.dirname(os.path.abspath(__file__))
RESULTS = os.path.join(HERE, "results")
CACHE = os.path.join(RESULTS, "unichain_edge_cache.json")
Q96 = 2**96


def post(payload, retries=8):
    """POST JSON-RPC with backoff on rate limits and transient errors."""
    data = json.dumps(payload).encode()
    for k in range(retries):
        try:
            req = urllib.request.Request(RPC, data, {"content-type": "application/json", "user-agent": "ukiyo-backtest"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read())
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            time.sleep(min(30, 1.5 * 2**k))
            last = e
    raise RuntimeError(f"rpc failed: {last}")


def call(method, params):
    r = post({"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
    if "error" in r:
        raise RuntimeError(r["error"])
    return r["result"]


def batch(calls):
    """Up to BATCH calls in one request; returns results in order (None for a failed call, retried once alone)."""
    out = post([{"jsonrpc": "2.0", "id": i, "method": m, "params": p} for i, (m, p) in enumerate(calls)])
    if isinstance(out, dict):  # the whole batch was refused
        time.sleep(2)
        return [call(m, p) for m, p in calls]
    by = {x["id"]: x.get("result") for x in out}
    res = []
    for i, (m, p) in enumerate(calls):
        v = by.get(i)
        if v is None:
            time.sleep(0.5)
            v = call(m, p)
        res.append(v)
    return res


def signed(word, bits):
    v = int(word, 16)
    return v - (1 << bits) if v >= 1 << (bits - 1) else v


def fetch_swaps(pool, start, end):
    """Every v4 Swap of `pool` in [start, end], in chain order."""
    logs, f, span = [], start, 5000
    while f <= end:
        t = min(end, f + span - 1)
        try:
            got = call("eth_getLogs", [{"address": POOL_MANAGER, "topics": [V4_SWAP, pool],
                                        "fromBlock": hex(f), "toBlock": hex(t)}])
        except RuntimeError:
            span = max(100, span // 2)
            continue
        for l in got:
            d = l["data"][2:]
            w = [d[i:i + 64] for i in range(0, len(d), 64)]
            logs.append({"block": int(l["blockNumber"], 16), "idx": int(l["logIndex"], 16), "tx": l["transactionHash"],
                         "a0": signed(w[0], 256), "a1": signed(w[1], 256), "s": int(w[2], 16), "L": int(w[3], 16),
                         "fee": int(w[5], 16)})
        print(f"\rlogs: block {t:,} of {end:,}, {len(logs):,} swaps", end="", flush=True)
        f = t + 1
    print()
    logs.sort(key=lambda x: (x["block"], x["idx"]))
    return logs


def fetch_tips(txs, blocks, cache):
    """Priority fee per gas of every transaction (needs each block's base fee)."""
    base = cache.setdefault("base_fee", {})
    need_b = [b for b in blocks if str(b) not in base]
    groups = [need_b[i:i + BATCH] for i in range(0, len(need_b), BATCH)]

    def get_blocks(g):
        return g, batch([("eth_getBlockByNumber", [hex(b), False]) for b in g])

    done = 0
    with ThreadPoolExecutor(3) as ex:
        for g, res in ex.map(get_blocks, groups):
            for b, r in zip(g, res):
                base[str(b)] = int(r["baseFeePerGas"], 16)
            done += len(g)
            print(f"\rbase fees: {done:,}/{len(need_b):,}", end="", flush=True)
    print()
    tx = cache.setdefault("tx", {})
    need_t = [h for h in txs if h not in tx]
    groups = [need_t[i:i + BATCH] for i in range(0, len(need_t), BATCH)]

    def get_txs(g):
        return g, batch([("eth_getTransactionByHash", [h]) for h in g])

    done = 0
    with ThreadPoolExecutor(3) as ex:
        for g, res in ex.map(get_txs, groups):
            for h, r in zip(g, res):
                b = int(r["blockNumber"], 16)
                bf = base.get(str(b))
                if "maxPriorityFeePerGas" in r and r.get("maxPriorityFeePerGas") is not None:
                    tip = min(int(r["maxPriorityFeePerGas"], 16), int(r["maxFeePerGas"], 16) - bf)
                else:
                    tip = int(r["gasPrice"], 16) - bf
                tx[h] = max(0, tip)
            done += len(g)
            if done % 500 < BATCH:
                json.dump(cache, open(CACHE, "w"))
            print(f"\rtips: {done:,}/{len(need_t):,}", end="", flush=True)
    print()
    json.dump(cache, open(CACHE, "w"))
    return tx


def clip(s, a, b):
    return min(max(s, a), b)


def book(swaps, tips, threshold, width):
    """One static range of +-width around the first price, worth $10,000 then; Ukiyo's ledger plus the fee-only view."""
    s0 = swaps[0]["s"] / Q96  # sqrt(token1 raw per token0 raw)
    p0 = s0 * s0
    if width is None:
        sa, sb = 1e-30, 1e30
    else:
        sa, sb = s0 * math.sqrt(1 - width), s0 * math.sqrt(1 + width)
    v_raw = 10_000 * 10**DEC1
    per_l = p0 * (1 / s0 - 1 / sb) + (s0 - sa)  # value of one unit of liquidity at s0, raw token1
    l = v_raw / per_l
    usd = lambda raw: raw / 10**DEC1
    user_fees = arb_fees = loss = impact = 0.0
    n_user = n_arb = 0
    mark = close = None
    last_block = None
    prev_s = s0
    in_range_swaps = 0
    for x in swaps:
        s_after = x["s"] / Q96
        if x["block"] != last_block:
            # a new block: credit the last block's impact, then mark after this swap and charge the move since
            if mark is not None and close is not None:
                a, c = clip(mark, sa, sb), clip(close, sa, sb)
                impact += l * (c - a) ** 2 / mark
            new_mark = s_after
            if mark is not None:
                a, b = clip(mark, sa, sb), clip(new_mark, sa, sb)
                loss += l * (b - a) ** 2 / mark
            mark = new_mark
            last_block = x["block"]
        close = s_after
        # fee of this swap: the input side pays fee_pips of its amount (v4 deltas: negative = the swapper paid)
        fee_rate = x["fee"] / 1e6
        if x["a0"] < 0:
            fee_raw1 = -x["a0"] * fee_rate * ((prev_s + s_after) / 2) ** 2
        else:
            fee_raw1 = -x["a1"] * fee_rate
        mid = (prev_s + s_after) / 2
        if sa <= mid <= sb and x["L"] > 0:
            share = l / (x["L"] + l)
            in_range_swaps += 1
            if tips.get(x["tx"], 0) >= threshold:
                arb_fees += fee_raw1 * share
                n_arb += 1
            else:
                user_fees += fee_raw1 * share
                n_user += 1
        prev_s = s_after
    edge = user_fees + impact - loss
    return {
        "range": "full" if width is None else f"±{width * 100:g}%",
        "fees_all_usd": round(usd(user_fees + arb_fees), 2),
        "user_fees_usd": round(usd(user_fees), 2),
        "arb_fees_usd": round(usd(arb_fees), 2),
        "impact_usd": round(usd(impact), 2),
        "arb_loss_usd": round(usd(loss), 2),
        "edge_usd": round(usd(edge), 2),
        "naive_fees_minus_lvr_usd": round(usd(user_fees + arb_fees - loss), 2),
        "in_range_swaps": in_range_swaps,
        "user_swaps": n_user,
        "arb_swaps": n_arb,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pool", default=ETH_USDC_5)
    ap.add_argument("--hours", type=float, default=24)
    ap.add_argument("--threshold", type=int, default=1, help="tip in wei per gas at or above which a swap is arbitrage")
    a = ap.parse_args()
    os.makedirs(RESULTS, exist_ok=True)
    cache = json.load(open(CACHE)) if os.path.exists(CACHE) else {}
    head = int(call("eth_blockNumber", []), 16) - 20
    key = f"{a.pool}:{a.hours}"
    if cache.get("key") == key and cache.get("swaps"):
        swaps, start, end = cache["swaps"], cache["start"], cache["end"]
        print(f"resuming: {len(swaps):,} swaps in blocks {start:,}–{end:,}")
    else:
        end = head
        start = end - int(a.hours * 3600)  # Unichain makes one block a second
        swaps = fetch_swaps(a.pool, start, end)
        cache = {"key": key, "start": start, "end": end, "swaps": swaps}
        json.dump(cache, open(CACHE, "w"))
    txs = sorted({x["tx"] for x in swaps})
    blocks = sorted({x["block"] for x in swaps})
    tips = fetch_tips(txs, blocks, cache)
    p_first = (swaps[0]["s"] / Q96) ** 2 * 10 ** (DEC0 - DEC1)
    p_last = (swaps[-1]["s"] / Q96) ** 2 * 10 ** (DEC0 - DEC1)
    tipped = sum(1 for x in swaps if tips.get(x["tx"], 0) >= a.threshold)
    rows = [book(swaps, tips, a.threshold, w) for w in (0.005, 0.01, 0.02, 0.05, 0.10, 0.25, None)]
    # Tips on real Unichain flow cluster at wallet defaults (250,000 and 1,000,000 wei) and do not separate bots
    # cleanly, so Edge is reported across cutoffs; the fees and the arbitrage loss do not depend on the cutoff at all.
    sweep = {str(t): [book(swaps, tips, t, w) for w in (0.01, 0.02, 0.05, None)] for t in (1, 1_000_001, 10_000_000)}
    out = {
        "pool": a.pool, "pair": "ETH/USDC 0.05% (Unichain mainnet, no hook)", "blocks": [start, end],
        "hours": a.hours, "swaps": len(swaps), "blocks_with_swaps": len(blocks), "tipped_swaps": tipped,
        "threshold_wei": a.threshold, "price_first": round(p_first, 2), "price_last": round(p_last, 2),
        "position_usd": 10_000, "positions": rows, "edge_by_cutoff": sweep,
        "generated_at": time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime()),
    }
    json.dump(out, open(os.path.join(RESULTS, "unichain_edge.json"), "w"), indent=2)
    print(f"\n{out['pair']} · blocks {start:,}–{end:,} ({a.hours:g} h) · {len(swaps):,} swaps, "
          f"{tipped:,} tipped ≥ {a.threshold} wei · ETH ${p_first:,.0f} → ${p_last:,.0f}")
    print(f"{'range':>7} {'all fees':>10} {'user fees':>10} {'arb fees':>9} {'impact':>9} {'arb loss':>10} {'Edge':>10} {'fees−LVR':>10}")
    for r in rows:
        print(f"{r['range']:>7} {r['fees_all_usd']:>10,.2f} {r['user_fees_usd']:>10,.2f} {r['arb_fees_usd']:>9,.2f} "
              f"{r['impact_usd']:>9,.2f} {r['arb_loss_usd']:>10,.2f} {r['edge_usd']:>10,.2f} {r['naive_fees_minus_lvr_usd']:>10,.2f}")


if __name__ == "__main__":
    sys.exit(main())
