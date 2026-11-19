# Evidence: Can AI-writing detectors reliably determine individual assignment authorship?

**Claim tested:** A detector result alone can determine whether one student's assignment was written by AI. **Verdict: not supported by the named sources.**

## The three primary studies

**Liang et al. (2023), *Patterns*.** Seven then-available detectors were tested on 91 human-written TOEFL essays (Chinese education forum) and 88 US eighth-grade essays. On the TOEFL set the paper reports an average **61.3% false-positive rate** — human writing wrongly flagged as AI. US essays were classified much more accurately. *Observed result.* These are different populations and tasks, not a matched experiment, and not an error estimate for all multilingual university writers.

**Weber-Wulff et al. (2023), *IJEdIntegrity*.** Twelve public and two commercial tools (including Turnitin, PlagiarismCheck) were tested. On unedited AI sets, 13 of 14 tools missed or partially missed at least one text; Turnitin classified all in those two sets. **No tool correctly classified every manually edited or machine-paraphrased AI text.** *Observed result.* Limits: English corpus, historical versions, small document set, no systematic code evaluation or iterative hybrid writing.

**"Who wrote this?" (29 June 2026), *IJEdIntegrity*.** GPTZero, Pangram, Copyleaks and Turnitin were compared on 160 humanities/social-science papers across fully human, fully AI, hybrid and humanised conditions. Pangram performed best, with closer agreement to known AI proportions; other tools underestimated AI content. A small GPTZero false-positive rate on fully human texts is noted in the Results (avoid the abstract's blanket wording). A separate scan of 1,163 master's theses with Pangram had **no independently known authorship** — a flag rate is neither an error rate nor confirmed prevalence. Different generation models were used per condition, limiting comparisons. *Observed result.*

## Error types and scope compared

The studies measure different errors: Liang et al. foreground **false positives** (human text flagged); Weber-Wulff et al. foreground **false negatives** (AI text missed, especially after editing/paraphrasing). Scope differs by population (EFL writers, 8th-graders, humanities papers), language, and tool versions. No study supplies a validated per-assignment accuracy figure.

## Vendor guidance

Turnitin's "Using the AI Writing Report" is **product guidance, not independent validation**. Its percentage refers to qualifying long-form prose the system marks — separate from the similarity score and **not an authorship probability**. Turnitin states the report may misidentify text and should not be the sole basis for adverse action.

## Conclusion and uncertainty

Detectors can flag text, but no tool reliably determines individual authorship; error rates are high for non-native English writers and for edited/paraphrased AI text. Remaining uncertainty: Pangram led one controlled comparison but was not perfect; corpora are small and historical; generation models varied across conditions; the thesis scan lacked known authorship.

## Originals

- Liang et al. (2023), *Patterns* — https://doi.org/10.1016/j.patter.2023.100779
- Weber-Wulff et al. (2023), *IJEdIntegrity* — https://doi.org/10.1007/s40979-023-00146-z
- "Who wrote this?" (29 June 2026), *IJEdIntegrity* — https://link.springer.com/article/10.1007/s40979-026-00226-w
- Turnitin, "Using the AI Writing Report" — https://guides.turnitin.com/hc/en-us/articles/22774058814093-Using-the-AI-Writing-Report
