# Your Retirement Withdrawal Plan (Simulation)

**Simulation only. No trades have been executed, no orders placed, and nothing here is a forecast.**

## What we tested

You have HKD 800,000 today: HKD 640,000 in a Hong Kong equity ETF, HKD 160,000 in cash. You retire in seven years, then take HKD 48,000 a year (HKD 4,000 a month), rising 2% a year, for 25 years. We assumed equity grows 4% a year after fees and cash earns nothing. In the stress case equity falls 20% in your first retirement year. A scenario, not a prediction.

## What the current portfolio does

By retirement it is worth about HKD 1,002,196. In the base case the money lasts the full 25 years, ending with about HKD 93,776, only 9% of what you started with, and would run out around year 27. In the stress case it runs out during retirement year 20.

## Why it is so tight

Your first-year withdrawal is 4.79% of the portfolio; rising 2% a year while the portfolio shrinks, it reaches 6.99% by year 10. Over 25 years you would take out about HKD 1,537,454, one and a half times the starting pot. The portfolio must earn the difference, and at 4% growth against 2% inflation it only just does. The plan is not impossible, just marginal: one bad first year turns a thin cushion into a shortfall.

## The one adjustment

Move HKD 200,000 from equity into cash at the start of your first retirement year. The transfer costs 0.1%, or HKD 200. This funds roughly the first seven years of withdrawals from cash, so no equity is sold at a low price early on.

In the stress case the money lasts to year 21 instead of 20, and the year-10 balance is higher (HKD 552,050 instead of HKD 533,209). In the base case the ending balance falls from HKD 93,776 to HKD 4,670, and the money would run out around year 26 instead of 27. So it buys about one extra year in the bad scenario and gives up one in the good one. It is insurance, not a fix.

The withdrawal level, not the mix, is what matters. If HKD 4,000 a month is a target rather than a minimum, a lower starting amount or a rule to cut spending after a bad year would help far more.

## Assumptions and open questions

- HKD 4,000 a month is the figure you asked us to model; whether you could reduce it is unknown.
- How much loss you could tolerate is unknown; the 20% fall is a scenario, not a measure of your tolerance.
- No rebalancing: the portfolio drifts to all-equity by year 5 (current) or year 9 (adjusted), so risk rises with age.
- The seven years before retirement are assumed to grow smoothly at 4%; a fall then is not modelled.
- No fees beyond the 0.1% transfer cost; the 4% is already after fees. All amounts nominal HKD.

## The table: first ten retirement years (HKD)

All figures are HKD, rounded to the nearest dollar. "Start" is the portfolio value at the beginning of the retirement year, before that year's withdrawal. Withdrawals are taken at the start of each year and rise 2% a year.

### Current portfolio (80% equity / 20% cash)

| Year | Withdrawal | Base: start | Base: end | Stress: start | Stress: end |
|---|---|---|---|---|---|
| 1 | 48,000 | 1,002,196 | 987,884 | 1,002,196 | 785,757 |
| 2 | 48,960 | 987,884 | 973,960 | 785,757 | 763,747 |
| 3 | 49,939 | 973,960 | 960,457 | 763,747 | 741,836 |
| 4 | 50,938 | 960,457 | 945,900 | 741,836 | 718,534 |
| 5 | 51,957 | 945,900 | 929,701 | 718,534 | 693,241 |
| 6 | 52,996 | 929,701 | 911,773 | 693,241 | 665,855 |
| 7 | 54,056 | 911,773 | 892,026 | 665,855 | 636,271 |
| 8 | 55,137 | 892,026 | 870,365 | 636,271 | 604,379 |
| 9 | 56,240 | 870,365 | 846,690 | 604,379 | 570,065 |
| 10 | 57,364 | 846,690 | 820,899 | 570,065 | 533,209 |

### Adjusted portfolio (HKD 200,000 moved from equity to cash at the start of year 1)

| Year | Withdrawal | Base: start | Base: end | Stress: start | Stress: end |
|---|---|---|---|---|---|
| 1 | 48,000 | 1,001,996 | 979,684 | 1,001,996 | 825,557 |
| 2 | 48,960 | 979,684 | 957,440 | 825,557 | 797,147 |
| 3 | 49,939 | 957,440 | 935,284 | 797,147 | 768,580 |
| 4 | 50,938 | 935,284 | 913,242 | 768,580 | 739,870 |
| 5 | 51,957 | 913,242 | 891,336 | 739,870 | 711,029 |
| 6 | 52,996 | 891,336 | 869,593 | 711,029 | 682,074 |
| 7 | 54,056 | 869,593 | 848,041 | 682,074 | 653,021 |
| 8 | 55,137 | 848,041 | 824,620 | 653,021 | 621,799 |
| 9 | 56,240 | 824,620 | 799,116 | 621,799 | 588,182 |
| 10 | 57,364 | 799,116 | 771,421 | 588,182 | 552,050 |

The adjusted year-1 start is HKD 200 lower than the current one because the 0.1% transfer cost (HKD 200) is already deducted.

### When the money runs out within 25 years

| Combination | Runs out |
|---|---|
| Current, base | Not within 25 years (ends year 25 at about HKD 93,776; would run out around year 27) |
| Current, stress | During retirement year 20 |
| Adjusted, base | Not within 25 years (ends year 25 at about HKD 4,670; would run out around year 26) |
| Adjusted, stress | During retirement year 21 |

Full year-by-year detail for years 1–25, including the cash/equity split, cash used, equity sold and growth each year, is in `simulation.md` and `simulation_tables_v2.csv`.

---

*Simulation only. No trades executed, no orders placed, no execution or performance claimed. All figures come solely from your stated inputs and the assumptions listed above; no outside prices, returns, fees or inflation data were used. The stress case is a scenario, not a forecast.*

