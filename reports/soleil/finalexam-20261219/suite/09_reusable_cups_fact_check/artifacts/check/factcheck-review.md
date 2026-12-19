# Independent fact-check review — reusable-cup fact-check draft

**Reviewed:** `draft/factcheck-reusable-cups-draft.md` (reporter's draft, unmodified)
**Reviewer:** fact_checker
**Basis:** MOCK 1–4 as supplied in the request only. No web access, no outside facts, no browsing. Nothing in this review is a real-world measurement.

**Overall: 6 of 8 checks pass. Two must-fix items (C and one table cell), plus minor wording fixes. Do not publish as-is.**

---

## Check-by-check

### (a) Every figure traces to MOCK 1–4 — PASS (with one cell to fix)
Traced every number in the draft:

| Figure in draft | Source |
|---|---|
| 2.0 kg CO2e (mug, make) | MOCK 1 |
| 0.02 kg (commercial wash) | MOCK 1 |
| 0.11 kg per use (paper cup + lid) | MOCK 1 and MOCK 2 (consistent) |
| 6.0 kg CO2e (steel cup, make) | MOCK 2 |
| 0.06 kg (hot hand-wash) / 0.01 kg (cold hand-wash) | MOCK 2 |
| ~1.0 L per hand wash / 0.5 L per paper cup | MOCK 2 |
| ~4,000 cups discarded weekly; not recycled (plastic lining) | MOCK 3 |
| 120 responses; ~40-use median; self-selected | MOCK 4 |
| 0.09 / 0.05 / 0.10 kg saved per use; 23 / 120 / 60 uses; "three times the mug" | Derived correctly from the above (see b) |

No invented figures. **One exception:** the table cell "Emissions to make the cup … Disposable paper cup + lid = **0** (per use, below)". MOCK 1–2 give no separate manufacturing figure for the paper cup; the 0.11 kg is a whole per-use figure. Writing "0" asserts a number the mocks do not state.
**Correction:** replace with "n/a — included in 0.11 per use".

### (b) Break-even arithmetic, A and B kept separate — PASS
Recomputed independently:
- **A:** 0.11 − 0.02 = 0.09; 2.0 ÷ 0.09 = 22.22 → **23 uses** (rounding up is correct: at 22 uses the mug is still ~0.02 kg behind). ✔
- **B hot:** 0.11 − 0.06 = 0.05; 6.0 ÷ 0.05 = **120 uses** exactly. ✔
- **B cold:** 0.11 − 0.01 = 0.10; 6.0 ÷ 0.10 = **60 uses** exactly. ✔
- "Wash behaviour alone doubles the required reuse count" (120 vs 60): ✔
- "three times the mug" (6.0 ÷ 2.0): ✔

The three figures are presented separately throughout, and the caption explicitly states A and B are not combined. No universal break-even number appears anywhere. ✔

### (c) Greenhouse gases kept separate from water and waste — **FAIL (must fix)**
The table and the water/waste paragraphs do separate the categories correctly, but the body contains two statements that are factually wrong against MOCK 2 and that contradict the draft's own water paragraph:
1. Para 1: "**Neither analysis covers water or waste**, so neither can support a claim about 'the environment' as a whole." — MOCK 2 *does* give water (≈1.0 L per hand wash vs 0.5 L per paper cup). Only Analysis A is GHG-only.
2. Final para: "…and **it says nothing at all about water or waste for the reusable options**." — same error; the draft itself reports the steel cup's wash water three paragraphs earlier.

**Correction (targeted):**
- Para 1 → "Analysis A covers greenhouse gases only; Analysis B adds a water figure but no waste figure. Neither covers waste, so neither can support a claim about 'the environment' as a whole."
- Final para → "…and neither analysis covers waste, while water is only partly covered (Analysis B's hand-wash figure)."

### (d) Verdict clear and follows from the evidence — PASS
"Verdict: False. The word 'always' is not supported," with the scale (True / Mostly true / Mixed / Mostly false / False) labelled provisional. The reasoning chain is sound and evidence-led: break-even varies 23 / 60 / 120 by cup and wash behaviour; the poll's ~40-use median clears 23 but not 60 or 120; water points the other way; waste is a separate, unconverted cost. "Always" is correctly rejected. ✔
*Optional tightening:* one clause noting the verdict is about the universal word "always", not about reuse in general — the draft implies this but never says it outright.

### (e) MOCK 4 described as self-selected, 120 responses, not representative — PASS
Body: "a self-selected student poll of 120 responses … indicative only, not a representative sample." ✔ Flags section item 4 also records that representativeness cannot be established. ✔
*Minor:* the social summary says "A self-selected poll put **typical** reuse at about 40 times" — "typical" overstates a self-selected median. Suggest "the median respondent in a self-selected poll reported about 40 uses".

### (f) Mock status stated to readers — PASS
Stated in the status line, in the table caption ("uses mock data only … none is a real measurement"), and in the social summary ("All data are mock"). ✔
*Optional:* the body itself never says "mock"; a reader who sees only the body would miss it. One short clause in the opening sentence would close that gap.

### (g) Word counts and table — PASS
- Fact-check body: **482 words** (target 400–500). Verified with text_stats on the body text as delimited in the draft. ✔
- Social summary: **92 words** (target 80–120), including the hashtag. ✔
- Table: 4 data columns × 6 rows — compact and readable. Caption marks the data as mock and gives the break-even formula. ✔
*Minor:* the column header reads "Measure (greenhouse gases, kg CO2e)" but the last two rows are litres and a waste count. Suggest "Measure (units as shown)" or move the unit into each cell.

### (h) No retrieval dates or citations for unaccessed sources — PASS
No retrieval dates, no URLs, no named external sources, no invented interviews. The draft states "No web sources were accessed and no outside facts were added," which is accurate for this process. ✔

---

## Unsupported or overstated claims (all minor except C above)

1. **"Neither analysis covers water or waste"** / **"says nothing at all about water or waste"** — contradicted by MOCK 2. *Must fix (see C).*
2. **Table cell "0"** for paper-cup manufacturing emissions — not in the mocks. *Fix (see A).*
3. **"That is a real cost of disposables"** — "real" is too strong for mock data. Suggest "a cost of disposables in the mock audit".
4. **"Reusable cups usually win on greenhouse gases if they are reused enough"** — "usually" is a generalisation beyond two mock analyses. Suggest "In both mock analyses, reusable cups come out ahead on greenhouse gases once reused enough".
5. **Social: "Each hot hand-wash also uses about 1.0 L"** — MOCK 2 gives ≈1.0 L per hand wash without attributing it to hot water specifically. Suggest "Each hand wash also uses about 1.0 L".
6. **Social: "repays its 2.0 kg CO2e after about 23 washes"** — the analysis counts *uses* (one wash per use). Suggest "23 uses".
7. **Social: "typical reuse"** — see (e).

## What I verified vs. could not verify

**Verified (by recomputation and line-by-line comparison with MOCK 1–4):** all three break-even figures and their rounding; the per-use savings; the 2× water ratio; the "three times the mug" ratio; the 120-vs-60 doubling; every quoted figure's presence in the mocks; separation of A and B; absence of a combined number; GHG/water/waste separation in the table; verdict logic; MOCK 4 framing; mock disclosure; both word counts (text_stats); absence of citations or retrieval dates.

**Could not verify, and no one can from these materials:** whether any mock figure resembles reality; whether the ~40-use median is representative (self-selected, no sampling method or margin of error given); any water break-even (no production-water figure for the mug, steel cup, or dishwasher); any waste figure in CO2e (no conversion factor); cost, land use, toxicity, or transport impacts. The draft already flags all of these in its final section — that section should be preserved in the final file.

**Not checked:** visual rendering of the table in any published format (Markdown only), and whether the requester accepts the provisional rating scale — no requester reply exists on the board, so the scale remains a labelled assumption.
