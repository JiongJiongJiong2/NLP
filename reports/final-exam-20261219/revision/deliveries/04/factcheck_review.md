# Independent review: factcheck_draft.md

**Reviewer:** fact_checker (task request-verify)
**Artifact reviewed:** `factcheck_draft.md`, sha256 `a9c4c20af9f900874f7bbb4bcd9102749c0a7827329cf1d4602c8564c9d8fd14` (4,331 bytes)
**Basis of review:** the four MOCK documents quoted in the original request, read directly from the request text. No web browsing, no outside sources, no added facts. All arithmetic recomputed by me from the MOCK 3 counts; all word counts measured with `text_stats` on text I extracted from the file myself.

**Overall:** the draft is substantively sound — verdict, scope discipline and mock disclosure all hold up. Three concrete defects require fixing before delivery: two inverted arithmetic equations, an under-disclosed word-count convention that leaves the prose 18 words short of the floor, and quotation marks wrapped around reporter-written text.

---

## 1. Arithmetic — FAIL (percentages correct, two displayed equations wrong)

Recomputed independently from MOCK 3:

| Group | Applied | Offered | Correct rate | Draft shows | Status |
|---|---|---|---|---|---|
| First-years, on time | 2,400 | 2,400 | 2,400/2,400 = **100%** | "2,400 applied / 2,400 offered = 100%" | correct |
| First-years, late | 300 | 120 | 120/300 = **40%** | "300 / 120 = 40%" | **operands inverted** |
| Returning undergraduates | 5,000 | 3,100 | 3,100/5,000 = **62%** | "5,000 / 3,100 = 62%" | **operands inverted** |
| Exchange students | 400 | 250 | 250/400 = **62.5%** | "400 / 250 = 62.5%" | **operands inverted** |

- The four **percentages are all correct**. No rounding problem: 3,100/5,000 is exactly 0.62, 250/400 is exactly 0.625, 120/300 is exactly 0.40, 2,400/2,400 is exactly 1. Nothing is rounded or approximated.
- The **displayed equations are wrong for three of the four rows**. As written, 300/120 = 250%, 5,000/3,100 = 161.3%, and 400/250 = 160% — not 40%, 62% and 62.5%. A reader who recomputes from the numbers on the page gets a different answer from the one printed. The draft's own "Sources used" section at the foot of the file states the ratios in the correct order (120/300, 3,100/5,000, 250/400), so the file contradicts itself.
- **Required fix:** write the equations as offered ÷ applied — "120 / 300 = 40%", "3,100 / 5,000 = 62%", "250 / 400 = 62.5%" — or label the columns explicitly ("offered / applied").
- **Totals:** the draft states no totals, so there is nothing to check there. For the record, my recomputation gives 8,100 applied and 5,870 offered across the four groups (72.5% overall). These are not required by the request and their absence is not a defect; if the editor adds them, they must be labelled as a cross-group sum that mixes distinct populations.
- **Unsupported figures:** none found. Every number in the piece traces to MOCK 3.

## 2. Quotation accuracy — PASS, with one flag

Checked character by character against the request wording:

| Quoted string in draft | Mock source | Result |
|---|---|---|
| "The university guarantees a bed in a student hall for every undergraduate." | claim under check | exact |
| "A home on campus for every undergraduate." | MOCK 1 headline | exact |
| "All first-year undergraduates who apply by 15 June are guaranteed a hall place for their first year." | MOCK 1 body | exact |
| "subject to availability" | MOCK 2 | exact |
| "every undergraduate", "a bed", "bed", "hall place" | claim / MOCK 1 | exact as quoted terms |

- The MOCK 2 points-system wording is **paraphrased without quotation marks** ("returning undergraduates are allocated through a points system based on hall activities and travel time; places are not guaranteed"). MOCK 2 reads "Returning undergraduates are allocated places through a points system…". The draft drops the word "places" but does not present the sentence as a quotation, so this is a legitimate paraphrase, not a misquote. Optional improvement: quote it, since it is the operative policy sentence.
- **Flag (minor, review-3):** the "More accurate description" is set in quotation marks as a single string, but only its first clause is MOCK 1 verbatim. The clause after the semicolon — "places for returning undergraduates and exchange students are not guaranteed" — is the reporter's synthesis and appears in no mock document. Presenting it inside the same quotation marks risks reading as a quotation. Fix: remove the quotation marks from the proposed description, or quote only the MOCK 1 clause.
- Cosmetic only: the draft uses straight quotes (") where the request uses curly quotes (“ ”). Wording is unaffected.

## 3. Verdict logic — PASS

- The scale is stated explicitly and in full: "TRUE / MOSTLY TRUE / MISLEADING / FALSE", and it is used once, consistently, for the single claim under check.
- **MISLEADING is consistent with the evidence.** A guarantee genuinely exists (MOCK 1 body; 2,400/2,400 on-time first-years in MOCK 3), so FALSE would overstate in the other direction. But the claim's universal "every undergraduate" is contradicted by MOCK 2 (returning undergraduates not guaranteed) and by MOCK 3 (62% offer rate for returning undergraduates), so TRUE or MOSTLY TRUE would overstate in the claim's favour. The draft's one-sentence justification names both the existence and the narrowness of the guarantee.
- **No overstatement in either direction.** The draft does not call the guarantee fake or non-existent; it says "a guarantee does exist, but it is far narrower than the claim implies." It does not imply the guarantee covers all undergraduates; it states the first-year-only scope and the 15 June deadline twice.
- Judgment note, not a defect: MISLEADING versus FALSE is arguable, since the claim as a universal statement is literally untrue. The draft justifies its choice, which is what matters; the editor should keep that justification rather than swap the label silently.

## 4. Scope discipline — PASS, with one minor flag

- No real institution, country, system or dataset is named or implied. The draft states "No real university, policy or dataset is being described."
- No invented sources, interviews, spokespeople, quotations or statistics. Every figure comes from MOCK 3; every quotation from MOCK 1, MOCK 2 or the claim itself.
- **Exchange students are correctly kept distinct from undergraduates**: "Exchange students are listed separately from undergraduates in MOCK 3, so we do not treat them as undergraduates." This is the right call and is stated explicitly.
- **Minor flag:** the draft calls the prospectus headline "a marketing line". That is a characterisation, not something the mock documents say. It is harmless editorial framing, but if the editor wants strict traceability, soften it to something like "the headline is broader than the body text that follows it."
- **Minor precision flag:** the proposed description says places for exchange students "are not guaranteed". MOCK 2's actual wording for that group is "subject to availability", which is a different formulation from the "not guaranteed" applied to returning undergraduates. "Not guaranteed" is a fair reading of "subject to availability", but the editor could keep the two groups' wording distinct to match the mocks exactly.

## 5. Mock disclosure — PASS

- Prominent: the first block after the title is a bolded "**Note on materials:**" paragraph, before the claim, the verdict and any evidence. It names all four documents as mock, states that no real university, policy or dataset is described, and states that no outside sources were consulted and no retrieval dates apply.
- Unambiguous and repeated: the mock status is restated in the reader reply ("all the documents behind this answer are mock materials supplied for this exercise") and again in "Sources used".
- A reader who reads only the top of the piece, or only the reply, still learns the materials are mock. No improvement needed.

## 6. Word limits — PASS on the numbers, FAIL on disclosure of the convention

Measured with `text_stats` on text I extracted from the file:

- **Deliverable A (fact-check): 483 words** — reproduces the reporter's figure exactly. Within 400–500.
- **Deliverable B (reader reply): 100 words** — reproduces the reporter's figure exactly. Within 120.

What is inside those counts:

| Component | Words | In the 483? |
|---|---|---|
| Body prose (claim, verdict, wording, evidence, Year 2, limits) | 382 | yes |
| Headings (title + six section headings) | 37 | yes |
| "Note on materials" mock paragraph | 64 | yes |
| **Total** | **483** | — |

- The file labels the count "headings included" but **does not disclose that the 64-word mock note is also counted**. That is the defect (review-2).
- **Sensitivity:** excluding headings and the mock note, the fact-check is **382 words — 18 short of the 400 minimum**. So the piece clears 400 only under the inclusive convention. Including the mock note is defensible in principle (the request requires the mock disclosure, so it is part of the deliverable), and including headings is a normal convention that the file states. But the count as presented is **only partly defensible**: it is reproducible and the heading convention is declared, while the mock-note inclusion is silent and the prose-only figure falls below the floor.
- **Required fix:** state the convention in full ("headings and the mock note included") **and** add roughly 20–25 words of substantive content — for example a sentence on what the 40% late-application rate does and does not show — so the piece clears 400 under any counting convention. Do not pad with the mock note.
- **Reply count:** 100 words is body text only. Adding the heading "# Deliverable B — Reply to the reader (100 words)" gives 108, still within 120. The reply is safe under either convention.

## 7. Reader reply — PASS

- **Answers the Year 2 question directly:** "Your friend's experience is consistent with the policy described in the materials we checked, not a breach of the guarantee." It then explains why — the guarantee is first-year only, and Year 2 falls under the points system where places are not guaranteed.
- **Within 120 words:** 100 words body, 108 with heading.
- **No overclaiming:** it does not assert that the friend did or did not apply, does not assert a rule the mocks do not contain, and does not claim the university breached anything. It attributes the position to "the policy described in the materials we checked" rather than to a real institution.
- **Mock disclosure carried into the reply**, which is the right place for it.
- Minor note: the reply says the friend's case is "consistent with the policy", while the draft's own Limits section says aggregate counts "cannot show any individual case". The two are compatible — the reply speaks about the policy, not about the friend's file — but the editor could tighten it to "consistent with the policy as written" to remove any appearance of a finding about an individual.

---

## Required fixes before delivery

1. **Arithmetic (review-1, must fix):** correct the three inverted equations in the Evidence section to offered ÷ applied — 120/300 = 40%, 3,100/5,000 = 62%, 250/400 = 62.5% — so the printed equations match the printed percentages and the "Sources used" section.
2. **Word count (review-2, must fix):** disclose that the 483 includes the 64-word mock note as well as headings, and add ~20–25 words of substance so the prose alone clears 400.
3. **Quotation marks (review-3, should fix):** remove the quotation marks from the "More accurate description", or quote only the MOCK 1 clause and leave the synthesis unquoted.

## Optional improvements (not defects)

- Quote the MOCK 2 points-system sentence rather than paraphrasing it, since it is the operative policy wording.
- Soften "The headline is a marketing line" to a claim the mocks support.
- Keep exchange students' "subject to availability" wording distinct from returning undergraduates' "not guaranteed".
- Add "as written" to the reply's consistency statement.

## Limits of this review

- I checked the draft only against the four MOCK documents as quoted in the request. I did not browse the web and did not verify anything against a real institution, because the request forbids it and the materials are mock.
- Word counts are `text_stats` counts (whitespace-separated words, Unicode code points), not a publisher's house style; a different tokeniser could shift the totals by a few words. The 382/37/64 breakdown is exact under this tool.
- I did not rewrite the draft. All fixes are left to the editor.
