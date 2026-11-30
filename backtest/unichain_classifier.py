"""Which rule tells arbitrage from user flow on real Unichain trades? Calibrated on a day of the busiest 0.05% ETH/USDC
v4 pool (the swaps and real tips `unichain_edge.py` cached), against an independent label.

Label (as in `priority_fees.py`): a swap is informed when the trader is in profit at the pool's own price h blocks
later (h = 12 and 60), fee included: its fee comes back to the LPs as LVR, exactly the flow Ukiyo must call arbitrage.
It is a proxy (no CEX feed), measured in a pool busy enough that user impact is reverted quickly.

For each rule, two errors, by count and weighted by the swap's fee (what moves Edge):
  missed   informed swaps the rule calls user flow: their fees are booked as user fees and overstate Edge
  dropped  uninformed swaps the rule calls arbitrage: their fees are dropped, which understates Edge (Ukiyo's safe side)

Rules: who sent the swap (a public router such as Uniswap's Universal Router, or anything else); a tip at or above a cutoff (wallet defaults cluster at 250,000 and 1,000,000 wei); the first swap of the block in
the pool (the slot Ukiyo marks after); and both together, which is what the hook does in effect (the block's first swap
is marked, so its move is charged as arbitrage loss whatever its class).

    python unichain_classifier.py        # reads results/unichain_edge_cache.json, writes results/unichain_classifier.json
"""
import bisect
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "results", "unichain_edge_cache.json")
OUT = os.path.join(HERE, "results", "unichain_classifier.json")
LABELS = os.path.join(HERE, "results", "unichain_contract_labels.json")
HORIZONS = (12, 60)
CUTOFFS = [1, 250_001, 1_000_001, 2_000_000, 5_000_000, 10_000_000, 15_000_000, 50_000_000]


def main():
    c = json.load(open(CACHE))
    swaps, tips = c["swaps"], c["tx"]
    blocks = [x["block"] for x in swaps]
    prices = [(x["s"] / 2**96) ** 2 for x in swaps]
    end = blocks[-1]
    seen = set()
    rows = []
    for i, x in enumerate(swaps):
        first = x["block"] not in seen
        seen.add(x["block"])
        a0, a1 = x["a0"], x["a1"]
        # v4 deltas are the swapper's: positive = received. A buyer of token0 receives token0.
        if a0 == 0 or a1 == 0 or (a0 > 0) == (a1 > 0) or min(abs(a0), abs(a1)) < 1_000:
            continue
        exec_price = abs(a1) / abs(a0)
        direction = 1 if a0 > 0 else -1
        fee1 = (-a0 * x["fee"] / 1e6) * prices[i] if a0 < 0 else -a1 * x["fee"] / 1e6
        r = {"tip": tips.get(x["tx"], 0), "first": first, "fee": fee1, "sender": x.get("sender", "").lower()}
        for h in HORIZONS:
            if x["block"] + h > end:
                r[h] = None
                continue
            future = prices[bisect.bisect_right(blocks, x["block"] + h) - 1]
            r[h] = direction * (future / exec_price - 1)
        rows.append(r)

    rules = {f"tip >= {t:,} wei": (lambda r, t=t: r["tip"] >= t) for t in CUTOFFS}
    rules["first swap of the block"] = lambda r: r["first"]
    # the contract that called PoolManager.swap: Uniswap's Universal Router (what most wallets and the Uniswap app use)
    # is labelled from Blockscout's verified-contract names, cached by priority_fees.py
    labels = json.load(open(LABELS)) if os.path.exists(LABELS) else {}
    routers = {a.lower() for a, v in labels.items() if isinstance(v, dict) and "router" in (v.get("name") or "").lower()}
    out_routers = sorted(routers)
    rules["sender is not a public router"] = lambda r: r["sender"] not in routers
    rules["sender is not a public router, or tip >= 10,000,000 wei"] = lambda r: r["sender"] not in routers or r["tip"] >= 10_000_000
    for t in (1_000_001, 10_000_000):
        rules[f"tip >= {t:,} wei, or first of the block"] = lambda r, t=t: r["tip"] >= t or r["first"]

    out = {"swaps": len(swaps), "public_routers": out_routers, "measured": {}, "rules": {}}
    for h in HORIZONS:
        m = [r for r in rows if r[h] is not None]
        inf = [r for r in m if r[h] > 0]
        uni = [r for r in m if r[h] <= 0]
        out["measured"][f"{h}s"] = {"swaps": len(m), "informed": len(inf), "informed_share": round(len(inf) / len(m), 4)}
        for name, rule in rules.items():
            miss = [r for r in inf if not rule(r)]
            drop = [r for r in uni if rule(r)]
            out["rules"].setdefault(name, {})[f"{h}s"] = {
                "missed": round(len(miss) / len(inf), 4),
                "missed_fee_weighted": round(sum(r["fee"] for r in miss) / sum(r["fee"] for r in inf), 4),
                "dropped": round(len(drop) / len(uni), 4),
                "dropped_fee_weighted": round(sum(r["fee"] for r in drop) / sum(r["fee"] for r in uni), 4),
            }
    json.dump(out, open(OUT, "w"), indent=2)
    for h in HORIZONS:
        mm = out["measured"][f"{h}s"]
        print(f"\nh = {h} blocks: {mm['swaps']:,} swaps measured, {mm['informed_share']:.0%} informed")
        print(f"{'rule':<44} {'missed':>8} {'(fees)':>8} {'dropped':>8} {'(fees)':>8}")
        for name, v in out["rules"].items():
            e = v[f"{h}s"]
            print(f"{name:<44} {e['missed']:>8.1%} {e['missed_fee_weighted']:>8.1%} {e['dropped']:>8.1%} {e['dropped_fee_weighted']:>8.1%}")


if __name__ == "__main__":
    main()
