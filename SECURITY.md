# Security

Unaudited hackathon code on a testnet. [`THREAT_MODEL.md`](THREAT_MODEL.md) sets out every actor's powers and what
is still open. Below: every finding from our own reviews, the fix, and the test that fails without it.

| Severity | Finding | Fix | Test |
| --- | --- | --- | --- |
| High | Push the price, settle a vault (anyone can) or rebalance so the batch's capital is added at it, push back and keep the difference | `settleEpoch`, `rebalance` and `rebalanceWithSwap` revert unless spot is within 1% of `referenceSqrtPrice`, a mark the transaction cannot set; `valueAtMark` uses it too | `test_settleAndRebalanceRefuseAManipulatedPrice`, `test_referencePriceIsAMarkThisTransactionCannotSet` |
| Medium | Liquidity added between marks (every epoch's deposits) was credited with user impact from before it existed, overstating Edge | Added liquidity is anchored at the price it joins at (`anchoredLiquidity`) | `test_addedLiquidityIsMeasuredFromWhereItJoined`, differential fuzz with random liquidity changes |
| Medium | Request-and-cancel loops could fill an epoch's 32 deposit slots for free | `cancelDeposit` frees the slot; the minimum must be met in a token the vault holds | `test_cancelFreesTheDepositSlot`, `test_minimumIsMetInAHeldToken` |
| Medium | Tokens sent to a vault mid-epoch and deployed by a rebalance earned Edge the epoch's return divided by smaller capital, inflating the Edge index and skill test | Mid-epoch redeploys are capped at the epoch's starting capital | `test_midEpochRebalanceDeploysNoMoreThanTheEpochsCapital` |
| Medium | A vault epoch longer than the threshold-raise delay would let a raised threshold apply before depositors could leave | Epochs must be shorter than `THRESHOLD_RAISE_DELAY` | `test_epochMustBeShorterThanTheThresholdDelay` |
| Medium | A curator could trade its own vault's tokens without a tip and be credited with the swap's fee and impact | A sleeve manager's swaps are always arbitrage | `test_vaultSwapIsBookedAsArbitrage` |
| Medium | A tipped push and a tipped push back made every sleeve's Edge read two arbitrage moves worse though LPs earned fees: cheap griefing of rivals, with leverage growing with the push | Spike-netted marks (backtested before shipping; netting every reversal was rejected because it overstates) | `test_spikePushedBackIsChargedOnce`, `test_smallReversalsAreChargedInFull`, `test_spikeIsNotNettedAcrossALiquidityChange`, differential fuzz |
| Medium | Taking liquidity out between two marks and putting it back, in the same range or one shifted by a tick, re-anchored it at the new price and escaped the loss since the mark (or clipped it away by choosing bounds after the move) | Liquidity that leaves and comes back rejoins as it was; into another range it is dual-measured and booked at the lower of the two readings at the next mark | `test_takingLiquidityOutAndBackIsANoOp`, `test_reRangingCannotEscapeTheCrossTerm`, `test_reRangingCannotClipALossAway` |
| Medium | Found live on testnet: a curator whose losses used up its whole LVR bond kept managing the vault and taking deposits with nothing left to pay depositors for the next bad epoch | A used-up bond locks the curator out (no rebalancing, no new deposits, skipped by the skill router) until it is posted back to what it held, never below `minBond`; depositors can always leave | `test_usedUpBondLocksTheCuratorOutUntilPostedBack`, `test_usedUpBondMustBePostedBackToAtLeastTheMinimum`, `test_routerSkipsACuratorWithoutItsBond` |
| Considered | Slash sandwich: deposit just before a settlement that pays a bond penalty, take a share of it, leave | Not possible by construction: settlement pays the penalty into the vault first, and deposits join after, at the value that includes it; the penalty stays with the depositors who carried the loss | `test_aLastMinuteDepositCapturesNoneOfTheBondPenalty` (fails if deposits settle before the penalty) |
| Low | Anyone could initialize a pool with a freshly deployed hook before the owner and leave it bound to that pool | Only the owner may initialize | `test_onlyOwnerInitializesThePool` |
| Low | A protocol fee switched on later would have overstated LP fees | Fee attribution reads the protocol fee and books only the LPs' part, as `Pool.swap` does | `test_feeAttributionMatchesPoolManagerWithProtocolFee`, `testFuzz_lpFeeRate_withProtocolFee` |
| Low | First-depositor share inflation | 1,000 dead shares on the first mint | `test_firstDepositMintsLiquidityAsShares` |

## Open, and documented

- Tipped push-and-revert swaps smaller than 8 fee-widths still make in-range sleeves' Edge read lower than it is
  (it can only lower a rival's Edge, never raise it), by at most about 4× what the attacker pays. Larger spikes are netted since 25 Nov.
- Liquidity removed between two marks and not put back is neither credited nor charged for that block's move up to
  its removal (one block, one sleeve). Removing and putting it back, into the same range or a shifted one, cannot
  re-anchor it any more (26 Nov).
- The priority-fee classifier misses about 7% of informed swaps on real Unichain flow.

Details and numbers in [`THREAT_MODEL.md`](THREAT_MODEL.md).
