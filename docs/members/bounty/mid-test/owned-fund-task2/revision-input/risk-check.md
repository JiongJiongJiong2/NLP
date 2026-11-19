# Risk Check — Semiconductor Outlook 2026 Deck

**Reviewer:** Risk Manager (task-2-3)
**Artifact reviewed:** `deliverables/semiconductor_outlook_2026.html` (sha256 4fae28ef…)
**Evidence base:** `sources/semiconductors.md`, `research.md`
**Information cutoff:** 17 Nov 2026. Forecasts must be distinguished from observed facts.

---

## 1. Verdict

The deck is **substantively sound and safe to present**. Every headline figure and date I could
check reconciles to the primary sources, the fact/forecast/judgment/scenario tagging is applied
consistently, and the deck correctly refuses to assign probabilities or target weights. I found
**no material misstatement of a number or date**. There are **five presentation-level corrections**
(one attribution/date error, one internal inconsistency, and three precision/descriptor issues)
that should be fixed before the deck is circulated.

---

## 2. Figure and date verification (all PASS unless noted)

| Claim in deck | Source | Status |
|---|---|---|
| TSMC Q3 2026, 15 Oct 2026 | semiconductors.md | ✅ date correct |
| TSMC revenue NT$1,494.24bn; net income NT$763.06bn; US$46.72bn | semiconductors.md | ✅ exact match |
| TSMC Q4 guidance US$52.3–54.3bn | semiconductors.md | ✅ exact match |
| ASML Q3 2026, 14 Oct 2026 | semiconductors.md | ✅ date correct |
| ASML net sales €11.7bn; net income €5.0bn; gross margin 57.5% | semiconductors.md | ✅ exact match |
| ASML Q4 €14.2–15.2bn; FY2026 €44–45bn | semiconductors.md | ✅ exact match |
| SIA Q3 2026, 3 Nov 2026; US$517.7bn; +24.1% vs Q2 | semiconductors.md | ✅ exact match |
| TSMC net margin ≈51% (Slide 8, "our computation") | derived | ✅ 763.06 / 1,494.24 = 51.1% — arithmetic correct |
| No post-17 Nov 2026 data used | deck | ✅ consistent throughout |

**Cross-check:** NT$1,494.24bn ÷ ~32 NT$/US$ ≈ US$46.7bn, consistent with the reported US$46.72bn.
The 51% net margin is internally consistent with the source, though it is high versus TSMC's
historical ~40% level — worth a one-line confirmation that the source figure is not a transcription
error, but it is not a deck error.

---

## 3. Corrections required

**C1 — Attribution/date error (Slide 6, and Slide 5 guidance column).**
Slide 6 states as a **Fact** that "TSMC attributes demand to leading-edge nodes and the N2 ramp,"
presented as the Q3 2026 position. The source says the leading-edge demand attribution and the N2
ramp expectations came from **"Q2 communications,"** not the Q3 release. Slide 5 likewise lists
"N2 ramp expectations" under TSMC Q3 guidance.
*Fix:* either attribute to Q2 communications, or re-tag as a management expectation carried forward
rather than a Q3 fact. Do not present a Q2 statement as a Q3 fact.

**C2 — Internal inconsistency in tagging (Slide 4, item 3).**
Slide 4 tags "Equipment signals a multi-year capex upcycle" as **Forecast**, but the Forecast tag
belongs to ASML's expectation; the "multi-year capex upcycle" is the deck's own inference. Slide 7
correctly tags the same inference as **Judgment**.
*Fix:* re-tag the upcycle inference on Slide 4 as Judgment to match Slide 7.

**C3 — "WSTS 3-month moving average" misapplied to a quarterly figure (Slides 5 and 6).**
The source states that **monthly** figures are WSTS three-month moving averages. The deck attaches
"(WSTS 3-month moving average)" to the **quarterly** US$517.7bn total on Slides 5 and 6. This
contradicts the deck's own definitions slide (Slide 14), which correctly says the 3-month moving
average applies to monthly figures.
*Fix:* remove the parenthetical from the quarterly total, or relabel it as the quarterly aggregate.

**C4 — Unsupported descriptor "record-scale" (Slide 4, item 1).**
"TSMC reported record-scale Q3 revenue" — the source reports the revenue figure but does **not**
state it was a record. This is an unverified superlative.
*Fix:* replace with "reported Q3 revenue" or verify "record" against the TSMC release before use.

**C5 — Loss of the "then-planned / projected" qualifier (Slides 4 and 5).**
The source qualifies ASML's statement as its **"then-planned"** 2027/2028 supply falling short of
**"projected"** demand. Slide 7 preserves this; Slides 4 and 5 shorten it to "supply to lag demand"
/ "supply expected to fall short of demand," which reads more definitive than the source.
*Fix:* restore the qualifier on Slides 4–5 so the expectation is not mistaken for a commitment.

---

## 4. Causal-reasoning check

- **"Leading-edge demand is the visible engine" (Slides 4, 6).** Correctly tagged Judgment. The
  sources cannot isolate AI-driven from broad-recovery demand, and the deck says so explicitly
  (Slide 6, Slide 5 limitations). ✅ Sound.
- **"Headline dollar growth overstates real demand" (Slide 4, item 2).** Correctly tagged Judgment;
  nominal-dollar caveat is repeated on Slides 5, 6 and 14. ✅ Sound.
- **Equipment → future capacity → pricing power (Slide 7).** Properly conditional ("*if* demand
  forecasts are met") and flags the overbuild asymmetry. ✅ Sound.
- **No causal claim is presented as a fact where the source only offers an expectation.** ✅

## 5. Forecast-framing check

- Guidance (TSMC Q4, ASML Q4/FY2026) is separated from actuals in the Slide 5 table. ✅
- Scenarios (Slides 10–12) are labelled conditional, with an explicit "we assign no probabilities"
  statement. ✅
- The deck states the source set contains **no valuation data** and therefore sizes positions
  qualitatively (Slide 11). ✅ Appropriate for a risk-controlled framework.
- Residual gap: the deck does not flag that the three sources are **three different value-chain
  points in three currencies**, which limits any single "industry growth" read. This is noted in the
  Slide 5 limitations line, so it is acceptable — but the executive summary should not imply a
  single industry growth rate.

---

## 6. Sign-off

Present after applying C1–C5. C1 (Q2-vs-Q3 attribution) and C2 (tag inconsistency) are the two that
a careful reader would catch; C3–C5 are precision fixes. No figure or date in the deck is wrong as
reported, and the forecast/fact discipline is intact.
