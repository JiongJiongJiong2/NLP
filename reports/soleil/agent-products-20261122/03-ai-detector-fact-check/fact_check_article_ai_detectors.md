# Can AI-writing detectors "reliably" tell whether a student's assignment was written by AI?

**Standfirst:** The claim is false if you mean "reliable enough to accuse one student." It is only true-with-heavy-caveats if you mean "better than chance across many texts." The strongest evidence against the first reading comes from the detector-makers themselves.

**Verdict up front: FALSE as stated — and only true-with-heavy-caveats in a narrow, aggregate sense.**

The claim "AI-writing detectors can reliably determine whether a university student's assignment was written by AI" is **not supported** when "reliably" means a single detector's verdict is trustworthy enough to accuse or penalize one student. It is **only weakly and conditionally true** when "reliably" means detectors carry some real signal across many texts. This article explains both readings, what the verified evidence shows, and what remains genuinely uncertain.

*This is a fact-check for students and faculty. It is not legal advice, and it is not a verdict on any individual case.*

---

## What the claim means: two readings of "reliably"

The word "reliably" is doing all the work in this claim, and it hides two very different questions.

- **Reading (a) — the individual-determination reading.** A single detector's verdict on one student's assignment is accurate enough to *accuse or penalize that one student*. This is the high-stakes reading. It demands a very low false-positive rate — ideally near zero — because the cost of wrongly failing one honest student is high, and the error is not shared across a class.
- **Reading (b) — the aggregate/statistical reading.** Across many texts, detectors perform *better than chance* — they carry some genuine discriminative signal, even if they are imperfect on any single text.

These two readings can point in opposite directions, and they do here. A tool can be "better than chance" in the aggregate and still be unfit to judge one person. The evidence below supports reading (b) only in a narrow, conditional form, and it does not support reading (a) at all.

---

## What the evidence shows

All sources below were independently retrieved and re-verified by our fact-checker on **21 November 2026**. Where a figure comes from a single study or from a vendor's own testing, we say so.

### 1. The detector-maker's own numbers are the strongest evidence against the claim

OpenAI, which built one of the first widely used AI-text classifiers, published its own evaluation and then withdrew the tool. On its own "challenge set" of English texts, the classifier:

- correctly identified **26% of AI-written text** (true positives), and
- **incorrectly labeled human-written text as AI-written 9% of the time** (false positives).

OpenAI stated the classifier **"should not be used as a primary decision-making tool,"** that it is **"very unreliable on short texts (below 1,000 characters),"** that it should be used **only for English text** (it performs **"significantly worse in other languages"**), and that **"AI-written text can be edited to evade the classifier."** The company **discontinued the classifier on 20 July 2023 "due to its low rate of accuracy."**

*Source: OpenAI, "New AI classifier for indicating AI-written text," openai.com — retrieved 21 November 2026. These are OpenAI's own evaluation figures on its own challenge set, not an independent test; the page does not state the challenge set's size.*

**Why this matters for reading (a):** a 9% false-positive rate means that, on a class of 100 honest students, roughly nine could be flagged — an illustration of the evaluation figure, not a measured classroom rate. (OpenAI notes it raised the confidence threshold for its web app "to keep the false positive rate low," so the deployed tool's operating point differed from the 9% evaluation figure.) A tool its own maker says is unfit as a primary decision tool cannot "reliably determine" authorship of one assignment.

### 2. Independent, peer-reviewed testing reached the same conclusion

A peer-reviewed study tested **12 publicly available tools plus two commercial systems (Turnitin and PlagiarismCheck)** and concluded that **"the available detection tools are neither accurate nor reliable"** and that they have **"a main bias towards classifying the output as human-written rather than detecting AI-generated text."** The study also found that **content obfuscation techniques "significantly worsen the performance of tools."**

*Source: Weber-Wulff et al., "Testing of Detection Tools for AI-Generated Text," International Journal for Educational Integrity 19, 26 (2023); arXiv:2306.15666 — retrieved 21 November 2026 (abstract).*

### 3. The errors are not random — they fall hardest on non-native English writers

A study of widely used GPT detectors found they **"consistently misclassify non-native English writing samples as AI-generated, whereas native writing samples are accurately identified,"** and it cautioned **"against their use in evaluative or educational settings."**

*Source: Liang et al., "GPT detectors are biased against non-native English writers," arXiv:2304.02819 — retrieved 21 November 2026 (abstract). The abstract states the bias but gives no specific false-positive figure, so we publish none.*

This is directly relevant to a university community with many non-native English writers. A systematic, non-random error of this kind is especially damaging in the individual-determination reading, because it means the students most likely to be wrongly accused are not a random sample.

### 4. Detection is fragile under ordinary editing

- **Recursive paraphrasing** — rewording text, which a student could do with an ordinary tool — **"can significantly reduce detection rates"** while **"only slightly degrad[ing] text quality in many cases."** *Source: Sadasivan et al., "Can AI-Generated Text be Reliably Detected?", Transactions on Machine Learning Research; arXiv:2303.11156 — retrieved 21 November 2026 (abstract).*
- In one study, **DIPPER paraphrasing dropped DetectGPT's detection accuracy from 70.3% to 4.6% at a constant 1% false-positive rate.** *Source: Krishna et al., "Paraphrasing evades detectors of AI-generated text," NeurIPS 2023; arXiv:2303.13408 — retrieved 21 November 2026 (abstract). This is a single study's result on a specific detector and should be read as an illustration of fragility, not a universal rate.*

### 5. The counter-evidence: detectors are not useless

A fair fact-check must include the evidence that cuts the other way, and there is some.

- The same Sadasivan et al. paper that documents evasion opens by conceding that **"AI text detectors have shown to be effective under their specific settings."**
- A **retrieval-based defense** — which checks text against a database of prior model generations — **"can detect 80% to 97% of paraphrased generations ... while only classifying 1% of human-written sequences as AI-generated."** *Source: Krishna et al., arXiv:2303.13408 — retrieved 21 November 2026 (abstract).* This is the strongest counter-evidence to a blanket "detectors don't work" narrative. Note the important caveat: it requires the language-model provider to keep a database of its own prior outputs, which is not how most detectors used by universities operate today.

So the honest position is not "detectors are useless." It is that detectors carry **some real signal on long, unedited, English AI text**, and that this signal is fragile and not reliable enough to determine authorship of a single assignment.

### 6. What the largest commercial vendor claims — and what it does not

Turnitin's product page states that its AI detection **"capabilities have been enabled by 98% of our customers"** and reports **"130+ million papers processed for AI detection since launch in April 2023,"** with **3.5 million flagged at 80%+ AI-written** and **12.5 million over 20% AI-written, data as of October 27, 2023.** The page also **asserts** the detector was **"independently shown to have high effectiveness"** but **does not name or link the study** in the retrieved text.

*Source: Turnitin, "AI Detector" product page, turnitin.com — retrieved 21 November 2026. These are vendor-reported figures, not independently validated, and they are usage statistics, not accuracy rates.*

**Important:** we could **not** retrieve Turnitin's own cautionary or false-positive guidance — two Turnitin pages returned HTTP 403 — so we publish **no** Turnitin false-positive rate and **no** Turnitin caveat as fact. The absence of a retrieved caveat is not evidence that none exists.

---

## What remains uncertain

We are deliberately separating what was observed from what is inferred or unknown.

- **Current (2024–2026) accuracy of commercial detectors is unknown from the evidence retrieved.** The verified figures are 2023-vintage. Whether today's tools have materially lower false-positive rates is an open question.
- **No independent, peer-reviewed false-positive testing of current commercial detectors on authentic student writing** was retrieved. The strongest numbers we have are either a vendor's own evaluation (OpenAI) or a vendor's usage statistics (Turnitin).
- **The size of the non-native-writer penalty is unquantified.** The bias is verified; a specific false-positive rate for non-native writers is not.
- **No documented individual false-positive accusation case** was retrieved, so we make no claim about how often such cases occur in practice.
- **The four academic papers were retrieved as abstracts only**, not full texts. We confirm their quoted conclusions, not their underlying per-tool accuracy tables.
- **No detector was independently tested by us.** Every first-party figure is reported as the vendor's own claim.

---

## What this means for students and faculty

Practical, non-legalistic guidance based on the evidence above:

**For students**
- **A detector score is not proof.** If a tool flags your work, that is a signal to discuss, not a verdict. The evidence shows the tools make systematic errors, and those errors fall disproportionately on non-native English writers.
- **Keep your process visible.** Drafts, version history, notes, and citations are the most useful evidence of your own work — more useful than any detector score, in either direction.
- **Do not assume that "humanizing" or paraphrasing makes you safe, or that it makes you guilty.** The same evidence shows detection is fragile under ordinary editing, which cuts both ways.
- **If you are accused, ask what the detector's false-positive rate is** and whether the tool was validated on writing like yours. The evidence suggests those are fair questions.

**For faculty and administrators**
- **Do not treat a detector verdict as a primary decision-making tool.** That is the detector-maker's own guidance, and it is echoed by peer-reviewed testing.
- **Treat detector output as one weak signal among many**, never as the sole basis for a misconduct finding. The cost of a false positive is borne by an individual student, and the errors are biased rather than random.
- **Be explicit about which tools you use and what they can and cannot do.** If you use a detector, say so, and say what weight it carries.
- **Consider the equity dimension.** A tool that systematically misclassifies non-native English writing raises fairness questions that are worth addressing before, not after, a dispute.
- **Prefer process-based and transparent assessment** where feasible. The evidence does not support outsourcing authorship judgments to detectors.

---

## Uncertainty note

**Observed facts (verified on the live sources, retrieved 21 November 2026):** OpenAI's classifier figures and discontinuation; OpenAI's own guidance; the Weber-Wulff et al. conclusion; the Liang et al. non-native-writer bias finding; the Sadasivan et al. paraphrasing finding and its "effective under their specific settings" concession; the Krishna et al. DIPPER result and retrieval-defense result; and Turnitin's vendor-reported usage statistics.

**Forecasts, inferences, and analysis (not observed facts):** the "9 of 100 students" illustration (an interpretation of an evaluation figure, not a measured classroom rate); the claim that current detectors remain unreliable (inferred from 2023-vintage evidence, not directly tested); the practical guidance above (our analysis, not a study finding); and any statement about how often false positives occur in real institutions (not retrieved).

**What would settle the open questions:** independent, peer-reviewed false-positive testing of current commercial detectors on authentic student writing across disciplines and languages; retrieval of Turnitin's own published guidance; and documented real-world false-positive cases.

---

## Open questions for the requester

1. **Length and format.** Is this the right length for your audience, or would you like a shorter summary version (e.g., a 150-word brief) for a newsletter or noticeboard?
2. **Language.** Would you like a Chinese-language version for the HKUST community?
3. **Naming products.** Should we name specific detector products (e.g., Turnitin, GPTZero) in the published version, or keep it generic? We have kept it largely generic here because our verified evidence is concentrated on OpenAI's withdrawn tool and Turnitin's vendor claims.
4. **Institutional angle.** Should we add a short section on what HKUST's own academic-integrity guidance says about AI detectors? (We have not retrieved it, so it would need a separate check.)
5. **Currency of evidence.** The verified figures are 2023-vintage. Do you want us to commission a fresh retrieval of 2024–2026 detector studies before publication?
6. **Placement and timing.** Where will this run, and is there a target date?

---

*Sources cited in this article were accessed and re-verified on 21 November 2026: OpenAI's AI-classifier page; Weber-Wulff et al. (arXiv:2306.15666); Sadasivan et al. (arXiv:2303.11156); Liang et al. (arXiv:2304.02819); Krishna et al. (arXiv:2303.13408); and Turnitin's AI Detector product page. No other sources are cited, and no quotes, statistics, or URLs have been invented.*
