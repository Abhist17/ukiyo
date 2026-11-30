# Mutation check

39 of 39 planted bugs caught by `forge test`. Re-run with `python3 test/mutation/run.py`.

| # | Contract | Planted bug | Result | First test to fail |
| --- | --- | --- | --- | --- |
| 1 | `EdgeMath.sol` | arbitrage loss rounds down, so rounding flatters the curator | caught | `test_vectors_edgeMath` |
| 2 | `EdgeMath.sol` | impact credit rounds up, so rounding flatters the curator | caught | `test_vectors_edgeMath` |
| 3 | `EdgeMath.sol` | the loss is divided by the later price instead of the earlier one | caught | `testFuzz_rebalancingLoss_matchesInventoryIdentity` |
| 4 | `EdgeMath.sol` | a move outside the curator's range is charged as if the range were unbounded | caught | `testFuzz_rebalancingLoss_clipsAtEdge` |
| 5 | `EdgeMath.sol` | the protocol's share of the fee is credited to the curator | caught | `test_lpFeeRate_zeroLpFee` |
| 6 | `EdgeMath.sol` | prices above the range are not clipped | caught | `test_clip` |
| 7 | `UkiyoHook.sol` | a swap tipping exactly the threshold passes as user flow | caught | `test_probationStopsALosingCurator` |
| 8 | `UkiyoHook.sol` | the classifier needs both a tip and a manager, so almost nothing is arbitrage | caught | `testFuzz_ledgersMatchReferenceReplay` |
| 9 | `UkiyoHook.sol` | a curator's own rebalancing swap is booked as user flow | caught | `test_vaultSwapIsBookedAsArbitrage` |
| 10 | `UkiyoHook.sol` | user impact is credited on a later swap of the block, at a price it did not close at | caught | `testFuzz_ledgersMatchReferenceReplay` |
| 11 | `UkiyoHook.sol` | arbitrage fees are counted as income and user fees are not | caught | `testFuzz_ledgersMatchReferenceReplay` |
| 12 | `UkiyoHook.sol` | every swap marks the price, so user flow is charged as arbitrage loss | caught | `testFuzz_ledgersMatchReferenceReplay` |
| 13 | `UkiyoHook.sol` | any one-sided move counts as a spike and is netted away | caught | `testFuzz_ledgersMatchReferenceReplay` |
| 14 | `UkiyoHook.sol` | liquidity added since the mark is charged for moves from before it joined | caught | `testFuzz_ledgersMatchReferenceReplay` |
| 15 | `UkiyoHook.sol` | liquidity added after the mark is credited with impact from before it joined | caught | `testFuzz_ledgersMatchReferenceReplay` |
| 16 | `UkiyoHook.sol` | the reference price comes from the block's own first swap, which a transaction can set | caught | `test_referencePriceIsAMarkThisTransactionCannotSet` |
| 17 | `UkiyoHook.sol` | fees are over-attributed by a wei per sleeve per swap | caught | `testFuzz_ledgersMatchReferenceReplay` |
| 18 | `UkiyoVault.sol` | the bond pays depositors only half the overshoot | caught | `test_bondPaysExactlyTheLossBeyondTheBudget` |
| 19 | `UkiyoVault.sol` | losses up to twice the promised budget cost the curator nothing | caught | `test_bondPaysExactlyTheLossBeyondTheBudget` |
| 20 | `UkiyoVault.sol` | a used-up bond never locks the curator out | caught | `test_routerSkipsACuratorWithoutItsBond` |
| 21 | `UkiyoVault.sol` | deposits keep flowing to a curator whose bond is used up | caught | `test_usedUpBondLocksTheCuratorOutUntilPostedBack` |
| 22 | `UkiyoVault.sol` | the high-water mark never rises, so the curator is paid again for Edge it was already paid for | caught | `test_performanceFeeIsAShareOfPositiveEdge` |
| 23 | `UkiyoVault.sol` | the curator is paid on any Edge, including losses not yet earned back | caught | `testFuzz_alwaysSolvent` |
| 24 | `UkiyoVault.sol` | probation starts only at twice the promised drawdown | caught | `test_probationStopsALosingCurator` |
| 25 | `UkiyoVault.sol` | vaults act at prices up to 10% from the mark, so a sandwich can pick their price | caught | `test_safeModeRefusesAManipulatedPrice` |
| 26 | `UkiyoVault.sol` | the curator can withdraw the permanent bond below its minimum | caught | `test_minBondCannotBeWithdrawn` |
| 27 | `UkiyoVault.sol` | deposits can run to twice the cap | caught | `test_depositCapIgnoresAPriceMovedThisBlock` |
| 28 | `UkiyoVault.sol` | anyone can force a curator in good standing into safe mode | caught | `test_safeModeNeedsALockedCurator` |
| 29 | `UkiyoVault.sol` | safe mode moves capital at a price a transaction can set | caught | `test_safeModeRefusesAManipulatedPrice` |
| 30 | `UkiyoVault.sol` | safe mode parks the vault in half a range, not full range | caught | `test_safeModeMovesALockedVaultToFullRange` |
| 31 | `UkiyoVault.sol` | the bond penalty is skipped at settlement (depositors are never paid) | caught | `test_autopilotMovesALockedCuratorsDepositorsBySkill` |
| 32 | `UkiyoVault.sol` | a slash sandwich: deposits join before the penalty is paid, and share in it | caught | `test_aLastMinuteDepositCapturesNoneOfTheBondPenalty` |
| 33 | `UkiyoAutopilot.sol` | the autopilot moves depositors who never opted in | caught | `test_autopilotNeedsConsentAndALock` |
| 34 | `UkiyoAutopilot.sol` | the autopilot moves money out of a curator in good standing | caught | `test_autopilotNeedsConsentAndALock` |
| 35 | `UkiyoAutopilot.sol` | the first depositor to complete takes the whole pooled redemption | caught | `test_autopilotSplitsOneRedemptionAmongItsDepositors` |
| 36 | `UkiyoAutopilot.sol` | with no curator open, the proceeds stay stuck in the autopilot | caught | `test_autopilotReturnsTheTokensWhenNoCuratorIsOpen` |
| 37 | `EdgeIncentives.sol` | an incentive program pays twice for the same Edge | caught | `test_lossesMustBeEarnedBack` |
| 38 | `EdgeIncentives.sol` | an incentive program pays for a losing stretch | caught | `test_lossesMustBeEarnedBack` |
| 39 | `UkiyoSkillRouter.sol` | the skill router sends deposits to curators on probation or without their bond | caught | `test_routerSkipsASkilledCuratorOnceLocked` |
