# Simulated US-Equity ETF Portfolio — Research Draft (for Risk Manager review)

**Task:** task-1-s1 (research) · **Prepared by:** research analyst
**Date prepared:** 2026-11-21 · **Status:** DRAFT — not client advice, not executed
**Client profile (confirmed simulated parameters):** age 25; HKD 1,000,000; objective = steady capital preservation (稳健保值); horizon 5+ years; maximum tolerable temporary drawdown 15%; no leverage; ETF-focused.

> **Scope & honesty note.** This is a *simulated* proposal for internal review. It is **not** personalized regulated investment advice and no trades have been placed. All return/volatility/drawdown numbers below are **forecasts or illustrative assumptions, not facts**. Only three sources were actually accessed in this execution (listed in §7); the research retrieval budget was exhausted before I could pull fund-level fact sheets or historical index drawdown data, so those gaps are disclosed rather than filled with invented figures.

---

## 1. Design logic (why this shape)

The binding constraint is the **15% maximum temporary drawdown**, not the 5+ year horizon. A 5+ year horizon would normally justify a growth-tilted, equity-heavy portfolio, but a 15% drawdown cap is *very tight* for equities: broad US equity indices have historically fallen far more than 15% in severe bear markets (commonly cited figures are roughly −30% to −50%+ in 2000–02, 2007–09 and 2020; **these are widely known but were NOT re-verified from a source in this execution — treat as an assumption to be checked**). Therefore the portfolio must hold a **large defensive/income and cash buffer** so that a severe equity drawdown translates into a portfolio-level loss near, not far above, 15%.

Two general principles from the sources I did access support this structure:
- **Asset allocation is personal and should match time horizon and risk tolerance**; investors with lower risk tolerance favour investments that seek to maintain the original investment (Investor.gov, "Asset Allocation and Diversification", retrieved 2026-11-21).
- **Diversification across asset classes** ("don't put all your eggs in one basket") is the standard way to reduce risk, and ETFs are a convenient diversification vehicle — but a narrow ETF does not by itself diversify (same source).
- **All investments carry risk**; volatility risk means prices fluctuate and large-company stocks as a group have lost money in roughly one of every three years (Investor.gov, "What is Risk?", retrieved 2026-11-21). This is the reason a preservation mandate cannot be met with equities alone.

---

## 2. Proposed allocation (weights sum to 100%)

| # | Sleeve | Role | Weight |
|---|--------|------|--------|
| 1 | US broad-market / large-cap core equity ETF (e.g., an S&P 500 index ETF) | Long-term growth engine; core US exposure | **20%** |
| 2 | US dividend / low-volatility equity ETF | Income + lower-beta equity; dampens equity swings | **10%** |
| 3 | US short-duration Treasury ETF (≈1–3 yr) | High-quality ballast; low interest-rate sensitivity | **30%** |
| 4 | US short/intermediate investment-grade bond ETF | Modest extra yield with limited duration | **10%** |
| 5 | Cash / T-bills / money-market buffer (USD, with HKD operating cash) | Liquidity, rebalancing dry powder, hard floor on drawdown | **30%** |
| | **Total** | | **100%** |

**Aggregate exposure:** Equity ≈ **30%** · Fixed income ≈ **40%** · Cash ≈ **30%**.
(ETF tickers are intentionally left generic — see §6 on why specific products were not named.)

---

## 3. Rationale per sleeve, tied to the constraints

- **Sleeve 1 — Broad US large-cap core (20%).** Provides the growth needed to beat inflation over 5+ years. Capped at 20% because a full equity allocation is incompatible with a 15% drawdown limit. Broad index exposure (not sector bets) follows the diversification guidance in Investor.gov (retrieved 2026-11-21).
- **Sleeve 2 — Dividend / low-volatility equity (10%).** Historically lower-beta, income-producing equities tend to fall less than the broad market in downturns, softening the portfolio's worst-case drawdown. Kept small because "low volatility" is relative, not a guarantee, and dividend equities still carry equity risk (Investor.gov "What is Risk?", retrieved 2026-11-21).
- **Sleeve 3 — Short-duration Treasuries (30%).** The primary drawdown buffer. Short duration limits interest-rate risk (Investor.gov notes rising rates push existing bond prices down — "What is Risk?", retrieved 2026-11-21), and Treasuries are the highest-credit-quality ballast. This sleeve is what makes a ~15% portfolio drawdown plausible.
- **Sleeve 4 — Short/intermediate IG bonds (10%).** Adds a little yield over Treasuries while keeping duration modest. Sized small to limit credit and rate risk.
- **Sleeve 5 — Cash / T-bills (30%).** A large cash buffer (a) hard-caps the loss contribution of the riskiest assets, (b) provides liquidity so the client is not forced to sell equities in a downturn, and (c) is rebalancing "dry powder." Cash carries inflation risk (Investor.gov, retrieved 2026-11-21), which is why it is not larger.

**Drawdown arithmetic (illustrative, NOT a guarantee).** If equities fell ~45–50% and short bonds fell ~3–5% in a severe stress, the portfolio loss would be roughly:
`0.30 × (−50%) + 0.40 × (−5%) + 0.30 × 0% ≈ −15% − 2% = −17%`.
This is **at or slightly above the 15% limit**. If 15% is a *hard* floor, the risk manager should consider trimming equity to ~25% (which would give roughly `0.25 × (−50%) + 0.40 × (−5%) ≈ −14.5%`). **This is the single most important open question for the risk review.**

---

## 4. Expected return / volatility — FORECASTS, NOT FACTS

> All figures below are **illustrative forecasts** built from general reasoning about a ~30/40/30 portfolio. They are **not** derived from a source accessed in this execution and should be replaced with fund-level data before any client use.

| Metric (annualized, USD, forecast) | Low | Central | High |
|---|---|---|---|
| Expected return (nominal) | ~3% | ~4–5% | ~6% |
| Expected volatility (std. dev.) | ~6% | ~7–8% | ~9% |
| Expected worst-case temporary drawdown (severe bear) | ~10% | ~13–15% | ~18% |

**Interpretation:** the central case is a low-return, low-volatility, preservation-oriented profile. The forecast drawdown range straddles the 15% limit, reinforcing §3's warning. Returns are nominal and pre-tax; US dividend withholding tax for a Hong Kong resident (no US–HK tax treaty) is a real drag on the income sleeves — **flag as a general consideration, not sourced here.**

---

## 5. Currency exposure (HKD/USD)

- The Hong Kong dollar is **pegged to the US dollar within a band of HK$7.75–7.85 per USD** under the Linked Exchange Rate System, in place since 17 October 1983 (HKMA, "Linked Exchange Rate System", retrieved 2026-11-21).
- **Implication:** for an HKD-based investor, USD assets carry **minimal day-to-day FX risk** because the peg keeps HKD/USD stable within the band. This is a structural advantage of US assets for this client.
- **Residual risk:** the peg is a policy choice, not a law of nature. A band change or de-peg is a low-probability tail risk that would create a one-off FX gain/loss. Also, US-listed ETFs are USD-denominated, so the client needs USD to invest and will bear small conversion spreads.
- **Practical:** keep the cash buffer partly in HKD for near-term needs and partly in USD/T-bills for the investment sleeve.

---

## 6. Practical implementation points

1. **Instrument choice:** use low-cost, physically-replicating, US-listed index ETFs. Specific tickers were **not** named because fund-level fact sheets (expense ratios, holdings, duration) were not retrievable in this execution — naming them would risk inventing facts. The risk manager / next step should select specific funds and verify fees and holdings.
2. **No leverage:** all sleeves are unleveraged; avoid leveraged/inverse ETFs entirely (consistent with the confirmed "no leverage" constraint).
3. **Rebalancing:** Investor.gov advises rebalancing at regular intervals (e.g., every 6–12 months) or when a sleeve drifts beyond a pre-set band, and notes rebalancing works best when done relatively infrequently (retrieved 2026-11-21). Recommend a **±5 percentage-point band** and annual review.
4. **Liquidity:** the 30% cash/T-bill sleeve means the client is never forced to sell equities at a low.
5. **Tax:** US dividend withholding for a non-treaty Hong Kong resident is a consideration for the income sleeves (general point, not sourced here).
6. **Costs:** keep total expense ratio low; each 0.1% of fees compounds over 5+ years.
7. **Behavioral:** the biggest risk to a preservation mandate is the client selling in a downturn. The 15% drawdown should be pre-communicated in HKD terms (≈HKD 150,000 on HKD 1,000,000).

---

## 7. Sources actually accessed (with retrieval dates)

1. U.S. SEC / Investor.gov — "Asset Allocation and Diversification." Retrieved 2026-11-21. https://www.investor.gov/introduction-investing/getting-started/asset-allocation
2. U.S. SEC / Investor.gov — "What is Risk?" Retrieved 2026-11-21. https://www.investor.gov/introduction-investing/investing-basics/what-risk
3. Hong Kong Monetary Authority — "Linked Exchange Rate System." Retrieved 2026-11-21. https://www.hkma.gov.hk/eng/key-functions/money/linked-exchange-rate-system/

**Sources NOT accessed (disclosed gaps):** no fund fact sheets, no historical index drawdown dataset, no tax-authority page on US withholding. The web-search tool returned only generic/irrelevant results, and the retrieval budget was exhausted before the SEC ETF bulletin and Federal Reserve pages could be fetched. **All drawdown, return and volatility figures are therefore forecasts/assumptions, not sourced facts.**

---

## 8. Open questions for the risk manager (task-1-s2)

1. Is the 15% drawdown a **hard floor** or a soft guideline? If hard, equity should be cut to ~25% (see §3).
2. Are the forecast return/volatility/drawdown ranges acceptable, or should they be replaced with fund-level data?
3. Is the 30% cash sleeve too large (inflation drag) or appropriately conservative for a preservation mandate?
4. Confirm the US dividend withholding-tax treatment for a Hong Kong resident before finalizing the income sleeves.
5. Confirm specific ETF selection, fees and duration before any client-facing use.
