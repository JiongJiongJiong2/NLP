# Quantitative Analysis — Simulated Portfolio Adjustment

**Status: SIMULATION ONLY. No trades have been or will be executed.**
All figures derive solely from the client facts supplied. No prices, returns, fees, exchange rates, tax rates or market history have been looked up or assumed beyond the stated 0.1% trading cost. The stress case is a **scenario, not a forecast**.

---

## 1. Concentration assessment

| Measure | Value | Arithmetic |
|---|---|---|
| Tech ETF as % of total portfolio | **50.0%** | 500,000 / 1,000,000 |
| Tech ETF as % of equity holdings | **62.5%** | 500,000 / 800,000 |
| Equity (both ETFs) as % of total | 80.0% | 800,000 / 1,000,000 |
| Cash as % of total | 20.0% | 200,000 / 1,000,000 |

**Single-sector risk.** Half the portfolio, and roughly five-eighths of the equity sleeve (62.5%), sits in one sector of one market. A sector-specific shock therefore hits the majority of the risk assets, not a corner of them.

**Overlap between the two ETFs (qualitative).** The broad US equity-market ETF is a market-capitalisation-weighted exposure to the whole US market, and the largest US-listed companies are technology companies. The broad ETF therefore already holds the large technology names that dominate the Tech ETF. The two holdings are not two independent bets: they are one large technology bet plus a diversified core that is itself partly technology.

Consequences, stated without inventing numbers:
- True technology exposure is **higher than the 50% Tech ETF line** and **lower than the 80% combined equity line**. It cannot be pinned down more precisely here.
- **Exact overlap cannot be quantified without fund holdings data (constituent lists and weights), which is out of scope for this analysis.** No overlap percentage, look-through weight or holding-level figure is asserted anywhere in this document.
- Because of the overlap, "reducing the Tech ETF sleeve" reduces the sector tilt but does not eliminate technology exposure: the Broad ETF keeps contributing some. This caveat applies with more force to Alternative B, which adds to the Broad ETF.

**Currency exposure (words only).** Both ETFs are USD-priced, so about 80% of the current portfolio's value moves with USD assets while the tuition liability is an HKD amount due in ~18 months. Per the brief, HKD/USD is assumed fixed, so no FX gain or loss is modelled; the point is that the currency mismatch is real but unquantified here, and it shrinks in both alternatives as the HKD cash bucket grows.

---

## 2. The two alternatives

### Alternative A — "Liability-matched / de-risked"
**Rationale.** Ring-fence the tuition in HKD cash with a large buffer, and cut the sector bet hard. The 7-year+ money keeps a real but smaller growth sleeve. This is the lower-risk option: it accepts lower participation in any equity recovery in exchange for making the tuition payment independent of market outcomes.

**Target:** Tech ETF 15.0% · Broad ETF 30.0% · HKD cash 55.0%.

### Alternative B — "Moderate rebalance"
**Rationale.** Fund the tuition exactly from cash, keep the growth sleeve close to its current size, but re-shape it: cut the Tech ETF sleeve and move that money into the Broad ETF, so the same equity risk budget is spread across the whole US market instead of one sector. This is the more growth-oriented option; it keeps ~70% in equity and therefore keeps most of the market downside.

**Target:** Tech ETF 20.0% · Broad ETF 49.9% · HKD cash 30.1%.
*Why 30.1% and not 30.0%:* the trading cost is paid out of cash, so the cash target carries a small buffer to keep the tuition bucket at or above HKD 300,000 after costs (see §4).

Both alternatives: (a) hold the HKD 300,000 tuition need in HKD cash, assumed to hold its value, available on time; (b) reduce the Tech ETF sleeve and the sector tilt; (c) retain an equity growth sleeve for the 7-year+ horizon.

---

## 3. Allocation and trade tables (percentages and HKD)

### 3.1 Current portfolio (baseline, no trades)

| Holding | % of portfolio | HKD |
|---|---:|---:|
| Tech ETF (US technology sector) | 50.0% | 500,000 |
| Broad ETF (broad US equity market) | 30.0% | 300,000 |
| HKD cash | 20.0% | 200,000 |
| **Total** | **100.0%** | **1,000,000** |

### 3.2 Alternative A — Liability-matched / de-risked

| Holding | Current % | Current HKD | Trade HKD (sell −/buy +) | Target % | Target HKD |
|---|---:|---:|---:|---:|---:|
| Tech ETF | 50.0% | 500,000 | **−350,000** | 15.0% | 150,000 |
| Broad ETF | 30.0% | 300,000 | 0 (untouched) | 30.0% | 300,000 |
| HKD cash | 20.0% | 200,000 | +350,000 (gross proceeds) | 55.0% | 550,000 (before HKD 350 cost) |
| **Total** | **100.0%** | **1,000,000** | **net 0** | **100.0%** | **1,000,000** |

Traded: Tech ETF (sell HKD 350,000). Untouched: Broad ETF. Cash receives the proceeds; the 0.1% cost is then deducted from cash (§4).

### 3.3 Alternative B — Moderate rebalance

| Holding | Current % | Current HKD | Trade HKD (sell −/buy +) | Target % | Target HKD |
|---|---:|---:|---:|---:|---:|
| Tech ETF | 50.0% | 500,000 | **−300,000** | 20.0% | 200,000 |
| Broad ETF | 30.0% | 300,000 | **+199,000** | 49.9% | 499,000 |
| HKD cash | 20.0% | 200,000 | +101,000 (net) | 30.1% | 301,000 (before HKD 499 cost) |
| **Total** | **100.0%** | **1,000,000** | **net 0** | **100.0%** | **1,000,000** |

Traded: Tech ETF (sell HKD 300,000) and Broad ETF (buy HKD 199,000). Untouched: nothing — both equity holdings are traded in this alternative. Cash net change = +300,000 − 199,000 = +101,000 before costs.

---

## 4. Trading costs (0.1% of each traded amount, buys and sells)

### Alternative A
- Sell Tech ETF: 0.1% × 350,000 = **HKD 350**
- Buy Broad ETF: no trade → **HKD 0**
- **Total cost = 350 + 0 = HKD 350**
- As % of portfolio: 350 / 1,000,000 = **0.035%**
- Post-cost portfolio value: 1,000,000 − 350 = **HKD 999,650**

Post-trade, post-cost holdings (cost deducted from cash):

| Holding | HKD | % of post-cost total |
|---|---:|---:|
| Tech ETF | 150,000 | 15.01% |
| Broad ETF | 300,000 | 30.01% |
| HKD cash (550,000 − 350) | 549,650 | 54.98% |
| **Total** | **999,650** | **100.00%** |

### Alternative B
- Sell Tech ETF: 0.1% × 300,000 = **HKD 300**
- Buy Broad ETF: 0.1% × 199,000 = **HKD 199**
- **Total cost = 300 + 199 = HKD 499**
- As % of portfolio: 499 / 1,000,000 = **0.0499% ≈ 0.05%**
- Post-cost portfolio value: 1,000,000 − 499 = **HKD 999,501**

Post-trade, post-cost holdings (cost deducted from cash):

| Holding | HKD | % of post-cost total |
|---|---:|---:|
| Tech ETF | 200,000 | 20.01% |
| Broad ETF | 499,000 | 49.92% |
| HKD cash (301,000 − 499) | 300,501 | 30.07% |
| **Total** | **999,501** | **100.00%** |

Cash check: 200,000 + 300,000 − 199,000 − 499 = **300,501** ≥ 300,000. ✔

---

## 5. Stress test: equity holdings −25% before tuition is due

**This is a scenario, not a forecast.** Method: apply −25% to *all* equity holdings (both ETFs) to the post-trade, post-cost positions; hold cash constant; no further trades assumed.

### 5.1 Current portfolio (baseline)
- Equity: 800,000 × 0.75 = **600,000**
- Cash: **200,000** (unchanged)
- Post-stress total: 600,000 + 200,000 = **HKD 800,000** (drawdown 200,000 / 1,000,000 = **−20.0%**)
- Low-risk HKD bucket: 200,000 vs 300,000 needed → **shortfall HKD 100,000. Tuition is NOT fully available on time without selling equities at stressed prices.**
- For context: raising the missing 100,000 net would require selling 100,000 / 0.999 = 100,100 gross, costing ~HKD 100, leaving a post-stress total of ~HKD 799,900.

### 5.2 Alternative A
- Equity: (150,000 + 300,000) = 450,000 × 0.75 = **337,500**
- Cash: **549,650** (unchanged)
- Post-stress total: 337,500 + 549,650 = **HKD 887,150** (drawdown 112,850 / 1,000,000 = **−11.3%**)
- Low-risk HKD bucket: 549,650 vs 300,000 → **surplus HKD 249,650. Tuition IS available on time with no forced equity sale.**

### 5.3 Alternative B
- Equity: (200,000 + 499,000) = 699,000 × 0.75 = **524,250**
- Cash: **300,501** (unchanged)
- Post-stress total: 524,250 + 300,501 = **HKD 824,751** (drawdown 175,249 / 1,000,000 = **−17.5%**)
- Low-risk HKD bucket: 300,501 vs 300,000 → **surplus HKD 501. Tuition IS available on time, but with almost no buffer.**

### 5.4 Summary

| Portfolio | Post-stress total (HKD) | Post-stress equity (HKD) | Low-risk HKD bucket | vs 300,000 | Tuition available on time? |
|---|---:|---:|---:|---:|---|
| Current | 800,000 | 600,000 | 200,000 | −100,000 | **No** (forced sale needed) |
| Alt A | 887,150 | 337,500 | 549,650 | +249,650 | **Yes** |
| Alt B | 824,751 | 524,250 | 300,501 | +501 | **Yes** (thin buffer) |

---

## 6. Trade-off for the long-term portion (no return forecasts)

**Alternative A.** Equity falls from 80.0% to 45.0% of the portfolio (450,000 / 999,650 = 45.0%), i.e. the client keeps only about 56% of today's equity exposure. That is the give-up: in any equity recovery the long-term money participates in roughly half of it, and 55% of the portfolio sits in non-yielding HKD cash for the whole period. The compensation is the drawdown: in the −25% scenario the total falls 11.3% instead of 20.0%, and the tuition is covered with a HKD 249,650 cushion, so no equity is sold at stressed prices. Note that the 7-year+ money is only ~HKD 700,000 of the portfolio; holding 550,000 in cash means a large part of the long-horizon money is de-risked too, which is the main cost of this option.

**Alternative B.** Equity stays at 69.9% (699,000 / 999,501), about 87% of today's equity exposure, so the long-term money keeps most of its growth participation. The drawdown is 17.5% versus 20.0% for the current portfolio — a modest improvement — and the tuition is protected only by the dedicated cash bucket, with a HKD 501 buffer. The residual technology tilt is also higher than in A, and because the Broad ETF itself contains large technology names, the true sector exposure remains above the 20% Tech ETF line (unquantifiable here).

**Comparison at a glance (post-trade, post-cost):**

| Measure | Current | Alt A | Alt B |
|---|---:|---:|---:|
| Equity as % of portfolio | 80.0% | 45.0% | 69.9% |
| Tech ETF as % of total | 50.0% | 15.0% | 20.0% |
| Tech ETF as % of equity | 62.5% | 33.3% | 28.6% |
| Equity exposure vs current (participation) | 100% | ~56% | ~87% |
| Stress-scenario drawdown | −20.0% | −11.3% | −17.5% |

**In one line:** A buys certainty of the tuition payment with a large amount of forgone equity participation; B keeps most of the growth engine and protects the tuition only through the cash bucket, with little margin for error.

---

## 7. Assumptions (all added by the analyst; labelled)

- **A1 — Tuition timing:** HKD 300,000 is paid as a **single lump sum at ~18 months**. Instalments would change the required cash buffer.
- **A2 — Execution values:** all trades are executed at **current values** as given; **no price drift** between now and execution.
- **A3 — Cost basis:** trading cost is exactly 0.1% of the amount traded, on both buys and sells of equity holdings; cash has no fee and no yield; annual fund fees ignored (per brief).
- **A4 — Cost funding:** trading costs are paid **out of the HKD cash bucket**, which is why post-cost cash is below the target cash figure and post-cost totals are below HKD 1,000,000.
- **A5 — Cash bucket:** the low-risk HKD source is **HKD cash**, assumed to hold its value (no yield, no fee, no FX effect).
- **A6 — Currency:** HKD/USD is **fixed** by assumption; currency exposure is discussed in words only and no FX gain/loss is modelled.
- **A7 — Instrument set:** no new instruments are introduced; the menu is limited to the Tech ETF, the Broad ETF and HKD cash.
- **A8 — Stress mechanics:** −25% is applied to both ETFs simultaneously, after trades and after costs, with cash unchanged and no rebalancing during the stress.
- **A9 — Rounding (flagged):** trade and holding amounts are exact to the nearest HKD 1 because all inputs are round numbers; **percentages are rounded to 1 decimal place** and post-cost percentages to 2 decimals, so a column may differ from 100.0% by ±0.1 due to rounding. HKD 0.5-type results (e.g. 499.5) were avoided by design; the Alternative B cash target of 30.1% exists precisely to keep post-cost cash ≥ 300,000.
- **A10 — No tax, no other costs:** no tax, platform, custody or bid-ask/spread costs are modelled, as none were supplied.
- **A11 — Scope limit:** fund holdings data were not used, so **overlap is described qualitatively only** and no look-through technology weight is claimed.

---

## 8. Open questions for the client (questions, not answered facts)

1. **Tuition payment timing:** is the HKD 300,000 a single lump sum at ~18 months, or paid in instalments across terms? If instalments, how much is due in the first 12 months?
2. **Loss tolerance:** in a −25% equity scenario, is a temporary fall of about HKD 113,000 (Alt A) or about HKD 175,000 (Alt B) on the HKD 1,000,000 acceptable, or is the priority strictly capital preservation for the tuition?
3. **Buffer preference:** is a HKD 501 post-stress cash buffer (Alt B) acceptable, or does the client want a larger cushion (as in Alt A) even at the cost of growth participation?
4. **Currency:** is the tuition payable in HKD only, or could part of it be billed in USD (which would change the currency mismatch)?
5. **Horizon beyond 7 years:** is the ~HKD 700,000 earmarked for a specific later goal, and is any part of it needed before 7 years?

---

*Prepared as a simulation for discussion. No trades executed. No external sources cited or used.*
