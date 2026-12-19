# Supporting arithmetic — simulated portfolio adjustment

Working file for `proposal.md`. Uses only the client's stated figures. No outside prices, returns, fees or exchange rates. **Simulation only; no trades executed.**

## 1. Inputs (client-stated)

| Input | Value |
|---|---|
| Portfolio total | HKD 1,000,000 |
| US technology-sector equity ETF | 50% = HKD 500,000 |
| Broad US equity-market ETF | 30% = HKD 300,000 |
| HKD cash | 20% = HKD 200,000 |
| Tuition need, ~18 months | HKD 300,000 |
| Horizon for remainder | 7+ years |
| Equity trading cost | 0.1% of amount traded |
| Cash yield / fee | 0% / none |
| Stress | equities −25% before tuition |

## 2. Concentration and overlap (CONCENTRATION_OVERLAP)

- Equity vs cash: 80% equity / 20% cash. Cash is the only non-equity asset.
- Single country: 100% of equity is US-listed. Single currency: 100% of equity is USD-priced.
- Single-sector tilt: technology ETF = 50% of portfolio = 500,000 / 800,000 = **62.5% of the equity sleeve**.
- Overlap: the broad US market ETF holds the whole US market, technology companies included, so the technology ETF is largely a **subset** of the broad ETF. The two holdings are therefore not diversifiers of each other — same country, same currency, same market.
- **Assumption A4 (not measured):** most of the technology ETF's holdings sit inside the broad fund, so true technology exposure exceeds the stated 50% — plausibly 55–65% of the portfolio. This is an assumption; no holdings data was used.

## 3. Alternatives (TWO_ALTERNATIVES)

**Alternative A — Tuition-Secured (conservative):** pre-fund tuition in cash.
**Alternative B — Growth-Tilted (moderate):** keep more invested, part-fund tuition from cash.

| Holding | Current % | Current HKD | A % | A HKD | B % | B HKD |
|---|---|---|---|---|---|---|
| Technology ETF | 50% | 500,000 | 30% | 300,000 | 40% | 400,000 |
| Broad US ETF | 30% | 300,000 | 30% | 300,000 | 35% | 350,000 |
| HKD cash | 20% | 200,000 | 40% | 400,000 | 25% | 250,000 |
| **Total** | **100%** | **1,000,000** | **100%** | **1,000,000** | **100%** | **1,000,000** |

Reconciliation: 500,000+300,000+200,000 = 1,000,000; 300,000+300,000+400,000 = 1,000,000; 400,000+350,000+250,000 = 1,000,000. Percentages each sum to 100%.

## 4. Trades and cost (COST_STRESS_TRADEOFF)

Cost = 0.1% × gross amount traded, applied to equity trades only.

| | Current | A | B |
|---|---|---|---|
| Sell technology ETF | 0 | 200,000 | 100,000 |
| Buy broad US ETF | 0 | 0 | 50,000 |
| Gross traded | 0 | 200,000 | 150,000 |
| Cost @ 0.1% | 0 | 200,000 × 0.001 = **200** | 150,000 × 0.001 = **150** |
| Cash after trades | 200,000 | 400,000 − 200 = **399,800** | 250,000 − 150 = **249,850** |
| Portfolio after trades | 1,000,000 | 300,000+300,000+399,800 = **999,800** | 400,000+350,000+249,850 = **999,850** |

## 5. Stress scenario: equities −25% (scenario, not a forecast)

Equity values × 0.75. Cash unchanged. Shortfall funded by selling equities; to net X after cost, sell X / 0.999.

| | Current | A | B |
|---|---|---|---|
| Equity before | 800,000 | 600,000 | 750,000 |
| Equity after −25% | 600,000 | 450,000 | 562,500 |
| Cash | 200,000 | 399,800 | 249,850 |
| Stressed total | 800,000 | 849,800 | 812,350 |
| Cash short of 300,000 | 100,000 | 0 | 50,150 |
| Extra sale needed (gross) | 100,000/0.999 = 100,100 | 0 | 50,150/0.999 = 50,200 |
| Extra cost | 100 | 0 | 50 |
| **HKD 300,000 on time?** | Yes, only by selling at a 25% loss | **Yes, from cash alone** | Yes, only by selling at a 25% loss |
| Left after tuition | 800,000−300,000−100 = 499,900 | 849,800−300,000 = 549,800 | 812,350−300,000−50 = 512,300 |

## 6. Long-term trade-off

| | Current | A | B |
|---|---|---|---|
| Invested for 7+ years | 800,000 (80%) | 600,000 (60%) | 750,000 (75%) |
| Cash buffer above tuition | 0 | 100,000 | 0 (short 50,150) |
| Left after tuition, no stress | 700,000 | 699,800 | 699,850 |
| Left after tuition, stressed | 499,900 | 549,800 | 512,300 |

- A: certainty for tuition; HKD 100,000 of buffer earns nothing for 18 months; 60% stays invested.
- B: HKD 150,000 more invested than A, so more long-run growth potential, but a forced sale at a 25% loss in the stress case leaves it HKD 37,500 below A.
- In the no-stress case the two end almost identical (699,800 vs 699,850); the difference is composition, not amount.

## 7. Currency (words only)

Both ETFs are USD-priced; cash is HKD. About 80% of the portfolio today (60% in A, 75% in B) carries USD/HKD exposure. HKD/USD is assumed fixed. A weaker HKD raises the HKD value of the ETFs; a stronger HKD lowers it. If tuition is payable in HKD, a stronger HKD helps the tuition goal. No hedging modelled.

## 8. Assumptions

A1–A3 provisional (unanswered client questions); A4–A10 as listed in `proposal.md` Table 4.

## 9. Self-checks performed

- All three allocation columns sum to HKD 1,000,000 and 100%.
- Costs equal 0.1% of gross traded amount, equity trades only.
- Stress applied to equity only; cash held constant.
- Post-tuition values reconcile to stressed total less tuition less any extra cost.
- Prose word count verified at 499 (tables excluded).
