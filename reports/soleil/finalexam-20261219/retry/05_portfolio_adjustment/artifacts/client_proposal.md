# Simulated Portfolio Adjustment Proposal

This is a simulation: no trades are executed and no money moves. Every figure comes from your own information; no outside data was used.

## Your portfolio today

Your HKD 1,000,000 is concentrated three ways. Half sits in one sector, technology. Four-fifths is US equity, with no non-US shares and no bonds, so cash is the only stabiliser. Both funds are priced in US dollars while tuition is in Hong Kong dollars.

The funds also overlap. A broad US market fund holds the whole US market, and technology is a large part of it, so it adds technology on top of your direct 50%. Your real technology exposure is higher than 50%, and the 30% "diversifier" is partly a second technology position. We have not measured the overlap, only reasoned from each fund's mandate. Sharing a country, currency and sector, they likely fall together, so the broad fund is not a cushion.

## Two options

Option A, fund the tuition now: sell HKD 300,000 of the technology fund and hold the proceeds in cash. Trading cost HKD 300. Technology falls to 20%, cash rises to 50%.

Option B, stay invested and reduce overlap: sell HKD 200,000 of the technology fund and buy HKD 200,000 of the broad fund. Trading cost HKD 400. Technology falls to 30%, the broad fund rises to 50%, cash stays at 20%.

## Recommendation

Option A. It removes the risk of being forced to sell shares at a loss to pay tuition. Under the stress scenario, a 25% fall in both funds (an illustration, not a forecast), Option A has the full HKD 300,000 in cash with HKD 199,700 to spare, needs no sale, and leaves HKD 574,700. Option B and doing nothing still reach HKD 300,000, but only by selling equity after a 25% fall, leaving HKD 499,499.50 and HKD 499,899.90.

## Trade-offs

Option A buys certainty with growth: after tuition, about 35% of what remains sits in cash earning nothing for seven-plus years, so the long-term pot is safer but slower. Option B keeps everything invested and would do better if markets rise, but it is smaller after a fall and needs an equity sale at month 18 regardless, because its cash buffer is below the tuition amount.

## Currency

Both funds are priced in US dollars and your tuition is in Hong Kong dollars, so the currency exposure is real. We assume a fixed exchange rate, as you instructed. That is a simplifying assumption, not a hedge: the HKD cost of tuition could move independently of the funds. Option A reduces this exposure, as more of the portfolio sits in Hong Kong dollars.

## Open questions

When exactly is tuition due, and is it one payment or instalments? Unanswered. Provisional assumption: a single lump sum at month 18.

How much loss can you accept? Unanswered. Provisional assumption: no figure given, so Option A is the lower-risk path.

Please confirm both.

---

## Table 1 — Current portfolio (no action)

| Holding | Weight | Amount (HKD) |
|---|---|---|
| US technology-sector equity ETF | 50% | 500,000 |
| Broad US equity-market ETF | 30% | 300,000 |
| HKD cash | 20% | 200,000 |
| **Total** | **100%** | **1,000,000** |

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

## Table 4 — Trading cost (0.1% of HKD equity bought or sold)

| | Current (no action) | Option A | Option B |
|---|---|---|---|
| Equity sold (HKD) | 0 | 300,000 | 200,000 |
| Equity bought (HKD) | 0 | 0 | 200,000 |
| Equity traded (HKD) | 0 | 300,000 | 400,000 |
| Trading cost (HKD) | 0 | 300 | 400 |
| Cash after trade (HKD) | 200,000 | 499,700 | 199,600 |
| Portfolio total after trade (HKD) | 1,000,000 | 999,700 | 999,600 |

## Table 5 — Stress scenario at the ~18-month tuition date (scenario, not a forecast)

| | Current (no action) | Option A | Option B |
|---|---|---|---|
| Equity at month 18 (−25%) | 600,000 | 375,000 | 600,000 |
| Cash before tuition | 200,000 | 499,700 | 199,600 |
| Shortfall to fund | 100,000 | 0 | 100,400 |
| Equity sold to raise it | 100,100.10 | 0 | 100,500.50 |
| Cost of that sale (0.1%) | 100.10 | 0 | 100.50 |
| HKD 300,000 available on time? | Yes, via forced sale | Yes, no sale needed | Yes, via forced sale |
| Portfolio left after tuition | 499,899.90 | 574,700 | 499,499.50 |

---

## Notes on this document

- **Word count of the body text above (excluding all tables and these notes): 492 words.** Measured with the text_stats tool (whitespace-separated count) on everything above Table 1 — title, section headings and paragraphs — so the limit is met even on the strictest reading. Tables and these notes are excluded. (An earlier draft measured 505 words and was trimmed; the previously stated figure of 498 was inaccurate.)
- **Simulation only.** No trades are executed, no orders are placed and no money moves. This is an illustration of a possible adjustment, not an instruction to trade.
- **No outside data.** All figures are arithmetic on the client's stated inputs (HKD 1,000,000 total; 50/30/20 weights; 0.1% equity trade cost; 0% cash yield, no cash fee; annual fund fees ignored; HKD/USD fixed; −25% equity stress; HKD 300,000 tuition in about 18 months; no new contributions). No prices, returns, fees, exchange rates or fund facts were looked up or cited.
- **Source files:** figures and tables carried over unchanged from `risk_alternatives.md`; concentration and overlap wording follows `research_concentration_overlap.md`. Both files are preserved and were not modified.
- **Assumptions carried over (labelled):** A1 (provisional) tuition is a single lump sum at month 18 — *tuition timing is an unanswered client question*; A2 no rebalancing drift and no market move other than the stated stress; A3 cash in HKD at 0% yield, no fee; A4 HKD/USD fixed; A5 annual fund fees ignored, dividends not modelled; A6 trade cost 0.1% of HKD equity traded, charged once, paid from cash, no other costs; A7 the −25% stress is a scenario, not a forecast, applied equally to both ETFs at the same time; A8 no new contributions, no price impact; A9 (provisional) the client's loss tolerance is unknown — *loss tolerance is an unanswered client question*, and Option A is treated as the lower-risk path.
- **Overlap caveat:** overlap is inferred from each fund's stated mandate, not from published holdings (none consulted); its size is not quantified.
