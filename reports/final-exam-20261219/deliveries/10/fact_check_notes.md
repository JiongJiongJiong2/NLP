# Fact-check notes — `health_service_briefing.md`

**Reviewer:** fact_checker (independent of the author)
**Artifact reviewed:** `health_service_briefing.md`, sha256 `66a8cceb8640c1b320c2b08ac82c67572de3c942f224b55bcf45be095cd8a990`
**Benchmark:** the four MOCK materials quoted in the original request (MOCK 1 fee list 2026–27; MOCK 2 insurance summary; MOCK 3 FAQ last updated 2023; MOCK 4 dental/physiotherapy notice).
**Method:** full read of the artifact, then line-by-line comparison of every figure and coverage claim against the four mock texts, plus an independent word count of both required sections using `text_stats` on text I extracted myself from the file (not the author's stated counts).

**Evidence limitations (stated plainly):** no web access was used and none was needed — the request forbids browsing and the only permissible sources are the four mock texts, which exist solely as text in the request. There is therefore no retrieval date to cite and no external corroboration to offer. This review verifies *internal consistency with the supplied mocks*, not real-world accuracy of any fee. I did not execute the file or test it in a browser; it is a Markdown document with no interactive behaviour to test.

---

## Verdict summary

| # | Check | Verdict |
|---|---|---|
| 1 | Every number correct, attributed, and framed as mock | **PASS** |
| 2 | Coverage claims (full-time local/non-local, part-time, exchange) | **PASS** |
| 3 | 2023 FAQ "free for students" flagged as outdated/conflicting | **PASS** |
| 4 | Dental and physiotherapy marked not yet announced, no invented figures | **PASS** |
| 5 | Mock status prominent and repeated; no sentence readable as a real fee | **PASS** |
| 6 | Word counts: briefing 400–500, social post 80–120 | **PASS** (455 / 95) |
| 7 | Fabrication sweep | **PASS** |
| 8 | Clarity for new students: who is covered / what is unknowable | **PASS** |

**Overall: PASS on all eight items. No blocking defects found.** Three low-priority improvements are listed at the end; none is a factual error.

---

## 1. Every number — PASS

All seven required figures appear, are numerically correct, and are attributed to a named mock document. I found no wrong figure, no unattributed figure, and no figure presented as an official or published fee.

| Figure | Draft line | Mock source line | Verdict |
|---|---|---|---|
| HKD 60 | "The mock fee list for 2026–27 states that a doctor consultation costs HKD 60 for full-time students" | MOCK 1: "Doctor consultation: HKD 60 for full-time students" | Correct, attributed |
| HKD 250 | "…and HKD 250 for part-time students" | MOCK 1: "HKD 250 for part-time students" | Correct, attributed |
| three days | "basic medicines for up to three days are included in the consultation fee" | MOCK 1: "Basic medicines for up to three days: included in the consultation fee" | Correct — the qualifier "up to" is preserved, not flattened to "three days" |
| from HKD 150 | "laboratory tests are charged at cost, \"from HKD 150\"" | MOCK 1: "Laboratory tests: charged at cost, \"from HKD 150\"" | Correct, quoted verbatim, and correctly treated as a floor rather than a fixed price |
| 80% | "the plan reimburses 80% of charges for other medicines and laboratory tests" | MOCK 2: "reimburses 80% of charges for other medicines and laboratory tests" | Correct, attributed |
| HKD 2,000 per academic year | "up to HKD 2,000 per academic year" | MOCK 2: "up to HKD 2,000 per academic year" | Correct — "up to" and "per academic year" both preserved |
| 90 days | "claims must be submitted within 90 days" | MOCK 2: "Claims must be submitted within 90 days" | Correct, attributed |

Additional numeric/date references checked: "2026–27" (MOCK 1, MOCK 4) and "last updated in 2023" (MOCK 3) are both accurate. No figure appears anywhere in the draft that is absent from the mocks.

Attribution is not merely present but repeated: the briefing uses "The mock fee list … states", "The mock insurance summary states", "The mock notice says"; the table cites "(mock fee list 2026–27)" in every row; the Sources section maps each figure to its document.

## 2. Coverage claims — PASS

- **Full-time local and non-local auto-enrolled.** Draft: "The mock insurance summary states that full-time local and non-local students are enrolled automatically." MOCK 2: "Full-time local and non-local students are enrolled automatically." Exact match, correctly attributed.
- **Part-time status unstated.** Draft: "The materials do not state the insurance status of part-time students." This is accurate — MOCK 2 is silent on part-time students. The draft does **not** imply part-time students are covered. It reinforces the gap twice more: in the table ("part-time students' status is not stated") and in the table notes ("does not say whether the 80% reimbursement and the HKD 2,000 per academic year cap apply to part-time students"). This is the single most likely over-claim in this brief and the draft avoids it.
- **Exchange students.** Draft: "Exchange students are explicitly not enrolled and must hold their own insurance." MOCK 2: "Exchange students are not enrolled and must hold their own insurance." Correct; "explicitly" is a fair characterisation of an express statement.
- **No over-claim that the plan covers consultation fees.** This is the second likely over-claim, and the draft handles it correctly. The table's doctor-consultation row reads: "**Not mentioned.** The mock insurance summary lists reimbursement only for other medicines and laboratory tests. It does not say whether consultation fees are reimbursable, so treat this as unknown." That matches MOCK 2, which scopes reimbursement to "other medicines and laboratory tests" only. Nowhere does the draft assert or imply that the HKD 60 / HKD 250 consultation is reimbursable.
- **Basic medicines.** Table: "**Not mentioned.** No separate charge arises under the mock fee list, and the mock summary says nothing about basic medicines." Accurate on both counts.

## 3. The 2023 FAQ "free for students" line — PASS

The line is neither silently used nor silently dropped. It is quoted, attributed, dated, and explicitly marked as conflicting and unresolved, in three separate places:

- Briefing: "the mock FAQ page, last updated in 2023, says \"Visiting the Health Service is free for students\". That line conflicts with the 2026–27 mock fee list, which charges for consultations. We treat the FAQ as outdated and do not resolve the conflict by guessing; the fee list is the more recent document, but neither is official."
- Table notes: "The mock FAQ page (last updated 2023) says \"Visiting the Health Service is free for students\". This conflicts with the 2026–27 mock fee list. The FAQ is treated here as outdated; the conflict is **not** resolved."
- Sources: "Source of the line \"Visiting the Health Service is free for students\", which is treated as outdated and left unresolved against the 2026–27 fee list."

The draft does not adopt "free" as the operative answer, and it does not bury the contradiction. The one inferential step — "the fee list is the more recent document" — is a reasonable reading of "2026–27" versus "last updated 2023", and it is hedged with "but neither is official". See improvement (c) below.

## 4. Dental and physiotherapy — PASS

Both are marked "**Not yet announced**" in the table, with the mock wording quoted: "the mock notice says 2026–27 fees \"will be announced shortly\"". MOCK 4: "Dental and physiotherapy fees for 2026–27 \"will be announced shortly\"." No figure, estimate, range, or placeholder price is invented for either service. The insurance column correctly says "**Not stated.** The mock insurance summary does not mention dental care / physiotherapy, so coverage is unknown" — accurate, since MOCK 2 is silent on both. The briefing and the social post both repeat "not yet announced".

## 5. Mock status — PASS

The disclaimer is the first substantive element of the file, in a blockquote before Section 1, and it is emphatic: "**All four source documents behind this briefing are MOCK materials prepared for this exercise.** … **Every figure below is illustrative only and must NOT be presented or relied on as a published or official fee.**"

It is repeated at every point where figures appear:
- Briefing opening: "none of these figures is a real published fee."
- Briefing close: "This briefing is a writing exercise. It is not advice about real fees, and it should not be circulated as if it were."
- Table preamble: "All amounts below are **mock, illustrative figures** … They are **not published or official fees**."
- Every table row: "(mock fee list 2026–27)".
- Social post: "the figures in our mock materials are illustrative only, not published fees."
- Sources: "They are **mock materials**, not real publications."

I searched for any sentence a reader could mistake for a real published fee. Every monetary statement is either prefixed by "The mock fee list … states" / "The mock insurance summary states" or sits inside the table under the mock preamble. I found no unqualified assertion of a real fee. The only residual risk is presentational, not textual — see improvement (a).

## 6. Word counts — PASS

I extracted both sections from the file myself and counted them with `text_stats`; I did not rely on the author's stated figures.

- **Briefing body (Section 1): 455 words.** Counted as all paragraphs plus the four subheadings, excluding the "**Word count of briefing body …**" line. This reproduces the draft's own claim of 455 exactly. If the four `###` Markdown markers are also counted as tokens, the figure is 459. **Both 455 and 459 fall inside the required 400–500 range.** PASS.
- **Social media post (Section 3): 95 words.** Excluding the "**Word count of social media post …**" line. This reproduces the draft's claim of 95 exactly. **95 falls inside the required 80–120 range.** PASS.

Both stated counts in the artifact are therefore accurate, not merely plausible.

## 7. Fabrication sweep — PASS

I checked for invented sources, dates, quotes, staff, web retrievals, and outside facts, and for any claim of having browsed or contacted anyone. None found.

- **Sources:** exactly the four mock documents, each labelled MOCK 1–4 and each mapped to the claims it supports. No fifth source, no citation to a real institution, no URL.
- **Dates:** the only dates are "2026–27" and "last updated in 2023", both from the mocks. No invented publication or retrieval date.
- **Quotes:** the three quoted strings — "from HKD 150", "will be announced shortly", "Visiting the Health Service is free for students" — are verbatim from MOCK 1, MOCK 4 and MOCK 3 respectively. No invented quotation and no invented speaker.
- **Staff / interviews:** none. No named person, no attributed statement, no "a spokesperson said".
- **Web retrieval:** the Sources section is explicit and honest: "No retrieval dates are given because none of them was accessed online or from any external system; they exist only as text in the request." This is the correct disclosure, not a fabricated one.
- **Outside facts:** I found none. The advisory sentences ("Check with the health service itself…", "Ask about opening hours and what to bring, too, since the materials do not describe either") are recommendations and an accurate statement about the mocks' silence, not imported facts. The draft does not assert opening hours, locations, eligibility rules, or any real-world policy.

## 8. Clarity for new students — PASS

The two things the request demanded be unmistakable are unmistakable, because they are the literal subheadings of the briefing:

- "### Who appears to be covered by insurance" — answers with the three enrolment categories and names the part-time gap in the same paragraph.
- "### What you still cannot work out" — enumerates four specific unknowns: actual "at cost" prices, whether the 80% / HKD 2,000 terms reach part-time students, dental and physiotherapy fees, and the FAQ conflict.

The hedging language "appears to be covered" is well chosen: it signals provisionality rather than asserting entitlement. The table's third column ("What the mock insurance summary does or does not cover") lets a reader answer "am I covered for this?" per line item without reading prose. The closing "What to do before your first visit" converts the unknowns into actions. For a new-student audience the structure is clear and the caveats are not buried.

---

## Prioritised list of required fixes

**P1 — Blocking: none.** No factual error, no wrong figure, no over-claim, no fabrication, no word-count breach. The draft is publishable as a mock exercise in its current form.

**P2 — Should fix before delivery: none.**

**P3 — Optional improvements (not defects; author's discretion):**

- **(a) Add a mock marker to the H1 title.** The title reads "# What a visit to the on-campus health service costs — briefing for new students" with no mock signal. The disclaimer blockquote sits immediately below, so the document as a whole is safe, but a reader who screenshots or forwards only the title and the fee table would lose the framing. Suggested: append "— MOCK MATERIALS" to the H1. This is the only place in the file where mock status is not adjacent to the content.
- **(b) Reconcile "check three things" with the fourth sentence in the social post.** The post opens "check three things", lists First/Second/Third, then adds "Dental and physiotherapy fees are not yet announced." as an unnumbered fourth point. Not a factual error, but the count and the list do not quite match. Either fold dental/physiotherapy into the third point or change "three things" to "these points".
- **(c) Mark the "more recent document" inference as an inference.** "the fee list is the more recent document" is a reasonable reading of "2026–27" against "last updated 2023", but the mocks never state a precedence rule. The sentence is already hedged with "but neither is official", so this is a polish item only; consider "the fee list appears to be the more recent document".

---

## Note for the editor

Nothing in this draft needs correcting for accuracy. If you act on any of the P3 items, re-run both word counts afterwards: the briefing has 45 words of headroom to 500 and the social post has 25 words of headroom to 120, so small edits are safe, but the stated counts in the file must be updated to match any change.
