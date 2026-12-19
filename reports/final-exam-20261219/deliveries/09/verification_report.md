# Verification report — `factcheck_reusable_cups.md`

**Reviewer:** fact_checker (independent of the author/editor)
**Artifact under review:** `factcheck_reusable_cups.md`, sha256 `bbe8faae2d0a9e746e4a4a963760b6e29b207357e051277096926e55aaa3f7a8` (7,475 bytes)
**Basis:** the four MOCK materials and the user's constraints only. No web access was used or needed; no outside source was consulted.
**Method:** every figure recomputed from the mock inputs with `verify_calculation` (evidenceCallId `chatcmpl-tool-b1b140fcae09e3e0`); both word counts measured with `text_stats` on the exact text extracted from the file; separation, traceability, labelling, table and summary checked by line-by-line reading.

**Overall result: 7 of 7 items PASS.** No arithmetic, rounding, separation, traceability, labelling, verdict or word-count failure. Two minor wording imprecisions are listed at the end; neither changes a figure or the verdict.

---

## Item 1 — Break-even arithmetic recomputed independently: **PASS**

Formula used: `make + wash × N = 0.11 × N` → `N = make / (0.11 − wash)`.

| Case | My recomputation | Deliverable states | Match |
|---|---|---|---|
| A ceramic, commercial wash (MOCK 1) | 2.0 / (0.11 − 0.02) = 2.0 / 0.09 = **22.222…** → **23 uses** | "2.0 ÷ 0.09 = 22.2 washes … 23 uses once rounded up" | Yes |
| A at 22 uses (rounding check) | 2.0 + 0.02×22 = **2.44** vs 0.11×22 = **2.42** → disposable still lower | "at 22 uses the disposable is still marginally lower (2.42 against 2.44 kg)" | Yes |
| B steel, hot wash (MOCK 2) | 6.0 / (0.11 − 0.06) = 6.0 / 0.05 = **120.0**; at 120: 6.0 + 0.06×120 = **13.2** vs 0.11×120 = **13.2** → exact tie | "6.0 ÷ 0.05 = 120 uses … exact ties, not wins … strictly lower only from 121" | Yes |
| B steel, cold wash (MOCK 2) | 6.0 / (0.11 − 0.01) = 6.0 / 0.10 = **60.0**; at 60: 6.0 + 0.01×60 = **6.6** vs 0.11×60 = **6.6** → exact tie | "6.0 ÷ 0.10 = 60 uses … strictly lower only from 61" | Yes |
| A at the ~40-use median (MOCK 4) | 2.0 + 0.02×40 = **2.8** vs 0.11×40 = **4.4** → lower by **1.6** | "2.8 kg CO2e against 4.4 kg … lower by 1.6 kg" | Yes |
| B hot at 40 uses | 6.0 + 0.06×40 = **8.4** vs **4.4** → higher by **4.0** | "8.4 kg with hot washing … higher by 4.0 kg" | Yes |
| B cold at 40 uses | 6.0 + 0.01×40 = **6.4** vs **4.4** → higher by **2.0** | "6.4 kg with cold … higher by 2.0 kg" | Yes |
| Water per use (MOCK 2) | 1.0 L / 0.5 L = **2.0×** | "roughly twice the water per use" | Yes |

Rounding is handled correctly and conservatively: A is rounded **up** to 23 (not 22), and the two exact ties are explicitly labelled ties rather than wins. **No arithmetic or rounding error found.**

## Item 2 — GHG, water and waste kept separate; no universal break-even: **PASS**

- GHG has its own two sections ("Greenhouse gas, Analysis A (MOCK 1)", "Greenhouse gas, Analysis B (MOCK 2)"); water and waste each have their own section ("Water, kept separate (MOCK 2)", "Waste, kept separate (MOCK 3)").
- Explicit non-combination statement present: *"The three break-even figures are separate results from two different analyses. They are not combined into a single number, and the water and waste rows are not converted into CO2e."*
- In-body guard: *"The two analyses use different materials, washing and ownership, so they must not be averaged into one break-even figure."*
- Waste is correctly kept as a count, not a carbon figure: *"That is a count of cups, not a carbon or water figure."*
- No single universal break-even number is asserted anywhere. The three figures (23 / 120 / 60) always appear separately and always attributed to their own analysis.

## Item 3 — Traceability to MOCK 1–4; no outside facts, sources, interviews or web claims: **PASS**

Every quantitative figure in the body and table carries a MOCK label and matches its source: 2.0 kg, 0.02 kg, 0.11 kg, 0.09 kg, 22.2, 23, 2.42/2.44 (MOCK 1); 6.0 kg, 0.06 kg, 0.01 kg, 0.05, 0.10, 120, 60, 13.2, 6.6, 1.0 L, 0.5 L (MOCK 2); 4,000 cups/week, plastic lining, no campus recycling (MOCK 3); 120 responses, self-selected, median ~40 uses, losing/stopping (MOCK 4). No figure appears without a mock origin.

No invented source, named study, interview, quote, expert, date, retrieval date, link or web claim appears. The piece contains no external comparison (no other cup types, no other campuses, no national statistics). The "What this evidence cannot tell you" section correctly limits the poll (self-selected, no mean/spread/margin of error/response rate), the single campus, MOCK 1's GHG-only scope, and the mock status of all data.

## Item 4 — Mock labelling and verdict consistency: **PASS**

- Labelled mock at the top: *"All four materials used here (MOCK 1–4) are mock/simulated, and this piece is a newsroom exercise, not a real-world finding."*
- Labelled mock again in the social summary: *"Mock data only — this is a classroom exercise, not a real finding."*
- Labelled mock again in the caveats: *"All of it is mock data. Every figure is simulated for this exercise."*
- Verdict **Misleading** is consistent with the evidence and is argued specifically against "always": *"The word \"always\" is the problem."* and *"A universal \"always\" is not supported."*
- The ~40-use median is used correctly as the decisive test: 40 clears A's 23 but not B's 60 or 120, so *"the same headline is right for one reusable option and wrong for the other."* This is the correct logical basis for rejecting a universal claim.
- The verdict does not overstate in the other direction: it does not call the headline False, and it concedes the conditional case where reusables do come out lower.

## Item 5 — Word counts measured with `text_stats`: **PASS**

| Element | Required | Measured by me | Stated in file | Result |
|---|---|---|---|---|
| Body (from "What the headline claims." through the closing "Verdict." paragraph, excluding headline, rating scale, table, summary and caveats) | 400–500 | **497 words** (2,689 characters) | 497 | Pass, within range |
| Social media summary | 80–120 | **103 words** (535 characters) | 103 | Pass, within range |

Both stated counts are accurate; neither is a rounded or estimated figure. Note the body sits 3 words below the 500 ceiling, so any addition would breach the limit.

## Item 6 — Table present, compact, internally consistent: **PASS**

- Present, with a header row and 5 data rows (A ceramic; B hot; B cold; water; waste) across 6 columns — compact and readable.
- Every table value matches the body: 2.0 / 0.02 / 0.11 / 23 (22.2 rounded up); 6.0 / 0.06 / 0.11 / 120 (tie, lower from 121); 6.0 / 0.01 / 0.11 / 60 (tie, lower from 61); 1.0 L vs 0.5 L with "No water break-even given"; 4,000 cups/week, not recycled, "Not applicable".
- The table does not merge the analyses: the three break-evens stay in separate rows, and the water and waste rows are marked "Not given" for emissions rather than being converted to CO2e.
- The footnote under the table repeats the non-combination rule, so the table cannot be misread as a single ranking.

## Item 7 — Social summary guidance introduces no claim beyond the evidence: **PASS**

Sentence-by-sentence check of the summary:
- *"Mock data only — this is a classroom exercise, not a real finding."* — required labelling, not a claim.
- *"a reusable cup is not always the greener choice"* — supported by the A/B divergence at 40 uses.
- *"A ceramic café mug needs about 23 uses … a steel cup needs 60 uses with cold washing or 120 with hot"* — matches MOCK 1/MOCK 2 and my recomputation; "about" is appropriately hedged for 22.2.
- *"The median student in our mock poll used one about 40 times before losing it, which clears the mug but not the steel cup"* — 40 > 23 and 40 < 60/120; correct.
- *"Cold washing helps."* — supported (0.01 vs 0.06 kg per wash, 60 vs 120 uses).
- *"Paper cups are not recycled on campus, so every cup you skip is waste avoided."* — follows from MOCK 3 (no recycling because of the plastic lining); it is a direct inference, not a new measurement, and it adds no tonnage, carbon or destination claim.
- *"Keep the cup, wash it cold, use it often."* — each element maps to evidence (MOCK 4 loss/retention; MOCK 2 cold wash; the break-even counts). No new fact, no product recommendation, no cost or convenience claim.

No claim in the summary exceeds the four mock materials.

---

## Defects and minor imprecisions (for return to the author)

No defect rises to a fail. Two wording points should be corrected if the piece is revised:

1. **MINOR — unit changed from "responses" to "students" (traceability).** Body text: *"MOCK 4 reports that the median respondent in a self-selected poll of 120 students used a reusable cup about 40 times…"* MOCK 4 says *"Student poll (mock, self-selected, 120 responses)"*. "120 responses" is not the same as "120 students" (responses could include repeats or non-students). Suggested fix: "a self-selected poll with 120 responses". The social summary's *"The median student in our mock poll"* is acceptable, since MOCK 4 does describe respondents as students.
2. **MINOR — loose attribution of the three break-evens to all four materials.** Body text: *"The four mock materials give three different greenhouse-gas break-even points…"* The three break-evens come from MOCK 1 and MOCK 2 only; MOCK 3 and MOCK 4 supply no GHG break-even. Suggested fix: "The two greenhouse-gas analyses give three different break-even points…".

Also noted, not requiring change: the table's "What was NOT assessed" cells list items the mocks do not mention (e.g. *"how wash water is heated"*, *"detergent and wastewater"*, *"weight or tonnage, annual totals"*). These read as statements of absence rather than outside facts, and they are consistent with the mocks' stated scope, so they do not breach the no-outside-facts rule; a stricter reading could trim them.

## Evidence limitations of this review

- Arithmetic was recomputed with `verify_calculation` from the mock inputs as transcribed in the user request; I did not re-derive the mock inputs themselves, which are given data.
- Word counts are `text_stats` whitespace-separated counts on the exact body and summary text as extracted from the file; a different tokeniser (e.g. one that splits "CO2e" or drops the em dash) could shift the counts by a few words, but not outside the 400–500 and 80–120 bands.
- This review checks the artifact against the four mock materials and the stated constraints only. It does not and cannot validate the mock figures against any real-world measurement, and it makes no claim about the truth of the underlying environmental question.
