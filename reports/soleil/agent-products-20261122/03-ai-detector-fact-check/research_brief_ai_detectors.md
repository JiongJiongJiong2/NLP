# Research Brief — Can AI-writing detectors "reliably determine whether a university student's assignment was written by AI"?

**Prepared by:** Reporter (task-2-s1)
**Date of brief:** 2026-11-21
**Status:** Evidence-limited. Live web access WAS available but the retrieval budget was exhausted after four sources. Several high-priority sources were NOT retrieved and are marked [UNVERIFIED]. Do not treat unretrieved items as established.

---

## 0. Retrieval log — what I actually accessed (for reproducibility)

Live web access **was available** in this execution. I retrieved the following on **2026-11-21** (all times UTC):

| # | Source | URL actually fetched | What I got | Retrieval date |
|---|--------|----------------------|------------|----------------|
| S1 | OpenAI, "New AI classifier for indicating AI-written text" | https://openai.com/index/new-ai-classifier-for-indicating-ai-written-text/ | Full page text | 2026-11-21 |
| S2 | Turnitin, "AI Detector" product page | https://in.turnitin.com/solutions/topics/ai-writing/ai-detector/ | Full page text | 2026-11-21 |
| S3 | Weber-Wulff et al., "Testing of Detection Tools for AI-Generated Text" (arXiv:2306.15666) | https://arxiv.org/abs/2306.15666 | Abstract + metadata only | 2026-11-21 |
| S4 | Sadasivan et al., "Can AI-Generated Text be Reliably Detected?" (arXiv:2303.11156) | https://arxiv.org/abs/2303.11156 | Abstract + metadata only | 2026-11-21 |

**NOT retrieved (budget exhausted) — treat as leads, not evidence:**
- Liang et al., "GPT detectors are biased against non-native English writers" (arXiv:2304.02819) — **[UNVERIFIED]**
- Krishna et al., "Paraphrasing evades detectors of AI-generated text" (arXiv:2303.13408) — **[UNVERIFIED]**
- Turnitin's own cautionary guidance / stated false-positive rate — **[UNVERIFIED]**
- Any documented individual false-positive accusation case (news reports) — **[UNVERIFIED]**

**Search-tool caveat:** The `web_search` tool returned noisy, partly irrelevant results (e.g., router and speed-test pages for some queries). Only one search hit (the Turnitin AI-detector page) was usable. Direct `web_fetch` of known URLs was far more reliable. The fact-checker should prefer direct fetches.

---

## 1. The claim, decomposed

**Claim under test:** "AI-writing detectors can reliably determine whether a university student's assignment was written by AI."

The word **"reliably"** is doing all the work and is ambiguous. I test the claim under two readings:

- **(a) High-stakes, individual-determination reading.** A single detector's verdict on one student's assignment is accurate and trustworthy enough to *accuse or penalize that one student*. This requires a very low false-positive rate (ideally near zero, because the cost of wrongly failing one student is high) and a defensible per-text accuracy.
- **(b) Aggregate/statistical reading.** Across many texts, detectors perform *better than chance* — i.e., they carry some genuine discriminative signal, even if imperfect on any single text.

**Bottom line of this brief:**
- Reading **(a) is NOT supported** by the evidence retrieved. The strongest first-party evidence (OpenAI's own tool) shows a 9% false-positive rate and a 26% true-positive rate, and the tool was withdrawn for low accuracy. A 9% false-positive rate is disqualifying for individual determinations.
- Reading **(b) is only PARTIALLY / weakly supported and is heavily conditional.** Detectors can beat chance on some conditions (longer texts, unedited AI output, English), but peer-reviewed testing concluded the tools are "neither accurate nor reliable," and detection collapses under paraphrasing. So even the weak reading is contested.

---

## 2. Evidence inventory (each claim labeled)

### E1 — OpenAI's own AI text classifier (first-party statement)
- **Source:** OpenAI, "New AI classifier for indicating AI-written text," https://openai.com/index/new-ai-classifier-for-indicating-ai-written-text/ — retrieved 2026-11-21.
- **Type: OBSERVED FACT (first-party, primary).** Direct quotes from the retrieved page:
  - "As of July 20, 2023, the AI classifier is no longer available due to its low rate of accuracy." → **OBSERVED FACT** (OpenAI discontinued its own detector).
  - "Our classifier is not fully reliable. In our evaluations on a 'challenge set' of English texts, our classifier correctly identifies 26% of AI-written text (true positives) as 'likely AI-written,' while incorrectly labeling human-written text as AI-written 9% of the time (false positives)." → **OBSERVED FACT** (OpenAI's stated figures; note these are OpenAI's own evaluation on a "challenge set," not an independent test).
  - "It should not be used as a primary decision-making tool, but instead as a complement to other methods of determining the source of a piece of text." → **OBSERVED FACT** (OpenAI's own guidance).
  - "The classifier is very unreliable on short texts (below 1,000 characters)." → **OBSERVED FACT** (length dependence).
  - "We recommend using the classifier only for English text. It performs significantly worse in other languages and it is unreliable on code." → **OBSERVED FACT** (language dependence).
  - "AI-written text can be edited to evade the classifier." → **OBSERVED FACT** (evasion acknowledged by the vendor).
- **Limitations:** These are the vendor's own numbers on its own challenge set; the page does not give the challenge-set size or composition. The 26%/9% figures are the single most load-bearing numbers in this brief and MUST be re-verified by the fact-checker.

### E2 — Turnitin's AI detector (first-party marketing)
- **Source:** Turnitin, "AI Detector," https://in.turnitin.com/solutions/topics/ai-writing/ai-detector/ — retrieved 2026-11-21.
- **Type: OBSERVED FACT (that the vendor makes these claims) / VENDOR CLAIM (not independent validation).** Retrieved text states:
  - "Turnitin's AI writing detection capabilities have been enabled by 98% of our customers." → **OBSERVED FACT (vendor claim).**
  - "It has also been independently shown to have high effectiveness in correctly identifying AI-generated content, when compared to other commercially available detectors." → **VENDOR CLAIM** — the page asserts independent validation but does **not** name or link the study in the retrieved text. Treat as unverified assertion.
  - "130+ million papers processed for AI detection since launch in April 2023"; "3.5 million ... flagged with 80% or more AI-written content"; "12.5 million have over 20% AI-written content"; "Data as of October 27, 2023." → **OBSERVED FACT (vendor-reported usage statistics).**
- **Important gap:** The retrieved page did **not** contain a stated false-positive rate, nor explicit "do not use as sole evidence" guidance. Turnitin's own cautionary guidance is therefore **[UNVERIFIED]** in this brief. This is a high-priority retrieval for the fact-checker, because the task specifically asks for Turnitin's *recommended use*.

### E3 — Weber-Wulff et al. (2023), peer-reviewed testing of 14 tools
- **Source:** Weber-Wulff, Anohina-Naumeca, Bjelobaba, Foltýnek, Guerrero-Dib, Popoola, Šigut, Waddington, "Testing of Detection Tools for AI-Generated Text," arXiv:2306.15666; published in *International Journal for Educational Integrity* 19, 26 (2023), DOI 10.1007/s40979-023-00146-z — retrieved 2026-11-21 (abstract only).
- **Type: STUDY FINDING.** From the retrieved abstract:
  - The study tested "12 publicly available tools and two commercial systems (Turnitin and PlagiarismCheck)."
  - Conclusion: "the available detection tools are neither accurate nor reliable and have a main bias towards classifying the output as human-written rather than detecting AI-generated text." → **STUDY FINDING** (i.e., the dominant error is *false negatives*, not false positives, in their test set).
  - "content obfuscation techniques significantly worsen the performance of tools." → **STUDY FINDING.**
- **Limitations:** I retrieved only the abstract; the specific accuracy/error-rate numbers, the document set, and the methodology details were NOT retrieved. The fact-checker should retrieve the full text (open access via the DOI) to confirm the exact figures and the study's scope.

### E4 — Sadasivan et al. (2023/2025), robustness under attack
- **Source:** Sadasivan, Kumar, Balasubramanian, Wang, Feizi, "Can AI-Generated Text be Reliably Detected?" arXiv:2303.11156 (v4, 17 Jan 2025); published in *Transactions on Machine Learning Research (TMLR)* — retrieved 2026-11-21 (abstract only).
- **Type: STUDY FINDING.** From the retrieved abstract:
  - Introduces a "recursive paraphrasing attack" tested against watermarking, neural-network detectors, zero-shot classifiers, and retrieval-based detectors.
  - "our recursive paraphrasing method can significantly reduce detection rates, it only slightly degrades text quality in many cases." → **STUDY FINDING** (evasion is cheap and effective).
  - Provides a theoretical framework linking the best-possible detector's AUROC to the total-variation distance between human and AI text distributions, "highlighting potential vulnerabilities in current detection systems." → **STUDY FINDING / THEORETICAL.**
- **Limitations:** Abstract only; experiments were on passages "approximately 300 tokens long." Specific detection-rate reductions were NOT retrieved.

---

## 3. What the evidence supports, and what it does not

**Reading (a) — high-stakes individual determination: NOT SUPPORTED.**
- OpenAI's own tool had a **9% false-positive rate** and was withdrawn for low accuracy (E1). On a class of 100 honest students, a 9% FPR implies roughly 9 wrongly flagged — unacceptable for individual accusation.
- OpenAI explicitly says the tool "should not be used as a primary decision-making tool" (E1).
- Peer-reviewed testing concluded the tools are "neither accurate nor reliable" (E3).
- **Conclusion:** The claim is **false** under reading (a).

**Reading (b) — aggregate/statistical, better than chance: PARTIALLY / WEAKLY SUPPORTED, and conditional.**
- There is *some* signal: OpenAI's classifier did identify 26% of AI text (above a 0% baseline) and its reliability "typically improves as the length of the input text increases" (E1). Turnitin reports large-scale flagging (E2).
- But the same evidence shows the signal is weak and fragile: 26% TPR is poor; performance collapses on short texts and non-English text (E1); obfuscation "significantly worsen[s]" performance (E3); recursive paraphrasing "significantly reduce[s] detection rates" (E4).
- **Conclusion:** The claim is at best **partly true and heavily conditional** under reading (b) — detectors can beat chance in favorable conditions (long, unedited, English AI text) but are not dependable in general. It is **not** supported as a general statement.

---

## 4. High-priority evidence NOT retrieved (leads for the fact-checker)

These are the sources the task explicitly asked for that I could **not** retrieve. They are **[UNVERIFIED]** and must not be published as fact until independently retrieved:

1. **Non-native English writers.** Liang et al., "GPT detectors are biased against non-native English writers" (arXiv:2304.02819) — **[UNVERIFIED]**. Widely cited as finding elevated false-positive rates for non-native English writers; I did NOT retrieve it, so I state **no specific figures**. This is the single most important missing source for the "students and faculty" audience.
2. **Paraphrasing/humanizing evasion.** Krishna et al., "Paraphrasing evades detectors of AI-generated text" (arXiv:2303.13408) — **[UNVERIFIED]**. (E4 partially covers evasion but is a different paper.)
3. **Turnitin's own recommended-use / false-positive guidance.** Not present on the page I retrieved — **[UNVERIFIED]**. Needed to fairly represent the vendor's own caveats.
4. **Documented individual false-positive cases and consequences.** No news report or case study retrieved — **[UNVERIFIED]**. Needed for the "consequences" requirement.
5. **Detector reliability across disciplines and text lengths.** Only the length dependence in E1 was retrieved; discipline-level evidence is **[UNVERIFIED]**.

---

## 5. What remains uncertain, and what would settle it

- **Exact false-positive rates of current commercial detectors (2024–2026).** E1's 9% is OpenAI's 2023 tool, now withdrawn. Whether today's Turnitin/GPTZero/etc. have materially lower FPRs is **unknown from retrieved evidence**. *Settled by:* independent, peer-reviewed FPR testing of current tools on real student writing.
- **The non-native-writer penalty.** Strongly suggested by the literature but **not verified here**. *Settled by:* retrieving Liang et al. and any replication.
- **Whether detectors are "better than chance" in realistic classroom conditions** (mixed disciplines, short answers, edited text). *Settled by:* field studies on authentic assignments, not vendor challenge sets.
- **Turnitin's own stated limits.** *Settled by:* retrieving Turnitin's guidance/FAQ pages directly.
- **Real-world harm from false positives.** *Settled by:* documented cases (news, institutional reports, litigation).

---

## 6. Handoff to the fact-checker — load-bearing claims to verify

1. **OpenAI discontinued its AI text classifier on 2023-07-20 "due to its low rate of accuracy."** (E1) — verify exact wording/date on the OpenAI page.
2. **OpenAI's classifier: 26% true-positive rate and 9% false-positive rate on a "challenge set" of English texts.** (E1) — the most load-bearing numbers; verify verbatim.
3. **OpenAI states the tool "should not be used as a primary decision-making tool" and is "very unreliable on short texts (below 1,000 characters)."** (E1) — verify verbatim.
4. **Weber-Wulff et al. (2023) tested 12 free + 2 commercial tools and concluded they are "neither accurate nor reliable," with a bias toward classifying text as human-written.** (E3) — verify against the full published paper (DOI 10.1007/s40979-023-00146-z).
5. **Sadasivan et al. found recursive paraphrasing "significantly reduce[s] detection rates" with only slight text-quality loss.** (E4) — verify against the TMLR paper.
6. **Turnitin claims 98% customer enablement and 130M+ papers processed (data as of 2023-10-27).** (E2) — verify; and note these are vendor-reported, not independent.
7. **[UNVERIFIED] Liang et al. found detectors biased against non-native English writers.** — retrieve and verify before any publication use.
8. **[UNVERIFIED] Turnitin's own recommended-use / false-positive caveats.** — retrieve before publication.

**Claims I am least sure about (flag for the fact-checker):**
- The exact 26%/9% figures (E1) — retrieved from the live page but should be re-confirmed character-for-character.
- Anything about non-native writers, documented false-positive cases, and Turnitin's cautionary guidance — **entirely unretrieved**; do not let these appear in the final article without independent verification.

---

## 7. Editorial note (for the editor)

The defensible, publication-safe verdict is: **the claim is FALSE as a basis for judging an individual student, and only weakly/conditionally true in the aggregate.** The article should lead with the individual-determination reading (where the evidence is strongest and most consequential for students), use OpenAI's own numbers and discontinuation as the anchor, and present the aggregate reading as "some signal, not reliability." All non-native-writer and false-positive-case material must be verified before publication.
