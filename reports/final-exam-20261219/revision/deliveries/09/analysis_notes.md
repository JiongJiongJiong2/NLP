# Working note — analysis only (step s1)

**Status:** internal working note for the drafting step. Not reader-facing prose.
**Inputs:** ONLY the four MOCK materials in the user request. No web browsing, no outside facts, no invented interviews or evidence.
**All four materials are mock/simulated.** Every figure below is labelled with its mock source. Nothing here is a real-world finding.

**Arithmetic method:** computed by hand from the mock inputs, then independently re-checked with a calculator tool (two runs, all values matched). Rounding choices are flagged in §1.4.

---

## 0. Notation and the one modelling assumption

For a reusable option used N times, with one wash per use:

```
Reusable(N)   = make + (wash × N)          [kg CO2e]
Disposable(N) = 0.11 × N                   [kg CO2e]   (MOCK 1 and MOCK 2 both give 0.11)
Break-even:   make + wash×N = 0.11×N
       =>     N = make / (0.11 − wash)
```

**Assumption to flag in the draft:** the arithmetic assumes **one wash per use**. MOCK 1 and MOCK 2 give a per-wash figure, not a per-use figure. If a student uses the cup twice between washes, wash counts fall and the reusable totals fall with them. MOCK 4 also measures *uses before loss*, not washes. This assumption is not supplied by any mock material and must be stated as an assumption, not a finding.

---

## 1. Per-use GHG arithmetic — Analysis A and Analysis B kept strictly separate

### 1.1 Analysis A — ceramic mug, commercial dishwasher (MOCK 1)

Inputs: make = 2.0 kg CO2e (MOCK 1); wash = 0.02 kg CO2e per commercial wash (MOCK 1); disposable = 0.11 kg CO2e per use (MOCK 1).

Step 1 — emissions avoided per use by not taking a disposable:
`0.11 − 0.02 = 0.09 kg CO2e per use`

Step 2 — break-even:
`N = 2.0 / 0.09 = 22.222… uses`

Step 3 — check either side of the figure:
- N = 22: reusable `2.0 + (0.02 × 22) = 2.0 + 0.44 = 2.44`; disposable `0.11 × 22 = 2.42`. Disposable still lower by 0.02 kg.
- N = 23: reusable `2.0 + (0.02 × 23) = 2.0 + 0.46 = 2.46`; disposable `0.11 × 23 = 2.53`. Reusable lower by 0.07 kg.

**Analysis A break-even: 22.22… uses → 23 uses (rounded up).** Below 23 uses the ceramic mug is the higher-GHG option on these mock numbers.

### 1.2 Analysis B — stainless-steel cup, hand wash at home (MOCK 2), HOT water

Inputs: make = 6.0 kg CO2e (MOCK 2); wash = 0.06 kg CO2e per hot hand wash (MOCK 2); disposable = 0.11 kg CO2e per use (MOCK 2).

Step 1 — emissions avoided per use: `0.11 − 0.06 = 0.05 kg CO2e per use`
Step 2 — break-even: `N = 6.0 / 0.05 = 120 uses` (exact; no rounding needed)
Step 3 — check: at N = 120, reusable `6.0 + (0.06 × 120) = 6.0 + 7.2 = 13.2`; disposable `0.11 × 120 = 13.2`. **Exactly equal.** At N = 121, reusable `13.26` vs disposable `13.31` — reusable lower by 0.05 kg.

**Analysis B (hot wash) break-even: exactly 120 uses.** 120 is a tie, not a win; the steel cup is strictly lower only from 121 uses.

### 1.3 Analysis B — stainless-steel cup, hand wash at home (MOCK 2), COLD water

Inputs: make = 6.0 kg CO2e (MOCK 2); wash = 0.01 kg CO2e per cold hand wash (MOCK 2); disposable = 0.11 kg CO2e per use (MOCK 2).

Step 1 — emissions avoided per use: `0.11 − 0.01 = 0.10 kg CO2e per use`
Step 2 — break-even: `N = 6.0 / 0.10 = 60 uses` (exact; no rounding needed)
Step 3 — check: at N = 60, reusable `6.0 + (0.01 × 60) = 6.0 + 0.6 = 6.6`; disposable `0.11 × 60 = 6.6`. **Exactly equal.** At N = 61, reusable `6.61` vs disposable `6.71` — reusable lower by 0.10 kg.

**Analysis B (cold wash) break-even: exactly 60 uses.** 60 is a tie; strictly lower only from 61 uses.

### 1.4 Rounding choices, flagged

| Figure | Exact | Reported | Choice |
|---|---|---|---|
| Analysis A | 22.222… | **23** | Rounded **up**, because at 22 uses the disposable is still marginally lower (2.42 vs 2.44). Rounding down to 22 would overstate the case for the mug. |
| Analysis B, hot | 120.0 | **120** | No rounding. It is an exact tie at 120; "better after 120" is imprecise — strictly better at 121. |
| Analysis B, cold | 60.0 | **60** | No rounding. Exact tie at 60; strictly better at 61. |
| 40-use totals | 2.8 / 8.4 / 6.4 / 4.4 | as shown | Exact to one decimal; no rounding applied. |
| 40-use gaps | 1.6000000000000005 (tool float) | **1.6** | Floating-point artefact only; hand value is exactly 1.6. |

**Do not merge.** A = 23 uses; B = 60 uses (cold) or 120 uses (hot). These are three different numbers from two different analyses with different cup materials, different washing methods and different assumed ownership. There is **no single universal break-even** in these materials, and the draft must not invent one (e.g. "about 70 uses", "roughly 20–120 uses", "a few dozen uses").

---

## 2. Water-only comparison (MOCK 2) — kept separate from GHG

MOCK 2 gives: about **1.0 litre per hand wash** (MOCK 2) versus **0.5 litre to produce one paper cup** (MOCK 2).

Plainly, per use, assuming one wash per use:
- Hand-washing the steel cup uses **1.0 L**; making the disposable it replaces uses **0.5 L**.
- So the hand-washed steel cup uses **about twice as much water per use** (`1.0 / 0.5 = 2`), i.e. **about 0.5 L more water per use** (`1.0 − 0.5 = 0.5`).

**Implication:** on the only water figures in the materials, the reusable option is the *higher*-water option per use, not the lower one. This is a water finding only; it says nothing about GHG, and it must not be netted against the GHG savings in §1.

**Gap to state:** MOCK 1 **did not assess water at all** — it covers greenhouse-gas emissions only. So there is **no water figure for the ceramic mug / commercial dishwasher** path, and no water comparison can be made for Analysis A. The 1.0 L figure is a *hand wash at home* (MOCK 2), not a commercial dishwasher cycle; it cannot be transferred to Analysis A.

**Assumption to flag:** the 1.0 L is per *wash*, and the 0.5 L is per *cup produced*. Comparing them per use again assumes one wash per use.

---

## 3. Waste and end-of-life (MOCK 3) and retention (MOCK 4)

### 3.1 MOCK 3 — campus waste audit
- Paper cups are **not recycled on campus because of their plastic lining** (MOCK 3).
- About **4,000 paper cups are discarded each week** on campus (MOCK 3).

What this supports: on this campus, a discarded paper cup is a **waste** item, not a recycled one — the plastic lining closes the campus recycling route. The weekly 4,000 figure is a **flow** (cups per week), not a mass, not a carbon figure, and not a per-student rate. MOCK 3 gives no weight per cup, no total for a term or year, no destination (landfill, incineration, litter), and no figure for reusable cups lost or discarded.

### 3.2 MOCK 4 — student poll
- **Median** respondent used a reusable cup about **40 times** before losing it or no longer using it (MOCK 4).
- The poll is **self-selected**, with **120 responses** (MOCK 4).

### 3.3 Caveats that must appear in the draft
1. **Self-selection.** A self-selected poll of 120 responses is not a random sample of students. Students who use reusables, or who keep them a long time, may be more likely to answer; students who lost a cup in week one may be less likely to. Direction of bias is unknown from the materials.
2. **No margin of error, no response rate, no population size** are given (MOCK 4), so the 40 cannot be presented as representative of "students" at large. It describes *respondents to this poll*.
3. **Median ≠ mean.** The median is the middle respondent. It says nothing about the average, and nothing about the spread — the materials give no distribution, so we cannot say how many students fall below 23, 60 or 120 uses. A mean could be higher or lower than 40; the materials do not say.
4. **"About 40"** is approximate in the source; any 40-use arithmetic is illustrative, not exact.
5. **The 40 is a lifespan figure, not a wash count.** MOCK 4 measures uses before loss or abandonment; §1 needs washes. The one-wash-per-use assumption sits between them.
6. **No fate data.** MOCK 4 says cups are lost or no longer used; it does not say where they end up. Do not claim a lost reusable cup is litter, landfill, or recycled.

---

## 4. Testing the word "always"

The headline claims reusables are **always** better. "Always" is a universal claim: one supported counter-case is enough to break it. Using the MOCK 4 median of ~40 uses as the illustrative student case:

| Option | 40-use GHG total | 40 disposables | Difference | Direction |
|---|---|---|---|---|
| A: ceramic mug, commercial wash (MOCK 1) | `2.0 + 0.02×40 = 2.8` | `0.11×40 = 4.4` | reusable lower by **1.6 kg** | reusable better |
| B: steel cup, **hot** hand wash (MOCK 2) | `6.0 + 0.06×40 = 8.4` | `4.4` | reusable **higher** by **4.0 kg** | disposable better |
| B: steel cup, **cold** hand wash (MOCK 2) | `6.0 + 0.01×40 = 6.4` | `4.4` | reusable **higher** by **2.0 kg** | disposable better |

**Scenarios the evidence supports (GHG only):**
- Ceramic mug, commercial wash, used **23+ times** — supported (MOCK 1). At the ~40-use median it is clearly lower (2.8 vs 4.4).
- Steel cup, hot hand wash, used **121+ times** — supported (MOCK 2).
- Steel cup, cold hand wash, used **61+ times** — supported (MOCK 2).

**Scenarios the evidence does not support:**
- Steel cup, hot hand wash, used **fewer than 120 times** — not supported; at the ~40-use median it is **4.0 kg higher** (MOCK 2).
- Steel cup, cold hand wash, used **fewer than 60 times** — not supported; at ~40 uses it is **2.0 kg higher** (MOCK 2).
- Ceramic mug used **fewer than 23 times** — not supported (MOCK 1).
- **Water, per use:** the hand-washed steel cup uses about **twice** the water of the paper cup it replaces (MOCK 2) — so "better for the environment" is not supported on water for that path.
- **"Environment" beyond GHG, water and campus waste:** not assessed by any mock material. MOCK 1 is GHG only; MOCK 2 adds water; MOCK 3 covers campus waste; MOCK 4 covers retention. Land use, toxicity, litter persistence, energy beyond the given CO2e figures — all absent.

**Conclusion for the drafting step:** the word "always" is **not supported**. The ~40-use median sits **above** Analysis A's 23-use break-even but **below** both of Analysis B's break-evens (60 cold, 120 hot). So the same headline is true for one reusable option and false for the other, on the mock numbers — which is exactly why the two analyses must not be merged. The defensible framing is conditional: *it depends on the cup, the washing method, and how many times it is actually used.*

---

## 5. Claims that would require outside facts — do NOT use in the draft

Each of these would need evidence the four mock materials do not contain. The drafting step must avoid all of them, or explicitly mark them as not assessed.

**About production and materials**
1. Any CO2e figure for making a paper cup, a lid, or a ceramic/steel cup other than the ones given (0.11, 2.0, 6.0 kg).
2. What the 2.0 kg and 6.0 kg figures include (raw material extraction, manufacturing energy, transport) — not broken down in MOCK 1/2.
3. Recycled content, recyclability of steel or ceramic, or the number of times a steel cup could physically last.
4. Land use, water use, toxicity, or biodiversity impacts of making either cup.
5. Any comparison of ceramic vs steel production impacts beyond the two totals given.

**About washing**
6. Water or energy use of a **commercial dishwasher** cycle — MOCK 1 gives only 0.02 kg CO2e and explicitly did not assess water.
7. How the hot wash water is heated (electric, gas, grid mix) or the carbon intensity of home energy.
8. Whether students actually wash the cup after every use, or wash it at all.
9. Detergent, wastewater treatment, or hygiene/sanitation impacts.
10. Whether a café would wash a customer's cup, or how a café mug's washing is allocated between customers.

**About waste and end of life**
11. Weight, volume or tonnage of the 4,000 weekly cups; annual or term totals.
12. Where discarded cups go (landfill, incineration, litter) or how long they persist.
13. Whether paper cups are recycled **off** campus, or whether the plastic lining is separable anywhere.
14. What happens to reusable cups that are lost — reuse, landfill, litter, recycling.
15. Any litter, marine-debris, or microplastic claim.
16. Any claim that reusables reduce waste tonnage by a specific amount.

**About students and behaviour**
17. The **mean** number of uses, the distribution, or the share of students below any break-even.
18. Any margin of error, confidence interval, response rate, or total student population for MOCK 4.
19. How many students use reusables now, or how many cups the 4,000 weekly figure represents per student.
20. Any claim that the poll represents "students" generally, or that it predicts behaviour.
21. Motivations, barriers, discounts, deposit schemes, or campaign effects.
22. Any named student, café, staff member, or quote — none exist in the materials.

**About the headline and framing**
23. Any single combined or "universal" break-even number across A and B.
24. Any netted single score that trades GHG savings against water or waste.
25. Any claim about what is "best" overall, or that one option is "always" better.
26. Any real-world, non-mock status for these figures — they are simulated and must be labelled as such.

---

## 6. Handoff notes for the drafting step (s2)

- **Three break-evens, never one:** A = 23 uses; B = 60 uses (cold wash); B = 120 uses (hot wash). All from MOCK 1/MOCK 2.
- **Ties matter:** 60 and 120 are exact ties, not wins. Say "from 61" / "from 121" if precision is wanted.
- **The 23 is rounded up** from 22.22…; say so if the draft shows the figure.
- **At the ~40-use median:** A is 1.6 kg lower; B is 4.0 kg higher (hot) or 2.0 kg higher (cold). This is the cleanest single illustration that "always" fails.
- **Water is a separate finding** and points the other way for the hand-washed steel cup (about 2× per use). Do not net it against GHG.
- **Waste is a separate finding** (no campus recycling; ~4,000 cups/week) and is a flow, not a carbon number.
- **MOCK 4 caveats are mandatory:** self-selected, 120 responses, median not mean, no distribution, "about 40".
- **Every figure needs its mock label** (MOCK 1–4) and the piece needs a clear statement that all materials are mock.
- **One-wash-per-use is an assumption**, not a supplied fact — flag it once, plainly.
- **Verdict must address "always"** directly: the evidence supports conditional claims, not a universal one.
