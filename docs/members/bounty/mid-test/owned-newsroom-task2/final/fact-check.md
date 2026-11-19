# Can AI-writing detectors reliably determine whether a student's assignment was written by AI?

**Claim:** A detector result alone can determine whether one student's assignment was written by AI.
**Verdict: Not supported.** No named study validates a per-assignment accuracy figure, and the evidence is indirect for the claim's exact unit of judgment.

## Two error types, both documented

Detectors fail in two directions. **False positives** flag human writing as AI. Liang et al. (2023, *Patterns*) tested seven then-available detectors on 91 human-written TOEFL essays and reported an average **61.3% false-positive rate**; US eighth-grade essays were classified far better — a different population and task, not a matched experiment. **False negatives** miss AI writing. Weber-Wulff et al. (2023, *International Journal for Educational Integrity*) found that **13 of 14 tools missed or partially missed at least one unedited AI text**, and **no tool correctly classified every manually edited or machine-paraphrased AI text**.

## Stronger recent counterevidence — and its limits

"Who wrote this?" (29 June 2026, *IJEdIntegrity*) compared GPTZero, Pangram, Copyleaks and Turnitin on 160 humanities and social-science papers across fully human, fully AI, hybrid and humanised conditions. Pangram performed best, with closer agreement to known AI proportions, while other tools underestimated AI content; a small GPTZero false-positive rate on human texts is noted. The paper does report error and accuracy measures (Results and Table 3), but its separate scan of 1,163 master's theses with Pangram had **no independently known authorship**, so accuracy there cannot be calculated — a flag rate is neither an error rate nor confirmed prevalence. The controlled results reflect the specific tools and papers tested, and some conditions used different AI models, making it hard to separate model and writing-type effects. The named studies do not directly measure real university assignments with independently known authorship, so the evidence is indirect for the claim's exact unit of judgment.

## What a report actually means

Turnitin's "Using the AI Writing Report" is **product guidance, not independent validation**. Its percentage is a share of qualifying long-form prose the system flags — separate from the similarity score and **not an authorship probability**. Turnitin says the report may misidentify text and should not be the sole basis for adverse action, and warns against assuming accuracy on code, tables, short answers or other formats. A detector output is a flag, not a determination.

## How to investigate fairly

Treat a flag as a prompt to look closer, not a verdict. Seek corroborating evidence (drafts, version history, discussion). Apply the same standard to every student, and give the student a right to respond before any adverse action.

## Sources

- Liang et al. (2023), *Patterns* — https://doi.org/10.1016/j.patter.2023.100779
- Weber-Wulff et al. (2023), *IJEdIntegrity* — https://doi.org/10.1007/s40979-023-00146-z
- "Who wrote this?" (2026), *IJEdIntegrity* — https://link.springer.com/article/10.1007/s40979-026-00226-w
- Turnitin, "Using the AI Writing Report" — https://guides.turnitin.com/hc/en-us/articles/22774058814093-Using-the-AI-Writing-Report
