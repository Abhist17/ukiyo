"""Which yardstick should a curated-liquidity vault pay its curator on? Every common choice, on the same real year.

Curator pay schemes measure a curator against something: the fees it earned (fee APR), holding the tokens instead
(beat HODL), or a passive full-range LP in the same pool (beat a passive LP, the benchmark several designs use). Ukiyo
measures where the result came from instead: Edge = user fees + user price impact - arbitrage loss. This script runs
the six backtest curators through Bitstamp BTC/USD 2024 on a 5 bps pool, with a passive full-range LP beside them as
the benchmark, and scores each yardstick against the curators' true hedged P&L, which only the simulator can see.

  pairwise      share of curator pairs a week's yardstick orders like true skill (the whole year's mean hedged P&L)
  picks_best    share of weeks it puts the truly best curator first
  year_order    whether a whole year of it ranks all six in their true order, and how many pairs it gets right

    python yardsticks.py                 # writes results/yardsticks.json
"""
import json
import os

import numpy as np

import experiments as X
from sim import EPOCH, real_path, run

HERE = os.path.dirname(os.path.abspath(__file__))
O = X.O
# the six curators, plus a passive full-range LP (a log-width of 10 spans e^-10 to e^10 of the price: full range)
TYP = np.append(X.TYP, 0)
WIDTH = np.append(X.WIDTH, 10.0)
KVOL = np.append(X.KVOL, 0.0)
PASSIVE = len(TYP) - 1
N = len(X.CURATORS)


def evaluate(P, seed):
    """Run the curators and the passive LP over price path `P`; score every yardstick against true skill."""
    t = X.TIERS["5bps"]
    mu = np.log(t["mean_usd"]) - 0.5
    out, est = run(P, seed, t["gamma"], t["lam"], mu, 1.0, TYP, WIDTH, KVOL, X.COST, EPOCH, len(TYP), X.CAP)
    m = X.metrics(out, est)
    v0 = out[:, :, O["v_start"]]
    # a week's total return, in bps of its starting value: position value change plus fees (costs are inside v_end)
    ret = (out[:, :, O["v_end"]] + out[:, :, O["fees"]] - v0) / v0 * 1e4
    yard = {
        "Fee APR (fees earned)": m["fee_apr"][:, :N],
        "Beat HODL": m["vs_hodl"][:, :N],
        "Beat a passive full-range LP": ret[:, :N] - ret[:, PASSIVE:PASSIVE + 1],
        "Ukiyo Edge (as the hook computes it)": m["edge_v7_spike8"][:, :N],
    }
    truth = m["truth"][:, :N]
    skill = truth.mean(0)
    best = int(np.argmax(skill))
    true_order = list(np.argsort(-skill))
    res = {"weeks": int(truth.shape[0]), "true_order": [X.CURATORS[i] for i in true_order],
           "truth_total_bps": [round(float(v), 2) for v in truth.sum(0)],
           "true_skill_bps_per_week": dict(zip(X.CURATORS, map(float, skill))), "yardsticks": {}}
    for name, y in yard.items():
        weekly = [X.pairwise_acc(y[w], skill) for w in range(truth.shape[0])]
        year = y.sum(0)
        order = list(np.argsort(-year))
        res["yardsticks"][name] = {
            "pairwise": round(float(np.mean(weekly)), 4),
            "picks_best": round(float(np.mean([int(np.argmax(y[w]) == best) for w in range(truth.shape[0])])), 4),
            "year_pairs": round(float(X.pairwise_acc(year, skill)), 4),
            "year_true_order": order == true_order,
            "year_best_right": int(order[0]) == best,
            "year_ranking": [X.CURATORS[i] for i in order],
            "year_total_bps": [round(float(v), 2) for v in year],
        }
    return res


def show(label, r):
    print(f"\n{label}, 5 bps pool, {r['weeks']} weeks")
    print(f"{'yardstick':<40} {'weekly pairs':>12} {'year pairs':>11} {'year #1 right':>14} {'year order':>11}")
    for name, v in r["yardsticks"].items():
        print(f"{name:<40} {v['pairwise']:>12.0%} {v['year_pairs']:>11.0%} {'yes' if v['year_best_right'] else 'no':>14} "
              f"{'exact' if v['year_true_order'] else 'wrong':>11}")


def main():
    res = {"curators": X.CURATORS, "btc2024": evaluate(real_path(os.path.join(HERE, "btc_2024_1m.npz"), seed=7), 2024)}
    show("Bitstamp BTC/USD 2024", res["btc2024"])
    eth = os.path.join(HERE, "eth_2021_2024_1m.npz")
    if os.path.exists(eth):
        import multiyear

        t = np.load(eth)["t"]
        res["eth"] = {}
        for y in (2021, 2022, 2023, 2024):
            start, n = multiyear.year_slice(t, y)
            res["eth"][str(y)] = evaluate(real_path(eth, seed=7, start=start, minutes=n), y)
            show(f"Binance ETH/USDT {y} (out of sample)", res["eth"][str(y)])
        runs = [res["btc2024"], *res["eth"].values()]
        res["summary_5_years"] = {
            name: {
                "best": sum(r["yardsticks"][name]["year_best_right"] for r in runs),
                "exact": sum(r["yardsticks"][name]["year_true_order"] for r in runs),
                "pairs": round(sum(r["yardsticks"][name]["year_pairs"] for r in runs) / len(runs), 4),
            }
            for name in res["btc2024"]["yardsticks"]
        }
    json.dump(res, open(os.path.join(HERE, "results", "yardsticks.json"), "w"), indent=2)


if __name__ == "__main__":
    main()
