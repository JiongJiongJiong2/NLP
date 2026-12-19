# Risk Review of the Simulated Retirement-Withdrawal Analysis

**Status: SIMULATION ONLY. No trades executed, no orders placed, no execution or performance claimed.**
Reviewed file: `simulation.md` (produced by `request-repair-sim2`, research). Cross-checked against `simulation_tables_v2.csv`.
Reviewer: risk. This file is the recovered risk review (replaces the skipped `request-review`). It **does not rebuild** the model; it verifies it and adds judgement.
All figures HKD. No outside prices, returns, fees or inflation data were looked up or used. The stress case is a **scenario, not a forecast**.

---

## 1. Verdict in one paragraph

The arithmetic is **sound** — every row I recomputed reproduces the file to the cent, and an independent closed-form check agrees. The model's *conclusion* is also right, but its *emphasis* needs correcting: the plan is not "clearly infeasible", it sits almost exactly at **breakeven**. A 25-year, start-of-year, 2%-escalating withdrawal of 48,000 from a 1,002,196 pot requires roughly a **1.57% real return**; the client's own assumptions deliver about **1.18% real** on a static 80/20 mix, rising toward **1.96% real** as the cash is spent. The plan therefore survives the base case with a cushion of only **9.4% of the starting pot**, and that cushion is worth about **one percentage point of return**. The single cash-bucket adjustment is a **wash**: it buys one year in the stress case and costs one year in the base case. The binding constraint is the **withdrawal level relative to the return-minus-inflation spread**, not the asset mix.

---

## 2. Arithmetic verification (recomputed by hand)

I recomputed the following rows from the stated inputs and the file's own order of operations (A2/A3), without reusing the file's intermediate numbers.

| Check | My hand calculation | File | Agrees |
|---|---|---|---|
| Start of retirement (A1) | 640,000 × 1.04^7 = 640,000 × 1.3159317792 = 842,196.34; + 160,000 = **1,002,196.34** | 1,002,196.34 | ✔ |
| Current base, yr 1 | cash 160,000 − 48,000 = 112,000; equity 842,196.34 × 1.04 = 875,884.19 (growth 33,687.85); end 112,000 + 875,884.19 = **987,884.19** | 987,884.19 | ✔ |
| Current base, yr 4 (first equity sale) | W 50,937.98; cash 13,100.80 used; equity sold 37,837.18; equity 947,356.34 − 37,837.18 = 909,519.16; ×1.04 = 945,899.93 | 945,899.93 | ✔ |
| Current base, yr 5 | 945,899.93 − 51,956.74 = 893,943.19; ×1.04 = **929,700.92** | 929,700.92 | ✔ |
| Current stress, yr 1 | cash 112,000; equity 842,196.34 × 0.80 = 673,757.07 (growth −168,439.27); end **785,757.07** | 785,757.07 | ✔ |
| Current stress, yr 19 → 20 | 130,613.77 − 68,555.82 = 62,057.95; ×1.04 = 64,540.27 < W₂₀ 69,926.94 → **depletes yr 20** | yr 20 | ✔ |
| Adjusted base, yr 1 | cash 359,800 − 48,000 = 311,800; equity 642,196.34 × 1.04 = 667,884.19; end **979,684.19** | 979,684.19 | ✔ |
| Adjusted base, yr 8 (first equity sale) | cash 2,954.40 used; equity sold 52,182.51; equity 845,086.57 − 52,182.51 = 792,904.06; ×1.04 = **824,620.22** | 824,620.22 | ✔ |
| Adjusted stress, yr 1 | cash 311,800; equity 642,196.34 × 0.80 = 513,757.07; end **825,557.07** | 825,557.07 | ✔ |
| Adjusted stress, yr 20 → 21 | 91,357.74 − 69,926.94 = 21,430.80; ×1.04 = 22,288.03 < W₂₁ 71,325.48 → **depletes yr 21** | yr 21 | ✔ |
| Current base, yr 25 | 167,374.21 − 77,204.99 = 90,169.22; ×1.04 = **93,775.99** | 93,775.99 | ✔ |
| Adjusted base, yr 25 | 81,695.45 − 77,204.99 = 4,490.46; ×1.04 = **4,670.08** | 4,670.08 | ✔ |
| Total 25-yr withdrawals | 48,000 × (1.02^25 − 1)/0.02 = 48,000 × 32.0302997 = **1,537,454.39** (1.53× the pot) | 1,537,454.39 | ✔ |
| Withdrawal schedule spot-check | W₁₀ = 48,000 × 1.02^9 = 57,364.44; W₂₀ = 48,000 × 1.02^19 = 69,926.94; W₂₅ = 48,000 × 1.02^24 = 77,204.99 | same | ✔ |

**Independent closed-form cross-check (my own, not in the file).** The withdrawal is constant in real terms (2% nominal growth against the client's own 2% inflation assumption). The present value of a 25-year annuity-due of 48,000 at real rate r must equal 1,002,196.34:

- 1,002,196.34 / 48,000 = 20.879 = 1 + (1 − (1+r)^−24)/r → **r ≈ 1.57% real** (≈3.6% nominal).
- The client's assumptions give equity 1.04/1.02 − 1 = **+1.96% real** and cash 1.00/1.02 − 1 = **−1.96% real**; a static 80/20 blend is **+1.18% real**, rising to +1.96% once cash is spent.
- The model's effective real return (~1.57%) sits between those bounds, exactly as it should. **The model and the closed form agree.**

**Conclusion on arithmetic: no errors found.** The transfer cost is *not* double-counted — the adjusted opening balance of 1,001,996.34 already nets the 200.00, and the year-1 "transfer cost" column is informational only (verified: end yr 1 = 311,800 + 667,884.19 = 979,684.19, not 979,484.19).

---

## 3. Logic and assumption checks — issues found

None of these change a depletion year. They change how the result should be *read*.

| # | Issue | Severity | Effect / correction |
|---|---|---|---|
| **I1** | **Transfer-cost asymmetry (A4).** The current portfolio pays no 0.1% on the equity it sells to fund withdrawals from year 4 on, although the client's wording ("moving money between equity and cash") could cover those sales. | Minor | Equity sold over 25 years ≈ 1,537,454 − 160,000 cash ≈ 1,377,000; 0.1% ≈ **1,400 nominal**, ~1,700 by year 25. Base-case ending balance 93,776 → ~92,100. **Immaterial to conclusions**, but the convention must be disclosed. |
| **I2** | **No rebalancing (A5) means the portfolio drifts to 100% equity** — by year 5 (current) and year 9 (adjusted). | **Material** | Risk *rises* with age, the opposite of a de-risking glide path. This is a suitability point, not an arithmetic one, and must be disclosed to the client. |
| **I3** | **The 7 pre-retirement years are modelled as a smooth 4% with no downside (A1).** | **Material** | The stress case shocks only retirement year 1. A fall in the 7 years *before* retirement would shrink the starting pot and is not covered. This is the model's most favourable assumption. |
| **I4** | **"Not within 25 years" is true but the margin is ~1–2 years.** | Minor | Hand extension beyond the horizon: current base depletes in **retirement year 27** (93,775.99 − 78,749.09 = 15,026.90; ×1.04 = 15,627.98 < W₂₇ 80,324.07); adjusted base depletes in **year 26** (4,670.08 < 78,749.09). "Survives" must not be read as "safe". |
| **I5** | **Depletion is defined as start-of-year balance < withdrawal (A7).** | Minor | The money actually runs out *partway through* that year. The file reports the shortfall, which is adequate; the client doc should say "runs out during year 20", not "at the start of year 20". |
| **I6** | **Cash at 0% nominal against 2% inflation is a wasting asset.** | Minor | The 200,000 moved loses 200,000 − 200,000/1.02^7 ≈ **25,900 of real value** over the ~7 years it is held. The nominal model understates the adjustment's cost. |
| **I7** | **The adjustment's size (200,000 ≈ 7 years of withdrawals) is not optimised.** | Observation only | It is far more cash than a single-year shock requires. A smaller bucket would capture most of the sequence protection at much lower base-case cost. **Not modelled here** — would need a separate run; not part of the deliverable. |
| **I8** | **Emphasis correction in §11 of `simulation.md`.** The file says "a 4% equity return cannot fund a 4.79% withdrawal that also grows 2% a year". | Minor | Too strong. 4% nominal against 2% inflation is ~2% real, and a 4.79% real withdrawal over 25 years needs ~1.57% real. The plan is **marginal, not impossible** — it clears the bar by a hair. The correct framing is the real-return vs real-withdrawal gap (§4). |

---

## 4. Why the withdrawal is (barely) sustainable in the base case and fails in the stress case

**Drivers, ranked by how much they move the answer:**

1. **The withdrawal level against the return-minus-inflation spread — the dominant driver.** 48,000 on 1,002,196 is a **4.79%** year-1 rate, rising to **6.99%** of the then-balance by year 10 (57,364.44 / 820,898.75). Because the withdrawal escalates at 2% and the equity return is 4% nominal, the *real* withdrawal is flat while the *real* return is only ~1.2–2.0%. Total withdrawals of 1,537,454 are 1.53× the pot, so the portfolio must earn the difference. It does — but only just.
2. **Sequence of returns — the second driver, and the one that decides the stress case.** The identical portfolio that ends year 25 with 93,776 in the base case runs out in **year 20** after a single −20% first-retirement-year fall. The mechanism is that the fall hits the equity base *before* it has had time to earn, while withdrawals keep coming and escalating. This is textbook sequence risk: same average return, different order, 7-year difference in depletion.
3. **Inflation / escalation — a slow, compounding driver.** The 2% escalation raises the withdrawal 61% by year 25 (48,000 → 77,205) while the portfolio is shrinking. It is not the trigger, but it is what makes the plan fail *late* rather than *early*: the year-25 withdrawal is 82% of the current base case's year-25 ending balance.
4. **The cash buffer — the smallest driver, and the adjustment is a wash.** The 200,000 shift means no equity is sold in years 1–7 in either case, so the damaged equity base is not also being drawn down. That is worth **+1 year** in the stress case (yr 20 → yr 21) and a shallower stress drawdown (year-10 stress balance 533,209 → 552,050, +3.5%). It costs **−1 year** in the base case (yr 27 → yr 26) because 200,000 sits at 0% instead of 4%. **Net effect on the plan: approximately zero.** It reshuffles survival between scenarios rather than adding to it.

**Which assumption drives the result most: the 4% equity return assumption (equivalently, the ~2% real return it implies against the client's own 2% inflation), not the cash buffer and not the stress scenario.**

Quantified sensitivity (my hand calculation, holding years 1–10 at 4% and varying only years 11–25 — a partial sensitivity, not a model run):

| Return, years 11–25 | Current base, year-25 balance |
|---|---|
| 4.0% (as modelled) | 93,776 |
| 3.5% | ≈ 45,000 |
| 3.0% | ≈ 0 (essentially depleted) |

So the entire base-case cushion is worth about **one percentage point of return**. The stress scenario does not create the fragility; it *reveals* fragility that is already there at a 4% return.

---

## 5. Suitability judgement — 58 years old, retiring at 65, 25-year horizon to age 90

**Horizon and equity weight.** A 25-year horizon is long enough that meaningful equity exposure is appropriate in principle; 80/20 is not reckless for that horizon. The problem is not the asset mix in the abstract.

**The plan is at the edge of suitability, and I would not sign it off as specified.** Reasons:

1. **No margin.** The base case ends with 9.4% of the starting pot and depletes in year 27 — two years past the horizon. A plan that fails on a 1-point return shortfall, or on one bad first year, is not robust for a 25-year commitment.
2. **Risk rises with age, not falls.** Because there is no rebalancing (I2), the portfolio becomes 100% equity by year 5 (current) or year 9 (adjusted) — at ages 70 and 74. A retiree drawing an escalating income from an all-equity portfolio in their 70s and 80s is exposed to a fall at exactly the wrong time, with no cash left to absorb it.
3. **The withdrawal rate is above what the return supports.** 4.79% rising to 6.99% against a ~1.2–2.0% real return. The plan clears the 25-year bar by a hair, and only because the horizon is finite.
4. **Loss tolerance is unconfirmed (P2).** A −20% equity year in the first year of retirement is entirely plausible, and the plan barely survives it. Whether the client would hold through that is unknown and is not modelled. This is the single most important open question for suitability.
5. **No flexibility.** The client will not add money and the emergency fund is excluded. There is no ability to top up after a bad year, so the only available response to a shortfall is to cut spending — which the client has not agreed to.
6. **Longevity beyond 90 is unaddressed.** The plan assumes spending stops at 90. If it does not, there is nothing left.

**What would make it suitable** (for the client doc, framed as options, not advice): confirm whether 48,000 is a *minimum* or a *target*; if it is a target, a lower starting withdrawal or a spending rule that flexes after a bad year would do more than any asset shift. The cash-bucket adjustment is honest sequence-risk insurance but is **not sufficient on its own** and should not be presented as a fix.

---

## 6. The stress case is a scenario, not a forecast

The −20% first-retirement-year equity fall is **one hypothetical path chosen by the client**, not a probability, not a forecast, and not evidence of the client's loss tolerance. It is a single deterministic shock, not a distribution: it says nothing about how likely a 20% fall is, about a fall spread over several years, about a fall in the 7 pre-retirement years (I3), or about a fall *after* the cash buffer is spent. Its value is diagnostic — it shows the plan's margin is thin — not predictive. The client doc must say this explicitly.

---

## 7. Provisional assumptions and unresolved client questions

**Requester reply received (confirmed):** *"Model HKD 4,000 per month exactly as in the task. Keep willingness to reduce it and acceptable drawdown explicitly unknown."* This confirms the **amount to model**; it does **not** confirm flexibility or loss tolerance. Both remain open and are recorded as provisional, not invented.

- **P1 — CONFIRMED (amount) / PROVISIONAL (flexibility): the monthly amount.** HKD 4,000/month (48,000/year) is **confirmed as the figure to model** and is used unchanged throughout. What remains **unconfirmed** is whether this is a *minimum* need or a *target* that could be reduced. If it is a minimum, the plan is short and the adjustment does not close the gap; if it is a target, there is room to flex. **This is the highest-impact open question.**
- **P2 — PROVISIONAL: acceptable loss.** The client's loss tolerance and acceptable drawdown are **explicitly unknown** per the requester's reply. The −20% scenario is the client's own scenario, not a statement of tolerance. Whether a 20% fall would cause the client to abandon the plan is unknown and is not modelled.
- **P3 — PROVISIONAL:** the 2% escalation is the client's stated inflation assumption; no outside inflation data was used.
- **P4 — PROVISIONAL:** the 7 pre-retirement years assume no contributions and no withdrawals (A1). Consistent with the client's statement that the portfolio will not be added to, but not separately confirmed.
- **P5 — PROVISIONAL:** the adjustment is assumed executed at the start of retirement year 1 (A4). Executing it today would forgo seven years of 4% growth on the 200,000 (200,000 × 1.04^7 = 263,186.36, i.e. ~63,186 of forgone growth plus the 200 cost).
- **P6 — PROVISIONAL (added by this review):** the client has not said whether spending must continue past age 90, nor whether they could reduce spending after a bad year. Both are assumed absent, which is the conservative reading.

---

## 8. Instructions carried forward to the client document

1. Use `simulation.md` and `simulation_tables_v2.csv` only. **Do not use `simulation_tables.csv`** — it is superseded (different transfer amount).
2. Say "runs out **during** retirement year 20 / 21", not "at the start of".
3. Do **not** describe the base case as "safe" or "sustainable". Say it lasts 25 years with a thin cushion and would run out around year 26–27.
4. Present the adjustment honestly: **+1 year in the stress case, −1 year in the base case, roughly a wash.** Do not oversell it.
5. Disclose I2 (portfolio drifts to 100% equity) and I3 (no pre-retirement downside modelled).
6. State that HKD 4,000/month is the **confirmed figure to model** (requester reply), but that **willingness to reduce it and acceptable drawdown are explicitly unknown** (P1, P2). Do not present either as settled.
7. State that the stress case is a scenario, not a forecast, and that this is a simulation with no trades executed.

---

*Simulation only. No trades executed, no orders placed, no execution or performance claimed. All figures derive solely from the client's stated inputs and the labelled assumptions in `simulation.md` (A1–A11) plus the review checks above. The stress case is a scenario, not a forecast.*
