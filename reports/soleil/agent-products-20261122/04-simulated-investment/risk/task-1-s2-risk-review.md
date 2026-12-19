# Independent Risk & Suitability Review — task-1-s2

**Reviewer:** risk manager · **Date:** 2026-11-21 · **Status:** internal review, not client advice
**Reviewed artifact:** `research/task-1-s1-us-etf-portfolio-draft.md` (research, task-1-s1)
**Client profile (confirmed simulated parameters):** age 25; HKD 1,000,000; objective = steady capital preservation (稳健保值); horizon 5+ years; maximum tolerable temporary drawdown 15%; no leverage; ETF-focused.

> **Scope & honesty note.** This is an independent challenge, not a rubber stamp. I re-read the s1 draft and re-verified the three sources it cited. I did **not** run code, place trades, or access any source beyond those listed in §9. All return/volatility/drawdown figures below are **forecasts or illustrative stress assumptions, not facts**. Historical bear-market magnitudes are widely known but were **not** re-verified from a source in this execution (web search returned only generic results) — treat them as assumptions to be checked.

---

## 1. Verdict (up front)

**NOT SUITABLE AS PROPOSED — conditional approval only after required changes.**

The allocation is directionally sensible for a preservation mandate and satisfies the "no leverage" and "ETF-focused" constraints. However, it **fails the client's binding 15% maximum-drawdown constraint on the draft's own arithmetic** (draft §3 computes ≈ −17%), and it fails more clearly under a realistic severe-bear assumption (my stress: ≈ −18.5% to −19.7%). A proposal that breaches the single most important stated constraint cannot be approved as-is.

**Required change #1 (blocking):** reduce total equity from 30% to **≤ 20–25%** (target ~20–22% if 15% is a hard floor) and keep fixed-income duration short, then re-run the stress test. See §7.

**Second, separate suitability flag:** the client's stated profile is internally inconsistent — a 25-year-old with a 5+ year horizon who wants to invest in US stocks is being given a retiree-like 30/40/30 portfolio. The constraints (preservation + 15% cap) dominate, but the client must explicitly confirm this trade-off (very low expected return, near-zero real return) before the plan is finalized. See §3.5 and §8.

---

## 2. What the draft got right (credit where due)

- Correctly identifies the **15% drawdown cap, not the 5+ year horizon, as the binding constraint**. This is the single most important insight and it is right.
- Correctly flags its own drawdown breach (≈ −17%) and asks the right open question. This is honest and is exactly the kind of self-challenge a draft should contain.
- Correctly discloses evidence limitations and refuses to name ETF tickers it could not verify. Good discipline.
- Currency analysis is directionally correct (see §5.3).
- No-leverage and ETF-focus constraints are satisfied.

---

## 3. Constraint-by-constraint suitability assessment

| Constraint | Draft status | Assessment |
|---|---|---|
| Steady capital preservation (稳健保值) | Partially met | 70% in cash/short bonds is preservation-oriented, but 30% equity means capital is not "preserved" in a severe bear. Acceptable only if the client accepts mark-to-market losses up to the cap. |
| 5+ year horizon | Met, but under-used | A 5+ year horizon would normally justify more equity. The portfolio is far more conservative than the horizon alone implies — a deliberate consequence of the 15% cap, but the opportunity cost must be disclosed. |
| Max 15% temporary drawdown | **NOT met** | Draft's own math ≈ −17%; my stress ≈ −18.5% to −19.7%. **Breach.** |
| No leverage | Met | All sleeves unleveraged; draft also correctly excludes leveraged/inverse ETFs. |
| ETF-focused | Met | All sleeves are ETF-expressible. |

### 3.5 Internal inconsistency in the client brief (suitability issue)
"25 years old + 5+ year horizon + wants US stocks" points to growth; "steady preservation + max 15% drawdown" points to a retiree profile. These cannot both be fully satisfied. The draft silently resolved the conflict in favour of preservation. That is defensible, but it must be **surfaced to the client, not buried**, because the resulting expected return (~3–6% nominal, possibly ~0% real) is very low for a 25-year-old and the client may not have understood that. This is a required disclosure, not a required change to the numbers.

---

## 4. Drawdown realism — the core analysis

### 4.1 The draft's own stress is too mild
Draft §3: `0.30 × (−50%) + 0.40 × (−5%) + 0.30 × 0% ≈ −17%`.

Two problems:
1. **The equity shock is too small.** Severe US equity bears have historically been deeper than −50% (commonly cited: ~−49% in 2000–02, ~−55% to −57% in 2007–09, ~−34% in 2020). Using −50% understates the tail. *(Unverified from a source in this execution — flagged.)*
2. **The bond shock may be too small for the IG sleeve.** A −5% shock is plausible for very short Treasuries, but the "short/intermediate investment-grade" sleeve carries more duration and credit risk; in a 2022-style rate shock, intermediate IG fell far more. The draft does not disclose the sleeve's duration.

### 4.2 My stress test (illustrative, not a guarantee)

| Scenario | Equity shock | Bond shock | Portfolio impact | vs 15% cap |
|---|---|---|---|---|
| Draft's own | −50% | −5% | **−17.0%** | Breach |
| Severe bear (prudent) | −55% | −5% | **−18.5%** | Breach |
| Severe bear + rate/credit stress | −55% | −8% | **−19.7%** | Breach |
| Deep bear (2007–09-like) | −57% | −5% | **−19.1%** | Breach |

**Equity weight needed to respect a hard 15% cap** (solving `w·E + 0.40·B = −15%`):

| Assumed equity / bond shock | Max equity weight |
|---|---|
| −50% / −5% | ~26% |
| −55% / −5% | ~24% |
| −57% / −5% | ~23% |
| −57% / −8% | ~21% |

**Conclusion:** to be robust to a realistic severe bear, equity should be **~20–23%**, i.e., trimmed from 30%. The draft's suggested trim to ~25% is in the right direction but is **still too high** if the bond sleeve can lose more than 5% or if the equity bear exceeds −50%.

### 4.3 What would breach the 15% cap
- A US equity bear deeper than ~−50% (the historical norm for severe bears).
- A simultaneous bond drawdown (rising rates / widening credit spreads) — the 2022 pattern, where stocks and bonds fell together.
- A de-peg or forced HKMA rate defence (tail).
- Any drift that lets equity rise above the cap through appreciation without rebalancing (see §6.1).
- Forced selling to meet near-term cash needs if the 30% buffer is not truly separate from the client's emergency needs.

### 4.4 Is 15% "temporary" achievable at all?
With a hard 15% cap and any meaningful equity, **no** — a 15% cap is achievable only with a very low equity weight (~20% or less) and short-duration bonds. Even then it is a *forecast*, not a guarantee: a −60% equity bear would breach a 20% equity portfolio (0.20 × −60% = −12%, plus any bond loss). The honest statement to the client is: **"15% is a design target that is likely but not guaranteed to hold; a severe bear could breach it."** The draft's forecast range of "~10–18%" already admits this — which is itself evidence the plan as written does not meet a hard cap.

---

## 5. Key risks

### 5.1 Market / drawdown risk (HIGH — the dominant risk)
As above. 30% equity is too much for a hard 15% cap. This is the primary reason for the "not suitable as proposed" verdict.

### 5.2 Concentration risk (MEDIUM–HIGH — under-addressed by the draft)
- **Geographic:** 100% US assets. No non-US diversification. The draft does not discuss this.
- **Equity correlation:** the "broad large-cap" and "dividend/low-volatility" sleeves are both US equity and become highly correlated in crashes. The draft's claim that low-vol/dividend equities "tend to fall less" is directionally true but **overstated as a drawdown control** — in 2008, low-volatility and dividend equity strategies still fell ~30–40%+, and dividend-heavy sectors (e.g., financials) were hit hard. The 10% sleeve provides only modest cushioning, not a reliable cap.
- **Currency:** 100% USD exposure (see §5.3).
- **Single-market policy risk:** US-specific tax, regulatory, and monetary-policy risk is undiversified.

### 5.3 Currency risk (LOW day-to-day; tail risk real)
- Verified: the HKD is pegged within **HK$7.75–7.85 per USD** under the Linked Exchange Rate System, in place since **17 October 1983** (HKMA, retrieved 2026-11-21). The draft's "minimal day-to-day FX risk" is **correct**.
- **But note the flip side the draft omits:** because of the peg, USD assets provide **no currency diversification** for an HKD-based investor — HKD and USD are effectively the same currency. The client gains no FX hedge from this structure.
- **Tail risk:** a band change or de-peg is low-probability but would cause a one-off FX gain/loss. Also, defending the peg can force sharp HKMA rate rises (as in 1998), which would hurt both bonds and equities. The draft mentions de-peg but not the rate-defence channel.
- **Practical:** USD-denominated ETFs require USD; conversion spreads are small but real.

### 5.4 Interest-rate risk (LOW–MEDIUM, but under-quantified)
- Short duration limits price risk — directionally correct (Investor.gov: rising rates push existing bond prices down; retrieved 2026-11-21).
- **Reinvestment risk is omitted:** 30% in cash/T-bills means income falls if rates are cut. The draft does not mention this.
- **The IG sleeve's duration is undisclosed.** "Short/intermediate" is a wide range; if it is closer to intermediate, the −5% stress assumption is too optimistic. Must be verified.
- **Credit risk in a recession:** IG spreads widen in downturns; the draft treats the IG sleeve as near-riskless ballast, which is an overstatement.

### 5.5 Liquidity risk (LOW)
- US-listed ETFs and T-bills are highly liquid; the 30% cash buffer means the client is not forced to sell equities at a low. The draft is correct here.
- Minor: ETF bid-ask spreads widen in stress; HKD/USD conversion adds a small frictional cost. Not material.

### 5.6 Behavioral risk (HIGH — under-weighted by the draft)
The draft flags "selling in a downturn." Additional, arguably larger, behavioral risks:
- **FOMO / regret risk:** a 25-year-old holding 70% low-return assets may abandon the plan after watching equities rally, chasing risk and breaking the cap. The plan needs a pre-commitment mechanism.
- **Emergency-fund confusion:** if the 30% cash buffer doubles as the client's emergency fund, a job loss or expense shock could force selling at a low. The buffer should be **separate** from an emergency fund.
- **Drawdown framing:** the 15% cap should be pre-communicated in HKD terms (≈ HKD 150,000 on HKD 1,000,000) and the client should sign off on it in writing before investing.

### 5.7 Other risks the draft under-weights
- **Inflation / real-return risk:** with ~70% in cash and short bonds, the real (after-inflation) return may be near zero or negative over 5+ years. For a 25-year-old this is a material opportunity cost. The draft mentions inflation risk only in passing.
- **Tax drag (material, unverified):** a Hong Kong resident has no US tax treaty, so US-source dividends are generally subject to a **30% US withholding tax** (widely known; **not verified from a source in this execution**). This makes the dividend sleeve tax-inefficient and reduces its net yield. The draft flags this as a "general consideration" — it should be verified and reflected in the sleeve rationale. (US capital gains are generally not taxed for non-residents, and Hong Kong does not tax dividends or capital gains — so the drag is concentrated in the income sleeves.)
- **Implementation risk:** no specific ETFs named; expense ratios, holdings, duration, and tracking quality are unverified. The draft discloses this, which is good, but the final proposal must name and verify specific low-cost funds.

---

## 6. Unsupported claims / overstatements flagged

1. **"This sleeve [short Treasuries] is what makes a ~15% portfolio drawdown plausible" (draft §3).** Contradicted by the draft's own math (−17%). **Overstatement.** The sleeve makes a ~17–20% drawdown plausible, not 15%.
2. **"Dividend/low-volatility equities tend to fall less … softening the portfolio's worst-case drawdown" (draft §3).** Directionally true but the magnitude of protection is **overstated**; correlations rise toward 1 in crashes and such strategies still fell 30–40%+ in 2008. Should be labelled "modest, unreliable cushioning."
3. **Historical bear-market figures (−30% to −50%+ in 2000–02, 2007–09, 2020) (draft §1).** The draft honestly labels these as unverified. I confirm they remain **unverified in this execution**; the −50% stress is at the mild end and should be raised to −55% to −57%.
4. **Return forecast 3–6% nominal (draft §4).** Plausible but unsourced; also note that with 30% in T-bills, the cash sleeve alone may contribute ~1%+ at current-type yields, so the low end of 3% is arguably conservative. Label as illustrative only.
5. **"Minimal day-to-day FX risk" (draft §5).** Correct, but the draft omits that the peg also means **no FX diversification benefit** and that peg defence can transmit rate shocks. Incomplete, not wrong.
6. **IG bonds treated as near-riskless ballast.** Overstated — credit spreads widen in recessions; the sleeve carries credit and duration risk that the −5% stress understates.
7. **"No leverage" satisfied.** Correct.

---

## 7. Required changes (must-fix before client use)

1. **[BLOCKING] Reduce total equity to ≤ 20–25%** (target ~20–22% if 15% is a hard floor). Re-run the stress with equity −55% to −57% and bonds −5% to −8%, and disclose the result. If the client confirms 15% is a *soft* guideline (temporary breach acceptable if it recovers), 25–30% equity may be defensible — but this must be an explicit, documented client decision.
2. **Shorten and cap fixed-income duration.** Keep the Treasury sleeve at ~1–3 years; verify and cap the IG sleeve's duration (prefer ≤ 3 years) or reduce its weight. Disclose duration.
3. **Define "temporary drawdown"** (mark-to-market, measured in HKD) and pre-commit the ≈ HKD 150,000 figure in writing.
4. **Separate the emergency fund** from the 30% investment cash buffer, or explicitly confirm the client has other liquid reserves.
5. **Name and verify specific low-cost ETFs** (expense ratio, holdings, duration, liquidity, tracking) before any client-facing use.
6. **Verify the US dividend withholding-tax treatment** for a Hong Kong resident and reflect the net-of-tax yield in the income-sleeve rationale.
7. **Add explicit concentration disclosure** (100% US, 100% USD, high equity-sleeve correlation) and state that the peg provides no FX diversification.
8. **Surface the profile inconsistency** (§3.5) to the client and obtain explicit confirmation of the preservation-over-growth trade-off.

## 8. Recommendations (should-do)

- **Rebalancing policy:** adopt a ±5 percentage-point band with a semi-annual or annual review (Investor.gov advises regular-interval or threshold rebalancing and notes it works best when infrequent; retrieved 2026-11-21). Include a rule to use the cash buffer to buy equities after a large fall — but only up to the equity cap, so rebalancing cannot itself breach the 15% limit.
- **Buffer sizing:** if 15% is hard, consider raising cash/T-bills modestly (e.g., to ~35%) and cutting equity, accepting the higher inflation drag. If 15% is soft, the current 30% cash is reasonable.
- **Diversification:** consider a small non-US developed-equity allocation for geographic diversification (optional; conflicts with the client's "US stocks" preference — flag as a choice). Consider short-duration TIPS for inflation protection (optional).
- **Behavioral guardrails:** automate contributions/rebalancing, set a cooling-off rule before any discretionary change, and pre-commit the drawdown plan in writing.
- **Stress-test a de-peg / HKMA rate-defence scenario** and disclose the tail outcome.
- **Document the opportunity cost** of the conservative profile for a 25-year-old so the client's consent is informed.

---

## 9. Sources actually accessed (with retrieval dates)

1. Hong Kong Monetary Authority — "Linked Exchange Rate System." Retrieved 2026-11-21. https://www.hkma.gov.hk/eng/key-functions/money/linked-exchange-rate-system/ — confirms the LERS band of HK$7.75–7.85 per USD, in place since 17 October 1983.
2. U.S. SEC / Investor.gov — "Asset Allocation and Diversification." Retrieved 2026-11-21. https://www.investor.gov/introduction-investing/getting-started/asset-allocation — confirms allocation is personal to horizon/risk tolerance; rebalancing guidance; diversification caveats for narrow funds.
3. U.S. SEC / Investor.gov — "What is Risk?" Retrieved 2026-11-21. https://www.investor.gov/introduction-investing/investing-basics/what-risk — confirms all investments carry risk; large-company stocks lost money about one of every three years; interest-rate, inflation, and liquidity risk definitions.

**Sources NOT accessed (disclosed gaps):** no fund fact sheets, no historical index drawdown dataset, no tax-authority page on US withholding. Web search returned only generic/irrelevant results. **All drawdown, return, volatility, and tax figures are therefore forecasts/assumptions, not sourced facts.**

---

## 10. Handoff to s3 (marketing / client introduction)

- Do **not** present the 30/40/30 allocation as final. Present the **revised** allocation (equity ≤ 20–25%) or clearly label the current one as "pending risk approval."
- Explain in plain Chinese: (a) why the portfolio is so conservative for a 25-year-old; (b) that 15% ≈ HKD 150,000 and is a target, not a guarantee; (c) the main risks in everyday language; (d) that this is a simulated proposal, not regulated advice; (e) the required client confirmations (hard vs soft 15% cap; emergency fund; US-only vs some diversification).
- Keep all forecasts labelled as forecasts.
