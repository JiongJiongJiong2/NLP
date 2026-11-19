# checks.md — independent comparison: evidence.md vs sources/detectors.md

**Task:** fact-check the claim "AI-writing detectors can reliably determine whether a university student's assignment was written by AI."
**Method:** read both named files in full and compared every factual claim in evidence.md against sources/detectors.md. No external sources consulted (per instruction to read only the named files). Forecasts vs observed facts distinguished below.

## Overall assessment
evidence.md is a faithful, well-scoped synthesis of sources/detectors.md. I found **no fabricated numbers, no misattributed findings, and no reversed conclusions.** Every figure and attribution matches the source. One material omission and two minor overreach/scope issues are flagged for the editor.

## False positives (human text wrongly flagged)
- Liang et al. (2023): "average 61.3% false-positive rate" on 91 TOEFL essays — matches source exactly; correctly labelled *observed*.
- "Who wrote this?" (2026): "small GPTZero false-positive rate on fully human texts" — matches; evidence.md correctly follows the source's instruction to use the Results wording, not the abstract's blanket claim. Good compliance.
- This is the decisive risk for the claim (falsely accusing a student), and evidence.md foregrounds it. Correct.

## False negatives (AI text missed)
- Weber-Wulff et al. (2023): "13 of 14 tools missed or partially missed at least one text"; "no tool correctly classified every manually edited or machine-paraphrased AI text" — both match the source.
- "Who wrote this?": "other tools underestimated AI content" — matches.
- evidence.md correctly notes the two studies foreground *different* error types (Liang = false positives; Weber-Wulff = false negatives). Accurate.

## Tools
- Liang: seven detectors, **unnamed in both files** — remains unknown.
- Weber-Wulff: "12 public and 2 commercial tools (including Turnitin, PlagiarismCheck)" — matches.
- "Who wrote this?": GPTZero, Pangram, Copyleaks, Turnitin — matches.
- Turnitin guidance: "product guidance, not independent validation"; percentage is not an authorship probability — matches.

## Writers / populations
- Populations listed (TOEFL/Chinese education forum, US 8th graders, humanities/social-science papers, master's theses) — all match.
- **SCOPE GAP (flag):** the claim is about a *university student's assignment*, but the strongest direct evidence (Liang) is TOEFL test essays and 8th-grade essays — not university coursework. evidence.md says "not an error estimate for all multilingual university writers" but never states plainly that **no named study tests real university assignments with known authorship.** Recommend adding this.

## Text types
- Long-form prose; Turnitin's percentage applies to "qualifying long-form prose" — matches.
- **CORRECTION (material omission):** evidence.md drops the source's final Turnitin caveat — *"Do not assume support or accuracy on code, tables, short answers or other formats."* This directly limits the claim for non-essay assignments and should be restored.
- Weber-Wulff: "no systematic code evaluation" — matches.

## What is still unknown
- No validated per-assignment accuracy figure for any tool (both files agree).
- No study with independently known authorship on real university assignments.
- The 1,163-thesis Pangram scan had no known authorship → flag rate ≠ error rate ≠ prevalence. Matches.
- Corpora small and historical; generation models varied across conditions. Matches.
- Pangram's own error rate is not reported anywhere in the source.

## Corrections for the editor
1. **Add** the Turnitin text-type caveat (code, tables, short answers, other formats) — currently omitted.
2. **Add** an explicit scope caveat: no named study measures real university assignments with known authorship; the evidence is indirect for the claim's exact unit of judgment.
3. **Soften** "Pangram ... was not perfect." The source never reports Pangram's error rate; reword to "best of the four in that comparison, but its error rate is not reported."
4. **Consider** noting the category error: detectors output percentages/probabilities, not determinations (Turnitin: "not an authorship probability"). A perfect detector still would not by itself "determine" authorship.

## Verdict check
evidence.md's verdict — "not supported by the named sources" — is consistent with sources/detectors.md. No change needed.
