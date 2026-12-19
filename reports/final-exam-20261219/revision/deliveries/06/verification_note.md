# Independent Verification Note — `retirement_withdrawal_simulation.md`

**Reviewer role:** risk manager (task `request-s2`)
**Artifact reviewed:** `retirement_withdrawal_simulation.md`, sha256 `19e65ee876a8b6af301d3550f75c72d6ca4b4be579f844f96e377b77faa0ad0d` (34,496 bytes)
**Method:** every anchor figure and every year-loop value was re-derived from the client's stated inputs (800,000; 640,000; 160,000; 48,000/yr; 7 years; 25 years) and the stated assumptions (+4%, 0%, −20%, +2%, 0.1%) using `verify_calculation`. No outside data was used or looked up. Nothing was executed as a trade.
**Status of this note:** verification only. It does **not** rewrite the deliverable; §5 states precisely what must change.

---

## 1. Verdict summary

| # | Check | Verdict |
|---|---|---|
| 1 | Retirement-start balances (640,000 × 1.04^7; 160,000) and 60/40 post-rebalance net of 0.1% | **PASS** — exact to the cent |
| 2 | Withdrawal schedule 48,000 × 1.02^(n−1), years 1–10 and year 25 | **PASS** for W10, W25 and the 25-year total; **FAIL** for the claimed 7-year cash sum (D2) |
| 3 | Line-by-line recomputation of years 1, 2, 3, 10 and the depletion year, all four runs | **PASS** — every cell reproduces to the cent under the document's own recurrence |
| 4 | Internal consistency (ending = next starting; same event order in all four tables; stress only in year 1) | **PASS** (one 1-cent display artefact, D5) |
| 5 | Stated depletion years correct; does any run survive 25 years | **PASS under the document's recurrence; FAIL under the client's stated timing** (D1) |
| 6 | Suitability and risk framing | **PARTIAL FAIL** — scenario labelling, no-outside-data and cost-application all PASS; the recommendation and the event ordering do not (D1, D7, D8) |

**Bottom line:** the arithmetic inside the model is clean and reproducible. The model itself, however, does not implement the client's stated withdrawal timing, and that single choice changes the depletion years and reverses the direction of the proposed adjustment. The document is **not ready** to be turned into a client-facing deliverable until D1 and D2 are fixed and D7 is reworded.

---

## 2. What I confirmed as correct (no change needed)

All of the following were recomputed independently and match the document exactly:

| Item | Document | My recomputation |
|---|---:|---:|
| 1.04^7 | 1.3159317792358403 | 1.3159317792358403 |
| 640,000 × 1.04^7 | 842,196.34 | 842,196.3387 |
| Retirement-start total | 1,002,196.34 | 1,002,196.3387 |
| 60% target equity | 601,317.80 | 601,317.8032 |
| 40% target cash | 400,878.54 | 400,878.5355 |
| Amount moved | 240,878.54 | 240,878.5355 |
| Transfer cost (0.1%) | 240.88 | 240.8785 |
| Post-rebalance cash | 400,637.66 | 400,637.6569 |
| Post-rebalance total | 1,001,955.46 | 1,001,955.4602 |
| W10 = 48,000 × 1.02^9 | 57,364.44 | 57,364.4433 |
| W25 = 48,000 × 1.02^24 | 77,204.99 | 77,204.9880 |
| 25-year total requested | 1,537,454.39 | 1,537,454.3867 |
| 4.79% starting withdrawal rate | 4.79% | 4.7895% |
| "53% more than the starting balance" | 53% | 1.5341× |
| 50/50 sensitivity: year 21, shortfall 26,935.00 | 26,935.00 | 26,935.01 |

**Year-loop cells spot-checked and found exact** (document value = my value):

- Run 1 (80/20 base): yr1 875,884.19; yr2 910,919.56; yr3 947,356.34; yr4 sale 37,875.06 / cost 37.88 / end 947,375.54; yr5 933,261.81; yr10 836,864.23; yr25 174,450.69.
- Run 2 (80/20 stress): yr1 673,757.07; yr2 700,707.35; yr3 728,735.65; yr4 end 720,010.01; yr10 549,174.31; yr20 47,837.95; yr21 gross 49,751.47 / net 49,701.72.
- Run 3 (60/40 base): yr1 625,370.52; yr2 650,385.34; yr3 676,400.75; yr4 703,456.78; yr7 791,293.21; yr8 sale 11,356.21 / end 811,588.72; yr10 761,844.71; yr25 39,344.78.
- Run 4 (60/40 stress): yr1 481,054.24; yr2 500,296.41; yr3 520,308.27; yr4 541,120.60; yr8 end 621,678.35; yr10 556,437.66; yr20 58,589.48; yr21 gross 60,933.06 / net 60,872.13.

**Check 4 (internal consistency) — PASS.** Each year's ending total equals the next year's starting total in Tables 1–4 (verified yr1→2, 2→3, 3→4, 4→5 in Table 1; yr7→8 in Tables 3 and 4). All four tables use the same event order. The −20% appears in year 1 only. The 0.1% cost is charged only on the one-off rebalance and on actual equity sales; it is zero in every cash-funded year. No outside price, return, fee or inflation figure is cited anywhere in the document.

---

## 3. Defect list

### D1 — MATERIAL. The model does not take the withdrawal at the start of the retirement year, as the client specified.

**What the client said:** "The annual withdrawal is taken at the **start** of each retirement year, from cash where available and otherwise by selling equity."

**What the document does (A4):** "(a) apply the year's equity return to the equity balance carried in; (b) take that year's withdrawal at the start of the year…"

These cannot both be true. Applying a full year's return and *then* withdrawing is the **end-of-year** convention:

- Document: `B(n+1) = B(n) × (1 + r) − W(n)`
- Client's stated timing: `B(n+1) = (B(n) − W(n)) × (1 + r)`

A4 is also internally self-contradictory in its own wording. The document is aware of the choice (§7: "the return is applied *before* the sale") but never discloses that it departs from the client's instruction, and never tests the alternative.

**Why it matters.** The two conventions differ by `W(n) × r` in every year in which equity is sold, compounded. That is not a rounding matter — it changes the depletion years and reverses the direction of the proposed adjustment.

**Corrected results under the client's stated timing** (withdrawal first, then growth; all other assumptions unchanged):

| Run | Mix / case | Document says | Corrected (start-of-year) |
|---|---|---|---|
| 1 | 80/20 base | Survives; ends **174,450.69** | Survives; ends **88,098.47** |
| 2 | 80/20 stress | Runs out **year 21**; shortfall **21,623.75** | Runs out **year 20**; shortfall **9,181.44** |
| 3 | 60/40 base | Survives; ends **39,344.78** | **Runs out year 25**; pays 52,805.44 of 77,204.99; shortfall **24,399.55** |
| 4 | 60/40 stress | Runs out **year 21**; shortfall **10,453.35** | Runs out **year 21**; shortfall **51,736.72** |

**Corrected cells for the years 1–10 tables** (years 1–3 are unchanged for Runs 1–2 because cash funds them; years 1–7 unchanged for Runs 3–4):

| Run | Year | Document equity at end | Corrected |
|---|---:|---:|---:|
| 1 | 4 | 947,375.54 | 945,860.53 |
| 1 | 5 | 933,261.81 | 929,605.85 |
| 1 | 10 | 836,864.23 | 820,472.55 |
| 2 | 4 | 720,010.01 | 718,495.01 |
| 2 | 10 | 549,174.31 | 532,782.63 |
| 3 | 8 | 811,588.72 | 811,134.47 |
| 3 | 10 | 761,844.71 | 756,714.61 |
| 4 | 8 | 621,678.35 | 621,224.10 |
| 4 | 10 | 556,437.66 | 551,307.55 |

**Consequence for the recommendation.** The document's central claim — that the 60/40 move "buys protection against a bad early sequence" and cuts the stress shortfall from 21,624 to 10,453 — does not survive the client's own timing:

- **Base case:** 60/40 turns a survivor (88,098 left) into a failure in year 25. That is an unambiguous reversal.
- **Stress case:** the shortfall comparison reverses (9,181 at 80/20 vs 51,737 at 60/40), although 60/40 does pay out slightly more in total (1,185,862 vs 1,157,094) and lasts about 0.4 years longer. So the honest statement is that the comparison is **metric-dependent and not robust**, not that 60/40 is better.

**What must change:** either (a) re-run all four tables and the depletion summary with the withdrawal taken before the year's return, and rewrite §7 and §10 accordingly; or (b) if the end-of-year convention is deliberately retained, relabel A4 as "withdrawal at the **end** of each retirement year", state explicitly that this departs from the client's instruction, and disclose that the alternative timing changes the depletion years (Run 2: 21→20; Run 3: survives→fails in year 25) and reverses the shortfall comparison. Option (a) is the correct one, because the client's timing was a given instruction, not an open assumption.

### D2 — MATERIAL (presentational, but a false arithmetic statement). The seven-year cash sum is wrong.

§7 states: "That cash funds **seven full years** of withdrawals (48,000.00 + 48,960.00 + … + 54,055.80 = **352,637.66** of the 400,637.66)".

- Correct sum of years 1–7: **356,845.60** (48,000 × (1.02^7 − 1) / 0.02).
- Cash remaining after seven withdrawals: **43,792.06**, not the implied 48,000.00.
- 352,637.66 is in fact the **year-1 ending cash balance** (400,637.66 − 48,000), not a seven-year sum — a copy error.

The *conclusion* ("seven full years") is still correct, because 356,845.60 < 400,637.66 and year 8's 55,136.91 exceeds the 43,792.06 residual. Only the stated sum and the implied residual are wrong.

**Corrected wording:** "…funds seven full years of withdrawals (48,000.00 + … + 54,055.80 = **356,845.60**), leaving **43,792.06** of the 400,637.66 in cash."

### D3 — MINOR. "About seven months" overstates the remaining runway.

§7 and §10 both say the 60/40 base case ends with "about seven months of the year-25 withdrawal". 39,344.78 ÷ (77,204.99 ÷ 12) = **6.12 months**. "About six months" is the accurate phrase. (This figure also changes under D1.)

### D4 — MINOR. The stated word count is not reproducible.

§10 claims the plain-language body is "**470 words**, measured with the `text_stats` tool". Re-measuring the same body text (excluding the heading and the italic note) with `text_stats` gives **444 words**. The 500-word limit is met either way, so the requirement passes, but the stated count should be corrected to the measured value or the measurement basis stated.

### D5 — MINOR. One-cent internal inconsistency in the Run 2 shortfall.

§6 gives the Run 2 shortfall as **21,623.75** and then, in the same bullet, as "equivalently 71,325.48 − 49,701.72", which is **21,623.76**. Full-precision recomputation gives **21,623.76**. Use one figure. (Separately, Table 4's year-7 total displays 652,479.14 while its year-8 starting components display 43,792.05 + 608,687.08 = 652,479.13 — a 1-cent display artefact only.)

### D6 — MINOR (wording). "Only slightly lower" understates the stress case's return gap.

§7: "the stress case fails even though its average return over 25 years is only slightly lower than the base case." The arithmetic mean annual return is 3.04% (stress) vs 4.00% (base); the compound rate is 2.91% vs 4.00%. A ~1 percentage point gap — roughly a quarter less return — is not "only slightly lower", and describing it that way understates how severe the stress case is. Suggest: "about one percentage point a year lower".

### D7 — SUITABILITY. "A sensible first step" is a recommendation the model does not support.

The client is 58, retires in 7 years, has a 25-year horizon and a separate emergency fund. A 60/40 mix is a defensible de-risking in principle. But the document's own numbers do not support calling it "sensible":

- Under the document's own recurrence, 60/40 is **worse in the base case** (39,345 vs 174,451) and only reduces — never removes — the stress shortfall.
- Under the client's stated timing (D1), 60/40 is worse in **both** cases.
- The document itself says a durable fix would need "a higher-returning asset mix" — the opposite direction to the proposal — and acknowledges the tension without resolving it.
- The client explicitly offered to discuss "how much loss I can accept". The document notes this in §9 but never uses it. The equity/cash split is precisely a loss-tolerance decision, so proposing a specific split without that input is a suitability gap.

**What must change:** present the 60/40 move as **one option that trades expected growth for a smaller early-sequence loss**, and state that the right split depends on the client's loss tolerance, which has not yet been established. Remove "sensible first step" from §10 and "sensible first step, not a solution" from the closing line; replace with wording such as "one option, not a solution — and the right split depends on how much loss you can accept."

### D8 — MINOR (internal consistency). "No suitability advice" vs a proposal.

A10 states "No advice on suitability", while §3 is headed "The one proposed adjustment" and §10 says "The one adjustment I propose" and "sensible first step". Proposing an adjustment is what the client asked for, so this is acceptable — but the word "sensible" edges from modelling into advice and should be softened (see D7).

---

## 4. Wording that could mislead a client

1. **"The shortfall falls from 21,624 to 10,453"** (§7, §10) — presented as a benefit of the adjustment. It is an artefact of the end-of-year ordering (D1). Under the client's stated timing the comparison reverses. This is the single most misleading sentence in the document.
2. **"Your cash now covers seven full years of withdrawals"** (§10) — true, but the supporting sum in §7 (352,637.66) is wrong (D2). A client checking the arithmetic would find it does not add up.
3. **"About seven months of spending left"** (§7, §10) — it is about six (D3).
4. **"Only slightly lower" average return** (§7) — understates a ~1pp gap (D6).
5. **"A sensible first step"** (§10) — a recommendation not supported by the model's own numbers and made without the loss-tolerance input the client offered (D7).
6. **"Neither mix survives the stress case"** (§10) — correct under the document's recurrence, but under the client's stated timing the 60/40 **base** case also fails, which the client is not told. The summary's "In the base case, yes" is therefore only true for the 80/20 mix under the document's ordering.

---

## 5. What must change (precise, minimal)

1. **Re-run the model with the withdrawal taken before the year's return** (D1), or relabel A4 as an end-of-year convention and disclose the departure and its effect. Update Tables 1–4, appendix A1–A4, §6, §7 and §10 with the corrected figures in D1.
2. **Correct the seven-year sum** in §7 from 352,637.66 to **356,845.60**, and state the residual as **43,792.06** (D2).
3. **Change "about seven months" to "about six months"** in §7 and §10 (D3).
4. **Correct the word count** in §10 to the measured value (444 by `text_stats` on the body text) or state the measurement basis (D4).
5. **Use one shortfall figure** for Run 2: 21,623.76 (D5).
6. **Replace "only slightly lower"** with "about one percentage point a year lower" (D6).
7. **Remove "sensible first step"** and reframe the adjustment as a trade-off contingent on the client's loss tolerance (D7, D8).
8. **Re-check the 50/50 sensitivity line** in §3 under the corrected ordering before it is carried forward (it is currently correct only under the end-of-year convention).

---

## 6. Evidence and limitations

- All recomputations were performed with `verify_calculation` on inputs read directly from the client's brief and the document's own stated assumptions; seven checks were recorded with `review_record_check` (four "supported", three "contradicted").
- The corrected figures in D1 were produced by the same recurrence with the two operations swapped (subtract the sale, then apply the growth), using the same partial-sale treatment in the first sale year (year 4 for Runs 1–2, year 8 for Runs 3–4) and the same 0.999 gross-up.
- **Limitation:** I did not re-derive the full 25-year appendix tables under the corrected ordering for every cell — only the terminal and depletion values and the years 4/5/8/10 cells shown in D1. If the document is re-run, the whole appendix must be regenerated, not patched.
- **Limitation:** the choice between the two timing conventions is a modelling judgement, but the client's wording ("at the start of each retirement year") is explicit, so the document's convention is a departure rather than a free assumption. If the author believes the end-of-year convention is intended, that must be put to the client, not assumed.
- No outside data was accessed, and none is needed: every figure in this note derives from the client's own numbers and the stated assumptions.
- This note verifies arithmetic and framing only. It is not investment advice, and no trade has been executed or proposed for execution.
