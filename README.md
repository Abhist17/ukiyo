<p align="center"><img src="assets/logo.svg" width="96" alt="Ukiyo logo: a vermilion sun and a cream wave whose crest curls into a hook, on a navy tile"></p>

<h1 align="center">Ukiyo 浮世</h1>

<p align="center"><b>An honest scoreboard for curated liquidity on Uniswap v4.</b></p>

<p align="center">Built by Abhist · <a href="https://x.com/_abhist_">@_abhist_ on X</a> · <a href="https://ukiyo-ochre.vercel.app">live app</a></p>

<p align="center">
<a href="https://github.com/Abhist17/ukiyo/actions/workflows/test.yml"><img src="https://github.com/Abhist17/ukiyo/actions/workflows/test.yml/badge.svg?branch=main" alt="CI"></a>
<img src="https://img.shields.io/badge/tests-136%20%2B%206%20invariants-2f6f4f" alt="136 tests and 6 stateful invariants">
<a href="test/mutation/results.md"><img src="https://img.shields.io/badge/mutation-39%2F39%20caught-2f6f4f" alt="Mutation check: 39 of 39 planted bugs caught"></a>
<a href="#live-deployment-unichain-sepolia"><img src="https://img.shields.io/badge/live-Unichain%20Sepolia-d9452b" alt="Live on Unichain Sepolia"></a>
<img src="https://img.shields.io/badge/Uniswap-v4%20hook-ff007a" alt="Uniswap v4 hook">
</p>

![Ukiyo: rank liquidity curators by skill, not by luck](assets/hero.png)

## Fee APR picks the wrong curator

Curators manage Uniswap liquidity for depositors, and depositors choose them by fee APR. But arbitrage bots pay fees
while taking more than they pay. One trade shows it:

> The pool prices ETH at **$3,000**; everywhere else it is **$3,100**. A bot buys 1 ETH from the pool and pays a **$3**
> fee.

| How the LPs' result is scored | Result | Why |
| --- | --- | --- |
| Fee APR (what vault dashboards show) | **+$3** | ✗ the bot's fee counted as income |
| Fees − loss measured in the pool (the obvious on-chain fix) | **−$94** | ✗ the bot's $3 counted twice: the pool-measured loss already has it netted out |
| **Ukiyo Edge** | **−$97** | ✓ the real result: the LPs sold ETH $100 too cheap and got $3 back |

Over a real year of BTC/USD prices, fee APR ranks the tight-range curator first by more than twice the runner-up,
though its true hedged P&L is third, and shows a curator earning 5,857 bps of fees while it loses money. Whoever ranks
curators decides where the liquidity goes, and today's ranking is wrong.

## What Ukiyo does

Ukiyo is a Uniswap v4 hook. Every curator runs a hook-owned position ("sleeve") in a hook-exclusive pool, and the hook
keeps one ledger per curator, block by block, with no oracle:

```
Edge = user fees + user price impact − arbitrage loss
```

| | |
| --- | --- |
| **Measures** | Tells bots from users by their priority tip (on Unichain, bots pay to go first), marks the price after each block's first swap, and charges each curator exactly what arbitrage took. When in doubt, a swap counts as a bot, so Edge can only read low, never high |
| **Acts** | Curators are paid only on Edge above a high-water mark, and post a bond that pays depositors for bad epochs. A curator whose bond runs out is locked out, safe mode moves its vault to full range, and Autopilot moves depositors to the skilled curators. No admin at any step |
| **Proves** | Live on Unichain Sepolia. `npm run verify:live` checks the deployed code byte for byte against this repo and replays its books to the wei |

How the hook scores one block:

```mermaid
sequenceDiagram
    participant Bot as Arbitrage bot (tips)
    participant User as Trader (no tip)
    participant Hook as UkiyoHook
    participant L as Each curator's ledger
    Note over Bot,L: block k
    Bot->>Hook: first swap of the block, tip at or above the threshold
    Hook->>L: charge the arbitrage loss since the last mark, then mark the price
    Hook->>L: the bot's fee is booked as arbitrage and never counts
    User->>Hook: swap with no tip
    Hook->>L: credit each curator's exact share of the user's fee
    Note over Bot,L: block k+1
    Bot->>Hook: first swap, pulls the price back
    Hook->>L: credit the users' price impact, charge the move, mark again
```

Built for the Uniswap Hook Incubator, cohort 11 (theme: *Active Management and Curated Liquidity*).

**At a glance**

- **It picks the right curator.** Paid on each yardstick over five real years (BTC 2024, ETH 2021–24), the truly best
  curator is picked by Edge 5 of 5 years, by beating a passive LP 2, by beating HODL 2, by fee APR 1
  ([how it compares](#how-it-compares)).
- **It acts on what it measures, with no admin.** On the live deployment a curator used up its bond: it was locked out,
  its vault moved to full range, Autopilot moved its depositors to the skilled curators, and it came back only after
  posting the bond again ([below](#curator-vaults)).
- **What is live is this code.** `npm run verify:live` checks every deployed contract byte for byte against this
  repository, every swap's classification against its real tip, and replays every ledger to the wei.
- **Tested to break.** 136 tests and 6 stateful invariants; a [mutation check](test/mutation/results.md) plants 39 bugs
  and the suite catches all 39; [13 attacks](SECURITY.md) fixed or ruled out by test.
- **Real flow, too.** On a real day of Unichain mainnet trading, arbitrage took back 39–64% of what fee APR reports
  ([real trades](#on-real-unichain-trades-mainnet-read-only)).

![On the live deployment: a curator's bond ran out, it was locked out, safe mode and Autopilot moved the money, the bond was posted back](assets/lockout-cycle.png)

## Try it in three minutes

**In the browser** ([ukiyo-ochre.vercel.app/app](https://ukiyo-ochre.vercel.app/app/), Unichain Sepolia; a bot replays
real 2024 BTC prices through the pool around the clock):

1. **Faucet**: mint free tBTC and tUSD (you need a little Sepolia ETH for gas).
2. **Trade**: swap once with a priority fee and once without. The tape tags the first `ARB` and the second `USER`, and
   the receipt shows which curators your fee went to and whether it counts toward their Edge.
3. **Vaults**: curators ranked by Edge return, with their skill test. Switch the ranking to *Fee income* to see the
   order today's dashboards would give. Open **Tight Chaser** to see its track record: its bond ran out, it was
   locked out, and the vault moved to full range.
4. **Invest**: one deposit split across curators by skill, and Autopilot's recent moves read from the chain.

**From a terminal:**

```bash
git clone --recurse-submodules https://github.com/Abhist17/ukiyo && cd ukiyo
forge test                      # 136 tests + 6 stateful invariants
python3 test/mutation/run.py    # plants 39 bugs, one at a time: all caught
cd sdk && npm install
npm run verify:live             # live contracts = this repo; books replayed to the wei
```

## For judges

| Criterion (weight) | The evidence |
| --- | --- |
| **Original idea** (30%) | Curator skill measured on-chain with no oracle, from a decomposition we found in the backtest: `LVR_true ≈ LVR_pool + arbitrage fees`, so the obvious on-chain formula counts arbitrageurs' fees twice ([why](#what-the-backtest-found-and-why-the-obvious-formula-is-wrong)). Over five real years, paying curators on Edge picks the truly best one 5 of 5 times; the yardsticks other designs use pick it 1–2 times ([how it compares](#how-it-compares)) |
| **Unique execution** (25%) | A tip classifier, a price mark after each block's first swap and exact per-curator fee attribution, all inside `beforeSwap`/`afterSwap`. Every rule that could flatter a curator is closed and pinned by a test: spike netting, liquidity anchored where it joins, dual-measured re-ranging, a price guard no single transaction can move ([Highlights](#highlights)) |
| **Impact** (20%) | Fee APR ranks the wrong curator first and hides a losing one ([who it's for](#who-its-for-and-what-it-changes)). Ukiyo ties pay, bond and deposits to Edge: an Edge-only performance fee, an LVR bond that pays depositors, lockout and safe mode, a skill router, Autopilot, open launches, and an [incentives contract](src/examples/EdgeIncentives.sol) any sponsor can copy. On a real day of Unichain mainnet trading, arbitrage took back 39–64% of what fee APR reports ([real trades](#on-real-unichain-trades-mainnet-read-only)) |
| **Functionality** (15%) | 10 contracts live on Unichain Sepolia, source-verified, with `verify:live` replaying their books to the wei; 136 tests (10,000 fuzz runs each in CI) including a differential fuzz against an independent model; 6 stateful invariants; 39 of 39 planted bugs caught; an [SDK and CLI](#developer-kit-sdk-and-cli) whose maths matches the Solidity to the wei; [13 attacks](SECURITY.md) fixed or ruled out by test |
| **Presentation** (10%) | The [live app](https://ukiyo-ochre.vercel.app), a [one-page overview](pitch/Ukiyo-Overview.pdf), a [drawn explainer](pitch/ukiyo-explainer.pdf) ([editable](pitch/ukiyo-explainer.excalidraw) at excalidraw.com), [what was built when](#built-during-the-hookathon) |

**More reading:** [`REVIEWERS.md`](REVIEWERS.md) (the short review path) · [`THREAT_MODEL.md`](THREAT_MODEL.md) ·
[`SECURITY.md`](SECURITY.md) · [`INTEGRATING.md`](INTEGRATING.md) (build on Edge) · [`sdk/`](sdk/) (TypeScript SDK and
`ukiyo` CLI) · [`ROADMAP.md`](ROADMAP.md)

<details>
<summary><b>Contents</b></summary>

- [Highlights](#highlights)
- [Who it's for, and what it changes](#who-its-for-and-what-it-changes)
- [How it compares](#how-it-compares)
- [Where the Uniswap v4 integration lives](#where-the-uniswap-v4-integration-lives)
- [The problem](#the-problem) and [what the backtest found](#what-the-backtest-found-and-why-the-obvious-formula-is-wrong)
  - [Spike-netted marks](#spike-netted-marks-closing-the-griefing-hole-without-losing-accuracy) ·
    [Four years of ETH, out of sample](#out-of-sample-four-years-of-ethusdt) ·
    [How long a track record has to be](#how-long-a-track-record-has-to-be)
- [How the hook works](#how-the-hook-works): [architecture](#architecture), [contracts](#contracts)
- [Curator vaults](#curator-vaults): [paid in Edge, held to Edge](#paid-in-edge-held-to-edge),
  [open launches](#open-launches), [invest by skill](#invest-by-skill)
- [App and demo](#app-and-demo) · [Developer kit](#developer-kit-sdk-and-cli) ·
  [Live deployment](#live-deployment-unichain-sepolia)
- [On real Unichain trades](#on-real-unichain-trades-mainnet-read-only): what arbitrage takes back, and whether tips
  identify it
- [Run it](#run-it): [tests](#tests), [gas](#gas-forge-test---isolate---match-test-test_gas--vv)
- [Partner integrations](#partner-integrations) · [Status and known limitations](#status) ·
  [Built during the hookathon](#built-during-the-hookathon) · [Credits](#credits)

</details>

## Highlights

1. **Skill measured on-chain, with no oracle.** The hook reads only its own pool's prices. On a full year of real
   BTC/USD prices its Edge has a 0.987–0.999 correlation with each curator's true hedged P&L, and it ranks six curators in
   exactly their true order. The obvious formula puts the wrong curator first ([backtest](#what-the-backtest-found-and-why-the-obvious-formula-is-wrong)).
   Out of sample, on four years of ETH (2021–2024), it picks the true best curator every year; fee income does so once
   ([four years of ETH](#out-of-sample-four-years-of-ethusdt)).
2. **Every rule errs against the curator.** Every rounding goes against the curator. A doubtful swap is booked as arbitrage. A
   tipped price spike that is pushed back is charged once, not twice
   ([`_isSpike`](src/UkiyoHook.sol#L785)). Liquidity is measured from where it joins, and a remove-and-re-add cannot reset
   that ([`unlockCallback`](src/UkiyoHook.sol#L488)). Vaults refuse to add capital away from a price no single
   transaction can set ([`_checkPrice`](src/UkiyoVault.sol#L1138)). A differential fuzz test replays every swap against an
   independent model.
3. **Curators are paid for Edge only.** A vault's performance fee is a share of Edge above a high-water mark. Fee
   volume and a rising market earn nothing. An LVR bond pays depositors when an epoch loses more than the curator's
   budget, and a curator whose bond is used up is locked out until it posts it back. While a curator is locked out, anyone can trip safe mode: the vault moves to a passive full-range position ([Curator vaults](#curator-vaults)).
4. **Skill, not luck.** Each vault compounds a size-neutral Edge index and publishes a t-statistic of its epoch returns
   ([`edgeTStat`](src/UkiyoVault.sol#L791)). At 2 or more, the Edge is statistically clear of zero. A curator whose
   index falls past its drawdown limit goes on probation and cannot rebalance ([`onProbation`](src/UkiyoVault.sol#L944)).
5. **Anyone can become a curator.** [`UkiyoFactory.launch`](src/UkiyoFactory.sol#L110) deploys a genuine vault (its
   code is hash-checked), opens its sleeve and posts a permanent bond in one call, with no permission from the hook
   owner.
6. **Capital follows the scoreboard, automatically.** [`UkiyoSkillRouter`](src/UkiyoSkillRouter.sol#L92) splits one
   deposit across curators by their skill tests, and [`UkiyoAutopilot`](src/UkiyoAutopilot.sol) moves an enrolled
   depositor out of a curator the moment it is locked out and back in across the skilled ones. New shares always go
   straight to the depositor: the router never holds capital, and Autopilot holds shares only while they wait for the
   locked vault's settlement. Neither has an admin.
7. **Live and measured.** The live board runs on Unichain Sepolia, with a bot replaying 2024 BTC prices through the
   pool (forwards, then backwards, so the price never jumps). The classifier was measured on 6,714 real Unichain
   swaps, and the README reports where it falls short.
8. **Attacked by its own author.** [`SECURITY.md`](SECURITY.md) lists 13 findings from our own reviews, each fixed (or
   ruled out by design) and pinned by a test that fails without it. A [mutation check](test/mutation/results.md) plants 39 bugs one at a
   time (a rounding that flatters a curator, a skipped lock, a check off by one) and the suite catches all 39. And
   `npm run verify:live` checks the live deployment against this repository and replays its books to the wei.
9. **Built to be built on.** [`EdgeIncentives`](src/examples/EdgeIncentives.sol), about 60 lines over
   [`IUkiyoEdge`](src/interfaces/IUkiyoEdge.sol), pays liquidity incentives for new Edge only: a sponsor rewards skill
   instead of the volume arbitrage generates. One runs live on Unichain Sepolia ([INTEGRATING](INTEGRATING.md)).
10. **Developer kit.** [`sdk/`](sdk/) is a TypeScript SDK and `ukiyo` CLI: the scoreboard ranked any way, `explain <tx>`
   (how the hook booked a swap and why), Edge over any block range, a live feed, and the hook's maths ported to the
   wei. Foundry replays 400 SDK-generated vectors through `EdgeMath` and requires identical results
   ([Developer kit](#developer-kit-sdk-and-cli)). Contracts can read Edge through
   [`IUkiyoEdge`](src/interfaces/IUkiyoEdge.sol) without importing the hook.

## Who it's for, and what it changes

Concentrated liquidity is increasingly run by curators: vault managers who choose and move ranges for depositors.
Depositors choose between them by the numbers dashboards show, mostly fee APR and returns against holding. Those numbers
reward volume and market direction, not management, so capital flows to the wrong curators. On the BTC/USD 2024 replay
(5 bps pool, full-year totals of weekly returns):

| Curator | Fee income | Fees − pool LVR (the obvious formula) | **Ukiyo Edge** | True hedged P&L |
| --- | --- | --- | --- | --- |
| Tight chaser (±1.5%) | **41,463 bps**, ranked 1st | 22,542 bps, 1st | 1,044 bps, 3rd | 1,328 bps, 3rd |
| Vol-adaptive (1.5σ) | 18,826 bps, 2nd | 11,838 bps, 2nd | **2,540 bps, 1st** | 2,806 bps, 1st |
| Momentum (±10%) | 5,857 bps, 5th | 2,694 bps, 5th | **−275 bps, the only loss** | −205 bps, the only loss |

Fee income puts the tight chaser first by more than twice the runner-up, though it is truly third, and shows the
momentum curator earning while it loses money. The obvious on-chain formula overstates the tight chaser 17×. Edge gets the order right and flags the loser. That
matters to three groups:

- **Depositors and allocators** pick curators by Edge return and its t-statistic instead of fee APR, or hand the choice
  to [`UkiyoSkillRouter`](src/UkiyoSkillRouter.sol#L92), which splits a deposit by the evidence.
- **Curators** get a track record nobody can dispute, because the pool computes it itself, and are paid a share of
  Edge rather than of volume. A good curator can launch through the factory and be ranked from its first epoch.
- **Vault platforms and aggregators** read every curator's ledger, Edge index, skill test and terms in one call
  ([`UkiyoLens.scoreboard`](src/UkiyoLens.sol#L100)) and can rank or route on it. The hook needs no oracle and no
  keeper, so it can run under any v4 pair on a chain that orders transactions by priority fee.

## How it compares

| | What it ranks curators by | Arbitrageurs' fees | Shows where the result came from | On-chain, with pay and bond tied to it |
| --- | --- | --- | --- | --- |
| Fee APR (vault dashboards today) | fees earned | counted as income | no | no |
| Fees − LVR (the obvious on-chain formula) | fees minus the loss measured at pool prices | counted twice: pool-measured LVR already nets them out | partly | no |
| Passive-twin scoring | beating a passive LP in the same pool (the curator's timing) | not separated | no | yes |
| **Ukiyo Edge** | **user fees + user price impact − arbitrage loss** | **never counted** | **yes: per curator, every block** | **yes, and capital moves on it: the router splits deposits by skill, and Autopilot moves depositors out of a locked curator** |

Fee APR rewards the curator that trades most against arbitrageurs. `fees − LVR` fixes the sign of the loss but counts
the arbitrageurs' fees twice, which on the BTC/USD 2024 replay overstates every curator by 140–330 bps a week. Scoring
against a passive twin asks a different question (did the curator time its liquidity better than a passive LP?) and
gives a range that never moves a score of zero, whether that range suits the pool or not. Edge asks where each
curator's result came from: what ordinary traders paid, minus what arbitrage took. On real prices it tracks true
hedged P&L at a 0.987–0.999 correlation, ranks all six BTC curators in the true order, and picked the true best curator
in each of four years of ETH it was never tuned on (fee income: one of four).

**Measured, not argued.** [`backtest/yardsticks.py`](backtest/yardsticks.py) pays the six curators on each yardstick
over five real years (BTC/USD 2024 and ETH/USDT 2021–2024, nothing re-tuned), with a passive full-range LP beside
them as the benchmark, and scores each against the curators' true hedged P&L:

| Yardstick a vault could pay on | Picks the true best curator over the year | Ranks all six in the true order | Curator pairs ranked right |
| --- | --- | --- | --- |
| Fee APR (fees earned) | 1 of 5 | 1 of 5 | 68% |
| Beat HODL | 2 of 5 | 0 of 5 | 61% |
| Beat a passive full-range LP | 2 of 5 | 0 of 5 | 73% |
| **Ukiyo Edge (as the hook computes it)** | **5 of 5** | **4 of 5** | **99%** |

On BTC/USD 2024, beating HODL and beating a passive LP both rank the tight chaser last, though it truly earned 19 bps a
week (third), and neither puts last the one curator that truly lost money. A vault paying on them pays the wrong
curator. Week by week every yardstick is noisy; over a year only Edge holds the true order.

## Where the Uniswap v4 integration lives

Ukiyo is a standard-curve v4 hook (no custom curve, no return deltas, static fee), so any v4 router can trade its pool.

| What | Where | Notes |
| --- | --- | --- |
| **The hook** | [`src/UkiyoHook.sol:64`](src/UkiyoHook.sol#L64) | `UkiyoHook is BaseHook, Ownable, IUnlockCallback` (OpenZeppelin uniswap-hooks base) |
| **Permissions** | [`src/UkiyoHook.sol:317`](src/UkiyoHook.sol#L317) | `beforeInitialize`, `beforeAddLiquidity`, `beforeRemoveLiquidity`, `beforeSwap`, `afterSwap`; no delta flags |
| **Pool binding** | [`src/UkiyoHook.sol:652`](src/UkiyoHook.sol#L652) | One pool per hook, initialized by the owner only, dynamic fees refused (fee attribution needs a static LP fee) |
| **Hook-exclusive liquidity** | [`src/UkiyoHook.sol:662`](src/UkiyoHook.sol#L662) | `beforeAdd/RemoveLiquidity` reject every sender but the hook: every position in the pool is a scored sleeve |
| **Hook-owned positions** | [`src/UkiyoHook.sol:477`](src/UkiyoHook.sol#L477), [`:488`](src/UkiyoHook.sol#L488) | `modifySleeveLiquidity` → `PoolManager.unlock` → `unlockCallback` → `modifyLiquidity` (salt = sleeve id), settled with `CurrencySettler` |
| **Classifier + impact credit** | [`src/UkiyoHook.sol:685`](src/UkiyoHook.sol#L685) | `beforeSwap`: tip = `tx.gasprice − block.basefee` against the threshold; the block's first swap credits the previous block's user impact; per-swap scratch in transient storage (EIP-1153) |
| **Marks, loss, fees** | [`src/UkiyoHook.sol:714`](src/UkiyoHook.sol#L714) | `afterSwap`: reads `slot0` (price and protocol fee), books each sleeve's LP fee from the price path, marks the block's first swap and charges arbitrage loss |
| **The maths** | [`src/libraries/EdgeMath.sol`](src/libraries/EdgeMath.sol#L61) | Closed forms: rebalancing loss, impact credit, the LP fee rate net of the protocol fee (mirrors `Pool.swap`), per-sleeve swap fee |
| **Manipulation guard** | [`src/UkiyoHook.sol:618`](src/UkiyoHook.sol#L618) | `referenceSqrtPrice`: a post-arbitrage mark the current transaction cannot set; vaults refuse to add capital away from it |
| **Vault swaps** | [`src/UkiyoVault.sol:696`](src/UkiyoVault.sol#L696) | `rebalanceWithSwap` swaps through the PoolManager (`unlock` → `swap`), capped at a 1% move and always booked as arbitrage |
| **CREATE2 deploy** | [`script/DeployUkiyo.s.sol:124`](script/DeployUkiyo.s.sol#L124) | `HookMiner` mines the salt so the permission flags are in the hook's address |
| **One-call read** | [`src/UkiyoLens.sol:100`](src/UkiyoLens.sol#L100) | `scoreboard(hook)`: every sleeve's ledger, Edge, Edge index, skill test and vault terms in one `view` |

Tests run against the canonical PoolManager bytecode (hookmate's `V4PoolManagerDeployer`), and the live deployment uses
the canonical Unichain Sepolia PoolManager `0x00B036B58a818B1BC34d502D3fE730Db729e62AC`.

---

## The problem

Curator vaults are ranked by fee APR or by "did they beat holding?". Both mostly measure the market, not the manager:

- **Fee APR** rewards whoever takes the most volume, including the arbitrage volume that is costing their LPs money.
- **Beat-HODL** rewards being on the right side of the price. In a trending week every curator loses to holding; in a
  round-trip week every curator wins.

The LVR paper (Milionis, Moallemi, Roughgarden, Zhang) splits an LP's P&L into market exposure plus *fees − LVR*. Only
the second part is skill. Ukiyo computes it on-chain.

## What the backtest found (and why the obvious formula is wrong)

The obvious on-chain version, `fees − LVR at pool prices`, overstates every curator by 140–330 bps a week. Pool-marked
LVR is LVR *net of the fees arbitrageurs pay*:

```
LVR_true ≈ LVR_pool + fees_paid_by_arbitrageurs
```

so arbitrage fees are not income: they come straight back as loss. Ukiyo's formula keeps only the fees and price
impact paid by ordinary users, and measures the arbitrage loss at marks taken right after each block's first swap.

| | Old formula | Ukiyo |
| --- | --- | --- |
| Weekly error vs true hedged P&L (BTC/USD 2024 replay) | 206–364 bps | 13–14 bps |
| Correlation with true hedged P&L | −0.58 to 0.50 | 0.987 to 0.999 |
| Weeks it orders curators like their real P&L | 64–77% | 94–99% |
| Full-year ranking of six curators (5 bps pool) | wrong curator first | identical to the true order |

The backtest is in [`backtest/`](backtest/) (Python + Numba, ~20 s per run). It simulates a hook-exclusive pool with
six curator strategies, top-of-block arbitrage inside the fee band and random user flow, on 208 synthetic weeks and on
a full-year replay of Bitstamp BTC/USD 2024 prices.

### Spike-netted marks: closing the griefing hole without losing accuracy

Charging arbitrage loss between consecutive post-arbitrage marks has one weakness: a tipped push that the next block's
first swap pushes back is booked as two arbitrage moves, although the LPs earned fees on the round trip. Anyone paying
the fees could make a rival's Edge read worse than it is, with leverage that grows with the size of the push (a 5%
push costs victims about 50 times what it costs the attacker). We tested three fixes in the same backtest:

| Marks | BTC 2024, 5 bps: correlation / weekly error / bias | Griefing leverage |
| --- | --- | --- |
| Every move between marks (previous formula) | 0.9992 / 12.4 bps / −4.4 | unbounded |
| Net every reversal (a → b → c charged as a → c) | 0.9764 / 42.5 bps / **+17.0** (overstates) | none |
| **Net a spike: both legs wider than 8 fee-widths, opposite ways** (deployed) | 0.9988 / 14.2 bps / −2.8 | at most ~4× |

Netting every reversal is wrong: honest arbitrage moves the mark back and forth inside the fee band, and that is real
loss. Only a move wider than `SPIKE_FEE_WIDTHS` (8) fee-widths that the next mark reverses by as much is netted; on
synthetic paths and on the 30 bps pool the results are unchanged (on 30 bps pools both versions overstate by 7–9 bps a
week, the cost of the 3% of arbitrage the simulated classifier misses; see below), it still ranks the six curators in
exactly the true order, and on the 5 bps pool it still errs low. A push below the threshold can hurt a rival by at most about `widths / 2` times what it
costs in fees, whatever path it takes (`test_spikePushedBackIsChargedOnce`, `test_smallReversalsAreChargedInFull`).

### Out of sample: four years of ETH/USDT

Nothing above was tuned on ETH. [`backtest/multiyear.py`](backtest/multiyear.py) runs the same simulator, the same six
curators and the same formula on Binance ETH/USDT minute prices for each calendar year from 2021 to 2024: a bull run
(+399%), a crash (−68%), a recovery (+91%) and a quieter year (+46%).

| 5 bps pool, four years | Picks the true best curator | Curator pairs in the true full-year order | Gets each curator's profit or loss right | Weekly correlation with true P&L |
| --- | --- | --- | --- | --- |
| **Ukiyo Edge** | **4 of 4 years** | **97%** | **23 of 24** | **0.997–0.999** |
| Fees − pool LVR (the obvious formula) | 1 of 4 | 70% | 16 of 24 | 0.45–0.85 |
| Fee income | 1 of 4 | 68% | 16 of 24 | −0.38–0.63 |
| Returns vs holding | 1 of 4 | 65% | 16 of 24 | 0.50–0.90 |

Edge's weekly error is 9–17% of how much true P&L itself moves week to week, against 10% on BTC 2024, so it holds up
across very different markets. Where it does not order a year exactly, the curators it swaps are near-ties (14 bps
apart over all of 2023) or a curator it understates (the tight chaser in 2024). What does not hold up as well:

- **Edge can read high on a 5 bps pool too.** Over the 2021 bull run it overstated by 7.6 bps a week (2022: −53.5,
  2023: −2.2, 2024: −5.1). Each of the hook's rules errs low, but the 3% of arbitrage the simulated classifier misses
  is booked as user flow and pushes the other way, most where arbitrage volume is largest.
- **Volatile years have large absolute errors.** In 2021 and 2022 true weekly P&L swings by about 750 bps, and Edge's
  weekly error is 107–128 bps. It still ranks both years exactly.
- **30 bps pools overstate.** With 3% of arbitrage misclassified, Edge on a 30 bps pool overstates by 5–25 bps a week
  (the most in the 2021 bull run), and in 2023–24 it understates how much the tight chaser lost. It still picks the
  true best curator in all four years and orders 92% of pairs (fee income: 50%). This is why Ukiyo targets 5 bps pools,
  which tolerate about 25% classifier error, while 30 bps pools need about 97%.

```bash
cd backtest && uv run --no-project --with numpy python fetch_eth.py && uv run --no-project --with numpy --with numba python multiyear.py   # ~1 minute
```

### How long a track record has to be

Edge measures what a curator earned, closely. It cannot make a short record say more than it does. Over a few weeks
even a curator's true hedged P&L is a noisy read of its skill, and that caps any score, Edge included. On the BTC/USD
2024 replay (5 bps pool), the share of curator pairs each score orders as their full-year skill does:

| Window | Fee income | Fees − pool LVR | **Ukiyo Edge** | True hedged P&L |
| --- | --- | --- | --- | --- |
| 1 week | 79% | 78% | 72% | 71% |
| 4 weeks | 79% | 79% | 72% | 72% |
| 13 weeks | 80% | 80% | 73% | 73% |

Over short windows on BTC 2024, fee income orders more pairs than the true P&L itself: on this replay fee income
mostly rises with skill, though it puts the tight chaser first. It never picks the best curator in a single week, and on the synthetic paths
it orders 48% of pairs whatever the window, against Edge's 57–70%. The vault's skill test (`hasSkill`, t ≥ 2) is
equally patient: from each curator's weekly mean and spread, it needs about 17–20 weeks for the replay's two
vol-adaptive curators and 60 weeks or more for the rest (557 for the tight chaser, whose weekly results swing by
300 bps), and on the synthetic paths over two years for the best. The skill router weights curators by the same statistic, so
in a vault's first months its share of routed deposits rests on a record that says little. Judge curators by Edge over
months, not weeks.

```bash
cd backtest && python track_record.py   # reads results/results.json, recomputes nothing
```

## How the hook works

| Step | Where | What |
| --- | --- | --- |
| Classify | `beforeSwap` | A swap paying a priority fee (`tx.gasprice − block.basefee`) at or above `priorityFeeThreshold` is **arbitrage**. On Unichain, priority ordering makes arbitrageurs bid for the top of the block. Rule: *when in doubt, call it arbitrage* — the backtest shows a classifier that never misses an arbitrage never overstates Edge. |
| Credit impact | first `beforeSwap` of a block | The previous block closed at the current price. Credit each sleeve `l·(close − s*)²/s*`: user displacement that the next arbitrage reverts in the LPs' favour. Net per block, so a same-block round trip earns nothing. |
| Attribute fees | `afterSwap` | Each sleeve's LP fee is computed exactly from the price path, net of any protocol fee the pool pays, and booked as user or arbitrage fee. Arbitrage fees never count toward Edge. |
| Mark and charge | first `afterSwap` of a block | Record `s*`, the price right after the arbitrage slot. Charge each sleeve `l·(s*_k − s*_{k−1})²/s*_{k−1}`. A move wider than 8 fee-widths that the next mark reverses is a spike: both legs are charged as the single move around it. |
| Anchor new liquidity | `modifySleeveLiquidity` | Liquidity added between marks is measured from the price it joins at, not from `s*`, until the next mark, so a deposit landing after user flow is never credited with that flow's impact. |

All formulas live in [`src/libraries/EdgeMath.sol`](src/libraries/EdgeMath.sol). Losses round up and credits round
down, so rounding can only understate Edge.

### Architecture

```mermaid
flowchart TB
    ARB["Arbitrage bots<br/>bid a priority fee"] -->|swap| PM
    USR["Users<br/>no tip"] -->|swap| PM
    PM["Uniswap v4 PoolManager<br/>hook-exclusive 5 bps pool"]
    PM -->|"beforeSwap: classify by tip, credit user impact<br/>afterSwap: mark, charge arbitrage loss, attribute fees"| HOOK
    HOOK["UkiyoHook<br/>one sleeve and one ledger per curator"]
    HOOK -->|"Edge each epoch"| VAULT
    VAULT["UkiyoVault, one per curator<br/>epochs · fee on Edge · LVR bond · lockout · safe mode"]
    VAULT -->|"modifySleeveLiquidity (only the vault)<br/>rebalanceWithSwap (booked as arbitrage)"| HOOK
    CUR["Curator"] -->|"rebalance, post bond, set budget"| VAULT
    DEP["Depositors"] -->|"deposit, redeem"| VAULT
    subgraph CAP["Capital follows the score"]
        FAC["UkiyoFactory<br/>anyone launches a vault"]
        ROUTER["UkiyoSkillRouter<br/>splits a deposit by skill"]
        AUTO["UkiyoAutopilot<br/>leaves a locked curator"]
    end
    FAC --> VAULT
    ROUTER --> VAULT
    AUTO --> VAULT
    DEP -.->|"opt in once"| AUTO
    subgraph READ["Read the score"]
        LENS["UkiyoLens<br/>whole scoreboard, one call"]
        INC["EdgeIncentives<br/>rewards new Edge only"]
        APP["App · SDK · CLI"]
    end
    HOOK -.-> LENS
    HOOK -.->|IUkiyoEdge| INC
    LENS -.-> APP
```

Every swap passes through the hook twice. Vaults are the only way liquidity reaches the pool, and their own swaps can
never count as user flow. Everything above the vaults (launches, routing, Autopilot, incentives) only reads the
hook's numbers or acts through a vault's public functions, and none of it has an admin who can move depositors' money.
The router never holds capital; Autopilot holds a depositor's shares only while they wait for the locked vault's
settlement.

### Contracts

| File | Role |
| --- | --- |
| [`src/UkiyoHook.sol`](src/UkiyoHook.sol) | The meter: hook-exclusive pool, sleeves (≤ 8), per-block marks, priority-fee classifier, per-sleeve ledgers, `edge(sleeveId)` |
| [`src/UkiyoVault.sol`](src/UkiyoVault.sol) | One curator vault per sleeve: two-token deposits, ERC-20 shares, entries and exits settled at epoch boundaries, curator rebalancing, performance fee on Edge above a high-water mark, LVR bond, Edge index, skill test, probation |
| [`src/UkiyoFactory.sol`](src/UkiyoFactory.sol) | Open launches: anyone deploys a genuine vault, opens and hands over its sleeve, and posts a permanent bond, in one call |
| [`src/UkiyoLens.sol`](src/UkiyoLens.sol) | The whole scoreboard in one `view` call: every sleeve's ledger and Edge, and each vault's Edge index, skill test, probation, capital and terms. The app reads through it |
| [`src/UkiyoSkillRouter.sol`](src/UkiyoSkillRouter.sol) | Invest by skill: one deposit split across curators by their on-chain skill tests, shares held by the depositor |
| [`src/UkiyoAutopilot.sol`](src/UkiyoAutopilot.sol) | Capital follows the scoreboard: an opted-in depositor is moved out of a locked curator and back in across its plan by skill, by any keeper, with shares always in its own name |
| [`src/examples/EdgeIncentives.sol`](src/examples/EdgeIncentives.sol) | An integration example: liquidity incentives paid on new Edge only (a high-water mark), so a sponsor rewards skill instead of arbitrage volume |
| [`src/interfaces/IUkiyoEdge.sol`](src/interfaces/IUkiyoEdge.sol) | The dependency-free read interface other contracts use: ledgers, Edge, sleeve managers |
| [`src/libraries/EdgeMath.sol`](src/libraries/EdgeMath.sol) | Closed forms: rebalancing loss, impact credit, per-sleeve swap fee, clipping |
| [`script/DeployUkiyo.s.sol`](script/DeployUkiyo.s.sol) | Demo deployment: test tokens, mined hook address, 5 bps pool, four bonded curator vaults, swap router |
| [`web/scripts/bot.mts`](web/scripts/bot.mts) | Replay bot: BTC/USD 2024 through the pool, priority-fee arbitrage, user flow, live curators, epoch settlement |
| [`THREAT_MODEL.md`](THREAT_MODEL.md) | Every actor's powers, the mitigations, and what is still open |

### Key lines

- Classification: `_beforeSwap` and `isArbitrage()` in [`UkiyoHook.sol`](src/UkiyoHook.sol)
- Arbitrage loss: `_chargeArbitrageLoss`; impact credit: `_creditImpact`; fees: `_attributeFees`
- The identity the meter relies on is proven against Uniswap's `SqrtPriceMath` in
  [`test/EdgeMath.t.sol`](test/EdgeMath.t.sol) (`testFuzz_rebalancingLoss_matchesInventoryIdentity`)

## Curator vaults

Each sleeve is run by a [`UkiyoVault`](src/UkiyoVault.sol). The hook owner hands the sleeve to its vault once
(`setSleeveManager`); from then on only the vault can move the sleeve's liquidity or range, and the owner has no way
back in. Removals pay the caller, so an owner who could re-point the manager could drain the vault.

| Step | Who | What |
| --- | --- | --- |
| `requestDeposit(amount0, amount1)` | depositor | Escrows both tokens for the end of the epoch; `cancelDeposit` takes them back until then |
| `requestRedeem(shares)` | holder | Hands shares to the vault for the end of the epoch |
| `settleEpoch()` | anyone, after `epochLength` | Collects the sleeve's fees, pays redemptions, mints deposits, deploys idle tokens, and records the Edge the sleeve earned that epoch |
| `claimRedemption(epoch)`, `claimRefund()` | user | Withdraws redemption payouts and the parts of deposits that did not fit |
| `rebalance(tickLower, tickUpper)` | curator only | Moves the range and redeploys; the hook anchors the new liquidity at the current price |
| `rebalanceWithSwap(tickLower, tickUpper, zeroForOne, amountIn)` | curator only | The same, after swapping idle tokens into the mix the new range needs. The swap moves the price at most 1% (a bigger order fills partially), and the hook books it as arbitrage because the vault is a sleeve manager, so a curator can never credit its own Edge by trading |

- **Edge index.** Edge in dollars grows with a vault's size, so it cannot rank curators on its own. Each settlement
  also multiplies `edgeIndex` (1 at launch) by `1 + Edge / capital`: the epoch's Edge over the capital that earned
  it, valued at the post-arbitrage mark. It is a share price that counts only skill, so a small vault and a large one
  with the same strategy score the same (`test_edgeIndexIsSizeNeutral`), and the app ranks curators by it.
  `edgeIndexTime` counts the seconds it covers, for annualizing.
- **Skill or luck.** A positive Edge index can still be a few lucky epochs. Each settlement also records the epoch's
  return in a running sum and sum of squares, and `edgeTStat()` reads the t-statistic of the curator's returns: mean
  over its standard error. `hasSkill()` is true at t ≥ 2, when the Edge is statistically clear of zero. The spread
  rounds up and the statistic rounds down, so skill is never overstated (`test_consistentEdgeIsSkill`,
  `test_mixedRecordIsNotSkill`).
- **Probation.** If a vault's Edge index falls `probationBps` below its peak, the curator cannot move the range for
  three epochs: the vault holds still while depositors decide whether to stay (`test_probationStopsALosingCurator`).
- **Permanent bond.** `minBond` is bond the curator can never withdraw; penalties can still take it.
- **Deposit cap.** `depositCap` (a term, fixed at construction; 0 for none) is the most capital, in token1, that
  deposit requests may bring the vault to: its capital plus every deposit escrowed this epoch, valued at the hook's
  reference price, so no price set in the same transaction can make room. A request past it reverts with
  `DepositCapReached`; cancels and redemptions make room again. It limits new money only: Edge and the market can
  carry a vault above its cap, and it then takes no deposits (`test_depositCapLimitsNewMoney`,
  `test_cancelAndRedemptionMakeRoom`, `test_depositCapIgnoresAPriceMovedThisBlock`). A guarded pilot uses it to keep
  each vault small while the code earns a track record.
- **Epochs.** Entries and exits settle in batches at the boundary, so the share price is fixed within an epoch. The
  Edge recorded for an epoch belongs to exactly the shares that held it, and no one can enter just before fees are
  collected and leave right after.
- **No oracle.** A deposit buys the same fraction of every token the vault holds, like a Uniswap v2 mint, and the rest
  is refunded. A redemption takes its fraction of the position's liquidity and of the idle tokens. Moving the pool
  price to game a deposit means trading against the sleeve, which leaves it worth more at the true price.
- **Rounding favours the vault.** 1,000 dead shares are minted on the first mint, and a deposit that would mint zero
  shares is refunded, so the share price cannot be inflated.
- **The curator cannot take funds.** Liquidity removed through the hook is always paid to the vault.

### Paid in Edge, held to Edge

| Mechanism | How it works |
| --- | --- |
| **Performance fee** | At each settlement the epoch's Edge is divided by the shares that held it and added to `edgePerShare`. If that is above the vault's high-water mark, the curator gets `performanceFeeBps` (10% in the demo, capped at 20%) of the gain, paid as new shares. Losing epochs lower `edgePerShare`, and no fee is due until it is back above the mark |
| **LVR bond** | The curator posts token1 as a bond (`postBond`) and promises a budget (`setLvrBudget`, bps of the vault's value per epoch). An epoch whose negative Edge exceeds the budget pays the overshoot from the bond into the vault, capped at the bond. Budget changes take effect next epoch, and withdrawals (`requestBondWithdrawal`) are paid only at the next settlement, after its penalty. A loss that uses up the whole bond locks the curator out (`BondExhausted`, then `bondRequired`): it cannot rebalance, the vault takes no new deposits and counts as on probation, so the skill router sends it nothing, until the bond is posted back to what it held (at least `minBond`). Depositors can always redeem |
| **Autopilot** ([`UkiyoAutopilot`](src/UkiyoAutopilot.sol)) | A depositor opts in once (`setPlan`, the curators it is happy to be moved between, and a share allowance). The moment one of its curators is locked out, anyone may call `evacuate`: its shares are redeemed at that vault's next settlement, and `complete` re-deposits the proceeds across its plan by the router's skill weights, as shares in its own name. A caller can trigger a move but never choose where the money goes. Depositors moved out of one vault in one epoch share one redemption, split exactly by shares. No pooled fund, no admin; the replay bot keeps it like any keeper |
| **Safe mode** (circuit breaker) | While a curator is locked out (an Edge-index drawdown or a used-up bond), anyone may call `enterSafeMode`: the vault moves to a passive full-range position, at a price no transaction can set, so depositors stop carrying the bet the curator was locked out for. What does not fit full range stays idle, which arbitrage cannot touch. The curator moves it again only once its lock ends. The replay bot trips it like any keeper |
| **Valued at the mark** | Fees and budgets use `valueAtMark()`: the position valued at the hook's post-arbitrage mark, not the spot price of the settling transaction, so a settler cannot move them within one transaction |

A curator is paid only for Edge (never for fee volume or a rising market) and pays depositors back when arbitrage
loss beats what users paid by more than it promised.


### Open launches

Anyone can become a curator through [`UkiyoFactory`](src/UkiyoFactory.sol), without the hook owner. One `launch` call
deploys a vault, opens its sleeve and hands the sleeve to the vault (the hook's `launchSleeve`, open to the owner and
the one launcher it names), and posts the curator's bond. The factory only launches vaults that protect depositors:

| Term | Rule |
| --- | --- |
| Code | Must hash to `type(UkiyoVault).creationCode`. The vault's creation code is too large for a factory to embed under the 24 KB limit, so the caller passes it and the factory checks it |
| Epochs | At least `minEpochLength` |
| Probation | Between 0.01% and `maxProbationBps` of the Edge index |
| Bond | At least `minLaunchBond` tUSD, kept for the vault's life. It also prices the hook's eight sleeve slots, so they cannot be filled for free |
| Deposit cap | If the factory's `maxDepositCap` is set (a guarded pilot), a `depositCap` of at most that; otherwise any, or none (`test_factoryCanRequireADepositCap`) |

The app's **Launch** tab does this from a wallet, and launched vaults appear on the scoreboard beside the demo's.

### Invest by skill

[`UkiyoSkillRouter`](src/UkiyoSkillRouter.sol) lets the scoreboard move money. One `deposit` is split across every
eligible curator (the deployment's own vaults and every factory launch) in proportion to its skill test, `edgeTStat()`:
negative counts as zero, it is capped at 10 so one short perfect record cannot take everything, and a curator on
probation gets nothing. While no curator has shown skill, the split is even. The router never holds capital: each slice
is escrowed with the vault's `requestDepositFor`, so the depositor owns every share and refund directly, and a vault
that cannot take its slice is skipped and the slice returned. The app's **Invest** tab shows the live split.

## App and demo

**Live site: [ukiyo-ochre.vercel.app](https://ukiyo-ochre.vercel.app)** (Unichain Sepolia, test tokens; `npm run deploy:vercel` in `web/` republishes it).

![The Ukiyo app: curator vaults ranked live by Edge, with deposit and redeem](assets/app.png)

[`web/`](web/) is the frontend (Next.js, exported as a static site; wallets through RainbowKit on wagmi and viem: browser wallets, and mobile wallets by QR code when a WalletConnect project id is set):

| Page | What it does |
| --- | --- |
| `/` | Landing page with a live product card: the vault ranking read straight from the hook (falls back to the backtest when no chain answers) |
| `/app` **Vaults** | Curators ranked live by Edge, with user fees, impact credit, arbitrage loss, TVL and each sleeve's range against the price. Deposit, redeem, cancel, claim and settle epochs |
| `/app` **Trade** | Swap tBTC/tUSD through the hook-exclusive pool, choosing whether to bid a priority fee, so you can watch the hook classify your swap. Live tape of every swap tagged `ARB` or `USER` |
| `/app` **Analytics** | Edge over time per vault (from `EpochSettled` events), what each Edge is made of, arbitrage-vs-user flow split, contract addresses |
| `/app` **Faucet** | Mint the demo's test tokens |
| `/research` | The BTC/USD 2024 backtest: leaderboard, rank shift, the year week by week, the method |

Audited with Lighthouse and Chrome DevTools (mobile profile). Accessibility, best practices and SEO score 100 on every
page, in both light and dark themes. No page logs a console error, fails a request or scrolls sideways at 375 px. The
landing page loads 0.5 MB. The app ships its vault history with each deploy (`scripts/history.mts`). After that, the
public RPC supplies only the blocks since the deploy, and the trade tape reads only new blocks. A gap too large for
the RPC comes from Blockscout's log API instead.

**The on-chain demo.** [`script/DeployUkiyo.s.sol`](script/DeployUkiyo.s.sol) deploys two faucet test tokens (tBTC,
tUSD), mines the hook address, opens a 5 bps pool at the 1 Jan 2024 BTC price, opens four sleeves (passive wide,
passive mid, tight chaser, vol-adaptive) each run by its own `UkiyoVault` with a seed deposit, and a swap router. It
writes every address to `web/src/deployments/<chainId>.json`. The replay bot ([`web/scripts/bot.mts`](web/scripts/bot.mts))
then walks Bitstamp BTC/USD 2024 one hour per step: each step an arbitrageur moves the pool to within one fee-width of
the hour's close and bids a priority fee, users swap with no tip in the same block, the tight and vol-adaptive curators
rebalance, and finished epochs are settled. On the BTC prices it replays, the ranking you see in the app is computed by
the hook, live.

```bash
# local: anvil + deploy + bot + site
anvil --block-time 2 --gas-limit 100000000   # the deploy needs more than anvil's default 30M block gas limit
EPOCH=120 forge script script/DeployUkiyo.s.sol --rpc-url http://127.0.0.1:8545 --broadcast \
  --private-key 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80   # anvil's public dev key
cd web && npm ci && npm run abi && npm run bot      # leave running
npm run dev                                         # http://localhost:3000/app

# Unichain Sepolia (1301) or Base Sepolia (84532), both with the canonical v4 PoolManager:
# cp .env.example .env, add a funded key and the RPC, then
./deploy-testnet.sh                                 # deploys and writes web/src/deployments/<chainId>.json
cd web && npm run bot:testnet                       # the replay bot, reading .env
```

The site is a static export, so it can be hosted anywhere; [`.github/workflows/pages.yml`](.github/workflows/pages.yml)
can also publish it to GitHub Pages on every push (opt in by setting the repository variable `PAGES_ENABLED` to
`true`). It reads the chain straight from the public
testnet RPC, with no backend.

[`backtest/export_web.py`](backtest/export_web.py) copies the backtest's numbers into `web/src/data/` without
recomputing anything, so the site and the backtest always agree.

![Same curators, five rankings: only Ukiyo Edge puts them in the order of their true hedged P&L](assets/rankings.png)

## Developer kit: SDK and CLI

[`sdk/`](sdk/) is for anyone building on the scoreboard: an aggregator ranking curators, a vault platform paying on
Edge, a curator checking a strategy, or a reviewer checking the hook's books.

```text
$ ukiyo explain 0xa13a2dab…
  moved the price from 70,271.86 to 70,591.87 tUSD per tBTC; its tip of 0 gwei is below the 0.002 gwei
  threshold, so it is booked as user flow.
  It paid the sleeves 30.8437 tUSD in fees, which count toward their Edge.
  Over block 68914195 (with 2 other swaps), Edge changed by Ukiyo Tight Chaser +41.359 tUSD, …
```

| Command | What it does |
| --- | --- |
| `ukiyo scoreboard --rank edge\|index\|tstat\|fees` | Every curator's ledger and Edge, ranked, and where fee income would rank one differently |
| `ukiyo explain <tx>` | Each swap's classification and why (tip vs threshold, or a vault trading for itself), fee per sleeve, the block's bookings |
| `ukiyo edge <id> --from N` | Edge and its parts over any block range: pay or judge a curator for a period |
| `ukiyo watch --edge` | Live feed: classifications, marks, netted spikes, each sleeve's Edge change |
| `ukiyo cost --range LO:HI --from P0 --to P1` | What a price move costs a range, with the hook's formula (twice the move, four times the loss) |

The same functions are a library (`createUkiyo`, `rank`, `misranked`, `math`). The maths is an exact bigint port of
`EdgeMath` and v4's `TickMath`. Two checks keep it exact. [`EdgeMathVectors.t.sol`](test/EdgeMathVectors.t.sol) replays
400 SDK-generated sleeves and moves, plus 127 ticks, through the Solidity libraries and requires the same wei. On live
blocks, the per-swap fees `explain` computes add up exactly to what the hook booked. Contracts read Edge through
[`IUkiyoEdge`](src/interfaces/IUkiyoEdge.sol), a dependency-free interface the hook is tested against. See
[`sdk/README.md`](sdk/README.md).

## Live deployment: Unichain Sepolia

Deployed at block 69,192,401 with [`script/DeployUkiyo.s.sol`](script/DeployUkiyo.s.sol) (transactions in
[`broadcast/`](broadcast/DeployUkiyo.s.sol/1301/run-latest.json)). The replay bot keeps it trading; the app reads it
straight from the public RPC. The test tokens sit at fixed CREATE2 addresses, so they carry over between deployments.
Every contract's source is verified on Uniscan (and on [Sourcify](https://sourcify.dev)), and
[`npm run verify:live`](sdk/README.md#verify-the-live-deployment) checks the deployed bytecode against this repository.

| Contract | Address | Verified source |
| --- | --- | --- |
| Hook (`UkiyoHook`) | [`0x8Cd95bFa3ca661176F8e0239af2c7995B1282aC0`](https://sepolia.uniscan.xyz/address/0x8Cd95bFa3ca661176F8e0239af2c7995B1282aC0) | [Uniscan](https://sepolia.uniscan.xyz/address/0x8Cd95bFa3ca661176F8e0239af2c7995B1282aC0#code) |
| Lens (`UkiyoLens`) | [`0xE1A19baba29A768bCc47962920212840FaC83220`](https://sepolia.uniscan.xyz/address/0xE1A19baba29A768bCc47962920212840FaC83220) | [Uniscan](https://sepolia.uniscan.xyz/address/0xE1A19baba29A768bCc47962920212840FaC83220#code) |
| Factory (`UkiyoFactory`) | [`0xcF78279BB6Ba29d7B540c119C4C1E25ecB75f41C`](https://sepolia.uniscan.xyz/address/0xcF78279BB6Ba29d7B540c119C4C1E25ecB75f41C) | [Uniscan](https://sepolia.uniscan.xyz/address/0xcF78279BB6Ba29d7B540c119C4C1E25ecB75f41C#code) |
| Skill router (`UkiyoSkillRouter`) | [`0x28A782bDC1e62136d9C7324dD3488E8052968BC5`](https://sepolia.uniscan.xyz/address/0x28A782bDC1e62136d9C7324dD3488E8052968BC5) | [Uniscan](https://sepolia.uniscan.xyz/address/0x28A782bDC1e62136d9C7324dD3488E8052968BC5#code) |
| PoolManager (canonical v4) | [`0x00B036B58a818B1BC34d502D3fE730Db729e62AC`](https://sepolia.uniscan.xyz/address/0x00B036B58a818B1BC34d502D3fE730Db729e62AC) | [Uniswap](https://sepolia.uniscan.xyz/address/0x00B036B58a818B1BC34d502D3fE730Db729e62AC#code) |
| Swap router (`PoolSwapTest`) | [`0xF3C49AEC85e4042F8810338D4aF6636a9A2F2690`](https://sepolia.uniscan.xyz/address/0xF3C49AEC85e4042F8810338D4aF6636a9A2F2690) | [Uniscan](https://sepolia.uniscan.xyz/address/0xF3C49AEC85e4042F8810338D4aF6636a9A2F2690#code) |
| tBTC (test token, token0) | [`0xe4134d0bA75d9cc0a22dac01a11f589559434148`](https://sepolia.uniscan.xyz/address/0xe4134d0bA75d9cc0a22dac01a11f589559434148) | [Uniscan](https://sepolia.uniscan.xyz/address/0xe4134d0bA75d9cc0a22dac01a11f589559434148#code) |
| tUSD (test token, token1) | [`0xE9EfAA66f23813A9CC5bE27a92449f48f4b5E7Db`](https://sepolia.uniscan.xyz/address/0xE9EfAA66f23813A9CC5bE27a92449f48f4b5E7Db) | [Uniscan](https://sepolia.uniscan.xyz/address/0xE9EfAA66f23813A9CC5bE27a92449f48f4b5E7Db#code) |
| Vault: Passive Wide (`ukWIDE`) | [`0xE70154101D1f72BBe7fe7D8AD705169311631bE1`](https://sepolia.uniscan.xyz/address/0xE70154101D1f72BBe7fe7D8AD705169311631bE1) | [Uniscan](https://sepolia.uniscan.xyz/address/0xE70154101D1f72BBe7fe7D8AD705169311631bE1#code) |
| Vault: Passive Mid (`ukMID`) | [`0xd1E4346F496553a79fbDa230d6Bf769051dE0A90`](https://sepolia.uniscan.xyz/address/0xd1E4346F496553a79fbDa230d6Bf769051dE0A90) | [Uniscan](https://sepolia.uniscan.xyz/address/0xd1E4346F496553a79fbDa230d6Bf769051dE0A90#code) |
| Vault: Tight Chaser (`ukTIGHT`) | [`0x004b0Cc08df3B2B9E2B4dD45706289E29dD432c6`](https://sepolia.uniscan.xyz/address/0x004b0Cc08df3B2B9E2B4dD45706289E29dD432c6) | [Uniscan](https://sepolia.uniscan.xyz/address/0x004b0Cc08df3B2B9E2B4dD45706289E29dD432c6#code) |
| Vault: Vol Adaptive (`ukVOL`) | [`0x779aaCe55464a956072d4286cEEB72714D833078`](https://sepolia.uniscan.xyz/address/0x779aaCe55464a956072d4286cEEB72714D833078) | [Uniscan](https://sepolia.uniscan.xyz/address/0x779aaCe55464a956072d4286cEEB72714D833078#code) |
| Autopilot (`UkiyoAutopilot`) | [`0xf56953f0283aec96B1017957A8A583381ac5112B`](https://sepolia.uniscan.xyz/address/0xf56953f0283aec96B1017957A8A583381ac5112B) | [Uniscan](https://sepolia.uniscan.xyz/address/0xf56953f0283aec96B1017957A8A583381ac5112B#code) |
| Incentives example (`EdgeIncentives`) | [`0xbD72539FcA6eb1e464568A5FAb969222e5109996`](https://sepolia.uniscan.xyz/address/0xbD72539FcA6eb1e464568A5FAb969222e5109996) | [Uniscan](https://sepolia.uniscan.xyz/address/0xbD72539FcA6eb1e464568A5FAb969222e5109996#code) |

The Autopilot and the incentives example were deployed after the hook, with
[`script/DeployAutopilot.s.sol`](script/DeployAutopilot.s.sol) and [`script/DeployIncentives.s.sol`](script/DeployIncentives.s.sol).

**What has happened on it.** Hours after the deploy, Tight Chaser's arbitrage losses ran past its LVR budget in
four epochs, and each overshoot was paid from its bond to its depositors until the bond was gone. Then, with no
admin call at any step:

| Block | Event |
| --- | --- |
| 69,212,035 | The vault locks the curator out by itself (`BondExhausted`): no rebalancing, no new deposits, nothing routed to it |
| 69,212,044 | A keeper calls Autopilot's `evacuate`: the enrolled depositor's shares wait for the vault's settlement |
| 69,212,056 | A keeper trips safe mode (`SafeMode`): the vault moves to a passive full-range position |
| 69,212,544 | The curator posts the bond back to what it held (`BondRestored`) and is unlocked |
| 69,212,656 | Autopilot's `complete` re-deposits the proceeds across the other curators by skill, as shares in the depositor's name |

The keeper here is the replay bot, calling functions anyone can call. Every event is on the
[vault's Uniscan page](https://sepolia.uniscan.xyz/address/0x004b0Cc08df3B2B9E2B4dD45706289E29dD432c6) and in its
track record in the app.

Demo settings: 5 bps pool, classifier threshold 0.002 gwei, 10-minute epochs, 10% performance fee, curator bonds of
$10K–$50K with a 25 bps per-epoch LVR budget. Test tokens only.

## On real Unichain trades (mainnet, read-only)

**In short.** What arbitrage takes back is measured from prices alone, and on real flow it is large: 39–64% of fee
income on a real day. Who counts as arbitrage is the hard part: on today's Unichain no on-chain signal (tip, sender,
position in the block) separates informed swaps from users per swap. So on mainnet Ukiyo runs its classifier at 1 wei,
where Edge errs low, never high: it is a lower bound. Three studies below, all on real mainnet swaps, with their scripts.

The backtest uses real prices and simulated traders. [`backtest/unichain_edge.py`](backtest/unichain_edge.py) uses real
traders: it reads every swap of the busiest 0.05% ETH/USDC v4 pool on Unichain mainnet over 24 hours
(11,399 swaps, blocks 65,207,907–65,294,307), with each transaction's real tip, and books $10,000
static positions with exactly the hook's rules: a mark after each block's first swap, the arbitrage loss between
marks, the impact credit, and fees split by tip. The pool has no Ukiyo hook; nothing had to move to be measured.

| Range | Fee income (what fee APR sees) | Taken back by arbitrage, same day | Fees − LVR | Edge (bot cutoff 1 wei to 0.01 gwei) |
| --- | --- | --- | --- | --- |
| ±1% | $44.90 | $17.38 (39%) | $27.52 | −$8.64 to $6.87 |
| ±2% | $84.50 | $48.89 (58%) | $35.61 | −$24.63 to $14.29 |
| ±5% | $45.20 | $28.93 (64%) | $16.27 | −$15.39 to $5.65 |
| full | $1.16 | $0.71 (61%) | $0.45 | −$0.38 to $0.16 |

- **Fee income overstates every range on real flow.** 39–64% of what fee APR reports was taken back by arbitrage the
  same day. This does not depend on how swaps are classified: the marks and the loss between them use prices alone.
- **Who is a bot is the open question on real Unichain flow.** Tips cluster at wallet defaults (250,000 and 1,000,000
  wei are the most common), so at a 1 wei cutoff nearly every swap counts as arbitrage, and Edge reads lowest; counting
  only bids above 0.01 gwei, it reads highest. Either way it sits far below fee income, and Ukiyo's rule (when in doubt,
  arbitrage) takes the low end. This is the measurement below, seen through a real ledger.
- Anyone can run it on any pool: `ukiyo pool --pool <id> --hours 24` ([SDK](#developer-kit-sdk-and-cli)).

### Does the priority fee identify arbitrage on Unichain? (measured, not assumed)

The classifier assumes arbitrageurs bid higher priority fees than users. We checked that on real flow:
[`backtest/priority_fees.py`](backtest/priority_fees.py) samples 14 windows of 600 blocks spread over the 7 days before
Unichain block 64,432,466 (20 Nov 2026) and reads all **6,714 v4 swaps** in them (97 pools). For each swap it records
the tip actually paid (base fee sat at its 500,000 wei floor) and labels the swap without looking at the tip:

- **Informed or not, by markout.** The pool's own price 60 s later is compared with the swap's execution price, fee
  included. If the trader is in profit, the swap was informed and its fee comes back to the LPs as LVR. This is
  exactly the flow Ukiyo must call arbitrage. Measured in the 19 pools with ≥ 50 swaps (5,036 swaps).
- **Router or bot,** by whether the transaction calls a source-verified contract (Universal Router, aggregators) or
  an unverified one (searchers).

**Result: on Unichain today, no threshold separates informed from uninformed flow.**

| Rule `arbitrage iff tip ≥ T` | T = 1 wei | T = 100,000 | T = 1,000,000 | T = 1,500,000 |
| --- | --- | --- | --- | --- |
| Informed swaps called user (overstates Edge) | 7.5% | 17.9% | 31.3% | 64.5% |
| Uninformed swaps called arbitrage (understates Edge) | 93.9% | 73.3% | 57.7% | 28.6% |
| Same, 5 bps pools only: informed called user | 6.4% | 18.7% | 37.8% | 52.5% |

- Tips cluster around wallet defaults, not around who is informed. Median tip is 1,450,000 wei for informed swaps
  and 1,000,001 for uninformed ones. 45% of zero-tip swaps are informed.
- Router flow is *more* informed than bot flow (52% vs 34% at 60 s). The Universal Router's 1,515 swaps came from 9
  addresses, one of them sending 71%, so automated traders use public routers too.
- The first swap of a block is barely more informed than later ones (41% vs 37%), so priority ordering has not
  produced a clean "arbitrage at the top of the block" pattern on Unichain.

**Recommended setting, and what it means.** `priorityFeeThreshold = 1` wei: any swap that pays a tip at all is
arbitrage. This is the lowest setting that still counts some user fees (0 calls every swap arbitrage). On real Unichain flow that misses ~7% of informed swaps. The
backtest only validated classifiers that miss at most 3% (and at 3% it already overstated Edge in 36% of weeks on a 5
bps pool), so **the tip classifier on its own is not yet trustworthy on mainnet flow**. In the Ukiyo demo the replay bot's
arbitrageur bids priority by construction, so the demo shows the mechanism working, not this question answered. Raw rows (with tx hashes),
contract labels and the summary are in [`backtest/results/`](backtest/results/).

**Could the hook classify after the fact instead?** We tested that too
([`backtest/markout_classifier.py`](backtest/markout_classifier.py)). Each swap waits for the next block's
post-arbitrage mark and is classified then. The results are fee-weighted, on 3 × 26 synthetic weeks of a 5 bps pool:

| Classifier | Arbitrage fees booked as user | User fees booked as arbitrage | Curator pairs ordered right, same week | Weeks overstated |
| --- | --- | --- | --- | --- |
| Priority fee, arbitrage bids for priority (no error) | 0% | 0% | 99.4% | 1% |
| Priority fee, error rates measured on Unichain (T = 1) | 7% | 94% | 51.5% | 0% |
| Ex post: trader in profit at the next mark | 63% | 4% | 75.1% | 100% |
| Ex post: same, mark pushed one fee-width (band) | 26% | 43% | 97.0% | 45% |
| Ex post: next mark reverts past the swap's start | 0.9% | 71% | 66.2% | 0% |

No ex-post rule beats a working priority-fee classifier. Profit at the pool's next mark misses most arbitrage,
because an arbitrage stops one fee-width short of the external price. The band version overstates Edge in 45% of
weeks, which breaks Ukiyo's rule that Edge is never overstated, and it collapses on 30 bps pools (correlation 0.12).
The "reverted" rule never overstates but drops most user fees. So the hook keeps the priority-fee classifier: it is the
right rule wherever arbitrage competes on priority. With the error rates measured on today's Unichain flow,
Edge on a 5 bps pool is understated (never overstated in the backtest) but orders curators poorly; on 30 bps pools it
overstates in 25% of weeks.

### Telling arbitrage from users on real Unichain flow (calibrated on the same day)

[`backtest/unichain_classifier.py`](backtest/unichain_classifier.py) scores each rule against an independent label on
the same 11,399 swaps: a swap is informed when its trader is in profit at the pool's own price 12 blocks later,
fee included (22% were). Weighted by fees, which is what moves Edge:

| Rule | Informed fees it calls user fees (Edge reads high) | User fees it calls arbitrage (Edge reads low) |
| --- | --- | --- |
| Tip ≥ 1 wei (the setting Ukiyo recommends) | 0.4% | 99.6% |
| Tip above the most common wallet default (1,000,000 wei) | 11.1% | 81.1% |
| Tip ≥ 0.01 gwei | 28.1% | 44.7% |
| Sender is not a public router (Uniswap's Universal Router) | 2.5% | 97.6% |
| First swap of the block | 43.7% | 78.5% |

- **No on-chain signal separates them per swap on today's Unichain.** Tips cluster at wallet defaults, and the busiest
  senders are unpublished contracts that carry both kinds (19–45% of their swaps informed), while the Universal
  Router's swaps are almost all uninformed (2%).
- **So Ukiyo runs at 1 wei on mainnet.** It lets through 0.4% of informed fees: Edge essentially never reads high. The
  price is that most user fees are dropped, so mainnet Edge is a lower bound; the first table in this section shows the
  range up to a 0.01 gwei cutoff. This is the rule *when in doubt, arbitrage* doing what it was built to do.
- **How this squares with the 7.5% above.** The two studies count differently. Across 97 pools, 7.5% of informed
  *swaps* tip nothing and pass at 1 wei; on the busiest ETH/USDC pool, weighted by the *fees* that move Edge, 0.4% of
  informed fees do. Both point the same way: at 1 wei the user fees dropped far outweigh the informed ones let
  through, so Edge reads low (with the 97-pool error rates, the backtest above overstated no week).

## Run it

```bash
git clone --recurse-submodules https://github.com/Abhist17/ukiyo && cd ukiyo
forge build
./demo.sh                           # everything below, then the live hook, in one command (--no-pause, --offline)
forge test                          # 136 tests + 6 stateful invariants: unit, fuzz, integration, differential
cd sdk && npm install && npm test   # SDK and CLI: 14 tests, no network
cd sdk && npm run verify:live       # the live deployment: bytecode = this repo, classification, books replayed to the wei
forge test --isolate --match-test test_gas -vv
```

`forge test --gas-report` runs each call as an isolated transaction, and Foundry's `vm.txGasPrice` cheat does not carry
into it, so swaps there are all classified as user flow. Use `test_gas_swapPath` for gas numbers.

Backtest:

```bash
cd backtest && pip install -r requirements.txt
python fetch_data.py && python experiments.py && python scorecard.py
python priority_fees.py --head 64432466   # Unichain tip measurement (stdlib only, ~3 min, public RPC)
python markout_classifier.py               # priority-fee vs ex-post classifiers (~2 min)
python export_web.py                       # refresh the site's data after experiments.py
```

### Tests

| Suite | What it proves |
| --- | --- |
| `EdgeMath.t.sol` | The closed-form loss equals the exact holding-vs-position gap from Uniswap's amount math (1,024 fuzz runs); fee attribution matches `SqrtPriceMath`; credits never exceed losses |
| `UkiyoHook.t.sol` | Against the canonical PoolManager bytecode: pool binding, hook-only liquidity, access control, classification, fee attribution matching the PoolManager's own fee growth, marks, loss, impact, round-trip immunity, anchors on range change and on added liquidity, liquidity taken out and put back rejoining as it was, and re-ranged liquidity booked at the lower of two readings (so neither a round trip nor a range shift can re-anchor it), fee attribution with a protocol fee switched on, `sleeveAmounts` equal to a full withdrawal to the wei, and a differential fuzz test where every ledger field equals an independent replay of random blocks of swaps, liquidity changes and protocol fees |
| `EdgeMathVectors.t.sol` | Cross-language: 400 random sleeves and moves and 127 ticks, computed by the TypeScript SDK, come out of the Solidity `EdgeMath` and `TickMath` to the same wei (loss, impact credit, swap fee, fee rate) |
| `UkiyoVault.t.sol` | On a 5 bps pool: one-time hand-over that locks the owner out, epoch gating, first-mint shares and dead shares, proportional deposits with refunds, pro-rata redemptions, fees reaching shareholders, per-epoch Edge snapshots, curator-only rebalancing, the depositor cap, the performance fee (a share of positive Edge, nothing on losses, losses earned back before any fee), the LVR bond (overshoot paid to depositors, capped at the bond, budgets deferred one epoch, withdrawals only after the penalty, a used-up bond locking the curator out until posted back), safe mode (only for a locked curator, full range, at a price no transaction can set), the Edge index (exact per-epoch compounding, size-neutral across a 1× and a 10× vault), the skill test against the textbook t-statistic, probation and its release, the permanent bond, open launches end to end with fake code and weak terms rejected, the skill router (even split without evidence, weights in proportion to the skill test, probation excluded, refused slices and full vaults' slices returned), the deposit cap (up to it exactly, room back on cancel and redemption, valued at the reference price, required by a pilot factory), Autopilot (only with the depositor's consent and a reported lock, moved by skill, one redemption split exactly among its depositors, tokens returned when no curator is open), and fuzz tests that a deposit-redeem round trip never pays out more than went in and that the vault always holds what it owes plus the bond |
| `EdgeIncentives.t.sol` | The incentives example pays for new Edge only, losses must be earned back before it pays again, and payouts stop at the sponsor's funding; `UkiyoHook.t.sol` runs it against the real hook too |
| `invariant/UkiyoVault.invariant.t.sol` | Stateful: random sequences of deposits, cancels, redemptions, claims, user and arbitrage swaps, settlements, rebalances (with and without a swap) and bond moves, by four depositors and the curator. After every step the vault holds all it owes (escrows, refunds, payouts, bond), every share sits with a known holder, escrowed redemption shares are all there, the total counted against the deposit cap is exactly the epoch's queue, and the high-water mark never goes negative |
| [`mutation/run.py`](test/mutation/results.md) | The tests themselves: 39 bugs planted one at a time (a rounding that flatters a curator, a skipped lock, a check off by one), and the suite fails on every one |

### Gas (`forge test --isolate --match-test test_gas -vv`)

Each figure is a whole transaction as a user pays it: Foundry meters every call from a test as its own transaction, so
the 21,000 base cost and cold storage reads are included. Swaps are measured after three blocks of history, so no
one-off first write to a ledger is counted. The plain pool is the same swap, with the same liquidity, on a v4 pool with
no hook.

| Path | Ukiyo | Plain v4 pool | Hook's share |
| --- | --- | --- | --- |
| First swap of a block, two sleeves (impact credit, mark, loss charge, fee attribution) | ~262k | ~127k | ~135k |
| Later swap in the same block, two sleeves (fee attribution) | ~173k | ~119k | ~54k |
| First swap of a block, pool full (eight sleeves, all in range) | ~482k | ~127k | ~355k |
| Later swap in the same block, eight sleeves | ~241k | ~119k | ~122k |

| Vault path | Gas |
| --- | --- |
| `requestDeposit` (including the minimum-deposit check and the deposit cap's running total) | ~200k |
| `settleEpoch` with a performance fee, one redemption and one deposit | ~733k |
| `rebalance` (remove, move range, redeploy) | ~456k |

The hook's per-swap work loops over the sleeves (at most 8), so a swap's cost grows with the sleeve count; a sleeve's
range and liquidity share one storage slot, so a later swap reads one slot per sleeve. Only the first swap of each
block pays for the mark. Earlier versions of this table counted the one-off first writes to each ledger, which made the
first swap look about 35k (two sleeves) to 135k (eight) dearer than it is in a running pool.

## Partner integrations

No partner integrations.

## Status

- [x] Backtest: equation derived and validated (synthetic + BTC/USD 2024)
- [x] Hook: LVR meter, EdgeMath, priority-fee classifier (raises of the threshold delayed 2 days)
- [x] Priority fees measured on real Unichain swaps; ex-post classifiers backtested
- [x] Curator vaults: two-token deposits, ERC-20 shares, epoch settlement, performance fee with a high-water mark,
      LVR bond
- [x] App (vaults, trade, analytics, faucet), landing page, research page; deploy script and replay bot, running
      end to end on a local chain
- [x] Threat model, gas numbers
- [x] Deployed to Unichain Sepolia with the replay bot running
- [x] Hosted site: https://ukiyo-ochre.vercel.app
- [x] Curator economics on top of the meter: Edge index, skill t-test, probation, permanent bond, deposit cap
- [x] Open launches (`UkiyoFactory`), invest by skill (`UkiyoSkillRouter`), the scoreboard in one call (`UkiyoLens`)
- [x] Bond lockout, safe mode and `UkiyoAutopilot`, all seen working on the live deployment
- [x] Out-of-sample backtest (ETH 2021–24), the yardsticks study, Ukiyo's rules on a real day of Unichain mainnet flow
- [x] SDK and `ukiyo` CLI, `IUkiyoEdge`, the `EdgeIncentives` example; `verify:live` over every live contract
- [x] Security review (13 findings), stateful invariants, mutation check (39 of 39)
- [ ] Demo video

### Known limitations

- A tipped push smaller than 8 fee-widths that the next block pushes back is still charged as two arbitrage moves, so
  someone paying fees can make a rival's Edge read lower than it is, by at most about 4 times what it costs them.
  Larger spikes are netted (see *Spike-netted marks* above). This griefing can only make Edge read low, never high.
- Liquidity removed between two marks, and not put back, is neither credited nor charged for that block's move up to
  its removal (bounded to one block for one sleeve). Put back, it cannot be used to re-anchor: into the same range it
  rejoins as it was (`test_takingLiquidityOutAndBackIsANoOp`); into another range it is booked at the next mark at the
  lower of two readings, from where it joined or as if it had been in the new range since the mark, so neither
  shifting the range a tick nor picking bounds after seeing the move can raise Edge
  (`test_reRangingCannotEscapeTheCrossTerm`, `test_reRangingCannotClipALossAway`). Added liquidity has no such gap: the hook anchors it at the price it joins at, so it is
  never credited with user impact, or charged for moves, from before it existed
  (`test_addedLiquidityIsMeasuredFromWhereItJoined`).
- Each block is marked after its first swap, whatever its class, so an arbitrage the classifier misses at the top of a
  block is still charged. The cost: when a user swap opens a block, its own price impact is charged as arbitrage loss
  once arbitrage reverts it. This rule makes Edge err low, never high, by about the square of that swap's impact, which is negligible
  for trades that are small against the pool's depth. (The testnet bot gives its users a 0.6% slippage limit for this
  reason; with uncapped swaps on thin liquidity it understated every curator.)
- On real Unichain flow the priority fee does not separate informed from uninformed swaps: even at 1 wei, ~7% of
  informed swaps are called user flow (see the measurement above; weighted by fees on the busiest ETH/USDC pool, 0.4%).
  At 1 wei far more user fees are dropped than informed ones let through, so mainnet Edge is a lower bound. The
  threshold is owner-set.
- Vaults support ERC-20 pairs only: no native ETH, no fee-on-transfer or rebasing tokens.
- A vault swaps only through `rebalanceWithSwap`, bounded to a 1% price move. Its swaps are booked as arbitrage,
  so if one is the first swap of a block, other sleeves are charged for a move they did not lose to (conservative,
  and bounded by the 1% limit and the curator's own swap cost).
- A short record cannot pick a curator: over a few weeks even true P&L is a noisy read of skill, and the skill test
  needs months for the best curators in the backtest and years for most (see *How long a track record has to be*).
- A deposit cap is checked when a deposit is requested, counting every request escrowed this epoch at its full amount,
  so a large request holds room until it is settled or cancelled, even the part settlement will refund. Someone can
  fill a capped vault's room for an epoch at the cost of escrowing that much. The router skips a full vault whole
  rather than filling what room is left.
- At most 32 new depositors per epoch, to bound the settlement loop, each bringing at least 0.01% of the vault's
  holdings of one token; the rest wait for the next epoch.
- The LVR bond is judged on the epoch's Edge, which includes market volatility the curator does not control; the budget
  is how a curator prices that in. The post-arbitrage mark used for valuation is set by the first swap of a block, so
  a curator who outbids arbitrageurs for that slot can still nudge it, at the cost of trading against every sleeve.
- The hook owner sets the classifier threshold, and with it every curator's Edge and fee. Raising it waits 2 days so
  depositors can leave first; lowering (stricter) applies at once. See [`THREAT_MODEL.md`](THREAT_MODEL.md).
- Unaudited hackathon code.

## Built during the hookathon

The hookathon ran from 16 Nov 2026. This repository's first commit is from 19 Nov, and every line in it was written
after that, in public commits (`git log --reverse`). Reused code is only the pinned dependencies, listed under Credits.

| Date | Built |
| --- | --- |
| 19 Nov | The backtest (LVR decomposition on BTC/USD 2024), `EdgeMath`, the metering hook, first tests |
| 20 Nov | Priority fees measured on 6,714 real Unichain swaps; curator vaults with an Edge-only fee, high-water mark and LVR bond; the replay bot; the app |
| 21 Nov | Live on Unichain Sepolia; the stateful invariant suite; site on Vercel |
| 22 Nov | Added liquidity anchored where it joins; fees net of the protocol fee; differential fuzz with liquidity changes |
| 23–24 Nov | The Edge index, the skill t-test and probation; `UkiyoFactory`, `UkiyoSkillRouter`, `UkiyoLens`; fixes from a full security review |
| 25–26 Nov | Spike-netted marks; re-anchoring closed; an out-of-sample backtest on four years of ETH |
| 27 Nov | The SDK and `ukiyo` CLI, cross-checked against the Solidity by shared vectors; `IUkiyoEdge` |
| 28 Nov | A per-vault deposit cap for a guarded pilot; how long a track record takes to show skill |
| 29 Nov | The app shows bond payouts; faucet links; the explainer cut to nine slides |
| 30 Nov | A used-up bond locks the curator out; safe mode; `UkiyoAutopilot`; the mutation check; Ukiyo's rules on a real day of Unichain trading and the classifier calibrated on it; `EdgeIncentives`; the five-year yardsticks study |
| 1 Dec | The lockout cycle ran on the live deployment by itself; vault track records and the Autopilot card show it from the chain; `verify:live` covers all ten contracts |

## Credits

- [OpenZeppelin Uniswap Hooks](https://github.com/OpenZeppelin/uniswap-hooks): `BaseHook`, `CurrencySettler`
- [Uniswap v4-core](https://github.com/Uniswap/v4-core): libraries and the `PoolSwapTest` / `PoolModifyLiquidityTest`
  test routers
- [hookmate](https://github.com/akshatmittal/hookmate): canonical PoolManager bytecode for tests
- Project layout follows [Uniswap/v4-template](https://github.com/Uniswap/v4-template)
- SDK: [viem](https://viem.sh); its `getSqrtPriceAtTick` is a port of v4-core's `TickMath` (same constants), and its fee and loss maths ports this repo's `EdgeMath` and v4-core's `FullMath` and `ProtocolFeeLibrary`
- Site: [Next.js](https://nextjs.org), React, [wagmi](https://wagmi.sh), [viem](https://viem.sh) and [RainbowKit](https://rainbowkit.com) (with WalletConnect for mobile wallets); fonts Geist and Geist Mono from Google Fonts
- Demo: v4-core's `PoolSwapTest` as the swap router, v4-periphery's `HookMiner` for the hook address, solmate's `MockERC20` for the faucet test tokens
- Price data: [ff137/bitstamp-btcusd-minute-data](https://github.com/ff137/bitstamp-btcusd-minute-data); ETH/USDT minute klines from Binance's public data archive ([data.binance.vision](https://data.binance.vision))
- Unichain swap data: the public RPC `mainnet.unichain.org`; contract verification labels from the
  [Blockscout](https://unichain.blockscout.com) API
- Theory: Milionis, Moallemi, Roughgarden, Zhang, *Automated Market Making and Loss-Versus-Rebalancing* (2022);
  Milionis, Moallemi, Roughgarden, *Automated Market Making and Arbitrage Profits in the Presence of Fees* (2023);
  Robinson and White, *Priority Is All You Need* (Paradigm, 2024)

## License

MIT
