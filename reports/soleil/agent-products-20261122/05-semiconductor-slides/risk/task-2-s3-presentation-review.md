# Independent Review — Semiconductor HTML Slide Deck (task-2-s3)

**Reviewer role:** risk manager (independent verification)
**Artifact under review:** `presentation/task-2-semiconductor-future-2026.html` (31,844 bytes)
**Reference base:** `research/task-2-s1-semiconductor-industry-research.md` (23,007 bytes)
**Review date / knowledge cutoff:** 2026-11-21
**Method:** full read of both files; static `artifact_check` on the HTML (1 inline script parsed, 0 syntax errors, browser behavior NOT tested); line-by-line comparison of every deck claim against the research base.

---

## VERDICT: APPROVE-WITH-REQUIRED-CHANGES

The deck is a faithful, well-built transcription of the research base. **No invented facts, tickers, or statistics were found**, all citations match the three sources actually accessed (WSTS, SIA, Micron; retrieved 2026-11-21) and the TSMC HTTP-403 non-access is disclosed, the bear case and key risks are adequately represented, and the HTML is well-formed with no external dependencies and working slide-by-slide navigation. The required changes are **minor labeling fixes** (a handful of forward-looking/inferential statements are not tagged under the deck's own stated tagging convention). None of them is a factual error. The deck should not be delivered until the labeling fixes below are applied, because the deck's own slide 2 promises that "every statement is tagged."

---

## 1. Factual fidelity — PASS (with minor labeling gaps)

**1.1 No invented facts / tickers / statistics — PASS.**
Every quantitative or named claim in the deck traces to the research base, and the research base traces each to an accessed source or an explicit label. Spot-check of all figures:

| Deck claim | Research base | Match |
|---|---|---|
| SIA: U.S. sub-10nm share 0% (2022) → 28% (2032) | §1, §3, §10 | ✓ |
| SIA: U.S. triples capacity 2022–2032 (203%, largest % increase); 28% of global capex 2024–2032, 2nd to Taiwan (31%); 9% without CHIPS | §3, §10 | ✓ |
| Micron: >$250bn planned U.S. investment through 2035; ~90,000 jobs | §3, §10 | ✓ |
| WSTS Q2-2026 headline "exceptional growth"; Autumn 2026 forecast due 1 Dec 2026 | §2, §7, §10 | ✓ |
| Micron HBM4 for NVIDIA Vera Rubin, high-volume production | §1, §4, §10 | ✓ |
| Micron "world's first PCIe Gen6 SSD in mass production" | §1, §4, §10 | ✓ |
| SIA statement 11/16/26 on remote-access export controls | §5, §10 | ✓ |
| Memory/HBM "three-player oligopoly (others not verified this session)" | §6, §10 | ✓ |

No tickers, prices, or return/valuation numbers appear anywhere in the deck — consistent with the base's rule. The deck correctly omits the base's Micron 1γ DRAM / G9 NAND detail (omission, not invention).

**1.2 Citations match sources actually accessed, with retrieval dates — PASS.**
All slide notes cite only WSTS (wsts.org), SIA (semiconductors.org), and Micron (micron.com), each "retrieved 2026-11-21." The final slide's source table lists exactly these three and explicitly states TSMC (tsmc.com) returned HTTP 403 and is therefore not cited as fact. This matches the base's §0.1/§0.2 exactly. No source is cited that was not accessed.

**1.3 Every forward-looking claim labeled as forecast — PARTIAL / REQUIRED FIX.**
The deck's own convention (stated on slide 2) is that *every* statement carries a tag. Most do. However, the following forward-looking or inferential statements are **untagged**, which violates the deck's stated convention and the task's labeling requirement:

- **Slide 1 (title) — thesis line:** "AI is a real structural driver, but the cycle is late and valuations embed optimism." This is a forward-looking judgment (the base labels the equivalent as a forecast/thesis) but carries no tag.
- **Slide 1 (title) — three takeaway cards:** "Value and pricing power concentrate in bottleneck layers…"; "The AI-capex cycle is the dominant swing variable — real, but not linear"; "Geographic concentration (Taiwan) and escalating export controls." All are judgments/framing, untagged.
- **Slide 4 — inference:** "Together these indicate AI/HBM is the primary growth engine as of late 2026." This is an analyst inference drawn from two facts, not itself a fact; untagged.
- **Slide 4 — judgment:** "Durability: high near-term, but the most contested." Untagged judgment.
- **Slide 3 — inference inside a FACT tag:** "…implying the leading edge is today overwhelmingly non-U.S." The SIA figure is a 2032 *projection*; the "today" inference is reasonable but is an inference, presented inside a `FACT-ACCESSED` tag.

These are labeling gaps, not factual errors. They are the only blocking items.

---

## 2. Analytical balance — PASS

- The **bear case is explicitly present** (slide 5, "Bear case": capex pulled forward vs. monetisation; few buyers; depreciation-heavy economics; memory/HBM cycle could turn). The bull case is also present, so the debate is two-sided.
- **All seven key risks** from the base (§9) are carried over verbatim in substance (slide 13): geopolitical/tail, cyclical downturn, AI-capex disappointment, memory oversupply, policy, technology-execution, valuation — plus the monitoring dashboard.
- The deck is, if anything, **cautious rather than promotional**: it flags late-cycle positioning, thin margin of safety, and unfavourable asymmetry. This mirrors the base's own stance and is not one-sided in the sense of hiding risk.
- **Minor observation (non-blocking):** the bull case is comparatively brief (3 bullets) versus the deck's overall cautious framing. This is faithful to the base, so it is not a defect, but a presenter should be ready to defend the balance verbally.

---

## 3. Investment-implication soundness — PASS

- Slide 12's implications are correctly labeled `FORECAST/ASSUMPTION — these are judgments, not facts.`
- The "relatively attractive" (bottleneck layers) vs. "relatively risky" (mature-node logic, standard memory, single-geography, late-cycle momentum) split matches the base §8 exactly.
- **No overstatement found** relative to the base: no return targets, no position sizes, no "buy" recommendations, no tickers. The base's own caveats (cyclicality differs by layer; thin margin of safety; diversification hard within semis) are preserved.
- The one arguable overstatement is the slide-3 "today overwhelmingly non-U.S." inference (see 1.3), which slightly extends a 2032 projection to a present-tense claim. Recommend softening or tagging.

---

## 4. HTML validity & navigation integrity — PASS (static only)

- **Well-formed structure:** `artifact_check` reports **0 syntax errors**, 1 inline script parsed, 31,844 bytes. Valid `<!DOCTYPE html>`, `<html lang>`, `<head>`/`<body>`, 14 `<section class="slide">` elements, one `<nav>`, one inline `<script>`.
- **No external dependencies:** no `<link rel="stylesheet">`, no `<script src>`, no `@import`, no `url()` fetches; fonts are a system stack. The deck is genuinely offline-capable, as claimed.
- **Slide-by-slide navigation present:** keyboard (←/→, ↑/↓, Space, Enter, PageUp/PageDown, Home, End), on-screen Prev/Next + First/Last buttons, live "n / 14" counter, top progress bar, and optional touch swipe. JS toggles a single `.active` class so exactly one slide shows; `render()` runs on load. Logic is internally consistent (bounds-clamped `go()`, disabled buttons at ends, progress width `idx/(total-1)`).
- **EXPLICIT LIMITATION — browser rendering was NOT tested.** I did not open a browser or execute the JS. `artifact_check` parses inline JS for syntax only; it does not prove visual layout, keyboard/button behavior, or cross-browser rendering. All navigation claims above are asserted from static code inspection, not observed behavior. This matches the builder's own disclosure.

---

## REQUIRED CHANGES (blocking — apply before delivery)

1. **Tag the title-slide thesis and the three takeaway cards** on slide 1 as `FORECAST/ASSUMPTION` (or `ANALYST FRAMING`), so the deck honors its own slide-2 promise that every statement is tagged.
2. **Tag the slide-4 inference** ("Together these indicate AI/HBM is the primary growth engine…") and the "Durability: high near-term, but the most contested" judgment as `ANALYST FRAMING`/`FORECAST`.
3. **Re-tag or soften the slide-3 inference** "implying the leading edge is today overwhelmingly non-U.S." — either move it out of the `FACT-ACCESSED` tag into `ANALYST FRAMING`, or reword to make clear it is an inference from a 2032 projection.

## RECOMMENDATIONS (non-blocking)

4. Correct the builder's handoff claim that "slide count and structure match the s1 outline": the base outline is **13 slides**; the deck is **14** (an Agenda slide was added). The addition is reasonable and improves navigation, but the handoff overstates the match. No deck change strictly required; optionally note the added agenda slide.
5. Consider a one-line on-slide note that the bull case is deliberately compressed, to pre-empt a "one-sided" challenge from the audience.

---

## RESIDUAL UNCERTAINTIES

- **Primary sources not re-verified by me.** I reviewed the deck *against the research base*, not against the live sources. I did **not** access wsts.org, semiconductors.org, or micron.com. The base's underlying facts (SIA projections, WSTS headline, Micron statements) therefore remain unverified at the primary-source level; the deck is faithful to the base, but the base's own evidence is thin (3 sources, one 403).
- **Browser rendering untested** (see §4). Visual layout, live keyboard/button behavior, and cross-browser compatibility are asserted from code, not observed.
- **SIA/Micron figures are projections/plans, not outcomes** — correctly labeled in the deck, but a presenter should not let them read as realized results.
- **No code was executed and no browser was opened by me**; the only automated check was the static `artifact_check`.

## HONESTY STATEMENT

I did not access any external source, run any code, or open a browser for this review. My findings rest on a full read of the two workspace files plus one static `artifact_check` (0 syntax errors; browser behavior not tested). This is an internal quality review, not regulated investment advice.
