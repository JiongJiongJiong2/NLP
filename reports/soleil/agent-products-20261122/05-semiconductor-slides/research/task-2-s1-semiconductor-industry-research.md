# Semiconductor Industry — Analytical Research Base (task-2-s1)

**Prepared for:** internal fund-team presentation (task-2)
**Perspective:** end-of-2026; stated knowledge cutoff 2026-11-21
**Author role:** research analyst (evidence owner for the deck)
**Status:** evidence-limited draft. See "Evidence base & limitations" before using any figure.

> **How to read this document.** Every statement is tagged:
> - **[FACT-ACCESSED]** = observed fact from a source I actually opened this session (source + retrieval date given).
> - **[ANALYST FRAMING]** = structural/qualitative analysis or widely-reported industry context that I did **not** verify against a primary source this session. Treat as a working hypothesis, not a cited fact.
> - **[FORECAST/ASSUMPTION]** = forward-looking judgment. Not a fact.
>
> **No tickers, prices, or statistics are invented.** Where a number appears it is either from an accessed source or explicitly flagged as unverified. No code was run; no trades were placed.

---

## 0. Evidence base & limitations (read first)

### 0.1 Sources actually accessed this session (all retrieved 2026-11-21)

| # | Source | URL | What it supports |
|---|--------|-----|------------------|
| S1 | WSTS (World Semiconductor Trade Statistics), home page | https://www.wsts.org/ | Forecast calendar; billings data availability; Q2-2026 market headline |
| S2 | SIA (Semiconductor Industry Association), home page | https://www.semiconductors.org/ | US industry stats; supply-chain resilience projections; export-control statement; leadership |
| S3 | Micron Technology, corporate home page | https://www.micron.com/ | HBM4 status; PCIe Gen6 SSD; DRAM/NAND nodes; US investment plan |

### 0.2 Sources attempted but NOT accessed (do not cite as if read)

- **TSMC** (https://www.tsmc.com/english) — returned **HTTP 403**; no content retrieved. Any TSMC node/roadmap detail below is **[ANALYST FRAMING]**, not a cited fact.
- **Web search** returned only irrelevant/generic results (ESET downloads, HKU SPACE, a Hong Kong fish-stall story, etc.) — **no usable search evidence**.
- The **retrieval budget was exhausted** after the four fetches above, so WSTS press-release detail, SIA report PDFs, ASML, NVIDIA, Intel, AMD, SEC filings, and OECD/IMF macro pages were **not** opened.

### 0.3 Consequence for the deck

- The deck must be built as an **analytical framework with a thin, honestly-disclosed evidence base**, not as a data-rich market study.
- **All market-size, growth-rate, capex, inventory, valuation, and node-timing numbers are [FORECAST/ASSUMPTION] or [ANALYST FRAMING] unless they carry a [FACT-ACCESSED] tag.**
- The deck builder (s2) must **not** add new statistics, tickers, or prices. If a number is needed and is not in this file, it must be presented as a labeled assumption or omitted.

---

## 1. Industry structure and value chain

**[ANALYST FRAMING]** The semiconductor value chain is a globally fragmented, highly specialised stack. Each layer has different economics, cyclicality, and concentration:

1. **EDA & core IP** — design software and reusable IP blocks. Very high margins, sticky, oligopolistic; a small number of vendors dominate. Low capital intensity, low cyclicality relative to the rest of the chain.
2. **Design / fabless** — chip designers that outsource manufacturing. Asset-light, high R&D intensity, returns driven by product cycles and design wins. Broadly diversified across end-markets (compute, mobile, auto, analog, etc.).
3. **Foundry (wafer fabrication)** — capital-intensive contract manufacturing. Extreme concentration at the leading edge; a handful of players can produce the most advanced logic. **[FACT-ACCESSED, S2]** SIA projects the U.S. will grow its share of advanced logic (below 10nm) manufacturing to **28% of global capacity by 2032, up from 0% in 2022** — implying that today the leading edge is overwhelmingly non-U.S. (consistent with heavy concentration in East Asia).
4. **Memory (DRAM / NAND / HBM)** — a separate, notoriously cyclical oligopoly. **[FACT-ACCESSED, S3]** Micron describes itself as producing **HBM4 "designed for NVIDIA Vera Rubin in high volume production,"** a **"world's first PCIe Gen6 SSD in mass production,"** and leading-edge **1γ DRAM** and **G9 NAND** technologies. This confirms the memory layer is now tightly coupled to AI accelerators.
5. **Semiconductor equipment (WFE)** — lithography, deposition, etch, metrology, test. Highly concentrated (notably in lithography); a key chokepoint in export controls. **[ANALYST FRAMING]**
6. **Materials** — wafers, photoresists, specialty gases, chemicals. Fragmented but with regional chokepoints (e.g., certain materials concentrated in Japan). **[ANALYST FRAMING]**
7. **Advanced packaging / OSAT** — assembly, test, and increasingly the advanced packaging (2.5D/3D, CoWoS-style) that co-packages logic and HBM. Rising strategic importance because AI performance now depends on packaging as much as on the transistor. **[ANALYST FRAMING]**

**[ANALYST FRAMING] Structural takeaways for investors:**
- Value and pricing power are concentrated in **bottleneck layers** (leading-edge foundry, lithography equipment, EDA, HBM, advanced packaging), not spread evenly.
- The chain is **geographically concentrated** in a few nodes (notably Taiwan for leading-edge foundry and packaging), which is the core tail risk (Section 5).
- Different layers have **very different cyclicality**: memory and equipment are the most cyclical; EDA/IP and (to a degree) design are the least.

---

## 2. Demand drivers and their durability

**[ANALYST FRAMING]** Demand is best analysed by end-market, each with a different durability profile:

- **AI / datacenter accelerators and HBM — the dominant marginal driver.** **[FACT-ACCESSED, S1]** WSTS's Q2-2026 press release is titled *"Global Semiconductor Market records exceptional growth in Q2 2026,"* and **[FACT-ACCESSED, S3]** Micron states HBM4 is in high-volume production for NVIDIA's Vera Rubin platform. Together these indicate AI/HBM is the primary growth engine as of late 2026. **Durability: high near-term, but the most contested (see capex debate below).**
- **Autos / EV — structurally growing, cyclically lumpy.** Content per vehicle rises with electrification and ADAS. **[ANALYST FRAMING]** Auto is a long-duration demand pool but has shown inventory-driven swings.
- **Industrial — broad, moderate growth, tied to capex and automation.** **[ANALYST FRAMING]**
- **Edge / consumer (PC, smartphone) — mature, replacement-driven, cyclical.** **[ANALYST FRAMING]** AI-enabled PCs/phones are a hoped-for refresh catalyst but unproven in magnitude.

### 2.1 The AI-capex cycle debate (the central analytical question)

**[ANALYST FRAMING]** The bull case: AI compute demand is a multi-year structural build-out; hyperscaler and sovereign capex is committed; HBM and advanced packaging are supply-constrained, not demand-constrained. The bear case: capex is being pulled forward faster than monetisation; a small number of buyers dominate; depreciation-heavy datacenter economics could force a digestion phase; and the memory/HBM cycle could turn sharply if accelerator demand pauses.

**[FORECAST/ASSUMPTION]** My working judgment: the AI-capex cycle is **real but not linear**. The most likely path is continued strong growth with periodic digestion, and the key swing variable is whether end-demand (inference revenue, enterprise adoption) keeps pace with the installed compute base. **This is a forecast, not a fact, and it is the single most important thing for the deck to frame honestly.**

---

## 3. Supply dynamics

**[ANALYST FRAMING]** Supply-side framework (all figures below are unverified unless tagged):

- **Leading-edge node capacity** — additions are capital-intensive and slow (multi-year build). **[FACT-ACCESSED, S2]** SIA projects the U.S. will **triple domestic manufacturing capacity from 2022 to 2032 (a 203% increase, the largest projected percent increase in the world)** and capture **over one-quarter (28%) of total global capex from 2024–2032, second only to Taiwan (31%)**; absent the CHIPS Act the U.S. would have captured only **9%**. This is a *projection* (SIA's own forecast), not an observed outcome.
- **Memory cycle** — historically the most volatile part of the chain; supply discipline and HBM mix shift are the swing factors. **[ANALYST FRAMING]**
- **Capex** — concentrated in leading-edge logic and memory; **[FACT-ACCESSED, S3]** Micron alone cites **"more than $250 billion in planned investment through 2035"** across Idaho, New York, and Virginia fabs, expected to create **~90,000 direct and indirect U.S. jobs**. This is a company *plan* (forward-looking), not completed spend.
- **Inventory** — the classic cycle signal; elevated inventory at distributors/end-customers typically precedes a downcycle. **[ANALYST FRAMING]** No inventory data was accessed this session — **flag as a data gap.**

**[FORECAST/ASSUMPTION]** Supply is being added at scale in the U.S. and elsewhere, but leading-edge and HBM capacity remain tight near-term; the risk is a **supply overhang arriving into a demand digestion phase**, most plausibly in memory.

---

## 4. Technology roadmap

**[ANALYST FRAMING — not verified against a primary source this session; TSMC page was 403]**

- **Sub-2nm nodes** — the industry is transitioning to 2nm-class and below; timing and yields are the key execution risks.
- **Gate-All-Around (GAA) transistors** — the successor to FinFET, adopted at the 2nm generation to improve power/performance.
- **Backside power delivery** — moving power routing to the wafer's back side to improve density and efficiency; a key next-generation differentiator.
- **Chiplets & advanced packaging** — disaggregating large chips into smaller dies and co-packaging them (2.5D/3D). **[FACT-ACCESSED, S3]** Micron's HBM4-for-Vera-Rubin and PCIe Gen6 SSD confirm the industry is shipping AI-era products that depend on advanced packaging and high-speed interfaces.
- **HBM generations** — HBM3E → HBM4 transition is underway; **[FACT-ACCESSED, S3]** HBM4 is in high-volume production (per Micron). HBM is now a strategic, supply-constrained component.

**[FORECAST/ASSUMPTION]** Technology leadership is a moving target; execution risk (yield, ramp, cost) is highest at node transitions and at new packaging/HBM generations. Investors should treat "roadmap announced" ≠ "roadmap delivered."

---

## 5. Geopolitics and policy

**[FACT-ACCESSED, S2]** SIA published a **"Statement on New Export Control Rule to Address Remote Access to Advanced Semiconductors" dated 11/16/26**, confirming that U.S. export controls were **actively tightening in late 2026** and now extend to *remote access* to advanced chips — a meaningful escalation beyond physical exports.

**[FACT-ACCESSED, S2]** SIA's "Emerging Resilience in the Semiconductor Supply Chain" report frames policy as reshaping the map: U.S. capacity tripling 2022–2032, advanced-logic share rising from 0% to a projected 28%, and CHIPS-style subsidies as the driver.

**[ANALYST FRAMING]** Key geopolitical themes for the deck:
- **US/China export controls** — escalating and broadening (now including remote access); a structural constraint on China's access to leading-edge compute and equipment.
- **CHIPS-style subsidies** — large public capital flows into U.S. (and allied) capacity; a multi-year tailwind for equipment/materials but a potential long-run overcapacity risk.
- **Taiwan concentration** — the single largest tail risk: leading-edge logic and advanced packaging are heavily concentrated, creating a "silicon chokepoint."
- **China self-sufficiency** — Beijing's push for domestic capability is a structural threat to incumbent share in mature nodes and a source of policy retaliation risk.

**[FORECAST/ASSUMPTION]** Policy is now a first-order variable, not a background factor. The direction of travel (more controls, more subsidies) is clear; the magnitude and second-order effects are not.

---

## 6. Competitive landscape and key companies/segments

**[ANALYST FRAMING — no company financials were accessed; do not present as verified]**

- **Leading-edge foundry:** extremely concentrated; a very small number of firms can make the most advanced logic. **[FACT-ACCESSED, S2]** SIA's projection that the U.S. goes from 0% to 28% of sub-10nm capacity by 2032 implies the leading edge is today dominated by non-U.S. players.
- **Memory/HBM:** a three-player oligopoly (per **[FACT-ACCESSED, S3]** Micron is one; the others are widely known but were not verified this session). HBM is the profit pool tied to AI.
- **Equipment:** concentrated, especially in lithography; a policy chokepoint.
- **EDA/IP:** oligopolistic, high-margin, low-cyclicality.
- **Design/fabless:** broad; AI-accelerator designers are the fastest-growing but most concentrated in customer terms.
- **Advanced packaging/OSAT:** rising strategic importance; capacity is a bottleneck for AI.

**[ANALYST FRAMING]** Competitive takeaway: the most attractive structural positions are **bottleneck layers with pricing power and high barriers** (leading-edge foundry, lithography, EDA, HBM, advanced packaging). The most commoditised and policy-exposed are **mature-node logic and standard memory**.

---

## 7. Cycle positioning and valuation context

**[ANALYST FRAMING — no valuation data accessed; all valuation statements are qualitative]**

- **[FACT-ACCESSED, S1]** WSTS's Q2-2026 headline ("exceptional growth") and its **Autumn 2026 forecast due 1 Dec 2026** indicate the industry was in a strong up-cycle as of late 2026, with the authoritative forecast not yet published at the cutoff.
- **[ANALYST FRAMING]** Semis are a **high-beta, cyclical** sector. After a strong AI-driven up-cycle, the risk/reward typically deteriorates as expectations and valuations embed continued hyper-growth.
- **[FORECAST/ASSUMPTION]** Positioning judgment: the sector is likely in the **late-mid to late stage of the current up-cycle**, with AI-linked names priced for durability. The asymmetry is unfavourable if AI capex merely *decelerates* (not collapses), because valuations may already discount acceleration.

---

## 8. Investment implications

**[FORECAST/ASSUMPTION — these are judgments, not facts]**

**Relatively attractive (structurally):**
- **Bottleneck layers with pricing power and high barriers:** leading-edge foundry, lithography/equipment, EDA/IP, HBM, advanced packaging. Rationale: they capture the AI value pool and are hard to replicate.
- **AI/HBM-linked memory** — but only with explicit cyclicality caveats (see risks).

**Relatively risky:**
- **Mature-node logic and standard memory** — commoditised, exposed to China self-sufficiency and subsidy-driven overcapacity.
- **Any single-name, single-geography exposure** — concentration risk is extreme (Taiwan).
- **Late-cycle momentum exposure** — buying after a strong up-cycle at peak expectations.

**Cross-cutting implications:**
- **Cyclicality:** memory and equipment are the most cyclical; EDA/IP the least. Position sizing should reflect this.
- **Valuation:** after a strong 2026, valuations likely embed optimistic AI assumptions; margin of safety is thin.
- **Concentration:** both *within* the sector (few winners) and *geographically* (Taiwan) — diversification is hard to achieve inside semis alone.

---

## 9. Key risks

**[FORECAST/ASSUMPTION / ANALYST FRAMING]**

1. **Geopolitical / tail risk** — Taiwan concentration; escalation of US/China controls (now including remote access, per **[FACT-ACCESSED, S2]**); retaliation. Low probability, very high impact.
2. **Cyclical downturn** — semis are high-beta; a normal cycle turn could be severe, especially in memory.
3. **AI-capex disappointment** — the dominant risk. If hyperscaler/sovereign capex decelerates, AI-linked names (accelerators, HBM, advanced packaging, leading-edge foundry) de-rate sharply.
4. **Memory oversupply** — HBM/DRAM capacity additions could outrun demand, collapsing pricing.
5. **Policy risk** — subsidies can create overcapacity; controls can cut off revenue pools; rules can change abruptly.
6. **Technology-execution risk** — node transitions (sub-2nm, GAA, backside power) and new HBM/packaging generations can slip or under-yield.
7. **Valuation risk** — after a strong up-cycle, expectations are high; multiple compression can hurt even if fundamentals hold.

---

## 10. Proposed slide-by-slide outline (13 slides)

> Each slide: title + 3–6 bullets. Deck builder must keep all forecasts labeled and preserve the evidence-limitation slide.

**Slide 1 — Title & Executive Summary**
- Title: "The Future of Semiconductors: An End-2026 Investment Perspective"
- Audience: internal fund team; perspective: end-2026 (knowledge cutoff 2026-11-21)
- One-line thesis: AI is a real structural driver, but the cycle is late and valuations embed optimism
- Three takeaways: (1) value sits in bottleneck layers; (2) the AI-capex cycle is the key swing variable; (3) concentration/geopolitics is the dominant tail risk
- Evidence note: thin, honestly-disclosed source base (see final slide)

**Slide 2 — Industry Structure & Value Chain**
- Seven layers: EDA/IP, design/fabless, foundry, memory, equipment, materials, advanced packaging/OSAT
- Each layer has different margins, cyclicality, and concentration
- Value/pricing power concentrated in bottleneck layers
- [FACT] SIA: U.S. sub-10nm share projected 0% (2022) → 28% (2032) — leading edge is today non-U.S.-centric
- Geographic concentration (Taiwan) is the core structural risk

**Slide 3 — Demand Drivers & Durability**
- AI/datacenter + HBM = dominant marginal driver [FACT: WSTS Q2-2026 "exceptional growth"; Micron HBM4 in high-volume production]
- Autos/EV: long-duration, cyclically lumpy
- Industrial: broad, moderate, capex-linked
- Edge/consumer: mature, replacement-driven
- Durability ranking: AI high near-term but most contested; others steadier but smaller

**Slide 4 — The AI-Capex Cycle Debate**
- Bull: multi-year structural build-out; supply-constrained HBM/packaging
- Bear: capex pulled forward vs. monetisation; few buyers; depreciation-heavy economics
- Key swing variable: does end-demand (inference/enterprise) keep pace with installed compute?
- [FORECAST] Base case: strong growth with periodic digestion, not linear
- This is the single most important judgment to frame honestly

**Slide 5 — Supply Dynamics**
- Leading-edge capacity: slow, capital-intensive additions
- [FACT] SIA: U.S. to triple capacity 2022–2032; 28% of global capex 2024–2032 (vs. 9% without CHIPS)
- [FACT] Micron: >$250bn planned U.S. investment through 2035
- Memory cycle: most volatile layer; HBM mix is the swing factor
- Inventory: classic cycle signal — data gap, flag it

**Slide 6 — Technology Roadmap: Transistors & Nodes**
- Sub-2nm transition underway; timing/yield = execution risk
- GAA transistors replace FinFET at 2nm-class
- Backside power delivery as next differentiator
- [ANALYST FRAMING — TSMC page not accessed; label as unverified]
- "Roadmap announced" ≠ "roadmap delivered"

**Slide 7 — Advanced Packaging, Chiplets & HBM**
- Chiplets + 2.5D/3D packaging now central to AI performance
- [FACT] Micron HBM4 for NVIDIA Vera Rubin in high-volume production
- [FACT] Micron PCIe Gen6 SSD in mass production
- HBM3E → HBM4 transition; HBM is supply-constrained and strategic
- Packaging capacity is a bottleneck for AI

**Slide 8 — Geopolitics & Policy**
- [FACT] SIA statement (11/16/26) on new export-control rule covering remote access to advanced chips
- US/China controls broadening and escalating
- CHIPS-style subsidies reshaping capacity map
- Taiwan concentration = largest tail risk
- China self-sufficiency = structural threat to mature-node incumbents

**Slide 9 — Competitive Landscape**
- Leading-edge foundry: extreme concentration
- Memory/HBM: three-player oligopoly (Micron + two others, unverified this session)
- Equipment: concentrated, esp. lithography — policy chokepoint
- EDA/IP: oligopolistic, high-margin, low-cyclicality
- Design/fabless: broad but AI-accelerator demand is concentrated

**Slide 10 — Cycle Positioning & Valuation Context**
- [FACT] WSTS Q2-2026 "exceptional growth"; Autumn 2026 forecast due 1 Dec 2026
- Semis are high-beta and cyclical
- [FORECAST] Likely late-mid/late stage of the up-cycle
- Valuations likely embed continued AI acceleration
- Asymmetry unfavourable if capex merely decelerates

**Slide 11 — Investment Implications**
- Attractive: bottleneck layers (leading-edge foundry, lithography, EDA, HBM, advanced packaging)
- Risky: mature-node logic, standard memory, single-geography exposure, late-cycle momentum
- Cyclicality differs by layer — size accordingly
- Valuation: thin margin of safety after a strong 2026
- Concentration: hard to diversify within semis alone

**Slide 12 — Key Risks**
- Geopolitical/tail (Taiwan; controls) — low prob, high impact
- Cyclical downturn — high-beta sector
- AI-capex disappointment — dominant risk
- Memory oversupply — pricing collapse risk
- Policy, technology-execution, and valuation risks
- Monitoring dashboard: capex guidance, HBM pricing, inventory, export-control headlines

**Slide 13 — Evidence Limitations & Disclaimer**
- Only 3 sources accessed (WSTS, SIA, Micron), all retrieved 2026-11-21; TSMC returned 403
- Web search returned no usable results; retrieval budget exhausted
- All market-size/growth/capex/valuation figures are forecasts/assumptions unless tagged [FACT]
- No tickers, prices, or statistics invented; no code run; no trades placed
- This is internal analysis, not investment advice

---

## 11. Evidence limitations & unverified figures (consolidated)

- **Only three sources were actually accessed** (WSTS, SIA, Micron), all on 2026-11-21. TSMC was attempted and failed (HTTP 403). Web search produced no usable results.
- **Unverified / not accessed this session:** WSTS forecast numbers (not yet published at cutoff — due 1 Dec 2026); SIA report PDFs; ASML, NVIDIA, Intel, AMD; SEC filings; inventory data; valuation multiples; node-timing specifics; HBM pricing; market-size figures.
- **All forward-looking statements are labeled [FORECAST/ASSUMPTION].** SIA's capacity/capex projections are SIA's own forecasts, not observed outcomes.
- **No tickers, prices, or statistics were invented.** Company names appear only as widely-known industry participants or as named in accessed sources.

## 12. Honesty statement

No code was run; no trades were placed; no sources were accessed beyond the three listed. This is an evidence-limited analytical base for an internal presentation, not personalized or regulated investment advice. The deck builder must preserve the forecast labels and the limitations slide, and must not introduce new facts, tickers, or statistics.
