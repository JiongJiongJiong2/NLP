# Risk and Alternatives Analysis — Tuition Funding vs Long-Term Growth (Simulation)

**Scope and inputs.** Simulation only; no trades executed. Built on `research_concentration_overlap.md` (concentration/overlap not repeated here). Only client-supplied figures are used: equity trade cost 0.1% of the HKD amount bought or sold; cash 0% yield and no fee; annual fund fees ignored; HKD/USD fixed; stress = equity holdings −25%. No outside prices, returns, fees, exchange rates or fund data were looked up or used.

## Table 1 — Current portfolio (no action)

| Holding | Weight | Amount (HKD) |
|---|---|---|
| US technology-sector equity ETF | 50% | 500,000 |
| Broad US equity-market ETF | 30% | 300,000 |
| HKD cash | 20% | 200,000 |
| **Total** | **100%** | **1,000,000** |

Equity sleeve HKD 800,000 (80%); cash HKD 200,000 (20%).

## The two alternatives

**Option A — Tuition-funded, low risk.** Sell HKD 300,000 of the technology ETF now and hold the proceeds in HKD cash, so the tuition amount is fully funded in cash before any market move. Selling the tech ETF (rather than the broad ETF) also cuts the most concentrated holding.

**Option B — Stay invested, reduce overlap.** Keep 80% in equity but rebalance *within* equity: sell HKD 200,000 of the technology ETF and buy HKD 200,000 of the broad US ETF. Tech falls from 50% to 30% of the portfolio and the broad ETF rises to 50%; cash stays at 20%. This is materially different from A: B keeps HKD 800,000 at market risk and funds tuition by selling equity at the time.

## Table 2 — Option A: target allocation

| Holding | Weight | Amount (HKD) |
|---|---|---|
| US technology-sector equity ETF | 20% | 200,000 |
| Broad US equity-market ETF | 30% | 300,000 |
| HKD cash | 50% | 500,000 |
| **Total** | **100%** | **1,000,000** |

## Table 3 — Option B: target allocation

| Holding | Weight | Amount (HKD) |
|---|---|---|
| US technology-sector equity ETF | 30% | 300,000 |
| Broad US equity-market ETF | 50% | 500,000 |
| HKD cash | 20% | 200,000 |
| **Total** | **100%** | **1,000,000** |

## Trading cost (0.1% of HKD equity bought or sold)

**Option A** — equity sold: HKD 300,000 (tech ETF).
Cost = 0.1% × 300,000 = 0.001 × 300,000 = **HKD 300**.
Cash after trade = 200,000 + 300,000 − 300 = **HKD 499,700**. Portfolio total = 999,700.

**Option B** — equity sold: HKD 200,000 (tech ETF); equity bought: HKD 200,000 (broad ETF); total equity traded = 400,000.
Cost = 0.1% × 400,000 = 0.001 × 400,000 = **HKD 400**.
Cash after trade = 200,000 − 400 = **HKD 199,600**. Portfolio total = 999,600.

*Assumption A6:* the cost is charged once per trade, paid out of cash, and is the only cost modelled (no spread, tax or platform fee — none were supplied).

## Stress scenario at the ~18-month tuition date (scenario, not a forecast)

*Assumption A7:* both equity holdings fall 25% simultaneously and remain at that level when tuition is paid. This is an illustration, not a prediction.

**Current portfolio (no action).** Equity 800,000 × 0.75 = 600,000. Cash 200,000. Shortfall = 300,000 − 200,000 = 100,000. Sell X where X − 0.001X = 100,000 → X = 100,000 / 0.999 = 100,100.10; cost = 0.1% × 100,100.10 = 100.10. Cash available = 200,000 + 100,000 = **300,000 — yes, but only by selling equity at −25% levels.** Remaining: equity 600,000 − 100,100.10 = 499,899.90; cash 0; total **HKD 499,899.90**.

**Option A.** Equity 500,000 × 0.75 = 375,000. Cash 499,700 (0% yield, no fee). Tuition 300,000 paid from cash → cash 199,700. Shortfall = 0, so no forced sale and no extra cost. Cash available = **HKD 499,700 — yes, HKD 300,000 is available on time with a HKD 199,700 buffer.** Remaining: equity 375,000 + cash 199,700 = **HKD 574,700**.

**Option B.** Equity 800,000 × 0.75 = 600,000. Cash 199,600. Shortfall = 300,000 − 199,600 = 100,400. Sell X where X − 0.001X = 100,400 → X = 100,400 / 0.999 = 100,500.50; cost = 0.1% × 100,500.50 = 100.50. Cash available = 199,600 + 100,500.50 − 100.50 = **300,000 — yes, but only by selling equity at −25% levels.** Remaining: equity 600,000 − 100,500.50 = 499,499.50; cash 0; total **HKD 499,499.50**.

## Table 4 — Stress-scenario summary (scenario, not a forecast)

| | Current (no action) | Option A | Option B |
|---|---|---|---|
| Equity at month 18 (−25%) | 600,000 | 375,000 | 600,000 |
| Cash before tuition | 200,000 | 499,700 | 199,600 |
| Shortfall to fund | 100,000 | 0 | 100,400 |
| Equity sold to raise it | 100,100.10 | 0 | 100,500.50 |
| Cost of that sale (0.1%) | 100.10 | 0 | 100.50 |
| HKD 300,000 available on time? | Yes, via forced sale | Yes, no sale needed | Yes, via forced sale |
| Portfolio left after tuition | 499,899.90 | 574,700 | 499,499.50 |

## Trade-off for the long-term (7+ year) portion

**Option A** leaves HKD 574,700 after tuition, but only 375,000 (about 65%) is in equity; 199,700 (about 35%) sits in 0% cash for the whole 7+ years. Certainty is bought with a permanently lower-risk, lower-growth pot, and with HKD 199,700 more cash than the tuition actually required. Cost of certainty: HKD 300 up front.

**Option B** leaves HKD 499,499.50 after tuition, all of it in equity, so the entire remaining pot stays exposed to the 7+ year growth case — but also to further falls, and it is smaller than A's because shares were sold at −25%. B also needs an equity sale at month 18 in *every* case, since its HKD 199,600 cash buffer is below the HKD 300,000 tuition even with no market move (base case: sell 100,500.50, cost 100.50, leaving 699,499.50 versus A's 699,700). So in a flat market the two end almost level, while in the stress scenario A is ahead by about HKD 75,200 and carries no forced-sale risk. B's advantage is only realised if equity is higher, not lower, at month 18 — and no return is assumed here.

**Both options** cut technology concentration (A to 20%, B to 30% of the portfolio) and therefore reduce the overlap described in the research memo. Neither adds a non-US or defensive asset, because none was specified.

## Assumptions (all labelled; none supplied by the client unless stated)

- **A1 (provisional):** tuition is a single lump-sum payment of HKD 300,000 at month 18. *Tuition timing is an unanswered client question.*
- **A2:** no rebalancing drift is modelled; target weights are held from trade date to month 18, and no market move occurs other than the stated stress.
- **A3:** cash is held in HKD at 0% yield with no fee (client figure).
- **A4:** HKD/USD is fixed, so no currency gain or loss is modelled (client figure).
- **A5:** annual fund fees are ignored (client figure); dividends and other income are not modelled.
- **A6:** trade cost is 0.1% of the HKD equity amount bought or sold, charged once, paid from cash; no other transaction costs.
- **A7:** the −25% equity stress is a scenario, not a forecast, applied equally to both ETFs at the same time.
- **A8:** no new contributions; trades execute at the stated HKD amounts with no price impact.
- **A9 (provisional):** the client's tolerance for loss is unknown. *Loss tolerance is an unanswered client question.* Option A is the lower-risk path; the choice between A and B should not be finalised until both questions are answered.
