# Submission notes

**Ukiyo** · Uniswap Hook Incubator, cohort 11 · theme: *Active Management and Curated Liquidity* · author: Abhist Kamle ([@_abhist_](https://x.com/_abhist_))

An on-chain, oracle-free scoreboard for curated liquidity. Each curator runs a hook-owned position in a hook-exclusive
pool, and the hook keeps a per-curator ledger, block by block: `Edge = user fees + user price impact − arbitrage loss`.
Curator vaults, a permissionless launch factory and a skill-weighted deposit router are built on that number.

| | |
| --- | --- |
| Repository | this repo, branch `main` |
| Live app | https://ukiyo-ochre.vercel.app |
| Network | Unichain Sepolia (1301), canonical PoolManager `0x00B036B58a818B1BC34d502D3fE730Db729e62AC` |
| Addresses | [README → Live deployment](README.md#live-deployment-unichain-sepolia) |
| Partner integrations | None |
| Start here | [`pitch/Ukiyo-Overview.pdf`](pitch/Ukiyo-Overview.pdf) (one page, no maths), [`REVIEWERS.md`](REVIEWERS.md) (five minutes), then the [README](README.md) |
| What's next | [`ROADMAP.md`](ROADMAP.md) |
| Developer kit | [`sdk/`](sdk/): TypeScript SDK and `ukiyo` CLI |

## Built during the hookathon

The hookathon ran from 16 Nov 2026. The repository's first commit is from 19 Nov 2026, and every line of Solidity,
TypeScript and Python in it was written after that, in public commits. Nothing pre-existed.

| Date | What was built |
| --- | --- |
| 19 Nov | The backtest (LVR decomposition on real BTC/USD 2024 prices), `EdgeMath`, the metering hook, first tests |
| 20 Nov | Priority fees measured on 6,714 real Unichain swaps; ex-post classifiers backtested; curator vaults with an Edge-based performance fee, high-water mark and LVR bond; deploy script; replay bot; the app |
| 21 Nov | Live on Unichain Sepolia; manager swaps booked as arbitrage; `rebalanceWithSwap`; the stateful invariant suite; site on Vercel; web unit tests in CI |
| 22 Nov | Added liquidity anchored at the price it joins at; LP fees net of the protocol fee; differential fuzz with liquidity changes and protocol fees |
| 23 Nov | The Edge index: a size-neutral, compounding skill score per vault |
| 24 Nov | Skill t-statistic and probation; `UkiyoFactory` (permissionless launches) and `UkiyoSkillRouter`; security fixes from a full review (price guard on settle and rebalance, freed deposit slots, capped redeploys); `UkiyoLens`; wallet connect rework; line-anchored integration map |
| 25 Nov | Spike-netted marks, backtested before shipping (estimator v7 against the v5 and a rejected v6) |
| 26 Nov | Liquidity put back between marks can no longer be re-anchored, in the same range or a shifted one; impact section; this file and [`FEEDBACK.md`](FEEDBACK.md); an out-of-sample backtest on four years of ETH/USDT; [`ROADMAP.md`](ROADMAP.md); the one-page overview and the drawn explainer; wallets through RainbowKit, with WalletConnect for phones |
| 27 Nov | The developer kit: [`sdk/`](sdk/), a TypeScript SDK and `ukiyo` CLI (scoreboard, `explain <tx>`, Edge over a period, live feed, the hook's maths to the wei), cross-checked against the Solidity by shared test vectors; [`IUkiyoEdge`](src/interfaces/IUkiyoEdge.sol) for contracts that read Edge; a Lighthouse and DevTools pass on the site (accessibility, best practices and SEO 100 on every page in both themes; the landing page down from 5.6 MB to 0.5 MB, because the app no longer re-reads the swap history on every visit) |
| 28 Nov | A per-vault deposit cap that the factory can require of every launch, for a guarded pilot, live on Unichain Sepolia after a fresh deploy; `backtest/track_record.py` and a README section on how long a record takes to show skill; the docs corrected where they overstated (test counts, "never high", the live board's fee ranking) |
| 29 Nov | The app shows a used-up LVR bond as paid out to depositors (how much, over how many epochs) instead of "never posted"; the live board says it is a testnet replay and links the real-price verdict; faucet links for test ETH; the explainer cut to nine slides |
| 30 Nov | `UkiyoAutopilot`: capital follows the scoreboard automatically. A depositor opts in once; when one of its curators is locked out, anyone can move its shares out and, at the next settlement, back in across its other curators by skill (deployed beside the live contracts, source-verified). Safe mode, the vault's circuit breaker: while a curator is locked out, anyone can move its vault to a passive full-range position (the replay bot trips it like a keeper). A mutation check plants 37 bugs one at a time and the suite catches all 37 ([`test/mutation/`](test/mutation/)); `SECURITY.md` lists 13 findings fixed or ruled out by test. Ukiyo's rules on a real day of Unichain mainnet trading ([`backtest/unichain_edge.py`](backtest/unichain_edge.py)), and `ukiyo pool` to run them on any pool. Also: a loss that uses up a curator's whole bond now locks the curator out (no rebalancing, no new deposits, skipped by the skill router) until the bond is posted back, redeployed on Unichain Sepolia and source-verified; a comparison with other ways of ranking curators (README and explainer); a warning before a wallet runs out of gas for a mint; vault history ships with each deploy through the block indexer; the first deployment verified end to end (below) |

`git log --reverse` shows the full history, one focused commit at a time.

## Live evidence (Unichain Sepolia, first deployment, 28–30 Nov 2026)

What `cd sdk && npm run verify:live` and the explorer showed against the chain on 30 Nov, for the deployment with hook
[`0x8040bd84e07EAfc25D5ED8053AB7ad3F99a9eAc0`](https://sepolia.uniscan.xyz/address/0x8040bd84e07EAfc25D5ED8053AB7ad3F99a9eAc0) (its events stay on chain; the
current deployment, with the bond lockout below, is in the README):

- Every deployed contract (hook, lens, factory, skill router, four vaults) is byte-for-byte this repository's code, and
  the source is verified on Uniscan and Sourcify.
- 560 swaps in 560 transactions over the last 2,000 blocks: every classification matches the transaction's real priority
  fee (202 arbitrage, 358 user). In block 69,189,089, for example, the arbitrage tipped 0.006 gwei and is logged
  `SwapClassified(isArbitrage: true)`; the user swaps after it paid no tip and are logged `false`.
- 148 sleeve-blocks replayed independently from prices and liquidity alone: every ledger change matches the hook to the wei.
- Since deployment the hook has charged curators about $594K of arbitrage loss and refused about $163K of arbitrage fees
  as income (test tokens, driven by a bot replaying BTC/USD 2024).
- The Tight Chaser vault's 10,000 tUSD LVR bond was paid to its depositors over three epochs whose loss went past its
  budget (`BondPenalty` events), with no keeper and no oracle. That vault then kept managing with no bond left, which
  is why the current deployment locks a curator out once its bond is used up.

## What is reused, and credited

Only pinned dependencies and standard tooling, listed in the README's [Credits](README.md#credits):

- OpenZeppelin `uniswap-hooks` (`BaseHook`, `CurrencySettler`) and OpenZeppelin Contracts (`SafeERC20`, `SafeCast`,
  `Math`, `ERC20`, `Ownable`).
- Uniswap v4-core libraries and its `PoolSwapTest` / `PoolModifyLiquidityTest` routers; v4-periphery's `HookMiner`.
- hookmate's canonical PoolManager bytecode, so tests run against the deployed PoolManager, not a recompiled one.
- The project layout follows Uniswap's `v4-template`.
- Public price data (Bitstamp BTC/USD and Binance ETH/USDT minute bars) and the public Unichain RPC for the priority-fee measurement.

The formula's theory is credited to the LVR papers (Milionis, Moallemi, Roughgarden, Zhang) and to *Priority Is All
You Need* (Robinson and White). The on-chain decomposition, the post-arbitrage marks, the impact credit, the
spike netting, the anchoring and dual-measurement rules, and the vault mechanics are this project's own.

## How to check the claims

```bash
forge test                                   # 132 tests + 6 stateful invariants, canonical PoolManager bytecode
forge test --isolate --match-test test_gas -vv # the README's gas table
cd backtest && uv run --no-project --with numpy --with numba python experiments.py   # every BTC backtest number
cd backtest && uv run --no-project --with numpy python fetch_eth.py && uv run --no-project --with numpy --with numba python multiyear.py   # four years of ETH
cd backtest && python track_record.py         # how long a record takes to show skill (reads the results above)
cd web && npm test                           # the site's maths, the backtest claim it shows, the README's code links
cd sdk && npm install && npm test            # the SDK; forge's EdgeMathVectors replays its vectors through Solidity
cd sdk && npm run build && node dist/cli.js explain <any swap tx>   # how the live hook booked it, and why
cd sdk && npm run verify:live                # live contracts = this repo's bytecode; real blocks' books replayed to the wei
```

Every number in the README is produced by one of these commands. Known limitations are listed in the README and in
[`THREAT_MODEL.md`](THREAT_MODEL.md), including the ones that cut against the project (the priority-fee classifier
misses about 7% of informed swaps on today's Unichain flow).
