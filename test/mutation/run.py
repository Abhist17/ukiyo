"""Mutation check: plant one bug at a time in the contracts and confirm the test suite catches it.

Each mutation is a small, plausible mistake in the accounting, the classifier or a safeguard: a rounding that flatters a
curator, a comparison off by one, a check that is skipped. For every one, the source is changed, `forge test` runs,
and the source is restored. A mutation is caught when at least one test fails. Survivors are reported by name, so a
gap in the tests shows up as a line here, not as a bug in production.

    python3 test/mutation/run.py            # all mutations, writes test/mutation/results.md
    python3 test/mutation/run.py 3 7        # only mutations 3 and 7
"""
import os
import re
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FORGE = os.path.expanduser("~/.foundry/bin/forge")

# (file, original, mutant, what the bug would do)
MUTATIONS = [
    # EdgeMath: the formulas
    ("src/libraries/EdgeMath.sol",
     "loss = FullMath.mulDivRoundingUp(l, FullMath.mulDivRoundingUp(d, d, c0), Q96);",
     "loss = FullMath.mulDiv(l, FullMath.mulDiv(d, d, c0), Q96);",
     "arbitrage loss rounds down, so rounding flatters the curator"),
    ("src/libraries/EdgeMath.sol",
     "credit = FullMath.mulDiv(l, FullMath.mulDiv(d, d, c0), Q96);",
     "credit = FullMath.mulDivRoundingUp(l, FullMath.mulDivRoundingUp(d, d, c0), Q96);",
     "impact credit rounds up, so rounding flatters the curator"),
    ("src/libraries/EdgeMath.sol", "        c0 = a;\n", "        c0 = b;\n",
     "the loss is divided by the later price instead of the earlier one"),
    ("src/libraries/EdgeMath.sol", "        uint160 b = clip(s1, lower, upper);", "        uint160 b = s1;",
     "a move outside the curator's range is charged as if the range were unbounded"),
    ("src/libraries/EdgeMath.sol", "return (total - protocolFee, PIPS - total);", "return (total, PIPS - total);",
     "the protocol's share of the fee is credited to the curator"),
    ("src/libraries/EdgeMath.sol", "        if (s > upper) return upper;\n", "",
     "prices above the range are not clipped"),
    # UkiyoHook: the classifier and the ledger
    ("src/UkiyoHook.sol", "bool arb = priorityFee >= priorityFeeThreshold || isSleeveManager[sender];",
     "bool arb = priorityFee > priorityFeeThreshold || isSleeveManager[sender];",
     "a swap tipping exactly the threshold passes as user flow"),
    ("src/UkiyoHook.sol", "bool arb = priorityFee >= priorityFeeThreshold || isSleeveManager[sender];",
     "bool arb = priorityFee >= priorityFeeThreshold && isSleeveManager[sender];",
     "the classifier needs both a tip and a manager, so almost nothing is arbitrage"),
    ("src/UkiyoHook.sol", "bool arb = priorityFee >= priorityFeeThreshold || isSleeveManager[sender];",
     "bool arb = priorityFee >= priorityFeeThreshold;",
     "a curator's own rebalancing swap is booked as user flow"),
    ("src/UkiyoHook.sol", "        if (first && impactPending) {", "        if (impactPending) {",
     "user impact is credited on a later swap of the block, at a price it did not close at"),
    ("src/UkiyoHook.sol", "            if (arb) _ledgers[i].arbFees += fee;\n            else _ledgers[i].userFees += fee;",
     "            if (!arb) _ledgers[i].arbFees += fee;\n            else _ledgers[i].userFees += fee;",
     "arbitrage fees are counted as income and user fees are not"),
    ("src/UkiyoHook.sol", "        if (_swapIsFirstInBlock) _mark(sqrtAfter, key.fee);", "        _mark(sqrtAfter, key.fee);",
     "every swap marks the price, so user flow is charged as arbitrage loss"),
    ("src/UkiyoHook.sol", "return up * 2_000_000 > uint256(a) * w && back * 2_000_000 > uint256(b) * w;",
     "return up * 2_000_000 > uint256(a) * w || back * 2_000_000 > uint256(b) * w;",
     "any one-sided move counts as a spike and is netted away"),
    ("src/UkiyoHook.sol", "if (l > anchored && mark != 0) loss = EdgeMath.rebalancingLoss(l - anchored, mark, sqrtPost, lo, hi);",
     "if (l > anchored && mark != 0) loss = EdgeMath.rebalancingLoss(l, mark, sqrtPost, lo, hi);",
     "liquidity added since the mark is charged for moves from before it joined"),
    ("src/UkiyoHook.sol", "if (l > anchored) credit = EdgeMath.impactCredit(l - anchored, mark, sqrtClose, lo, hi);",
     "if (l > anchored) credit = EdgeMath.impactCredit(l, mark, sqrtClose, lo, hi);",
     "liquidity added after the mark is credited with impact from before it joined"),
    ("src/UkiyoHook.sol", "        prevPostMark = last != 0 ? last : _sqrtPriceBeforeSwap;", "        prevPostMark = sqrtAfter;",
     "the reference price comes from the block's own first swap, which a transaction can set"),
    ("src/UkiyoHook.sol", "            if (fee == 0) continue;\n", "            if (fee == 0) continue;\n            fee += 1;\n",
     "fees are over-attributed by a wei per sleeve per swap"),
    # UkiyoVault: the money
    ("src/UkiyoVault.sol", "        uint256 penalty = Math.min(overshoot, b);", "        uint256 penalty = overshoot / 2 < b ? overshoot / 2 : b;",
     "the bond pays depositors only half the overshoot"),
    ("src/UkiyoVault.sol", "        if (loss <= budget) return;", "        if (loss <= budget * 2) return;",
     "losses up to twice the promised budget cost the curator nothing"),
    ("src/UkiyoVault.sol", "        if (penalty == b) {", "        if (penalty > b) {",
     "a used-up bond never locks the curator out"),
    ("src/UkiyoVault.sol", "        // no new money for a curator whose bond is used up\n        _bondInPlace();\n", "",
     "deposits keep flowing to a curator whose bond is used up"),
    ("src/UkiyoVault.sol", "        if (eps <= hwm) return;\n        highWaterMark = eps;\n", "        if (eps <= hwm) return;\n",
     "the high-water mark never rises, so the curator is paid again for Edge it was already paid for"),
    ("src/UkiyoVault.sol", "        if (eps <= hwm) return;", "",
     "the curator is paid on any Edge, including losses not yet earned back"),
    ("src/UkiyoVault.sol", "if (bps == 0 || index * 10_000 >= peak * (10_000 - bps)) return;",
     "if (bps == 0 || index * 10_000 >= peak * (10_000 - 2 * bps)) return;",
     "probation starts only at twice the promised drawdown"),
    ("src/UkiyoVault.sol", "if (diff * 20_000 > uint256(ref) * MAX_PRICE_DEVIATION_BPS) revert PriceOffMark(spot, ref);",
     "if (diff * 2_000 > uint256(ref) * MAX_PRICE_DEVIATION_BPS) revert PriceOffMark(spot, ref);",
     "vaults act at prices up to 10% from the mark, so a sandwich can pick their price"),
    ("src/UkiyoVault.sol", "uint256 amount = Math.min(bondWithdrawal, b > minBond ? b - minBond : 0);",
     "uint256 amount = Math.min(bondWithdrawal, b);",
     "the curator can withdraw the permanent bond below its minimum"),
    ("src/UkiyoVault.sol", "            if (value > depositCap) revert DepositCapReached(value, depositCap);",
     "            if (value > depositCap * 2) revert DepositCapReached(value, depositCap);",
     "deposits can run to twice the cap"),
    ("src/UkiyoVault.sol", "        if (!onProbation()) revert NotLocked();\n", "",
     "anyone can force a curator in good standing into safe mode"),
    ("src/UkiyoVault.sol", "        if (s.tickLower == lo && s.tickUpper == hi) revert AlreadySafe();\n        _checkPrice();\n",
     "        if (s.tickLower == lo && s.tickUpper == hi) revert AlreadySafe();\n",
     "safe mode moves capital at a price a transaction can set"),
    ("src/UkiyoVault.sol", "        hi = (TickMath.MAX_TICK / spacing) * spacing;", "        hi = (TickMath.MAX_TICK / spacing / 2) * spacing;",
     "safe mode parks the vault in half a range, not full range"),
    ("src/UkiyoVault.sol", "        _applyBond(e, edgeDelta);\n        _chargePerformanceFee(e, edgeDelta);",
     "        _chargePerformanceFee(e, edgeDelta);",
     "the bond penalty is skipped at settlement (depositors are never paid)"),
    ("src/UkiyoVault.sol",
     "        _applyBond(e, edgeDelta);\n        _chargePerformanceFee(e, edgeDelta);\n        _updateEdgeIndex(e, edgeDelta, block.timestamp - started);\n\n        uint256 burned = _settleRedemptions(e, liq);\n        uint256 minted = _settleDeposits(e);",
     "        _chargePerformanceFee(e, edgeDelta);\n        _updateEdgeIndex(e, edgeDelta, block.timestamp - started);\n\n        uint256 burned = _settleRedemptions(e, liq);\n        uint256 minted = _settleDeposits(e);\n        _applyBond(e, edgeDelta);",
     "a slash sandwich: deposits join before the penalty is paid, and share in it"),
    # UkiyoAutopilot
    ("src/UkiyoAutopilot.sol", "        if (_plans[user].length == 0) revert NotEnrolled();\n", "",
     "the autopilot moves depositors who never opted in"),
    ("src/UkiyoAutopilot.sol", "        if (!from.onProbation()) revert NotLocked();\n", "",
     "the autopilot moves money out of a curator in good standing"),
    ("src/UkiyoAutopilot.sol", "        uint256 out0 = Math.mulDiv(p.amount0, x.shares, p.shares);",
     "        uint256 out0 = p.amount0;",
     "the first depositor to complete takes the whole pooled redemption"),
    ("src/UkiyoAutopilot.sol", "            return (amount0, amount1); // every curator in the plan is locked out: hand the tokens back",
     "            return (0, 0); // every curator in the plan is locked out: hand the tokens back",
     "with no curator open, the proceeds stay stuck in the autopilot"),
    # EdgeIncentives (the example integration)
    ("src/examples/EdgeIncentives.sol", "        paidUpTo = e;\n", "",
     "an incentive program pays twice for the same Edge"),
    ("src/examples/EdgeIncentives.sol", "        if (e <= paidUpTo) return 0;\n        // e > paidUpTo, so the difference is positive\n        // forge-lint: disable-next-line(unsafe-typecast)\n        uint256 gain",
     "        if (e == paidUpTo) return 0;\n        // e > paidUpTo, so the difference is positive\n        // forge-lint: disable-next-line(unsafe-typecast)\n        uint256 gain",
     "an incentive program pays for a losing stretch"),
    # UkiyoSkillRouter
    ("src/UkiyoSkillRouter.sol", "            if (vaults[i].onProbation()) continue;", "",
     "the skill router sends deposits to curators on probation or without their bond"),
]


def run_tests():
    t = time.time()
    r = subprocess.run([FORGE, "test", "--fail-fast"], cwd=ROOT, capture_output=True, text=True)
    out = r.stdout + r.stderr
    failing = [m.group(1) for l in out.splitlines() if l.startswith("[FAIL") for m in [re.search(r"\] (\w+)\(", l)] if m]
    compiled = "Compiler run failed" not in out and "Error (" not in out
    return r.returncode != 0, failing, compiled, time.time() - t


def main():
    only = {int(x) for x in sys.argv[1:]}
    rows = []
    for k, (path, a, b, what) in enumerate(MUTATIONS, 1):
        if only and k not in only:
            continue
        full = os.path.join(ROOT, path)
        src = open(full).read()
        if src.count(a) != 1:
            print(f"#{k}: pattern found {src.count(a)} times in {path}; skipped")
            rows.append((k, path, what, "skipped", ""))
            continue
        try:
            open(full, "w").write(src.replace(a, b, 1))
            caught, failing, compiled, secs = run_tests()
        finally:
            open(full, "w").write(src)
        verdict = "caught" if caught else "SURVIVED"
        if caught and not compiled:
            verdict = "caught (does not compile)"
        print(f"#{k:2} {verdict:8} {secs:5.0f}s  {path}: {what}" + (f"  ← {failing[0]}" if failing else ""))
        rows.append((k, path, what, verdict, failing[0] if failing else ""))
    caught = sum(1 for r in rows if r[3].startswith("caught"))
    tested = sum(1 for r in rows if r[3] != "skipped")
    lines = ["# Mutation check", "",
             f"{caught} of {tested} planted bugs caught by `forge test`. Re-run with `python3 test/mutation/run.py`.", "",
             "| # | Contract | Planted bug | Result | First test to fail |", "| --- | --- | --- | --- | --- |"]
    for k, path, what, verdict, test in rows:
        lines.append(f"| {k} | `{os.path.basename(path)}` | {what} | {verdict} | {f'`{test}`' if test else ''} |")
    if not only:
        open(os.path.join(ROOT, "test", "mutation", "results.md"), "w").write("\n".join(lines) + "\n")
    print(f"\n{caught}/{tested} caught")


if __name__ == "__main__":
    main()
