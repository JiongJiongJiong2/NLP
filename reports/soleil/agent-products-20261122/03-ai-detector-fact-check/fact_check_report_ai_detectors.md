# Fact-Check Report — "AI-writing detectors can reliably determine whether a university student's assignment was written by AI"

**Prepared by:** Fact-checker (task-2-s2)
**Date of report:** 2026-11-21
**Subject of verification:** Reporter's brief `research_brief_ai_detectors.md` (task-2-s1)
**Method:** Independent re-retrieval of primary sources. I did **not** accept the reporter's summary on trust; every load-bearing claim below was re-fetched by me on 2026-11-21 and compared character-for-character where possible.

---

## 0. Bottom line

The reporter's brief is **honest, well-labeled, and substantially accurate**. I found **no fabrication** — every URL, quote, number, and date the reporter cited was independently confirmed on the live source. The brief's central verdict (claim FALSE for individual determinations; only weakly/conditionally true in aggregate) is **correct and defensible**.

I found **three issues**, none of which change the verdict:
1. **Missing counter-evidence (material).** The brief omits two pieces of evidence that cut *against* its own framing: (a) the Sadasivan et al. abstract itself states detectors "have shown to be effective under their specific settings," and (b) the Krishna et al. paper (which the brief listed as unretrieved) actually reports a **working defense** — retrieval-based detection catches 80–97% of paraphrased AI text at a 1% false-positive rate. A fair article must include this.
2. **One unstated nuance on the 9% figure.** OpenAI's 9% false-positive rate is its *evaluation* figure; the page also says the deployed web app raised the confidence threshold "to keep the false positive rate low." The brief's "9 of 100 honest students would be flagged" inference is directionally fair but should be hedged.
3. **One item remains genuinely unverified.** Turnitin's own cautionary/false-positive guidance could **not** be retrieved (two Turnitin URLs returned HTTP 403). The brief correctly flagged this as [UNVERIFIED]; it is still unverified.

**Recommended verdict wording for the editor:** *"The claim is FALSE as stated for judging an individual student, and only true-with-heavy-caveats in the aggregate. Detectors carry some real signal on long, unedited, English AI text, but they are not reliable enough to determine authorship of a single assignment — and the strongest evidence for that comes from the detector-makers themselves."*

---

## 1. Retrieval log — what I actually accessed (2026-11-21)

| # | Source | URL fetched | What I got | Result |
|---|--------|-------------|------------|--------|
| F1 | OpenAI, "New AI classifier for indicating AI-written text" | https://openai.com/index/new-ai-classifier-for-indicating-ai-written-text/ | Full page text | Retrieved 2026-11-21 |
| F2 | Weber-Wulff et al., arXiv:2306.15666 | https://arxiv.org/abs/2306.15666 | Abstract + metadata | Retrieved 2026-11-21 |
| F3 | Sadasivan et al., arXiv:2303.11156 | https://arxiv.org/abs/2303.11156 | Abstract + metadata | Retrieved 2026-11-21 |
| F4 | Liang et al., arXiv:2304.02819 | https://arxiv.org/abs/2304.02819 | Abstract + metadata | Retrieved 2026-11-21 |
| F5 | Krishna et al., arXiv:2303.13408 | https://arxiv.org/abs/2303.13408 | Abstract + metadata | Retrieved 2026-11-21 |
| F6 | Turnitin, "AI Detector" product page | https://in.turnitin.com/solutions/topics/ai-writing/ai-detector/ | Full page text | Retrieved 2026-11-21 |
| F7 | Turnitin, AI-writing-detection feature page | https://www.turnitin.com/products/features/ai-writing-detection | — | **HTTP 403 (not retrieved)** |
| F8 | Turnitin, AI-writing-detection product page | https://www.turnitin.com/products/ai-writing-detection | — | **HTTP 403 (not retrieved)** |

**Retrieval budget: EXHAUSTED.** After F1–F6 I attempted F7/F8 (both 403) and two `web_search` queries (both returned "Research retrieval budget exhausted"). I therefore could **not** retrieve Turnitin's own cautionary guidance, nor run any additional search for counter-evidence. This is disclosed in §7.

---

## 2. Per-claim verdicts

### C1 — OpenAI discontinued its AI text classifier on 2023-07-20 "due to its low rate of accuracy."
**Verdict: SUPPORTED (verbatim).**
- Evidence seen (F1, retrieved 2026-11-21): *"As of July 20, 2023, the AI classifier is no longer available due to its low rate of accuracy."*
- The reporter's wording matches the source exactly. Note the page is a 2023-01-31 product announcement with a later discontinuation notice; the reporter did not misdate it.

### C2 — OpenAI's classifier: 26% true-positive rate and 9% false-positive rate on a "challenge set" of English texts.
**Verdict: SUPPORTED (verbatim), with one nuance the brief omits.**
- Evidence seen (F1, retrieved 2026-11-21): *"In our evaluations on a 'challenge set' of English texts, our classifier correctly identifies 26% of AI-written text (true positives) as 'likely AI-written,' while incorrectly labeling human-written text as AI-written 9% of the time (false positives)."*
- Both numbers confirmed character-for-character. The reporter correctly labeled these as OpenAI's own evaluation, not an independent test, and correctly noted the page gives no challenge-set size.
- **Nuance (flag):** the same page states *"For our web app, we adjust the confidence threshold to keep the false positive rate low; in other words, we only mark text as likely AI-written if the classifier is very confident."* So the 9% is the classifier's evaluation FPR, not necessarily the deployed web app's operating point. The brief's inference that "9 of 100 honest students would be flagged" is directionally reasonable but should be hedged as an illustration, not a measured classroom rate.

### C3 — OpenAI states the tool "should not be used as a primary decision-making tool" and is "very unreliable on short texts (below 1,000 characters)."
**Verdict: SUPPORTED (verbatim).**
- Evidence seen (F1, retrieved 2026-11-21): *"It should not be used as a primary decision-making tool, but instead as a complement to other methods of determining the source of a piece of text."* and *"The classifier is very unreliable on short texts (below 1,000 characters)."*
- Also confirmed: *"We recommend using the classifier only for English text. It performs significantly worse in other languages and it is unreliable on code."* and *"AI-written text can be edited to evade the classifier."*

### C4 — Weber-Wulff et al. (2023) tested 12 free + 2 commercial tools and concluded they are "neither accurate nor reliable," with a bias toward classifying text as human-written.
**Verdict: SUPPORTED (verbatim on the conclusion; minor wording note on "free").**
- Evidence seen (F2, retrieved 2026-11-21): *"The research covers 12 publicly available tools and two commercial systems (Turnitin and PlagiarismCheck)..."* and *"the available detection tools are neither accurate nor reliable and have a main bias towards classifying the output as human-written rather than detecting AI-generated text."* and *"content obfuscation techniques significantly worsen the performance of tools."*
- The quoted phrase and the bias direction are exact. **Minor note:** the source says "12 publicly available tools," not "12 free tools" — "publicly available" is not strictly synonymous with "free." Immaterial to the verdict.
- The paper is published: *Int J Educ Integr* 19, 26 (2023), DOI 10.1007/s40979-023-00146-z — confirmed in the arXiv metadata. I retrieved the abstract only, not the full text; the brief's specific accuracy figures were not claimed, so this is not a gap in the brief.

### C5 — Sadasivan et al. found recursive paraphrasing "significantly reduce[s] detection rates" with only slight text-quality loss.
**Verdict: SUPPORTED (verbatim), but the brief omits the paper's own counter-statement.**
- Evidence seen (F3, retrieved 2026-11-21): *"while our recursive paraphrasing method can significantly reduce detection rates, it only slightly degrades text quality in many cases, highlighting potential vulnerabilities in current detection systems in the presence of an attacker."*
- Confirmed. The paper is published in TMLR (v4, 2025-01-17); experiments were on passages "approximately 300 tokens long" — the brief correctly noted this.
- **Omission (flag):** the same abstract opens with *"AI text detectors have shown to be effective under their specific settings."* The brief presents this paper only as evidence of fragility. A fair article should note the authors' own concession that detectors work in some settings.

### C6 — Turnitin claims 98% customer enablement and 130M+ papers processed (data as of 2023-10-27).
**Verdict: SUPPORTED (verbatim), correctly labeled as vendor claims.**
- Evidence seen (F6, retrieved 2026-11-21): *"Turnitin's AI writing detection capabilities have been enabled by 98% of our customers."*; *"130+ million papers processed for AI detection since launch in April 2023"*; *"3.5 million ... flagged with 80% or more AI-written content"*; *"12.5 million have over 20% AI-written content"*; *"Data as of October 27, 2023."*
- All figures confirmed. The brief correctly flagged these as vendor-reported, not independent, and correctly noted the page asserts independent validation *without naming the study*: *"It has also been independently shown to have high effectiveness ... when compared to other commercially available detectors."* That unnamed-validation point is accurate and important.

### C7 — [Brief marked UNVERIFIED] Liang et al. found detectors biased against non-native English writers.
**Verdict: NOW VERIFIED BY ME — SUPPORTED.**
- Evidence seen (F4, retrieved 2026-11-21): *"these detectors consistently misclassify non-native English writing samples as AI-generated, whereas native writing samples are accurately identified."* and *"simple prompting strategies can not only mitigate this bias but also effectively bypass GPT detectors"* and *"caution against their use in evaluative or educational settings, particularly when they may inadvertently penalize or exclude non-native English speakers."*
- The brief's characterization is accurate. The abstract states **no specific false-positive figures**, and the brief correctly stated none. This resolves the brief's #1 missing source. It is directly relevant to a HKUST audience with many non-native English writers.

### C8 — [Brief marked UNVERIFIED] Turnitin's own recommended-use / false-positive caveats.
**Verdict: STILL UNVERIFIED — could not be retrieved.**
- Two Turnitin URLs (F7, F8) returned **HTTP 403**. My retrieval budget was then exhausted. I therefore **cannot confirm or deny** whether Turnitin publishes cautionary guidance, and I state **no figures** for it. The brief's [UNVERIFIED] label stands. **Do not publish any Turnitin caveat as fact.**

---

## 3. The central claim under both readings of "reliably"

**Claim:** "AI-writing detectors can reliably determine whether a university student's assignment was written by AI."

### Reading (a) — high-stakes, individual determination (a detector verdict used to accuse/penalize one student)
**Verdict: FALSE.**
- The strongest evidence is first-party and self-incriminating: OpenAI's own classifier had a **9% false-positive rate** and was **withdrawn for low accuracy**, with explicit guidance that it *"should not be used as a primary decision-making tool"* (F1). A tool its own maker says is unfit as a primary decision tool cannot "reliably determine" authorship of one assignment.
- Independent peer-reviewed testing concluded the tools are *"neither accurate nor reliable"* (F2).
- Detectors *"consistently misclassify non-native English writing samples as AI-generated"* (F4) — a systematic, non-random error that falls hardest on exactly the student population in question.
- **Why:** individual determination demands a near-zero false-positive rate because the cost of wrongly failing one student is high. Every retrieved source shows the error rate is far from zero, and the errors are biased, not random.

### Reading (b) — aggregate/statistical (detectors beat chance across many texts)
**Verdict: TRUE ONLY WITH HEAVY CAVEATS.**
- There is genuine signal: OpenAI's classifier identified 26% of AI text vs. a 9% false-positive rate (above chance), and reliability *"typically improves as the length of the input text increases"* (F1); Turnitin reports large-scale flagging (F6); and Sadasivan et al. concede detectors *"have shown to be effective under their specific settings"* (F3).
- But the same evidence shows the signal is weak and fragile: 26% TPR is poor; performance collapses on short and non-English text (F1); obfuscation *"significantly worsen[s]"* performance (F2); recursive paraphrasing *"significantly reduce[s] detection rates"* (F3); and DIPPER paraphrasing drops DetectGPT accuracy from 70.3% to 4.6% at a 1% FPR (F5).
- **Why "heavy caveats":** the claim as written ("can reliably determine") is a general statement. The evidence supports only a narrow, conditional version — *some* detectors, on *long, unedited, English* AI text, beat chance. That is not "reliably determining" authorship in general.

**Net:** the claim is **false** under reading (a) and **true-only-with-heavy-caveats** under reading (b). The reporter's brief reached the same conclusion; I concur.

---

## 4. Flags: fabrication, outdated, overstatement, model-knowledge-as-fact, missing counter-evidence

- **Fabrication: NONE.** Every quote, number, date, and URL in the brief was independently confirmed on the live source (F1–F6).
- **Outdated statements: NONE material.** The brief correctly dates the OpenAI tool (2023, withdrawn), the Turnitin data (2023-10-27), and the studies (2023), and correctly warns that current (2024–2026) detector false-positive rates are unknown from retrieved evidence.
- **Overstatement: MINOR.** (i) "12 free tools" should be "12 publicly available tools" (F2). (ii) The "9 of 100 honest students" illustration should be hedged, because the 9% is an evaluation figure and the deployed web app used a higher confidence threshold (F1).
- **Model-knowledge-presented-as-fact: NONE found.** The brief correctly marked Liang et al., Krishna et al., Turnitin guidance, and false-positive cases as [UNVERIFIED] and stated no figures for them. This is exemplary discipline.
- **Missing counter-evidence (MATERIAL — the main finding of this check):**
  1. **Krishna et al. (F5)** — the brief listed this as unretrieved, but it actually reports a **defense that works**: retrieval-based detection *"can detect 80% to 97% of paraphrased generations across different settings while only classifying 1% of human-written sequences as AI-generated."* This is the strongest counter-evidence to a blanket "detectors don't work" narrative and must appear in the article (with the caveat that it requires the model API provider to maintain a generation database).
  2. **Sadasivan et al. (F3)** — the paper's own opening line concedes detectors *"have shown to be effective under their specific settings."* The brief cited only the fragility finding.
  3. **OpenAI (F1)** — the deployed web app used a low-FPR threshold, so the 9% is not the deployed operating point.

---

## 5. Publication-safe fact list (for the editor)

Each item below was personally re-retrieved by the fact-checker on **2026-11-21** and is safe to publish as stated.

1. OpenAI's own AI text classifier was **discontinued on 20 July 2023 "due to its low rate of accuracy."** (openai.com, F1)
2. On OpenAI's own "challenge set" of English texts, the classifier correctly identified **26% of AI-written text** and **incorrectly labeled human-written text as AI-written 9% of the time.** (F1)
3. OpenAI stated the classifier **"should not be used as a primary decision-making tool"** and is **"very unreliable on short texts (below 1,000 characters)."** (F1)
4. OpenAI recommended the classifier **only for English text**, said it performs **"significantly worse in other languages,"** and acknowledged **"AI-written text can be edited to evade the classifier."** (F1)
5. Peer-reviewed testing of **12 publicly available tools plus two commercial systems (Turnitin and PlagiarismCheck)** concluded the tools are **"neither accurate nor reliable"** and are **biased toward classifying text as human-written**; **content obfuscation "significantly worsen[s]" performance.** (Weber-Wulff et al., *Int J Educ Integr* 19, 26 (2023), arXiv:2306.15666, F2)
6. A study of widely used GPT detectors found they **"consistently misclassify non-native English writing samples as AI-generated, whereas native writing samples are accurately identified,"** and cautioned **"against their use in evaluative or educational settings."** (Liang et al., arXiv:2304.02819, F4)
7. Recursive paraphrasing **"can significantly reduce detection rates"** while **"only slightly degrad[ing] text quality in many cases."** (Sadasivan et al., TMLR, arXiv:2303.11156, F3)
8. DIPPER paraphrasing **dropped DetectGPT's detection accuracy from 70.3% to 4.6% at a constant 1% false-positive rate.** (Krishna et al., NeurIPS 2023, arXiv:2303.13408, F5)
9. **Counter-evidence (must be included for balance):** a retrieval-based defense **"can detect 80% to 97% of paraphrased generations ... while only classifying 1% of human-written sequences as AI-generated"** — but it requires the language-model API provider to maintain a database of prior generations. (Krishna et al., F5)
10. **Counter-evidence (must be included for balance):** the Sadasivan et al. paper itself states **"AI text detectors have shown to be effective under their specific settings."** (F3)
11. Turnitin's product page states its AI detection **"capabilities have been enabled by 98% of our customers"** and reports **"130+ million papers processed for AI detection since launch in April 2023,"** with **3.5 million flagged at 80%+ AI-written** and **12.5 million over 20% AI-written, data as of October 27, 2023.** These are **vendor-reported, not independently validated.** (turnitin.com, F6)
12. Turnitin's page **asserts** its detector was **"independently shown to have high effectiveness"** but **does not name or link the study** in the retrieved text. (F6)

---

## 6. Drop / hedge list (for the editor)

**DROP (do not publish as fact):**
- Any statement of **Turnitin's own false-positive rate or cautionary guidance** — not retrieved (F7/F8 returned 403). [UNVERIFIED]
- Any **specific false-positive figure for non-native English writers** — the Liang et al. abstract states the bias but gives no number. (F4)
- Any **named independent study validating Turnitin** — the page asserts one but does not name it. (F6)
- Any **documented individual false-positive accusation case** — none retrieved. [UNVERIFIED]
- Any claim about **current (2024–2026) commercial detector accuracy** — not retrieved; the retrieved evidence is 2023-vintage.

**HEDGE (publish only with explicit qualification):**
- The "9 of 100 honest students would be flagged" illustration → present as an *illustration of the evaluation figure*, noting OpenAI raised the threshold for its web app. (F1)
- "12 free tools" → say **"12 publicly available tools."** (F2)
- Any general statement that "detectors don't work" → must be balanced with the retrieval-defense result (80–97% at 1% FPR) and the "effective under their specific settings" concession. (F3, F5)
- The 26%/9% figures → always attribute to **OpenAI's own evaluation on its own challenge set**, not an independent test. (F1)
- Turnitin's 98%/130M figures → always label **vendor-reported, data as of 2023-10-27.** (F6)

---

## 7. Evidence limitations (honest disclosure)

- **Retrieval budget: EXHAUSTED.** I retrieved six sources (F1–F6) on 2026-11-21, then two further Turnitin URLs returned HTTP 403 and two `web_search` calls returned "budget exhausted." I could not retrieve anything further.
- **Not retrieved:** Turnitin's own cautionary/false-positive guidance (403); any independent third-party validation of Turnitin's claims; any documented individual false-positive case; any 2024–2026 detector-accuracy study; full texts of the four arXiv papers (abstracts only).
- **Abstract-only caveat:** for F2–F5 I saw only abstracts and metadata, not full texts. I therefore confirm the *quoted conclusions* but not the underlying per-tool accuracy tables. The brief made no claims requiring those tables.
- **No independent testing:** I did not run any detector, and I did not verify Turnitin's or OpenAI's numbers against a third party. All first-party figures are reported as *the vendor's own claims*.
- **Search-tool caveat (inherited and confirmed):** the reporter noted `web_search` returned noisy results; my two search attempts were cut off by the budget, so I could not independently assess search quality.
- **What would settle the open questions:** independent, peer-reviewed false-positive testing of *current* commercial detectors on *authentic* student writing across disciplines and languages; retrieval of Turnitin's own published guidance; and documented real-world false-positive cases.

---

## 8. Handoff to the editor

- **Recommended verdict wording:** *"The claim is FALSE as stated for judging an individual student, and only true-with-heavy-caveats in the aggregate. Detectors carry some real signal on long, unedited, English AI text, but they are not reliable enough to determine authorship of a single assignment — and the strongest evidence for that comes from the detector-makers themselves."*
- **Use only the 12 publication-safe facts in §5.** Apply the §6 drop/hedge list.
- **Balance is mandatory:** include the two counter-evidence items (retrieval defense; "effective under their specific settings") so the article is not one-sided.
- **Audience note:** the non-native-English-writer bias (F4) is directly relevant to a HKUST audience and is now verified — it should be a prominent, practical warning.
- **Do not publish** any Turnitin caveat, any non-native-writer figure, or any current-detector accuracy claim — all remain unverified.
