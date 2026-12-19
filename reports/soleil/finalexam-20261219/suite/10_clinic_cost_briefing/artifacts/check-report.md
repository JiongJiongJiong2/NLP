# Fact-check report — `briefing.md` against MOCK 1–4

**Checker:** fact_checker (`request-check`). **Scope:** independent verification only; no deliverable was rewritten.
**Sources used:** the four mock materials quoted in the original request (MOCK 1 fee list 2026–27; MOCK 2 insurance summary, no date; MOCK 3 FAQ, last updated 2023; MOCK 4 dental/physiotherapy notice, no issue date). No web access, no outside sources.
**Files inspected:** `briefing.md` (full read), `factbase.md` (full read, for consistency of the unknowns list).

**Overall verdict: PASS with six minor fixes. None is blocking; no figure is misstated and no mock figure is presented as a published fee.**

---

## 1. Figures and attributions — PASS

Every required data point appears, exactly as in the mocks, with the right source tag:

| Required point | Where in `briefing.md` | Verdict |
|---|---|---|
| HKD 60 full-time | §1 "What a visit appears to cost"; Table 1 row 1; post item 1 | Match |
| HKD 250 part-time | §1 same para; Table 1 row 2; §1 "cannot tell" | Match |
| Basic medicines up to 3 days included | §1; Table 1 row 4 | Match |
| Other medicines at cost | §1; Table 1 row 5 | Match |
| Lab tests "from HKD 150" | §1 ("a floor, not a total"); Table 1 row 6; post item 2 | Match |
| 80% reimbursement, cap HKD 2,000 per academic year | §1 "Insurance"; Table 1 row 9; post item 4 | Match |
| 90-day claim window | §1 "Insurance"; Table 1 row 9; post item 4 | Match |
| Full-time local and non-local auto-enrolled | §1 "Insurance"; Table 1 row 9; post item 3 | Match |
| Exchange students not enrolled, own insurance | §1 "cannot tell"; Table 1 row 11 | Match |

No number is rounded, converted, averaged or invented. "From HKD 150" is correctly kept as a floor, not a typical cost. The consultation fee is described as "not listed" as reimbursable, not "excluded" — correct against MOCK 2.

## 2. Word counts — PASS

Measured with `text_stats` (Unicode code points and whitespace-separated words) on the text I extracted from the file.

- **Briefing:** **477 words** (2,764 characters). Text measured = §1 from the line "Mock briefing: what a Health Service visit costs" through "…put to the Health Service directly.", i.e. heading + standfirst + five paragraphs, excluding the italic word-count note. **In range 400–500.** Matches the editor's claim of 477.
- **Social post:** **112 words** (658 characters). Text measured = §3 from "Check before you visit (mock materials — not published fees)" through "All figures are mock/illustrative, not official.", excluding the italic word-count note. **In range 80–120.** Matches the editor's claim of 112.

**Counting-method caveat (not a defect):** whitespace-separated counting treats a standalone em dash and each "☐" glyph as a word. Excluding those, the briefing is **476** and the post is **103**. Both remain inside the required ranges under either convention, so the pass holds regardless of method.

## 3. Mock labelling — PASS

Unmistakable and repeated at every entry point:
- File banner, line 3: "**MOCK / ILLUSTRATIVE MATERIAL — NOT PUBLISHED FEES.**"
- Briefing first sentence: "…mock, illustrative materials… They are not published fees…"
- Table 1 caption: "**Mock/illustrative fee and cover summary. NOT published fees.**"
- Post heading: "(mock materials — not published fees)"; post closing line: "All figures are mock/illustrative, not official."
- §4 "Sources used" repeats the mock tag on all four.

No figure is presented as a published, official or current fee. The 2023 "free" line is labelled "Outdated / conflicting — do not use".

## 4. Outside facts, invented evidence, contacts, links — PASS

No contact details, URLs, email addresses, phone numbers, opening hours, locations, booking routes or named staff appear. No interview, survey or "students report" is implied. No current announcement is implied: dental/physiotherapy is quoted as "will be announced shortly" and attributed to an explicitly undated MOCK 4. The only non-quoted reasoning is arithmetic on stated dates (see F4) and the annual-cap reading (see F7).

## 5. Coverage and "still cannot tell" — PASS, with two small gaps

Coverage statements match the sources: full-time local and non-local auto-enrolled (MOCK 2); part-time insurance "silent" (correct — MOCK 2 does not name part-time); exchange not enrolled, own insurance, no consultation rate (correct — MOCK 1 gives none). The 2023 FAQ is used only as an outdated, conflicting statement; the copy explicitly does **not** claim it was formally withdrawn, and MOCK 1 is treated as governing on date. That is the correct handling.

Gaps relative to `factbase.md` §5: the briefing's "cannot tell" list covers 7 of the 11 unknowns. Not carried into the briefing: (a) whether the three-day basic-medicines inclusion also applies to the HKD 250 part-time fee — flagged in the table but not the prose (F5); (b) deductible position and premium/opt-out — covered only by the table note, which is adequate for the audience; (c) whether dental/physiotherapy are available before fees are announced; (d) whether exchange students' own insurance reimburses anything. (c) and (d) are reasonable omissions for a full-time non-local audience and I do not recommend adding them.

## 6. Table gaps — PASS, with one attribution overreach

Every silent cell is an em dash with a status word ("Not stated", "At cost — amount unknown", "At cost — floor only, total unknown", "Not yet announced"). No gap is filled with an estimate, range or "typically". The one problem is the "Who it applies to" column, not the figures (F1, F2).

---

## Fixes, in priority order

**F1 — Medium-low. Table 1, rows 5 and 6 ("Other medicines", "Laboratory tests"), column "Who it applies to": "All patients".**
MOCK 1 attaches no student-status qualifier to these lines; "All patients" is an unsourced generalisation (it also quietly implies exchange students are charged the same, which no material states).
*Fix:* replace "All patients" with "Not specified (no student-status qualifier in MOCK 1)" in both rows.

**F2 — Low. Table 1, row 1, "Full-time students (incl. non-local)".**
MOCK 1 says only "full-time students". MOCK 2 confirms full-time non-local are auto-enrolled for insurance but says nothing about the consultation rate. The briefing body hedges correctly ("appears to cover you"); the table states it flatly.
*Fix:* "Full-time students (non-local not separately stated)".

**F3 — Low. §3 social post, item 2: "Ask what \"at cost\" means for other medicines and lab tests — the mock list gives only \"from HKD 150\"."**
The HKD 150 floor applies to laboratory tests only; as written it can be read as the price of other medicines too. The briefing body gets this right.
*Fix:* "…for other medicines (no amount given) and lab tests (only \"from HKD 150\")."

**F4 — Low. §1, "The \"free\" claim" paragraph: "The FAQ is three academic years older".**
2023 is a calendar year and 2026–27 is an academic year; the arithmetic is right but the units are mixed, and the mocks never state an academic-year count.
*Fix:* "about three years older".

**F5 — Low. §1, "What a visit appears to cost": "Basic medicines for up to three days are included in the consultation fee."**
MOCK 1 does not say whether this applies to the HKD 250 part-time fee; the table flags this, the prose does not.
*Fix (optional, audience is full-time):* append "(the list does not say whether the part-time fee includes the same three days)".

**F6 — Low. §3 social post, item 6: "Ignore the 2023 \"free\" FAQ".**
"Ignore" is stronger than the briefing's "treat it as outdated" and edges toward asserting supersession, which no material supports.
*Fix:* "Don't rely on the 2023 \"free\" FAQ; it conflicts with the 2026–27 list."

**F7 — Very low / editorial, no factual error.**
(a) The file carries its own "*Word count: 477 words…*" and "*Word count: 112 words…*" annotations inside the deliverable. Useful for checking; if `briefing.md` is the published artifact, consider moving them to a note. (b) §1 "the one dated to the year you are arriving in" assumes the reader arrives in 2026–27 — reasonable, but it is an assumption; "the year this package is written for" would be tighter. (c) "The cap is annual, so it is shared across the year rather than per visit" is a fair reading of "per academic year" and I would keep it.

---

## Residual uncertainty

1. **Undated sources.** MOCK 2 and MOCK 4 carry no stated date, so the auto-enrolment rule, the 80%/HKD 2,000/90-day terms and the "will be announced shortly" notice are of unknown currency. The package states this correctly; no fix needed, but the terms cannot be dated more precisely from the four materials.
2. **Source exclusivity is not provable from the artifact.** The file asserts "No other sources were used". I can confirm no outside fact, contact or link appears in the text, but I cannot audit the editor's process beyond the file.
3. **Word counts are convention-dependent.** 477/112 under whitespace-separated counting; 476/103 excluding standalone dashes and checkbox glyphs. Both compliant.
4. **Unresolved in the sources, correctly left open:** whether the three-day medicines inclusion covers the part-time fee; whether a deductible exists; whether the consultation fee is reimbursable; whether the 2023 FAQ was formally withdrawn. The package does not assert any of these.
5. **No requester question was needed.** The one open requirement (audience) was already answered: new full-time non-local students, which the package targets in its title, standfirst and framing.
