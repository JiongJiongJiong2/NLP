# Fact-Check Report — protocol-s3

**Reviewer:** fact_checker (task protocol-s3)
**Artifacts reviewed:**
- `briefing.md` (sha256 c78086de6e845385c9b552084700356c7f31269e387a0cce49c998409d5bbe88)
- `fee_table.md` (sha256 2eff711d9b4c713dc5e36c987377987283214127630294c1d909224775771dc3)
- `social_post.md` (sha256 075307b68e471a67a22234c10964fc5ab795e9d1b2daec824d994a4802ad1a1b)

**Reference base:** the four MOCK materials in the request (MOCK 1–4) and `fact_sheet.md` (protocol-s1, sha256 26cca3121f3d18dc0a4443e41b1d4ab015226a3f5f0f81f326311860edb256b8).
**Method:** independent re-count with `text_stats`; line-by-line comparison of every figure and claim against MOCK 1–4 and the fact sheet. No web browsing (per task rules). Deliverables were NOT rewritten.

---

## 1. Word counts (independently re-counted)

| File | Requirement | My re-count (text_stats) | Verdict |
|---|---|---|---|
| `briefing.md` | 400–500 words | **426 words** (2,555 characters) | PASS — matches editor's claim |
| `social_post.md` | 80–120 words | **105 words** (622 characters) | PASS — matches editor's claim |

**Caveat (borderline, see Defect 2):** the 426-word count includes the mandatory MOCK disclosure blockquote (~48 words). Excluding that blockquote, the substantive briefing prose is **362 words**, which is below the 400-word minimum. The count is compliant only if the disclosure block is counted as briefing text. The editor should state the counting convention explicitly, or expand the body.

## 2. Traceability of every figure and claim

All figures/claims were checked against MOCK 1–4 and the fact sheet:

- HKD 60 full-time / HKD 250 part-time consultation → MOCK 1 ✓
- Basic medicines up to 3 days included → MOCK 1 ✓
- Other medicines charged at cost → MOCK 1 ✓
- Laboratory tests at cost, "from HKD 150" → MOCK 1 ✓
- Dental/physiotherapy "will be announced shortly" → MOCK 4 ✓
- Full-time local & non-local auto-enrolled → MOCK 2 ✓
- 80% reimbursement of other-medicine and lab-test charges → MOCK 2 ✓
- Up to HKD 2,000 per academic year → MOCK 2 ✓
- Claims within 90 days → MOCK 2 ✓
- Exchange students not enrolled, must hold own insurance → MOCK 2 ✓
- 2023 FAQ "Visiting the Health Service is free for students" → MOCK 3 ✓
- "Roughly three years older" → derived from MOCK 3 (2023) vs MOCK 1 (2026–27) ✓

**No outside facts or invented figures found.** One invented *retrieval* detail was found (Defect 1).

## 3. Mock status disclosure

- `briefing.md`: prominent blockquote at the top — "MOCK MATERIALS ONLY… NOT published fees, NOT official policy, and NOT current." ✓
- `fee_table.md`: title "(MOCK — NOT PUBLISHED FEES)" plus the same blockquote. ✓
- `social_post.md`: opens with "⚠️ MOCK DATA — not real fees." ✓

Figures are **not** presented as published fees in any file. PASS.

## 4. Coverage statements

- Full-time local and non-local students auto-enrolled → stated ✓
- Exchange students not enrolled → stated ✓
- Part-time insurance status unstated → stated ✓

Accurate and consistent across all three files. PASS.

## 5. "Cannot tell" items

The briefing lists: actual other-medicine cost; actual laboratory-test cost (only "from HKD 150"); whether part-time students are insured; whether the 2023 "free" FAQ still applies; dental/physiotherapy fees; and net out-of-pocket after reimbursement. All four required items are present. PASS.

## 6. 2023 FAQ vs 2026–27 fee-list contradiction

Represented fairly: the briefing notes the direct conflict, the FAQ's age (~3 years), that "free" was never defined, and advises treating it as "stale and unverified." PASS.

## 7. Fee table accuracy

The table reproduces the mock figures exactly (HKD 60 / HKD 250; basic medicines included; other medicines at cost; lab tests "from HKD 150"; dental/physiotherapy to be announced), each row tagged to MOCK 1 or MOCK 4. PASS.

---

## Defects

**Defect 1 (minor — invented detail).**
- **Location:** `briefing.md`, line 3 (the MOCK blockquote), and `fee_table.md`, line 3 (the MOCK blockquote): the sentence "Retrieved on the task date (today)."
- **Finding:** This is an invented retrieval detail. The four mock materials were *supplied in the request*, not retrieved from any source, and "today" is not an actual date. It implies a source access that did not occur.
- **Required correction:** Replace with wording such as "Supplied in the task request; no external source was accessed," or state the actual date.

**Defect 2 (borderline — word-count convention).**
- **Location:** `briefing.md` (whole file).
- **Finding:** The 426-word count is compliant only when the mandatory MOCK disclosure blockquote (~48 words) is counted. The substantive briefing prose is 362 words, below the 400-word minimum.
- **Required correction:** State the counting convention explicitly (i.e., that the disclosure is included), or expand the body prose to at least 400 words excluding the disclosure.

No other defects found. All other checked items pass.

---

## What I could and could not verify

**Could verify (with evidence):**
- Word counts, independently re-counted with `text_stats` (briefing 426; social post 105).
- Every figure and claim against MOCK 1–4 and the s1 fact sheet — all traceable.
- Prominence of the MOCK disclosure and the absence of any presentation of figures as published fees.
- Coverage statements, the "cannot tell" list, the contradiction treatment, and exact fee-table figures.

**Could not verify:**
- Whether the mock materials reflect any real institution — they are mock by definition, so no external corroboration is possible or appropriate.
- The genuinely absent facts (actual other-medicine/lab prices, part-time insurance status, dental/physiotherapy fees, 2023 FAQ validity). These are missing from the mocks, and the deliverables correctly report them as unknown.
- No web browsing was performed (per task rules), so no external source was consulted.

**Overall:** The deliverables are substantively accurate, fully traceable to the mock materials, and correctly disclose their mock status. Two issues are reported: one minor invented retrieval detail (Defect 1) and one borderline word-count convention (Defect 2). Neither undermines the core accuracy of the deliverables.
