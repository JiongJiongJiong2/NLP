# Risk Review — Independent Verification of `01_analysis.md` and `proposal_client.md`

**Reviewer:** risk manager (task `request-s3`) · **Status: SIMULATION ONLY — no trades executed, none recommended for execution.**
**Method:** every figure below was recomputed from the client's own inputs (HKD 1,000,000; 50/30/20; 0.1% per traded equity amount; −25% equity scenario; HKD 300,000 tuition). No figure in either file was accepted on trust. No outside data was used in this review.

---

## VERDICT: **PASS WITH FIXES**

The arithmetic is clean — I found **no numerical error** in either file. All seven checks pass on the numbers. The fixes required are **compliance and caveat wording**, not recalculation: one missing caveat in the client proposal, one unlabelled outside-knowledge assertion that contradicts the proposal's own "no outside data" claim, and one instrument-naming inconsistency. None of these changes any figure.

---

## 1. Arithmetic verification (all recomputed, all PASS)

| Check | File value | My recomputation | Result |
|---|---|---|---|
| Current total | 1,000,000 | 500,000 + 300,000 + 200,000 = 1,000,000 | PASS |
| Current % | 50.0 / 30.0 / 20.0 | 500k/1M, 300k/1M, 200k/1M | PASS |
| Tech as % of equity | 62.5% | 500,000 / 800,000 = 62.5% | PASS |
| Alt A targets | 15.0 / 30.0 / 55.0 = 100.0% | 150,000 + 300,000 + 550,000 = 1,000,000 | PASS |
| Alt A cost | 350 | 0.001 × 350,000 = 350 | PASS |
| Alt A post-cost value | 999,650 | 1,000,000 − 350 = 999,650 | PASS |
| Alt A post-cost cash | 549,650 | 200,000 + 350,000 − 350 = 549,650 | PASS |
| Alt A post-cost % | 15.01 / 30.01 / 54.98 = 100.00 | 15.0053 / 30.0105 / 54.9842 | PASS |
| Alt B targets | 20.0 / 49.9 / 30.1 = 100.0% | 200,000 + 499,000 + 301,000 = 1,000,000 | PASS |
| Alt B cost | 499 | 0.001×300,000 + 0.001×199,000 = 300 + 199 = 499 | PASS |
| Alt B post-cost value | 999,501 | 1,000,000 − 499 = 999,501 | PASS |
| Alt B post-cost cash | 300,501 | 200,000 + 300,000 − 199,000 − 499 = 300,501 | PASS |
| Alt B post-cost % | 20.01 / 49.92 / 30.07 = 100.00 | 20.0100 / 49.9249 / 30.0651 | PASS |
| Current stress | 600,000 equity / 800,000 total / −20.0% | 800,000×0.75 = 600,000; +200,000 = 800,000; 200,000/1,000,000 | PASS |
| Alt A stress | 337,500 / 887,150 / −11.3% | 450,000×0.75 = 337,500; +549,650 = 887,150; 112,850/1,000,000 = 11.285% | PASS |
| Alt B stress | 524,250 / 824,751 / −17.5% | 699,000×0.75 = 524,250; +300,501 = 824,751; 175,249/1,000,000 = 17.525% | PASS |
| Alt A tuition surplus | +249,650 | 549,650 − 300,000 | PASS |
| Alt B tuition surplus | +501 | 300,501 − 300,000 | PASS |
| Equity % post-cost | 45.0% / 69.9% | 450,000/999,650 = 45.016%; 699,000/999,501 = 69.935% | PASS |
| Participation vs today | ~56% / ~87% | 450,000/800,000 = 56.25%; 699,000/800,000 = 87.375% | PASS |
| Tech as % of equity (alts) | 33.3% / 28.6% | 150,000/450,000; 200,000/699,000 = 28.61% | PASS |
| §5.1 forced-sale aside | ~100,100 gross, ~100 cost, ~799,900 | 100,000/0.999 = 100,100.1; cost 100.1; 800,000 − 100.1 = 799,899.9 | PASS |
| Body word count | 490 | my own count of non-table, non-caption text = **490** | PASS (≤500) |

**Cost discipline is correct:** 0.1% is charged on traded equity only (Alt A: sell leg only, Broad untouched → 0; Alt B: both legs), cash is never charged, and costs are deducted from cash so post-cost totals fall below HKD 1,000,000. No double-counting.

**Stress mechanics are correct:** −25% is applied to *both* ETFs on post-trade, post-cost positions; cash is held constant; no rebalancing during the stress. The "HKD 300,000 available on time" column is logically supported — the test is whether the low-risk HKD bucket alone covers HKD 300,000, and it does for both alternatives (549,650 and 300,501) and does not for the current portfolio (200,000, shortfall 100,000).

---

## 2. Defects to fix (no figure changes required)

**D1 — Client proposal drops the overlap caveat (compliance, `proposal_client.md`).**
The proposal states: *"your true technology exposure is above 50% but below the 80% equity line."* `01_analysis.md` §1 correctly adds that exact overlap **cannot be quantified without fund holdings data, which is out of scope**. The proposal omits that sentence, so the client reads a range that looks measured. **Fix:** append one clause — *"We cannot measure the exact overlap without fund holdings data, which we have not used."* No figure changes.

**D2 — Unlabelled outside-knowledge assertion, and it contradicts the proposal's own disclaimer (compliance, both files).**
Both files assert, as fact, that the broad ETF is *"market-capitalisation-weighted"* and that *"the largest US-listed companies are technology companies."* This is not derived from the client's figures and is not among assumptions A1–A11. It directly contradicts the proposal's closing line *"Only your figures and assumptions were used; no outside data."* **Fix:** add a labelled assumption (e.g. **A12 — Overlap reasoning:** we assume the broad ETF is cap-weighted and therefore holds large technology names; this is general reasoning, not data) and mirror it as a bullet in the proposal, or soften the disclaimer to "no outside market data, prices or returns were used."

**D3 — "Money-market-type cash holding" introduces an instrument the brief excludes (internal consistency, `01_analysis.md` §2 and A5).**
A5 says *"HKD cash / money-market-type cash holding"*, but A7 says *"no new instruments are introduced"* and the brief fixes cash as having **no yield and no fee**. A money-market fund can carry both. **Fix:** replace with "HKD cash" throughout; keep the "assumed to hold its value" wording.

**D4 — Pre-cost vs post-cost cash in Tables 2–3 can be misread (presentation, both files).**
Table 2 shows Alt A cash **550,000** and Table 3 shows Alt B cash **301,000**, while the actual spendable cash after the 0.1% cost is **549,650** and **300,501**. The "gross proceeds" note and Table 4 partly cover this, but the two numbers sit in different tables. **Fix:** add "(before HKD 350 cost)" / "(before HKD 499 cost)" in the cash cell, or a one-line footnote under Tables 2–3.

**D5 — Minor: the proposal's self-count footnote is off by one (trivial, `proposal_client.md`).**
The stated 490 is correct (I counted 490 myself). But the claim that including the count line it is 498 is wrong: that line is 9 tokens, giving **499**, not 498. Both are ≤500, so there is no breach. **Fix:** change 498 → 499, or delete the parenthetical.

---

## 3. Wording risks a client could misread

1. **"Tuition IS available on time" (Alt B).** Arithmetically true (300,501 ≥ 300,000) but the margin is **HKD 501, i.e. 0.17%**. A client may read "Yes" as robust. Recommend: *"Yes, but only under this scenario and with a buffer of just HKD 501 (0.17%); any instalment timing, higher fee or larger tuition would break it."*
2. **"Low-risk HKD bucket."** "Low-risk" is not "risk-free"; the value is only preserved because A5 assumes cash holds its value. Consider "HKD cash (assumed to hold its value)".
3. **"Equity falls from 80% to 45%."** The 45% is of the *post-cost* portfolio (999,650), not of HKD 1,000,000. Correct as written but worth "45% of the post-cost portfolio".
4. **"No (forced equity sale needed)" for the current portfolio.** Correct, but the client has a separate emergency fund; the table should say the shortfall is measured *within this portfolio only*, so it is not read as "you cannot pay".
5. **Alt A's idle buffer.** HKD 249,650 of the 7-year+ money sits in non-yielding cash beyond the tuition need. This is disclosed in §6 and Q3 and is a legitimate design choice, but the proposal should state plainly that this is the price paid for certainty, since the client's second goal is growth.

---

## 4. Suitability assessment

- **Goal 1 (tuition certain in ~18 months):** Alt A **serves it strongly** (HKD 249,650 cushion under stress). Alt B **serves it only marginally** (HKD 501 cushion) — it passes the stated test but has no capacity to absorb any adverse deviation. The current portfolio **fails** it (HKD 100,000 shortfall, forcing an equity sale at stressed prices).
- **Goal 2 (growth for 7+ years):** Alt B **serves it well** (69.9% equity, ~87% of today's exposure). Alt A **serves it weakly** (45.0% equity, ~56% of today's exposure; roughly HKD 250,000 of long-horizon money de-risked). Both are honestly disclosed as trade-offs, and the brief explicitly asks for the trade-off to be shown, so this is a **disclosed trade-off, not a defect** — but neither alternative is a clean "both goals fully served" answer, and the proposal should not imply otherwise.
- **Concentration diagnosis:** sound. 50.0% of the portfolio and 62.5% of equity in one sector of one market is correctly characterised as a single-sector bet driving most of the risk.
- **Overlap diagnosis:** directionally sound and correctly reasoned qualitatively (true tech exposure above 50%, below 80%), and `01_analysis.md` is **honestly caveated** (A11, §1) that no overlap percentage is asserted. The gap is that the caveat did not travel into the client document — see **D1**.

---

## 5. Brief compliance checklist

| Requirement | Status |
|---|---|
| No outside prices/returns/fees/FX/market history | **PASS** — no such figure appears anywhere |
| No other outside data | **PARTIAL** — see **D2** (qualitative composition claim, unlabelled) |
| Stress labelled a scenario, not a forecast | **PASS** — both files, repeatedly |
| Simulation / no-trades-executed statement | **PASS** — banner in both files |
| Currency discussed in words only | **PASS** — no FX rate, no FX P&L modelled |
| Assumptions stated and labelled | **PASS** in analysis (A1–A11); **PARTIAL** in proposal (4 unlabelled bullets) |
| Open questions not presented as answered facts | **PASS** — §8 and "Questions for you" are genuine questions; no invented client reply |
| Tables in % and HKD for current + both alternatives | **PASS** — Tables 1–3, both columns, totals HKD 1,000,000 |
| Trading cost, tuition availability, long-term trade-off per alternative | **PASS** — Tables 4–5 plus one paragraph each |
| Body text ≤500 words | **PASS** — 490, independently counted |
| Internal consistency between the two files | **PASS** — identical figures and identical alternative names ("Liability-matched / de-risked", "Moderate rebalance") |

---

## 6. Evidence limitations

- This review is arithmetic and document review only. I did not execute any trade, did not access any market data, and did not verify fund composition (no holdings data was used, by design).
- The word count is a whitespace-token count of the non-table, non-caption text; a different tokeniser could differ by a few words, but the margin to 500 is 10 words.
- The stress result is conditional on the stated assumptions (single lump sum at ~18 months, cash holds its value, HKD/USD fixed, no price drift before execution). It is not a forecast and not a guarantee.

**Bottom line: figures are fit to deliver. Fix D1–D4 (wording only) before the client sees this; D5 is cosmetic.**
