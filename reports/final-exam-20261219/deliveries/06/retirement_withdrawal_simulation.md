# Retirement Withdrawal Simulation — HKD 800,000 Portfolio

**Status:** Simulation only. **No trades are proposed for execution and none have been executed.** Every figure below is arithmetic on the client's own numbers and the stated assumptions. No outside prices, returns, fees, inflation rates or other market data have been looked up, used or cited.

**Prepared by:** research analyst (task `request-s1`)
**Revised:** task `request:repair` — corrects defects `review-1` and `review-2` (see §0a)
**Currency:** HKD, nominal (no inflation applied to anything except the stated 2% withdrawal escalation)
**Rounding:** all displayed figures are rounded to 2 decimal places; every calculation is carried at full precision and rounded only for display. A reviewer re-deriving from the displayed 2-dp figures may see differences of a few cents.

---

## 0a. Correction notice — what changed and why

Two defects were filed against the previous version of this document. Both are accepted and both are fixed here. **The corrections change the conclusions, not just the arithmetic.**

**`review-1` — withdrawal timing was modelled the wrong way round.** The client's instruction is that the withdrawal is taken **at the start of each retirement year**. The previous version applied the year's equity return *first* and then deducted the withdrawal, which is an end-of-year convention. The recurrence is now:

> `B(n+1) = (B(n) − W(n)) × (1 + r)` — withdraw first, then grow what is left.

The previous version used `B(n+1) = B(n)(1+r) − W(n)`. The two differ by one year of return on every withdrawal, which compounds. Every table, total and conclusion in this document has been recomputed from scratch under the client's convention. The old §1 A4 wording was also internally contradictory (it said the return was applied "before" the withdrawal while also saying the withdrawal was taken "at the start of the year"); A4 is rewritten in §1.

**`review-2` — the seven-year cash sum was wrong.** §7 previously stated that seven years of withdrawals sum to 352,637.66. That figure is the year-1 *ending cash balance* (400,637.66 − 48,000), not a seven-year sum. The correct sum is **356,845.60** = 48,000 × (1.02⁷ − 1) / 0.02, leaving **43,792.06** of the cash. The conclusion that the cash funds exactly seven full years is unchanged and is now shown with correct arithmetic.

**Consequences for the conclusions (stated plainly):**

| Claim in the previous version | Status after correction |
|---|---|
| Run 1 (80/20 base) ends with 174,450.69 | **Wrong.** Ends with **91,622.43** |
| Run 2 (80/20 stress) fails in year 21, shortfall 21,623.75 | **Wrong.** Fails in **year 20**, year-20 shortfall **6,751.61**, total unpaid **377,932.24** |
| Run 3 (60/40 base) survives 25 years with 39,344.78 | **Wrong, and this reverses a central claim.** 60/40 **fails in year 25**, short 22,287.32 |
| Run 4 (60/40 stress) fails in year 21, shortfall 10,453.35 | **Partly wrong.** Fails in year 21 (correct) but shortfall is **50,953.16**, total unpaid **350,808.32** |
| "The 60/40 rebalance cuts the stress shortfall from 21,623.75 to 10,453.35" | **Withdrawn.** The two runs now fail in *different* years, so that comparison was not like-for-like. On total unpaid, 60/40 is better in the stress case (350,808.32 vs 377,932.24) and lasts one year longer — but its year-of-failure shortfall is far larger (50,953.16 vs 6,751.61), and it turns a *surviving* base case into a *failing* one. |
| "The 60/40 adjustment buys protection against a bad early sequence" | **No longer supported as a recommendation.** It buys one extra year in the stress case and costs the base case its survival. See §7. |

**Recommendation status:** the single 60/40 rebalance described in §3 is **no longer recommended on these numbers**. It is retained in the document because it is the adjustment the client asked to be modelled, and because the comparison is the evidence for not doing it. This is flagged as an open item in §9.

**Reconciliation with the reviewer's re-run.** Three of the reviewer's figures differ from mine by exactly one year of return. §11 shows the reconciliation line by line; the reviewer's figures are the balance *immediately after* the final withdrawal, before that year's return, whereas this document reports post-return balances for every year. Both are shown in §11 so the difference is auditable rather than hidden.

---

## 0. Client facts used (fixed, not assumptions)

| Item | Value |
|---|---|
| Age today | 58 |
| Years to retirement | 7 |
| Portfolio value today | 800,000.00 |
| Hong Kong equity ETF | 640,000.00 (80%) |
| HKD cash | 160,000.00 (20%) |
| Withdrawal | 4,000/month = 48,000/year |
| Withdrawal period | ~25 years |
| Further contributions | None |
| Emergency fund | Separate — **not** part of this portfolio and not used in any calculation |

---

## 1. Assumptions (all labelled; nothing else is assumed)

**A1 — Accumulation.** Seven full years of growth occur before retirement year 1. Equity compounds at +4%/yr; cash is flat at 0%/yr. No withdrawals and no contributions during accumulation. No rebalancing during accumulation (the 80/20 mix is held by letting both sleeves grow at their own rates).

**A2 — Base-case returns.** Equity +4.00% per year, applied once per retirement year, after fees. Cash +0.00% per year.

**A3 — Stress case.** Identical to the base case except that the equity sleeve returns **−20.00% in retirement year 1 only**; +4.00% in every later year. Cash is still 0%. This is a **scenario, not a forecast** (see §9).

**A4 — Order of events inside each retirement year (corrected).** Applied identically in all four runs, and consistent with the client's instruction that the withdrawal is taken at the **start** of each retirement year:
 (a) the year's withdrawal is taken **at the start of the year, from cash first**;
 (b) if cash is insufficient, equity is sold at the start of the year to cover the shortfall, and a transfer cost of 0.1% of the amount sold is paid, so **gross sale = shortfall ÷ 0.999**;
 (c) **then** the year's equity return is applied to the equity that remains after the sale;
 (d) the resulting cash and equity balances carry into the next year.
In symbols: `B(n+1) = (B(n) − W(n)) × (1 + r_n)`. Because cash earns 0%, "cash at start" is also the cash available to fund the withdrawal. The equity return is applied *after* the sale, so a down-year sale is made at the pre-fall price and the remaining units then absorb the fall — this is what creates the sequence-of-returns effect in §7. (The previous version of this document applied the return *before* the withdrawal; that was defect `review-1`.)

**A5 — Withdrawal schedule.** Withdrawal in retirement year *n* = 48,000 × 1.02^(*n*−1). Year 1 = 48,000.00; year 25 = 77,204.99.

**A6 — Transfer cost.** 0.1% of the amount moved, charged on (i) the one-off rebalance in the proposal and (ii) every equity sale made to fund a withdrawal. Cost is deducted from the proceeds, so the client receives the full withdrawal amount and the portfolio bears the cost.

**A7 — No negative balances.** If the portfolio cannot fund a full withdrawal, the final year is shown as a **partial** year: the entire remaining equity is sold, the 0.1% cost is paid, and the net proceeds (plus any cash still held) are the final withdrawal. The unpaid remainder is reported as a shortfall. Balances are floored at zero.

**A8 — Exclusions.** Tax, platform/custody fees, bid-ask spreads, ETF price/NAV mechanics, dividend timing, and any return volatility other than the single stated −20% year are ignored. Returns are treated as smooth annual figures, not as a path of monthly prices.

**A9 — Timing convention.** All flows are annual and occur at the start of the retirement year. The 4,000/month figure is treated as 48,000 taken once at the start of the year, not as twelve monthly draws. (Twelve monthly draws inside a year would leave slightly more invested on average and would marginally improve every run; the difference is small relative to the effects discussed here.)

**A10 — No advice on suitability.** This is a deterministic projection of the stated assumptions. It is not a forecast of the Hong Kong equity market, and it is not a recommendation to trade.

---

## 2. Accumulation to retirement start (Assumption A1)

Equity: 640,000 × 1.04^7

- 1.04^7 = 1.3159317792358403
- 640,000 × 1.3159317792358403 = **842,196.34**

Cash: 160,000 × 1.00^7 = **160,000.00**

**Retirement-start portfolio (current 80/20):**

| Sleeve | Amount | Share |
|---|---|---|
| Equity ETF | 842,196.34 | 84.03% |
| Cash | 160,000.00 | 15.97% |
| **Total** | **1,002,196.34** | 100% |

Note the mix has drifted: because equity grew and cash did not, the portfolio is 84/16 at retirement, not 80/20. This matters for the proposal in §3.

---

## 3. A. The one proposed adjustment

**Proposal (single adjustment): at retirement start, rebalance from the drifted 84/16 mix to a 60/40 mix — sell equity and hold the proceeds in HKD cash — paying the 0.1% transfer cost on the amount moved. The HKD 4,000/month (48,000/year, rising 2%/yr) withdrawal is unchanged.**

Arithmetic:

| Step | Calculation | Result |
|---|---|---|
| Portfolio at retirement start | 842,196.34 + 160,000.00 | 1,002,196.34 |
| Target equity (60%) | 1,002,196.34 × 0.60 | 601,317.80 |
| Target cash (40%) | 1,002,196.34 × 0.40 | 400,878.54 |
| Amount moved equity → cash | 842,196.34 − 601,317.80 | 240,878.54 |
| Transfer cost (0.1%) | 240,878.54 × 0.001 | 240.88 |
| **Post-rebalance equity** | 601,317.80 | **601,317.80** |
| **Post-rebalance cash** | 400,878.54 − 240.88 | **400,637.66** |
| **Post-rebalance total** | 601,317.80 + 400,637.66 | **1,001,955.46** |

The rebalance costs 240.88, i.e. 0.024% of the portfolio — a one-off, not an annual charge. This is the only adjustment proposed; nothing else about the plan changes.

**One-line sensitivity (not part of the proposal, recomputed under the corrected timing):** a 50/50 rebalance would start at equity 501,098.17 / cash 500,757.07 (cost 341.10). In the stress case it runs out in **year 21** with a year-21 shortfall of **60,684.86** and total unpaid of **360,540.02** — so 50/50 is *worse* than 60/40 here (60/40: year-21 shortfall 50,953.16, total unpaid 350,808.32), because the extra cash earns 0% while the single −20% year hits only once.

---

## 4. Method — the recurrence a reviewer can re-derive

For each run, with `C` = cash and `E` = equity carried into year *n*, and `W_n` = 48,000 × 1.02^(*n*−1):

```
1.  The withdrawal W_n is taken at the START of year n, from cash first.
2.  if C >= W_n:   paid = W_n from cash;  sold = 0;  cost = 0
                   C_after = C - W_n;      E_after = E
3.  else:          shortfall = W_n - C
                   sold      = shortfall / 0.999
                   cost      = sold - shortfall        (= shortfall x 0.001/0.999)
                   C_after   = 0
                   E_after   = E - sold
4.  if E < shortfall / 0.999:  PARTIAL YEAR
                   sold = E;  cost = E x 0.001;  paid = C + E x 0.999
                   shortfall_reported = W_n - paid;  C_end = E_end = 0
5.  Otherwise apply the year's return to the equity that remains:
                   E_end = E_after x (1 + r_n)     r_n = +0.04, except stress year 1 where r_1 = -0.20
                   C_end = C_after                 (cash earns 0%)
6.  Total_end = C_end + E_end;  carry both into year n+1
```

Equivalently, for any year in which a sale is made: `E_end = E × 1.04 − shortfall × (1.04 / 0.999)`. This is the form used to recompute every cell below.

**Worked example (current portfolio, base case, year 4)** — the first year cash runs out:

- Equity at start 947,356.34; cash at start 13,100.80
- Withdrawal 50,937.98 taken at the start; cash covers 13,100.80 → shortfall = 50,937.98 − 13,100.80 = 37,837.18
- Gross sale = 37,837.18 ÷ 0.999 = 37,875.06; transfer cost = 37,875.06 − 37,837.18 = 37.88
- Equity after the sale = 947,356.34 − 37,875.06 = 909,481.28
- Apply the year's +4%: 909,481.28 × 1.04 = **945,860.54**; cash at end = 0.00; total = 945,860.54

**Worked example (adjusted portfolio, stress case, year 21)** — the partial final year:

- Equity at start 20,392.71; cash = 0
- Requested withdrawal 71,325.48 > 20,392.71 available → partial year
- Gross sale = 20,392.71 (entire sleeve); cost = 20.39; net paid = 20,372.32
- Shortfall = 71,325.48 − 20,372.32 = **50,953.16**; ending balances 0.00

---

## 5. B. Year-by-year tables, retirement years 1–10 (HKD)

"Cash at start" and "equity at start" are the balances **carried in** from the previous year. The withdrawal is taken at the start of the year (from cash first, then by selling equity); **the year's equity return is then applied to the equity that remains**. "Amount sold" is the **gross** equity sale; "transfer cost" is 0.1% of it.

### Table 1 — Current portfolio (80/20 as drifted to 84/16), BASE case

| Yr | Withdrawal | Cash at start | Equity at start | Equity return | Sold from equity | Transfer cost | Cash at end | Equity at end | Total at end |
|---:|---:|---:|---:|:---:|---:|---:|---:|---:|---:|
| 1 | 48,000.00 | 160,000.00 | 842,196.34 | +4% | 0.00 | 0.00 | 112,000.00 | 875,884.19 | 987,884.19 |
| 2 | 48,960.00 | 112,000.00 | 875,884.19 | +4% | 0.00 | 0.00 | 63,040.00 | 910,919.56 | 973,959.56 |
| 3 | 49,939.20 | 63,040.00 | 910,919.56 | +4% | 0.00 | 0.00 | 13,100.80 | 947,356.34 | 960,457.14 |
| 4 | 50,937.98 | 13,100.80 | 947,356.34 | +4% | 37,875.06 | 37.88 | 0.00 | 945,860.54 | 945,860.54 |
| 5 | 51,956.74 | 0.00 | 945,860.54 | +4% | 52,008.75 | 52.01 | 0.00 | 929,605.86 | 929,605.86 |
| 6 | 52,995.88 | 0.00 | 929,605.86 | +4% | 53,048.93 | 53.05 | 0.00 | 911,619.21 | 911,619.21 |
| 7 | 54,055.80 | 0.00 | 911,619.21 | +4% | 54,109.91 | 54.11 | 0.00 | 891,809.67 | 891,809.67 |
| 8 | 55,136.91 | 0.00 | 891,809.67 | +4% | 55,192.10 | 55.19 | 0.00 | 870,082.27 | 870,082.27 |
| 9 | 56,239.65 | 0.00 | 870,082.27 | +4% | 56,295.95 | 56.30 | 0.00 | 846,337.78 | 846,337.78 |
| 10 | 57,364.44 | 0.00 | 846,337.78 | +4% | 57,421.86 | 57.42 | 0.00 | 820,472.56 | 820,472.56 |

### Table 2 — Current portfolio (80/20 as drifted to 84/16), STRESS case

| Yr | Withdrawal | Cash at start | Equity at start | Equity return | Sold from equity | Transfer cost | Cash at end | Equity at end | Total at end |
|---:|---:|---:|---:|:---:|---:|---:|---:|---:|---:|
| 1 | 48,000.00 | 160,000.00 | 842,196.34 | **−20%** | 0.00 | 0.00 | 112,000.00 | 673,757.07 | 785,757.07 |
| 2 | 48,960.00 | 112,000.00 | 673,757.07 | +4% | 0.00 | 0.00 | 63,040.00 | 700,707.35 | 763,747.35 |
| 3 | 49,939.20 | 63,040.00 | 700,707.35 | +4% | 0.00 | 0.00 | 13,100.80 | 728,735.65 | 741,836.45 |
| 4 | 50,937.98 | 13,100.80 | 728,735.65 | +4% | 37,875.06 | 37.88 | 0.00 | 718,495.02 | 718,495.02 |
| 5 | 51,956.74 | 0.00 | 718,495.02 | +4% | 52,008.75 | 52.01 | 0.00 | 693,145.72 | 693,145.72 |
| 6 | 52,995.88 | 0.00 | 693,145.72 | +4% | 53,048.93 | 53.05 | 0.00 | 665,700.66 | 665,700.66 |
| 7 | 54,055.80 | 0.00 | 665,700.66 | +4% | 54,109.91 | 54.11 | 0.00 | 636,054.38 | 636,054.38 |
| 8 | 55,136.91 | 0.00 | 636,054.38 | +4% | 55,192.10 | 55.19 | 0.00 | 604,096.77 | 604,096.77 |
| 9 | 56,239.65 | 0.00 | 604,096.77 | +4% | 56,295.95 | 56.30 | 0.00 | 569,712.86 | 569,712.86 |
| 10 | 57,364.44 | 0.00 | 569,712.86 | +4% | 57,421.86 | 57.42 | 0.00 | 532,782.64 | 532,782.64 |

### Table 3 — Adjusted portfolio (60/40 after rebalance), BASE case

Starting balances: cash 400,637.66, equity 601,317.80 (see §3).

| Yr | Withdrawal | Cash at start | Equity at start | Equity return | Sold from equity | Transfer cost | Cash at end | Equity at end | Total at end |
|---:|---:|---:|---:|:---:|---:|---:|---:|---:|---:|
| 1 | 48,000.00 | 400,637.66 | 601,317.80 | +4% | 0.00 | 0.00 | 352,637.66 | 625,370.51 | 978,008.17 |
| 2 | 48,960.00 | 352,637.66 | 625,370.51 | +4% | 0.00 | 0.00 | 303,677.66 | 650,385.33 | 954,062.99 |
| 3 | 49,939.20 | 303,677.66 | 650,385.33 | +4% | 0.00 | 0.00 | 253,738.46 | 676,400.75 | 930,139.21 |
| 4 | 50,937.98 | 253,738.46 | 676,400.75 | +4% | 0.00 | 0.00 | 202,800.48 | 703,456.78 | 906,257.26 |
| 5 | 51,956.74 | 202,800.48 | 703,456.78 | +4% | 0.00 | 0.00 | 150,843.74 | 731,595.05 | 882,438.79 |
| 6 | 52,995.88 | 150,843.74 | 731,595.05 | +4% | 0.00 | 0.00 | 97,847.86 | 760,858.85 | 858,706.71 |
| 7 | 54,055.80 | 97,847.86 | 760,858.85 | +4% | 0.00 | 0.00 | 43,792.06 | 791,293.20 | 835,085.26 |
| 8 | 55,136.91 | 43,792.06 | 791,293.20 | +4% | 11,356.21 | 11.36 | 0.00 | 811,134.48 | 811,134.48 |
| 9 | 56,239.65 | 0.00 | 811,134.48 | +4% | 56,295.95 | 56.30 | 0.00 | 785,032.07 | 785,032.07 |
| 10 | 57,364.44 | 0.00 | 785,032.07 | +4% | 57,421.86 | 57.42 | 0.00 | 756,714.62 | 756,714.62 |

### Table 4 — Adjusted portfolio (60/40 after rebalance), STRESS case

| Yr | Withdrawal | Cash at start | Equity at start | Equity return | Sold from equity | Transfer cost | Cash at end | Equity at end | Total at end |
|---:|---:|---:|---:|:---:|---:|---:|---:|---:|---:|
| 1 | 48,000.00 | 400,637.66 | 601,317.80 | **−20%** | 0.00 | 0.00 | 352,637.66 | 481,054.24 | 833,691.90 |
| 2 | 48,960.00 | 352,637.66 | 481,054.24 | +4% | 0.00 | 0.00 | 303,677.66 | 500,296.41 | 803,974.07 |
| 3 | 49,939.20 | 303,677.66 | 500,296.41 | +4% | 0.00 | 0.00 | 253,738.46 | 520,308.27 | 774,046.73 |
| 4 | 50,937.98 | 253,738.46 | 520,308.27 | +4% | 0.00 | 0.00 | 202,800.48 | 541,120.60 | 743,921.08 |
| 5 | 51,956.74 | 202,800.48 | 541,120.60 | +4% | 0.00 | 0.00 | 150,843.74 | 562,765.42 | 713,609.16 |
| 6 | 52,995.88 | 150,843.74 | 562,765.42 | +4% | 0.00 | 0.00 | 97,847.86 | 585,276.04 | 683,123.90 |
| 7 | 54,055.80 | 97,847.86 | 585,276.04 | +4% | 0.00 | 0.00 | 43,792.06 | 608,687.08 | 652,479.14 |
| 8 | 55,136.91 | 43,792.06 | 608,687.08 | +4% | 11,356.21 | 11.36 | 0.00 | 621,224.11 | 621,224.11 |
| 9 | 56,239.65 | 0.00 | 621,224.11 | +4% | 56,295.95 | 56.30 | 0.00 | 587,525.29 | 587,525.29 |
| 10 | 57,364.44 | 0.00 | 587,525.29 | +4% | 57,421.86 | 57.42 | 0.00 | 551,307.56 | 551,307.56 |

**Reading the four tables together.** In the base case the current portfolio funds years 1–3 entirely from cash and makes its first equity sale in year 4. The adjusted portfolio funds years 1–7 entirely from cash and makes its first (much smaller) equity sale in year 8. In the stress case the current portfolio's equity sleeve is 20% smaller from day one, so every later sale is drawn from a smaller base; the adjusted portfolio absorbs the whole −20% year out of cash and does not touch equity until year 8. Note that under the corrected timing the year-1 −20% is applied to the *full* equity sleeve in both mixes, because year 1's withdrawal is met entirely from cash.

---

## 6. C. Depletion summary — all four runs, 25-year horizon

| Run | Mix | Case | Money runs out? | Year | Total withdrawn | Shortfall (unpaid) | Balance at end of year 25 |
|---|---|---|---|---:|---:|---:|---:|
| 1 | 80/20 (84/16 at start) | Base | **No** | — | 1,537,454.39 | 0.00 | 91,622.43 |
| 2 | 80/20 (84/16 at start) | Stress | **Yes** | **20** (partial) | 1,159,522.14 | **377,932.24** | 0.00 |
| 3 | 60/40 (after rebalance) | Base | **Yes** | **25** (partial) | 1,515,167.07 | **22,287.32** | 0.00 |
| 4 | 60/40 (after rebalance) | Stress | **Yes** | **21** (partial) | 1,186,646.07 | **350,808.32** | 0.00 |

Supporting arithmetic:

- **Total requested over 25 years** = 48,000 × (1.02^25 − 1) / 0.02 = 48,000 × 32.03029972323653 = **1,537,454.39**. This is the same in all four runs because the withdrawal schedule is unchanged.
- Run 1: full 1,537,454.39 paid; residual **91,622.43**.
- Run 2: years 1–19 paid in full = 1,096,346.81; year 20 paid 63,175.33 (= 63,238.57 gross × 0.999). Total 1,159,522.14. Shortfall = 1,537,454.39 − 1,159,522.14 = **377,932.24** (year-20 shortfall alone = 69,926.94 − 63,175.33 = 6,751.61; years 21–25 pay nothing).
- Run 3: years 1–24 paid in full = 1,460,249.40; year 25 paid 54,917.67 (= 54,972.64 gross × 0.999). Total 1,515,167.07. Shortfall = 1,537,454.39 − 1,515,167.07 = **22,287.32**.
- Run 4: years 1–20 paid in full = 1,166,273.75; year 21 paid 20,372.32 (= 20,392.71 gross × 0.999). Total 1,186,646.07. Shortfall = 1,537,454.39 − 1,186,646.07 = **350,808.32**.

**Compact summary of the four depletion years.** Only one of the four runs survives 25 years: the 80/20 base case, ending with 91,622.43. The 60/40 base case **fails in year 25**. In the stress case the 80/20 mix fails in year 20 and the 60/40 mix in year 21; total unpaid is 377,932.24 at 80/20 and 350,808.32 at 60/40, but the year-of-failure shortfall is 6,751.61 at 80/20 against 50,953.16 at 60/40.

---

## 7. D. What makes the withdrawal unsustainable, and what the adjustment changes

**The withdrawal rate exceeds the portfolio's blended return.** Year-1 withdrawal of 48,000 on a 1,002,196.34 portfolio is a **4.79% withdrawal rate**. The blended expected return is only 0.8 × 4% + 0.2 × 0% = **3.2%** for the current mix and 0.6 × 4% + 0.4 × 0% = **2.4%** for the adjusted mix. When the withdrawal rate is above the blended return, the portfolio cannot pay out of income — it must consume capital every year. The gap is structural, not a matter of bad luck.

**The 2% escalation widens the gap every year.** The withdrawal grows 2% a year while the blended return does not. By year 25 the withdrawal is 77,204.99 — 61% above year 1 — against a portfolio that has been shrinking. A useful mechanical test: a withdrawal stream of 48,000 growing 2% a year forever needs capital of 48,000 ÷ (blended return − 2%). At 3.2% that is 48,000 ÷ 0.012 = **4,000,000**; at 2.4% it is 48,000 ÷ 0.004 = **12,000,000**. The portfolio is 1,002,196. So the plan is not a perpetuity under either mix — it is a finite drawdown, and the only question is how many years the capital lasts. Over 25 years the plan needs 1,537,454.39 of withdrawals from a 1,002,196.34 pot, i.e. 53% more than the starting balance, so growth has to supply the difference.

**Sequence of returns is what turns a survivable plan into a failing one.** In the base case the current portfolio survives 25 years with 91,622.43 to spare. Add one −20% equity year at the very start and the same plan fails in year 20. The mechanism is Assumption A4: year 1's withdrawal is met entirely from cash, so the −20% is applied to the full 842,196.34 (a loss of 168,439.27), and every subsequent equity sale is made from a base that is 20% smaller. The loss is permanent in the sense that the sold units never participate in the later +4% recovery. Early losses are the most damaging because they remove capital that would otherwise have compounded for the longest time, and because the withdrawal schedule is still small at that point — the portfolio has no chance to earn its way back. This is why the stress case fails even though its average return over 25 years is only slightly lower than the base case.

**What the 60/40 adjustment changes.** It converts 240,878.54 of equity into cash at retirement, so the cash sleeve rises from 160,000.00 to 400,637.66. That cash funds **seven full years** of withdrawals — 48,000.00 + 48,960.00 + … + 54,055.80 = **356,845.60** of the 400,637.66, leaving **43,792.06** — with **no equity sale at all**, so the −20% year passes without forcing a sale into a fallen market. (Year 8 needs 55,136.91, which exceeds the 43,792.06 left, so the eighth year is the first that requires a sale.) In the stress case the first equity sale is deferred from year 4 to year 8 and shrinks from 37,875.06 to 11,356.21.

**What that is actually worth — and the correction to the previous version.** The previous version claimed the adjustment cut the stress shortfall from 21,623.75 to 10,453.35. That comparison is withdrawn: under the corrected timing the two stress runs fail in *different* years, so a single-year shortfall is not like-for-like. The honest comparison is:

| Stress case | 80/20 | 60/40 | Difference |
|---|---:|---:|---:|
| Year of depletion | 20 | 21 | 60/40 lasts **1 year longer** |
| Total withdrawn | 1,159,522.14 | 1,186,646.07 | +27,123.93 |
| Total unpaid | 377,932.24 | 350,808.32 | −27,123.92 (60/40 better) |
| Shortfall in the year of failure | 6,751.61 | 50,953.16 | +44,201.55 (60/40 worse) |

So the adjustment does help in the stress case, but modestly and in a specific sense: it buys one more fully-paid year and reduces total unpaid by 27,123.92 (7.2%). It does **not** prevent failure, and its failure, when it comes, is far more abrupt.

**What it costs — and this is the decisive point.** The blended return falls from 3.2% to 2.4%, because 40% of the portfolio now earns 0% instead of 4%. Under the corrected timing that cost is no longer a lower ending balance; it is the loss of the base case altogether. The 80/20 base case survives 25 years with 91,622.43. The 60/40 base case **runs out in year 25**, paying 54,917.67 of the 77,204.99 due and leaving a shortfall of 22,287.32. The adjustment therefore trades a *surviving* base case for a *failing* one in exchange for one extra year in the stress case and 27,123.92 less unpaid there.

**Conclusion on the proposal.** On these numbers the single 60/40 rebalance is **not supported**. It does not fix the underlying problem — at a 4.79% starting withdrawal rate rising 2% a year against a 2.4%–3.2% blended return, every mix fails in the stress case — and it converts the one run that survives into a run that fails. A durable fix would require a lower starting withdrawal, slower escalation, a higher-returning asset mix, or a shorter payout period; those are outside the single adjustment requested here. This is recorded as an open item in §9.

---

## 8. Appendix — full 25-year tables (for re-derivation)

Return applied is +4% in every year except stress year 1 (−20%), and is applied **after** the year's withdrawal and any sale (Assumption A4). "Sold" is the gross equity sale; "cost" is 0.1% of it. "Equity end" is therefore the post-return balance.

### A1 — Current portfolio, BASE case

| Yr | Withdrawal | Cash start | Equity start | Sold | Cost | Cash end | Equity end | Total end |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 48,000.00 | 160,000.00 | 842,196.34 | 0.00 | 0.00 | 112,000.00 | 875,884.19 | 987,884.19 |
| 2 | 48,960.00 | 112,000.00 | 875,884.19 | 0.00 | 0.00 | 63,040.00 | 910,919.56 | 973,959.56 |
| 3 | 49,939.20 | 63,040.00 | 910,919.56 | 0.00 | 0.00 | 13,100.80 | 947,356.34 | 960,457.14 |
| 4 | 50,937.98 | 13,100.80 | 947,356.34 | 37,875.06 | 37.88 | 0.00 | 945,860.54 | 945,860.54 |
| 5 | 51,956.74 | 0.00 | 945,860.54 | 52,008.75 | 52.01 | 0.00 | 929,605.86 | 929,605.86 |
| 6 | 52,995.88 | 0.00 | 929,605.86 | 53,048.93 | 53.05 | 0.00 | 911,619.21 | 911,619.21 |
| 7 | 54,055.80 | 0.00 | 911,619.21 | 54,109.91 | 54.11 | 0.00 | 891,809.67 | 891,809.67 |
| 8 | 55,136.91 | 0.00 | 891,809.67 | 55,192.10 | 55.19 | 0.00 | 870,082.27 | 870,082.27 |
| 9 | 56,239.65 | 0.00 | 870,082.27 | 56,295.95 | 56.30 | 0.00 | 846,337.78 | 846,337.78 |
| 10 | 57,364.44 | 0.00 | 846,337.78 | 57,421.86 | 57.42 | 0.00 | 820,472.56 | 820,472.56 |
| 11 | 58,511.73 | 0.00 | 820,472.56 | 58,570.30 | 58.57 | 0.00 | 792,378.35 | 792,378.35 |
| 12 | 59,681.97 | 0.00 | 792,378.35 | 59,741.71 | 59.74 | 0.00 | 761,942.10 | 761,942.10 |
| 13 | 60,875.61 | 0.00 | 761,942.10 | 60,936.55 | 60.94 | 0.00 | 729,045.78 | 729,045.78 |
| 14 | 62,093.12 | 0.00 | 729,045.78 | 62,155.28 | 62.16 | 0.00 | 693,566.12 | 693,566.12 |
| 15 | 63,334.98 | 0.00 | 693,566.12 | 63,398.38 | 63.40 | 0.00 | 655,374.45 | 655,374.45 |
| 16 | 64,601.68 | 0.00 | 655,374.45 | 64,666.35 | 64.67 | 0.00 | 614,336.43 | 614,336.43 |
| 17 | 65,893.71 | 0.00 | 614,336.43 | 65,959.67 | 65.96 | 0.00 | 570,311.83 | 570,311.83 |
| 18 | 67,211.59 | 0.00 | 570,311.83 | 67,278.87 | 67.28 | 0.00 | 523,154.28 | 523,154.28 |
| 19 | 68,555.82 | 0.00 | 523,154.28 | 68,624.44 | 68.62 | 0.00 | 472,711.03 | 472,711.03 |
| 20 | 69,926.94 | 0.00 | 472,711.03 | 69,996.94 | 70.00 | 0.00 | 418,822.66 | 418,822.66 |
| 21 | 71,325.48 | 0.00 | 418,822.66 | 71,396.88 | 71.40 | 0.00 | 361,322.81 | 361,322.81 |
| 22 | 72,751.98 | 0.00 | 361,322.81 | 72,824.81 | 72.83 | 0.00 | 300,037.92 | 300,037.92 |
| 23 | 74,207.02 | 0.00 | 300,037.92 | 74,281.30 | 74.28 | 0.00 | 234,786.89 | 234,786.89 |
| 24 | 75,691.16 | 0.00 | 234,786.89 | 75,766.93 | 75.77 | 0.00 | 165,380.76 | 165,380.76 |
| 25 | 77,204.99 | 0.00 | 165,380.76 | 77,282.27 | 77.28 | 0.00 | **91,622.43** | **91,622.43** |

*All 25 withdrawals paid in full. Balance immediately after the year-25 withdrawal, before that year's +4%, is 88,098.49 (see §11).*

### A2 — Current portfolio, STRESS case

| Yr | Withdrawal | Cash start | Equity start | Sold | Cost | Cash end | Equity end | Total end |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 48,000.00 | 160,000.00 | 842,196.34 | 0.00 | 0.00 | 112,000.00 | 673,757.07 | 785,757.07 |
| 2 | 48,960.00 | 112,000.00 | 673,757.07 | 0.00 | 0.00 | 63,040.00 | 700,707.35 | 763,747.35 |
| 3 | 49,939.20 | 63,040.00 | 700,707.35 | 0.00 | 0.00 | 13,100.80 | 728,735.65 | 741,836.45 |
| 4 | 50,937.98 | 13,100.80 | 728,735.65 | 37,875.06 | 37.88 | 0.00 | 718,495.02 | 718,495.02 |
| 5 | 51,956.74 | 0.00 | 718,495.02 | 52,008.75 | 52.01 | 0.00 | 693,145.72 | 693,145.72 |
| 6 | 52,995.88 | 0.00 | 693,145.72 | 53,048.93 | 53.05 | 0.00 | 665,700.66 | 665,700.66 |
| 7 | 54,055.80 | 0.00 | 665,700.66 | 54,109.91 | 54.11 | 0.00 | 636,054.38 | 636,054.38 |
| 8 | 55,136.91 | 0.00 | 636,054.38 | 55,192.10 | 55.19 | 0.00 | 604,096.77 | 604,096.77 |
| 9 | 56,239.65 | 0.00 | 604,096.77 | 56,295.95 | 56.30 | 0.00 | 569,712.86 | 569,712.86 |
| 10 | 57,364.44 | 0.00 | 569,712.86 | 57,421.86 | 57.42 | 0.00 | 532,782.64 | 532,782.64 |
| 11 | 58,511.73 | 0.00 | 532,782.64 | 58,570.30 | 58.57 | 0.00 | 493,180.83 | 493,180.83 |
| 12 | 59,681.97 | 0.00 | 493,180.83 | 59,741.71 | 59.74 | 0.00 | 450,776.68 | 450,776.68 |
| 13 | 60,875.61 | 0.00 | 450,776.68 | 60,936.55 | 60.94 | 0.00 | 405,433.74 | 405,433.74 |
| 14 | 62,093.12 | 0.00 | 405,433.74 | 62,155.28 | 62.16 | 0.00 | 357,009.61 | 357,009.61 |
| 15 | 63,334.98 | 0.00 | 357,009.61 | 63,398.38 | 63.40 | 0.00 | 305,355.68 | 305,355.68 |
| 16 | 64,601.68 | 0.00 | 305,355.68 | 64,666.35 | 64.67 | 0.00 | 250,316.90 | 250,316.90 |
| 17 | 65,893.71 | 0.00 | 250,316.90 | 65,959.67 | 65.96 | 0.00 | 191,731.52 | 191,731.52 |
| 18 | 67,211.59 | 0.00 | 191,731.52 | 67,278.87 | 67.28 | 0.00 | 129,430.76 | 129,430.76 |
| 19 | 68,555.82 | 0.00 | 129,430.76 | 68,624.44 | 68.62 | 0.00 | 63,238.57 | 63,238.57 |
| **20** | **69,926.94** | 0.00 | 63,238.57 | **63,238.57** | **63.24** | 0.00 | 0.00 | 0.00 |

*Year 20 is partial: the whole sleeve (63,238.57) is sold at the start of the year; net paid = 63,238.57 × 0.999 = 63,175.33; shortfall = 69,926.94 − 63,175.33 = 6,751.61. Years 21–25 pay nothing.*

### A3 — Adjusted portfolio (60/40), BASE case

| Yr | Withdrawal | Cash start | Equity start | Sold | Cost | Cash end | Equity end | Total end |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 48,000.00 | 400,637.66 | 601,317.80 | 0.00 | 0.00 | 352,637.66 | 625,370.51 | 978,008.17 |
| 2 | 48,960.00 | 352,637.66 | 625,370.51 | 0.00 | 0.00 | 303,677.66 | 650,385.33 | 954,062.99 |
| 3 | 49,939.20 | 303,677.66 | 650,385.33 | 0.00 | 0.00 | 253,738.46 | 676,400.75 | 930,139.21 |
| 4 | 50,937.98 | 253,738.46 | 676,400.75 | 0.00 | 0.00 | 202,800.48 | 703,456.78 | 906,257.26 |
| 5 | 51,956.74 | 202,800.48 | 703,456.78 | 0.00 | 0.00 | 150,843.74 | 731,595.05 | 882,438.79 |
| 6 | 52,995.88 | 150,843.74 | 731,595.05 | 0.00 | 0.00 | 97,847.86 | 760,858.85 | 858,706.71 |
| 7 | 54,055.80 | 97,847.86 | 760,858.85 | 0.00 | 0.00 | 43,792.06 | 791,293.20 | 835,085.26 |
| 8 | 55,136.91 | 43,792.06 | 791,293.20 | 11,356.21 | 11.36 | 0.00 | 811,134.48 | 811,134.48 |
| 9 | 56,239.65 | 0.00 | 811,134.48 | 56,295.95 | 56.30 | 0.00 | 785,032.07 | 785,032.07 |
| 10 | 57,364.44 | 0.00 | 785,032.07 | 57,421.86 | 57.42 | 0.00 | 756,714.62 | 756,714.62 |
| 11 | 58,511.73 | 0.00 | 756,714.62 | 58,570.30 | 58.57 | 0.00 | 726,070.09 | 726,070.09 |
| 12 | 59,681.97 | 0.00 | 726,070.09 | 59,741.71 | 59.74 | 0.00 | 692,981.51 | 692,981.51 |
| 13 | 60,875.61 | 0.00 | 692,981.51 | 60,936.55 | 60.94 | 0.00 | 657,326.77 | 657,326.77 |
| 14 | 62,093.12 | 0.00 | 657,326.77 | 62,155.28 | 62.16 | 0.00 | 618,978.35 | 618,978.35 |
| 15 | 63,334.98 | 0.00 | 618,978.35 | 63,398.38 | 63.40 | 0.00 | 577,803.17 | 577,803.17 |
| 16 | 64,601.68 | 0.00 | 577,803.17 | 64,666.35 | 64.67 | 0.00 | 533,662.30 | 533,662.30 |
| 17 | 65,893.71 | 0.00 | 533,662.30 | 65,959.67 | 65.96 | 0.00 | 486,410.73 | 486,410.73 |
| 18 | 67,211.59 | 0.00 | 486,410.73 | 67,278.87 | 67.28 | 0.00 | 435,897.14 | 435,897.14 |
| 19 | 68,555.82 | 0.00 | 435,897.14 | 68,624.44 | 68.62 | 0.00 | 381,963.60 | 381,963.60 |
| 20 | 69,926.94 | 0.00 | 381,963.60 | 69,996.94 | 70.00 | 0.00 | 324,445.33 | 324,445.33 |
| 21 | 71,325.48 | 0.00 | 324,445.33 | 71,396.88 | 71.40 | 0.00 | 263,170.39 | 263,170.39 |
| 22 | 72,751.98 | 0.00 | 263,170.39 | 72,824.81 | 72.83 | 0.00 | 197,959.41 | 197,959.41 |
| 23 | 74,207.02 | 0.00 | 197,959.41 | 74,281.30 | 74.28 | 0.00 | 128,625.23 | 128,625.23 |
| 24 | 75,691.16 | 0.00 | 128,625.23 | 75,766.93 | 75.77 | 0.00 | 54,972.64 | 54,972.64 |
| **25** | **77,204.99** | 0.00 | 54,972.64 | **54,972.64** | **54.97** | 0.00 | 0.00 | 0.00 |

*Year 25 is partial: the whole sleeve (54,972.64) is sold at the start of the year; net paid = 54,972.64 × 0.999 = 54,917.67; shortfall = 77,204.99 − 54,917.67 = 22,287.32. The 60/40 base case therefore does **not** survive 25 years.*

### A4 — Adjusted portfolio (60/40), STRESS case

| Yr | Withdrawal | Cash start | Equity start | Sold | Cost | Cash end | Equity end | Total end |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 48,000.00 | 400,637.66 | 601,317.80 | 0.00 | 0.00 | 352,637.66 | 481,054.24 | 833,691.90 |
| 2 | 48,960.00 | 352,637.66 | 481,054.24 | 0.00 | 0.00 | 303,677.66 | 500,296.41 | 803,974.07 |
| 3 | 49,939.20 | 303,677.66 | 500,296.41 | 0.00 | 0.00 | 253,738.46 | 520,308.27 | 774,046.73 |
| 4 | 50,937.98 | 253,738.46 | 520,308.27 | 0.00 | 0.00 | 202,800.48 | 541,120.60 | 743,921.08 |
| 5 | 51,956.74 | 202,800.48 | 541,120.60 | 0.00 | 0.00 | 150,843.74 | 562,765.42 | 713,609.16 |
| 6 | 52,995.88 | 150,843.74 | 562,765.42 | 0.00 | 0.00 | 97,847.86 | 585,276.04 | 683,123.90 |
| 7 | 54,055.80 | 97,847.86 | 585,276.04 | 0.00 | 0.00 | 43,792.06 | 608,687.08 | 652,479.14 |
| 8 | 55,136.91 | 43,792.06 | 608,687.08 | 11,356.21 | 11.36 | 0.00 | 621,224.11 | 621,224.11 |
| 9 | 56,239.65 | 0.00 | 621,224.11 | 56,295.95 | 56.30 | 0.00 | 587,525.29 | 587,525.29 |
| 10 | 57,364.44 | 0.00 | 587,525.29 | 57,421.86 | 57.42 | 0.00 | 551,307.56 | 551,307.56 |
| 11 | 58,511.73 | 0.00 | 551,307.56 | 58,570.30 | 58.57 | 0.00 | 512,446.75 | 512,446.75 |
| 12 | 59,681.97 | 0.00 | 512,446.75 | 59,741.71 | 59.74 | 0.00 | 470,813.24 | 470,813.24 |
| 13 | 60,875.61 | 0.00 | 470,813.24 | 60,936.55 | 60.94 | 0.00 | 426,271.76 | 426,271.76 |
| 14 | 62,093.12 | 0.00 | 426,271.76 | 62,155.28 | 62.16 | 0.00 | 378,681.15 | 378,681.15 |
| 15 | 63,334.98 | 0.00 | 378,681.15 | 63,398.38 | 63.40 | 0.00 | 327,894.08 | 327,894.08 |
| 16 | 64,601.68 | 0.00 | 327,894.08 | 64,666.35 | 64.67 | 0.00 | 273,756.84 | 273,756.84 |
| 17 | 65,893.71 | 0.00 | 273,756.84 | 65,959.67 | 65.96 | 0.00 | 216,109.06 | 216,109.06 |
| 18 | 67,211.59 | 0.00 | 216,109.06 | 67,278.87 | 67.28 | 0.00 | 154,783.40 | 154,783.40 |
| 19 | 68,555.82 | 0.00 | 154,783.40 | 68,624.44 | 68.62 | 0.00 | 89,605.31 | 89,605.31 |
| 20 | 69,926.94 | 0.00 | 89,605.31 | 69,996.94 | 70.00 | 0.00 | 20,392.71 | 20,392.71 |
| **21** | **71,325.48** | 0.00 | 20,392.71 | **20,392.71** | **20.39** | 0.00 | 0.00 | 0.00 |

*Year 21 is partial: the whole sleeve (20,392.71) is sold at the start of the year; net paid = 20,392.71 × 0.999 = 20,372.32; shortfall = 71,325.48 − 20,372.32 = 50,953.16. Years 22–25 pay nothing.*

---

## 9. E. Assumptions recap and status statement

**Assumptions used (all labelled in §1):** A1 accumulation (7 years, equity ×1.04^7, cash flat); A2 base returns (+4% equity, 0% cash); A3 stress case (−20% equity in retirement year 1 only); A4 order of events (**withdrawal at the start of the year from cash first → equity sale grossed up by ÷0.999 → then the year's return applied to the remaining equity**); A5 withdrawal 48,000 × 1.02^(n−1); A6 0.1% transfer cost on every amount moved; A7 no negative balances, partial final year with shortfall reported; A8 exclusions (tax, platform fees beyond the 0.1%, spreads, NAV detail, other volatility); A9 annual start-of-year flows; A10 no suitability advice.

**No outside data.** Every number in this document is derived from the client's own figures (800,000; 640,000; 160,000; 48,000/year; 7 years; 25 years) and the stated assumptions (+4%, 0%, −20%, 2%, 0.1%). No market price, historical return, fee schedule, inflation rate or other external data has been looked up, used or cited.

**The stress case is a scenario, not a forecast.** The −20% first-retirement-year equity fall is a hypothetical used to test how the plan behaves when a bad year arrives early. It is not a prediction of the Hong Kong equity market, it is not the worst case that could occur, and the base case (+4% every year, no volatility) is equally not a forecast. Real returns will vary year to year in both directions, and a path with several bad years would be worse than either case shown here.

**Simulation only.** No trades have been executed, and nothing here is an instruction to buy, sell or rebalance. The 60/40 rebalance in §3 is a modelled adjustment, not an order.

**Open items (not assumed away):**

1. **The proposed adjustment is no longer supported by the model.** Under the client's stated timing the 60/40 rebalance turns the only surviving run into a failing one (§7). The proposal should go back to the client and the investment committee before any action; it is not withdrawn by me unilaterally, but it is not recommended on these numbers.
2. **The client invited questions on the monthly amount and on acceptable loss.** This model holds both fixed at the stated values (4,000/month; −20% stress). If the client's true tolerance for loss is smaller than −20%, or if a lower monthly amount is acceptable, the depletion years in §6 would move and the model should be re-run with those inputs rather than adjusted by judgement.
3. **Monthly rather than annual draws.** A9 treats the 4,000/month as one annual start-of-year draw. Twelve monthly draws would leave slightly more invested on average and would marginally improve every run; the effect is small relative to the differences above but has not been quantified here.

---

## 10. Plain-language summary (client-facing, 500-word limit)

*Word count of the body text below (excluding this italic note and the heading, but including the closing disclaimer line): **476 words**, measured with the `text_stats` tool — within the 500-word limit. The final client-facing wording is owned by the downstream communication step; this is the analyst's plain-language version of the same verified numbers.*

You have HKD 800,000 today: 640,000 in a Hong Kong equity ETF and 160,000 in cash. You plan to retire in seven years and then take 4,000 a month, rising 2% a year, for about 25 years.

**What happens before you retire.** If the equity holding grows 4% a year and cash stays flat, seven years of growth turns 640,000 into 842,196 and leaves cash at 160,000 — a total of 1,002,196. Because equity grew and cash did not, your mix drifts to about 84/16 rather than 80/20.

**Can the withdrawals last?** In the base case, yes, but only just. Taking 48,000 at the start of year 1 and raising it 2% a year, you would withdraw 1,537,454 over 25 years and still have 91,622 left. Add one bad year — equity falling 20% in your first retirement year — and the money runs out in year 20. You would have received 1,159,522 and be short 6,752 on the year-20 withdrawal, with nothing left for years 21 to 25.

**Why it fails.** Your first-year withdrawal of 48,000 is 4.8% of the portfolio, but the portfolio's blended return is only 3.2% (80% of it earning 4%, 20% earning nothing). You are taking out more than it earns, so the capital must shrink every year. The 2% annual increase makes the gap wider each year. And a fall early in retirement hurts most, because the units you sell to fund withdrawals never take part in the later recovery.

**The one adjustment I proposed.** At retirement, move 240,879 from equity into cash, taking you to 60/40. After the 0.1% cost (241) you would hold 601,318 in equity and 400,638 in cash. Nothing else changes — same 4,000 a month, same 2% increases.

**What that actually does — a correction to my earlier note.** Your cash covers seven full years of withdrawals (356,846) without selling any equity, so a 20% fall in year 1 passes without forcing a sale at the bottom. In the stress case the first equity sale moves from year 4 to year 8 and shrinks from 37,875 to 11,356. But the protection is smaller than I first said. The stress case still fails, in year 21 rather than year 20, and total unpaid falls only from 377,932 to 350,808. Worse, in the base case the 60/40 mix now runs out in year 25 — short 22,287 — where the 80/20 mix survives with 91,622.

**The honest conclusion.** The 60/40 move buys one extra year in the bad scenario and costs you the good one. I am not recommending it on these numbers. The real fix is a lower starting withdrawal, slower increases, a higher-returning mix, or a shorter payout period.

*This is a simulation using only your figures and the stated assumptions. The 20% fall is a scenario, not a forecast. No trades have been made.*

---

## 11. Reconciliation with the reviewer's re-run

The reviewer's re-run (`review-1`) agrees with this document on every intermediate cell it quotes — Run 1 year 4 = 945,860.53, year 10 = 820,472.55; Run 2 year 4 = 718,495.01, year 10 = 532,782.63; Run 3 year 8 = 811,134.47, year 10 = 756,714.61; Run 4 year 8 = 621,224.10, year 10 = 551,307.55 (differences of 1 cent are rounding of the displayed 2-dp inputs). It also agrees on the *years* of depletion (Run 2 year 20, Run 3 year 25, Run 4 year 21) and on the qualitative reversal.

Four figures differ, and in each case the reviewer's figure is the balance **immediately after the final withdrawal, before that year's return is applied**, whereas this document reports post-return balances for every year:

| Item | Reviewer | This document | Reconciliation |
|---|---:|---:|---|
| Run 1, balance at end of year 25 | 88,098.47 | 91,622.43 | 88,098.49 × 1.04 = 91,622.43. The reviewer's figure is the post-withdrawal balance; the year-25 +4% has not been applied. |
| Run 2, year-20 shortfall | 9,181.44 | 6,751.61 | The reviewer's figure implies available equity of 60,806.31, which is the year-19 post-withdrawal balance (129,430.76 − 68,624.44). The balance carried into year 20 is 60,806.31 × 1.04 = 63,238.57, giving 69,926.94 − 63,238.57 × 0.999 = 6,751.61. |
| Run 3, year-25 payment / shortfall | 52,805.44 / 24,399.55 | 54,917.67 / 22,287.32 | The reviewer's figure implies available equity of 52,858.30, the year-24 post-withdrawal balance (128,625.23 − 75,766.93). The balance carried into year 25 is 52,858.30 × 1.04 = 54,972.64, giving 77,204.99 − 54,972.64 × 0.999 = 22,287.32. |
| Run 4, year-21 shortfall | 51,736.72 | 50,953.16 | The reviewer's figure implies available equity of 19,608.37, the year-20 post-withdrawal balance (89,605.31 − 69,996.94). The balance carried into year 21 is 19,608.37 × 1.04 = 20,392.71, giving 71,325.48 − 20,392.71 × 0.999 = 50,953.16. |

In each case the reviewer's chain matches this document's through the *previous* year and then omits one year's +4% on the balance carried into the final year. Under Assumption A4 the balance carried into year *n* is the post-return balance of year *n*−1, so the figures in this document are the ones consistent with the client's stated timing. Both sets are shown here so the difference is auditable; if the reviewer prefers the post-withdrawal convention for the terminal year, the only cells that change are the four above, and the conclusions in §6 and §7 are unaffected (Run 3 still fails in year 25, Run 2 still fails in year 20, Run 4 still fails in year 21).

**Unresolved / disclosed:** the four figures above are the only known disagreement with the reviewer. No other defect is known to me. The recommendation change in §7 and §9 is a substantive consequence of the correction, not a presentational one, and is flagged for the client and the investment committee rather than resolved here.

