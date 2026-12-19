# Simulated Retirement-Withdrawal Analysis — HKD 800,000 Portfolio

**Status: SIMULATION ONLY. No trades executed, no orders placed, no execution claimed.**
All figures are HKD. All inputs are the client's own figures; no outside prices, returns, fees or inflation data were looked up or used. The stress case is a **scenario, not a forecast**.

Prepared by: research (investment research analyst). This file is the rebuilt simulation unit (replaces the failed `request-simulate`). A partial CSV from that failed run (`simulation_tables.csv`) was found in the workspace; its arithmetic was re-derived independently and is consistent, but the adjustment amount has been changed to a round HKD 200,000 (see §2), so **this file supersedes that CSV**. The machine-readable version of the tables below is `simulation_tables_v2.csv` (years 1–10, all four combinations); the old `simulation_tables.csv` is retained only as a record of the failed run and must not be used for the adjusted portfolio.

---

## 1. Inputs (client-stated)

| Item | Value |
|---|---|
| Portfolio today | HKD 800,000 |
| HK equity-market ETF | HKD 640,000 (80%) |
| HKD cash | HKD 160,000 (20%) |
| Years to retirement | 7 |
| Withdrawal, retirement year 1 | HKD 48,000 (= HKD 4,000/month × 12) |
| Withdrawal growth | +2% per year |
| Withdrawal timing | START of each retirement year |
| Funding order | cash first, then sell equity |
| Horizon | 25 retirement years |
| Base case | equity +4%/yr after fees; cash 0%/yr |
| Stress case | as base, but equity −20% in retirement year 1 |
| Transfer cost | 0.1% of any amount moved between equity and cash |

## 2. The one proposed adjustment (single change)

**Shift HKD 200,000 from the equity ETF into HKD cash at the start of retirement year 1, immediately before the first withdrawal.**

- One-time transfer cost = 0.1% × 200,000 = **HKD 200.00**
- Cash after the move = 160,000 + 200,000 − 200 = **HKD 359,800.00**
- Equity after the move = 842,196.34 − 200,000 = **HKD 642,196.34**
- Portfolio at retirement after the move = 359,800.00 + 642,196.34 = **HKD 1,001,996.34** (i.e. 1,002,196.34 − 200.00)

This is the only change. Nothing else (withdrawal amount, escalation, horizon, funding order) is altered. It converts part of the portfolio into a cash bucket that funds roughly the first seven retirement years' withdrawals in full, so that no equity has to be sold at a depressed price early in retirement.

## 3. Additional assumptions (all labelled; none come from the client)

- **A1 — Start-of-retirement valuation.** Equity is compounded 7 years at 4%: 640,000 × 1.04^7 = 640,000 × 1.3159317792 = **HKD 842,196.34**. Cash is unchanged at **HKD 160,000.00** (0% growth). Portfolio at retirement = **HKD 1,002,196.34**. No contributions or withdrawals occur during the 7 pre-retirement years.
- **A2 — Intra-year order of operations (applied identically every year).** (i) withdrawal is taken at the start of the year; (ii) it is paid from cash first, and any shortfall is met by selling equity; (iii) *then* growth is applied to the remaining equity (4%, or −20% in stress year 1) and to remaining cash (0%); (iv) end-of-year balance = cash + equity + growth. Withdrawals therefore never earn a year's return.
- **A3 — Stress timing.** The −20% equity fall is applied to the equity balance *after* the year-1 withdrawal has been funded, i.e. it is a within-year market fall, not a fall before the withdrawal. Cash is unaffected.
- **A4 — Transfer cost timing.** The 0.1% cost is charged once, at the start of retirement year 1, on the HKD 200,000 moved. It is deducted from cash and is shown in the "transfer cost" column of year 1 only. No other rebalancing is assumed, so the current portfolio incurs no transfer cost at all.
- **A5 — No further rebalancing.** The equity/cash mix is not rebalanced in any later year; cash is simply spent down and equity is sold as needed. (A real adviser might rebalance; that would add transfer costs not modelled here.)
- **A6 — Rounding.** Each year's figures are rounded to 2 decimal places before being carried forward, so a hand calculation may differ by a few dollars over 25 years.
- **A7 — Depletion definition.** "Money runs out" in the first retirement year in which the start-of-year balance is less than that year's withdrawal. The shortfall is not funded from anywhere (the client states a separate emergency fund exists and is excluded).
- **A8 — Withdrawal escalation.** 2% is applied to the withdrawal amount only; it is the client's stated inflation assumption and is not an outside inflation figure.
- **A9 — Fees.** The 4% equity return is already *after* fees, per the client. No separate fund fee, platform fee or tax is modelled.
- **A10 — PROVISIONAL (client question unanswered).** The HKD 4,000/month amount is taken as stated but is **not confirmed** by the client as final; it is treated as a provisional assumption. The client's **loss tolerance is unconfirmed** — the −20% stress case is a scenario chosen by the client, not a statement of the client's actual tolerance. Both are recorded as open questions in §12.
- **A11 — Currency/price level.** All amounts are nominal HKD; no FX or price-level adjustment beyond the 2% escalation in A8.

## 4. Pre-retirement build-up (assumption A1)

| Year from now | Equity start | ×1.04 | Equity end | Cash | Total |
|---|---|---|---|---|---|
| 1 | 640,000.00 | 25,600.00 | 665,600.00 | 160,000.00 | 825,600.00 |
| 2 | 665,600.00 | 26,624.00 | 692,224.00 | 160,000.00 | 852,224.00 |
| 3 | 692,224.00 | 27,688.96 | 719,912.96 | 160,000.00 | 879,912.96 |
| 4 | 719,912.96 | 28,796.52 | 748,709.48 | 160,000.00 | 908,709.48 |
| 5 | 748,709.48 | 29,948.38 | 778,657.86 | 160,000.00 | 938,657.86 |
| 6 | 778,657.86 | 31,146.31 | 809,804.17 | 160,000.00 | 969,804.17 |
| 7 | 809,804.17 | 32,392.17 | **842,196.34** | **160,000.00** | **1,002,196.34** |

Check: 640,000 × 1.04^7 = 640,000 × 1.3159317792 = 842,196.34. ✔

Withdrawal schedule (client-stated, 2% escalation): W_t = 48,000 × 1.02^(t−1)

| t | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| W (HKD) | 48,000.00 | 48,960.00 | 49,939.20 | 50,937.98 | 51,956.74 | 52,995.88 | 54,055.80 | 55,136.91 | 56,239.65 | 57,364.44 |

| t | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 |
|---|---|---|---|---|---|---|---|---|---|---|
| W (HKD) | 58,511.73 | 59,681.97 | 60,875.61 | 62,093.12 | 63,334.98 | 64,601.68 | 65,893.71 | 67,211.59 | 68,555.82 | 69,926.94 |

| t | 21 | 22 | 23 | 24 | 25 |
|---|---|---|---|---|---|
| W (HKD) | 71,325.48 | 72,751.98 | 74,207.02 | 75,691.16 | 77,204.99 |

Total withdrawals over 25 years = 48,000 × (1.02^25 − 1)/0.02 = 48,000 × 32.0302997 = **HKD 1,537,454.39**, i.e. about 1.53× the starting portfolio. Growth has to supply the difference.

---

## 5. Table 1 — CURRENT portfolio (80/20), BASE case

Start of retirement: cash 160,000.00 + equity 842,196.34 = 1,002,196.34. No transfer cost (no rebalancing).

| Yr | Start balance | of which cash | of which equity | Withdrawal | Cash used | Equity sold | Transfer cost | Growth (4% on equity) | End balance |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 1,002,196.34 | 160,000.00 | 842,196.34 | 48,000.00 | 48,000.00 | 0.00 | 0.00 | 33,687.85 | 987,884.19 |
| 2 | 987,884.19 | 112,000.00 | 875,884.19 | 48,960.00 | 48,960.00 | 0.00 | 0.00 | 35,035.37 | 973,959.56 |
| 3 | 973,959.56 | 63,040.00 | 910,919.56 | 49,939.20 | 49,939.20 | 0.00 | 0.00 | 36,436.78 | 960,457.14 |
| 4 | 960,457.14 | 13,100.80 | 947,356.34 | 50,937.98 | 13,100.80 | 37,837.18 | 0.00 | 36,380.77 | 945,899.93 |
| 5 | 945,899.93 | 0.00 | 945,899.93 | 51,956.74 | 0.00 | 51,956.74 | 0.00 | 35,757.73 | 929,700.92 |
| 6 | 929,700.92 | 0.00 | 929,700.92 | 52,995.88 | 0.00 | 52,995.88 | 0.00 | 35,068.20 | 911,773.24 |
| 7 | 911,773.24 | 0.00 | 911,773.24 | 54,055.80 | 0.00 | 54,055.80 | 0.00 | 34,308.70 | 892,026.14 |
| 8 | 892,026.14 | 0.00 | 892,026.14 | 55,136.91 | 0.00 | 55,136.91 | 0.00 | 33,475.57 | 870,364.80 |
| 9 | 870,364.80 | 0.00 | 870,364.80 | 56,239.65 | 0.00 | 56,239.65 | 0.00 | 32,565.01 | 846,690.16 |
| 10 | 846,690.16 | 0.00 | 846,690.16 | 57,364.44 | 0.00 | 57,364.44 | 0.00 | 31,573.03 | 820,898.75 |

## 6. Table 2 — CURRENT portfolio (80/20), STRESS case (equity −20% in year 1 — scenario, not forecast)

| Yr | Start balance | of which cash | of which equity | Withdrawal | Cash used | Equity sold | Transfer cost | Growth | End balance |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 1,002,196.34 | 160,000.00 | 842,196.34 | 48,000.00 | 48,000.00 | 0.00 | 0.00 | −168,439.27 | 785,757.07 |
| 2 | 785,757.07 | 112,000.00 | 673,757.07 | 48,960.00 | 48,960.00 | 0.00 | 0.00 | 26,950.28 | 763,747.35 |
| 3 | 763,747.35 | 63,040.00 | 700,707.35 | 49,939.20 | 49,939.20 | 0.00 | 0.00 | 28,028.29 | 741,836.44 |
| 4 | 741,836.44 | 13,100.80 | 728,735.65 | 50,937.98 | 13,100.80 | 37,837.18 | 0.00 | 27,635.94 | 718,534.41 |
| 5 | 718,534.41 | 0.00 | 718,534.41 | 51,956.74 | 0.00 | 51,956.74 | 0.00 | 26,663.11 | 693,240.78 |
| 6 | 693,240.78 | 0.00 | 693,240.78 | 52,995.88 | 0.00 | 52,995.88 | 0.00 | 25,609.80 | 665,854.70 |
| 7 | 665,854.70 | 0.00 | 665,854.70 | 54,055.80 | 0.00 | 54,055.80 | 0.00 | 24,471.96 | 636,270.86 |
| 8 | 636,270.86 | 0.00 | 636,270.86 | 55,136.91 | 0.00 | 55,136.91 | 0.00 | 23,245.36 | 604,379.31 |
| 9 | 604,379.31 | 0.00 | 604,379.31 | 56,239.65 | 0.00 | 56,239.65 | 0.00 | 21,925.59 | 570,065.25 |
| 10 | 570,065.25 | 0.00 | 570,065.25 | 57,364.44 | 0.00 | 57,364.44 | 0.00 | 20,508.03 | 533,208.84 |

## 7. Table 3 — ADJUSTED portfolio (HKD 200,000 moved to cash), BASE case

Start of retirement after the move: cash 359,800.00 + equity 642,196.34 = 1,001,996.34 (the 200.00 transfer cost is already deducted).

| Yr | Start balance | of which cash | of which equity | Withdrawal | Cash used | Equity sold | Transfer cost | Growth (4% on equity) | End balance |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 1,001,996.34 | 359,800.00 | 642,196.34 | 48,000.00 | 48,000.00 | 0.00 | 200.00 | 25,687.85 | 979,684.19 |
| 2 | 979,684.19 | 311,800.00 | 667,884.19 | 48,960.00 | 48,960.00 | 0.00 | 0.00 | 26,715.37 | 957,439.56 |
| 3 | 957,439.56 | 262,840.00 | 694,599.56 | 49,939.20 | 49,939.20 | 0.00 | 0.00 | 27,783.98 | 935,284.34 |
| 4 | 935,284.34 | 212,900.80 | 722,383.54 | 50,937.98 | 50,937.98 | 0.00 | 0.00 | 28,895.34 | 913,241.70 |
| 5 | 913,241.70 | 161,962.82 | 751,278.88 | 51,956.74 | 51,956.74 | 0.00 | 0.00 | 30,051.16 | 891,336.12 |
| 6 | 891,336.12 | 110,006.08 | 781,330.04 | 52,995.88 | 52,995.88 | 0.00 | 0.00 | 31,253.20 | 869,593.44 |
| 7 | 869,593.44 | 57,010.20 | 812,583.24 | 54,055.80 | 54,055.80 | 0.00 | 0.00 | 32,503.33 | 848,040.97 |
| 8 | 848,040.97 | 2,954.40 | 845,086.57 | 55,136.91 | 2,954.40 | 52,182.51 | 0.00 | 31,716.16 | 824,620.22 |
| 9 | 824,620.22 | 0.00 | 824,620.22 | 56,239.65 | 0.00 | 56,239.65 | 0.00 | 30,735.22 | 799,115.79 |
| 10 | 799,115.79 | 0.00 | 799,115.79 | 57,364.44 | 0.00 | 57,364.44 | 0.00 | 29,670.05 | 771,421.40 |

## 8. Table 4 — ADJUSTED portfolio (HKD 200,000 moved to cash), STRESS case (equity −20% in year 1 — scenario, not forecast)

| Yr | Start balance | of which cash | of which equity | Withdrawal | Cash used | Equity sold | Transfer cost | Growth | End balance |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 1,001,996.34 | 359,800.00 | 642,196.34 | 48,000.00 | 48,000.00 | 0.00 | 200.00 | −128,439.27 | 825,557.07 |
| 2 | 825,557.07 | 311,800.00 | 513,757.07 | 48,960.00 | 48,960.00 | 0.00 | 0.00 | 20,550.28 | 797,147.35 |
| 3 | 797,147.35 | 262,840.00 | 534,307.35 | 49,939.20 | 49,939.20 | 0.00 | 0.00 | 21,372.29 | 768,580.44 |
| 4 | 768,580.44 | 212,900.80 | 555,679.64 | 50,937.98 | 50,937.98 | 0.00 | 0.00 | 22,227.19 | 739,869.65 |
| 5 | 739,869.65 | 161,962.82 | 577,906.83 | 51,956.74 | 51,956.74 | 0.00 | 0.00 | 23,116.27 | 711,029.18 |
| 6 | 711,029.18 | 110,006.08 | 601,023.10 | 52,995.88 | 52,995.88 | 0.00 | 0.00 | 24,040.92 | 682,074.22 |
| 7 | 682,074.22 | 57,010.20 | 625,064.02 | 54,055.80 | 54,055.80 | 0.00 | 0.00 | 25,002.56 | 653,020.98 |
| 8 | 653,020.98 | 2,954.40 | 650,066.58 | 55,136.91 | 2,954.40 | 52,182.51 | 0.00 | 23,915.36 | 621,799.43 |
| 9 | 621,799.43 | 0.00 | 621,799.43 | 56,239.65 | 0.00 | 56,239.65 | 0.00 | 22,622.39 | 588,182.17 |
| 10 | 588,182.17 | 0.00 | 588,182.17 | 57,364.44 | 0.00 | 57,364.44 | 0.00 | 21,232.71 | 552,050.44 |

## 9. Years 11–25 (end-of-year balances) and depletion

From year 11 onward cash is exhausted in every combination, so each year is: equity − withdrawal, then ×1.04 (base) or ×1.04 (stress, after the year-1 fall only).

| Yr | Current base | Current stress | Adjusted base | Adjusted stress |
|---|---|---|---|---|
| 11 | 792,882.50 | 493,684.99 | 741,426.06 | 513,280.26 |
| 12 | 762,528.55 | 451,363.14 | 709,013.85 | 471,742.22 |
| 13 | 729,719.06 | 406,107.03 | 674,063.77 | 427,301.27 |
| 14 | 694,330.98 | 357,774.47 | 636,449.48 | 379,816.48 |
| 15 | 656,235.84 | 306,217.07 | 596,039.08 | 329,140.76 |
| 16 | 615,299.53 | 251,280.01 | 552,694.90 | 275,120.64 |
| 17 | 571,382.05 | 192,801.75 | 506,273.24 | 217,596.01 |
| 18 | 524,337.28 | 130,613.77 | 456,624.12 | 156,399.80 |
| 19 | 474,012.72 | 64,540.27 | 403,591.03 | 91,357.74 |
| 20 | 420,249.21 | **runs out** | 347,010.65 | 22,288.03 |
| 21 | 362,880.68 | — | 286,712.58 | **runs out** |
| 22 | 301,733.85 | — | 222,519.02 | — |
| 23 | 236,627.90 | — | 154,244.48 | — |
| 24 | 167,374.21 | — | 81,695.45 | — |
| 25 | 93,775.99 | — | 4,670.08 | — |

### Depletion year within the 25-year horizon

| Combination | Depletion year | Detail |
|---|---|---|
| Current, base | **Not within 25 years** | Ends year 25 with HKD 93,775.99 |
| Current, stress | **Retirement year 20** | Start of year 20 balance 64,540.27 < withdrawal 69,926.94; shortfall 5,386.67 |
| Adjusted, base | **Not within 25 years** | Ends year 25 with HKD 4,670.08 (very thin) |
| Adjusted, stress | **Retirement year 21** | Start of year 21 balance 22,288.03 < withdrawal 71,325.48; shortfall 49,037.45 |

## 10. Worked arithmetic (reproducible by hand)

**Start of retirement (A1):** 640,000 × 1.04^7 = 640,000 × 1.3159317792 = 842,196.34; + 160,000 = 1,002,196.34.

**Adjustment cost:** 0.1% × 200,000 = 200.00. Cash 160,000 + 200,000 − 200 = 359,800.00. Equity 842,196.34 − 200,000 = 642,196.34. Total 1,001,996.34.

**Current base, year 1:** withdrawal 48,000 all from cash → cash 160,000 − 48,000 = 112,000.00; equity untouched 842,196.34; growth 842,196.34 × 0.04 = 33,687.85; end = 112,000.00 + 842,196.34 + 33,687.85 = 987,884.19.

**Current base, year 4 (first year cash is insufficient):** withdrawal 50,937.98; cash available 13,100.80 → cash used 13,100.80, cash = 0; equity sold = 50,937.98 − 13,100.80 = 37,837.18; equity 947,356.34 − 37,837.18 = 909,519.16; growth 909,519.16 × 0.04 = 36,380.77; end = 909,519.16 + 36,380.77 = 945,899.93.

**Current stress, year 1:** withdrawal 48,000 from cash → cash 112,000.00; equity 842,196.34 × (1 − 0.20) = 673,757.07, i.e. growth = −168,439.27; end = 112,000.00 + 673,757.07 = 785,757.07.

**Current stress, year 20 (depletion):** start 64,540.27; withdrawal 69,926.94 > 64,540.27 → the money runs out in year 20. (Year 19 check: 130,613.77 − 68,555.82 = 62,057.95; ×1.04 = 64,540.27.)

**Adjusted base, year 8 (first year cash is insufficient):** withdrawal 55,136.91; cash 2,954.40 → cash used 2,954.40; equity sold 52,182.51; equity 845,086.57 − 52,182.51 = 792,904.06; growth 31,716.16; end = 824,620.22.

**Adjusted stress, year 21 (depletion):** start 22,288.03; withdrawal 71,325.48 > 22,288.03 → runs out in year 21. (Year 20 check: 91,357.74 − 69,926.94 = 21,430.80; ×1.04 = 22,288.03.)

**Cross-check, current base, closed form:** equity at end of year 10 = 820,898.75; 820,898.75 × 1.04^15 − Σ(t=11..25) W_t × 1.04^(26−t) = 1,478,392 − 1,384,618 ≈ 93,774, versus 93,775.99 stepwise (difference is rounding, A6). ✔

## 11. What the numbers say (research view, not advice)

- **Withdrawal rate.** Year-1 withdrawal of 48,000 on 1,002,196.34 = **4.79%**; by year 10 it is 57,364.44 on 820,898.75 = **6.99%** of the then-balance. A 4% equity return only just funds a 4.79% withdrawal that also grows 2% a year: the plan is **marginal, not impossible** (risk review, I8 — an earlier draft said "cannot fund", which was too strong). The base case survives because the starting rate is close to the return; the margin is thin and the pot is nearly exhausted by year 25.
- **Sequence risk is the binding constraint.** The same portfolio that ends year 25 with 93,776 in the base case runs out in year 20 under a single −20% first-year fall. The stress case is a scenario, not a forecast.
- **What the adjustment changes.** Moving 200,000 to cash means no equity is sold in years 1–7 in either case, so the stress case's damaged equity base is not also being drawn down. It delays depletion in the stress case from year 20 to year 21 and lifts the year-10 stress balance from 533,208.84 to 552,050.44. The cost is real: in the base case the ending balance falls from 93,775.99 to 4,670.08, because 200,000 sits at 0% instead of 4% for the years it is not needed. **The adjustment buys roughly one extra year of stress survival and a shallower stress drawdown, at the price of most of the base-case cushion. It does not make the plan safe.**
- **The real lever is the withdrawal, not the mix.** Total withdrawals of 1,537,454 against a 1,002,196 portfolio require the portfolio to earn its way; no rebalancing of a 4%-return asset can close that gap. A lower starting withdrawal or a shorter escalation would matter more than any single transfer — but the client asked for exactly one adjustment, so only the cash-bucket shift is proposed here.

## 12. Provisional assumptions and open questions (unanswered — not invented)

- **P1 — PROVISIONAL:** HKD 4,000/month (48,000/year) is taken as given but **not confirmed** as the client's final figure. If the true need is lower, the depletion years move later; if higher, earlier.
- **P2 — PROVISIONAL:** The client's **loss tolerance is unconfirmed**. The −20% first-year fall is the client's own scenario, not evidence of tolerance. Whether a 20% equity fall would cause the client to abandon the plan is unknown and is not modelled.
- **P3 — PROVISIONAL:** The 2% escalation is the client's stated inflation assumption; no outside inflation data was used.
- **P4 — PROVISIONAL:** The 7-year pre-retirement period assumes no contributions and no withdrawals (A1); the client says the portfolio will not be added to, which is consistent, but this was not separately confirmed.
- **P5 — PROVISIONAL:** The adjustment is assumed to be executed at the start of retirement year 1 (A4). Executing it today would cost more, because the moved 200,000 would forgo seven years of 4% growth (200,000 × 1.04^7 = 263,186.36, i.e. about 63,186 of forgone growth plus the 200 transfer cost).
- **Open question for the client:** is 48,000/year the minimum need or the target? And what fall in portfolio value would make the client stop following the plan? Both are recorded as unanswered; no answer has been assumed.

---

*Simulation only. No trades executed, no orders placed, no execution or performance claimed. All figures derive solely from the client's stated inputs and the labelled assumptions A1–A11. The stress case is a scenario, not a forecast.*

