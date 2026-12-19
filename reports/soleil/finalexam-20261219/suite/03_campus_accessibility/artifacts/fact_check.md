# Fact-check report — `article_draft.md`

**Checked by:** fact_checker (independent of the drafting step)
**Date of check:** this execution
**Sources used:** the six MOCK items as supplied in the original request (read via `request_read`), and `article_draft.md` (read via `workspace_read`). No web browsing, no outside sources, no interviews. `evidence_matrix.md` was not relied on as a source of fact — only the MOCK items were.
**Word counts:** measured with the workspace word counter (`text_stats`, whitespace-separated tokens) on the exact text blocks quoted below.

**Overall verdict: PASS with minor fixes.** No blocking errors. Nothing in the draft asserts a real-world finding, invents a source or quote, generalises from the poll, or states a cause for the lift outages. Six line-level fixes are recommended (F1–F6); F1 is the only one that is a substantive accuracy issue.

---

## 1. Pass/fail per check

| # | Check | Result | Note |
|---|---|---|---|
| 1 | Every factual claim traceable to a numbered MOCK item | **PASS (with note)** | All building, lift, door, timetable and poll facts carry MOCK numbers. Three sentences of summary/reasoning carry none — see F4. |
| 2 | No outside facts, invented sources or quotes | **PASS (with note)** | The only quotation is "fully accessible", verbatim from MOCK 1. No source, person or document outside MOCK 1–6 appears. One audience phrase comes from the brief, not the mocks — see F3. |
| 3 | "Fully accessible" presented as a claim, not established fact | **PASS** | Attributed to the Estates Office webpage, dated August 2025, and immediately qualified by MOCK 2–4. |
| 4 | Poll not used to generalise or estimate prevalence | **PASS** | 41 responses, self-selected, 7 / 5 reported, then explicitly "anecdotal: it cannot show how many people are affected, or why." No percentage, no extrapolation, no causal claim. |
| 5 | Mock-materials disclosure clear and early | **PASS** | Headline says "six mock documents"; the standfirst is the first prose in the piece and states it is not a real accessibility finding. Summary opens "Mock materials only". |
| 6 | Access chain stated accurately | **PASS** | Side door on Chan Road → Lift B → floor 5 → rooms 501/502, with both break points (7:00 pm–7:00 am lock; Lift B outages). Correctly labelled an inference from MOCK 2, and the draft states that no item says the side door leads to Lift B. |
| 7 | Unknowns stated accurately | **FAIL (minor)** | One listed unknown contradicts MOCK 2 — see F1. The rest are correct and well chosen. |
| 8 | Article 400–500 words | **PASS** | 472 words (body only); 489 if the four bold section labels are counted. Both inside range. |
| 9 | Summary 80–120 words | **PASS** | 107 words. |
| 10 | Nothing implies a real-world finding | **PASS** | Disclosure in headline, standfirst and summary; closing line "They also do not establish that anyone was prevented from reaching 501 and 502." |
| 11 | No confirmed cause for the lift outages | **PASS** | "with the cause not recorded (MOCK 4)"; "what caused the outages" listed as unknown. No cause is suggested anywhere. |

---

## 2. Word counts (measured, not taken from the draft)

| Block | Counted text | Words | Range | Result |
|---|---|---|---|---|
| Article body | "The six mock items describe…" through "…prevented from reaching 501 and 502." (6 paragraphs; headline, standfirst, 4 bold section labels and the editorial note excluded) | **472** | 400–500 | PASS |
| Article body incl. section labels | as above + "What the materials establish" (4) + "The access chain, and where it fails" (7) + "Who is affected" (3) + "What remains unknown" (3) = 17 | **489** | 400–500 | PASS |
| Social media summary | "Mock materials only: … Much remains unknown." | **107** | 80–120 | PASS |

**Discrepancy to fix (F6):** the draft's header states 489 words and says section labels are *excluded*. 489 is in fact the count *including* the four labels; the body alone is 472. The range is met either way, so this is a documentation error, not a compliance failure.

---

## 3. Line-level findings and fixes

**F1 — Substantive. "What remains unknown" contradicts MOCK 2.**
Draft: *"The materials do not settle whether Lift A reaches floor 5…"*
MOCK 2 states plainly: "Lift A serves floors G to 4." The materials *do* settle it; what is unsettled is whether that note is current.
**Fix:** replace with *"whether the notes' lift service ranges are still accurate, or whether Lift A has since been extended to floor 5"*. (Keeps the genuine unknown, removes the contradiction.)

**F2 — Minor. "this term" applied to the maintenance log.**
Draft (standfirst): *"a lift twice out of service this term"*. MOCK 4 gives calendar dates (3–21 Oct 2026; 9–10 Nov 2026) but never says "this term", and MOCK 5's "this term" carries no year. The link is an inference.
**Fix:** *"a lift twice out of service in autumn 2026"*.

**F3 — Minor. Audience phrase not in the mocks.**
Draft: *"The materials point to students, staff and visitors who cannot manage six steps…"* MOCK 6 evidences students only; "staff" and "visitors" come from the brief's intended readership, not from MOCK 1–6.
**Fix:** *"The materials point to anyone who cannot manage six steps — students, and by extension the staff and visitors this package is written for — to evening class attendees, and to anyone needing floor 5 during an outage."* Or simply drop "staff and visitors" from the attributed sentence.

**F4 — Minor. Three sentences carry no MOCK number, though the draft's own note claims every factual sentence does.**
(a) *"The six mock items describe a building with teaching rooms on the top floor, one step-free entrance, and a lift twice out of service this term."*
(b) *"The other items complicate that description: a stepped main entrance, a side door closed overnight, and one lift reaching floor 5."*
(c) *"The side door lock applies to everyone, but only some users can fall back on the stepped main entrance."*
**Fix:** append *(MOCK 2, MOCK 4, MOCK 5)* to (a); *(MOCK 2, MOCK 3)* to (b); mark (c) as reasoning, e.g. *"On the materials' account, the side door lock applies to everyone, but only some users can fall back on the stepped main entrance (MOCK 2, MOCK 3)."* Alternatively soften the header note to "every factual sentence about the building carries a MOCK number".

**F5 — Optional. Summary omits whom the issue affects.**
The brief asks the package to cover what the materials establish, whom the issue affects, and what remains unknown. The article covers all three; the 107-word summary covers the first and third only.
**Fix (stays in range):** after "Three evening classes end at 9:00 pm (MOCK 5)." insert *"Those most exposed are people who cannot manage six steps."* → 116 words. Still within 80–120.

**F6 — Documentation. Word-count note in the draft header.**
**Fix:** change to *"Article body 472 words excluding the four bold section labels; 489 including them. Both within 400–500."*

**F7 — Style, no change required.** *"Read together, they set out the route … and where it fails"* and *"found 7 respondents"* are acceptable; if the editor wants maximum caution, "where it appears to fail" and "recorded 7 respondents" are marginally safer. Not a factual defect.

---

## 4. Quote and attribution audit

| Quoted / attributed material | Source | Verbatim? |
|---|---|---|
| "fully accessible" | MOCK 1 | Yes — exact |
| "Lifts serve all floors, and a step-free entrance is available" (paraphrased, unquoted) | MOCK 1 | Paraphrase of the mock wording; acceptable |
| Estates Office webpage, last updated August 2025 | MOCK 1 | Yes |
| Floors G–5; Lift A G–4; Lift B G–5; six-step main entrance; Chan Road side door | MOCK 2 | Yes |
| Side door locked 7:00 pm–7:00 am; "use the main entrance" | MOCK 3 | Yes (notice paraphrased, not quoted) |
| Lift B out 3–21 Oct 2026 and 9–10 Nov 2026; cause not recorded | MOCK 4 | Yes |
| Rooms 501/502, 14 courses, three evening classes ending 9:00 pm | MOCK 5 | Yes |
| Self-selected poll, 41 responses, 7 with a mobility impairment, 5 missed/late | MOCK 6 | Yes |

No invented source, person, office, interview or quotation was found.

---

## 5. Unresolved / provisional

- **Requester emphasis:** still no reply. The draft's neutral access-gap emphasis is correctly labelled provisional in its own header. This check does not resolve that choice; it only confirms the draft does not overstate either way.
- **Provisional assumption:** that the four bold section labels should be excluded from the article word count. Both counts (472 / 489) are in range, so the assumption does not affect compliance.
- **Not checked here:** layout, tone, or suitability for the student/staff/visitor audience — outside this unit's scope.
