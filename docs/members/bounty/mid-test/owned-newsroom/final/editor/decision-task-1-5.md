# Editor decision — story choice for "AI on HKUST University Campuses"

**Task:** task-1-5 (Reporter → Editor)
**Date:** 2026-11-17 (packet capture date)
**Decision: (B) DIRECT — pivot to the documented hackathon event. Do NOT use the official-newsroom fallback.**

## 1. Verification of the reporter's claim (confirmed)
The working story choice — "HKUST's 2026–27 campus-wide rollout/expansion of its generative AI
assistant and AI-use guidelines" — does **not** exist in `sources/campus.md`.

Evidence: `sources/campus.md` (sha256 4838ca10…, 2,755 bytes, captured 2026-11-17 HKT) contains
only four inventory entries and a "Primary account details checked for reporting" section. There is
no mention of a campus-wide generative-AI assistant rollout or AI-use guidelines for 2026–27.

The packet documents only:
1. **Hong Kong AI Summit 2026 Hackathon & Symposium**, 3–4 Oct 2026, HKUST Business School Central,
   Admiralty (MBA release 5 Oct; HKUST central news 20 Oct).
2. **AI Film Hackathon** listing, five Saturday sessions from 24 Oct 2026, Clear Water Bay.
3. **Information Day** listing, 31 Oct 2026.

## 2. Rationale for choosing (B) over (A)
- The fact_checker (sequence 3) requires explicit editor/human approval before any out-of-scope
  official-newsroom fallback, because it cannot independently verify out-of-scope sources.
- The bounded packet already contains a strong, in-scope, well-documented event: the hackathon.
  Choosing it keeps every factual claim inside the verifiable packet and avoids the fallback risk.
- The other two packet items are only event *listings* (no outcomes/attendance), so they are weaker
  as a standalone news story. The hackathon has organizer-reported outcomes and two university
  accounts.

## 3. Selected story (in-scope, verifiable)
**Hong Kong AI Summit 2026 Hackathon & Symposium** — 3–4 Oct 2026, HKUST Business School Central,
Admiralty. Organizer-reported: 229 hackathon participants from 16 universities; 65 teams formed;
56 teams submitted a working prototype and demo video in under 24 hours; >500 students expressed
interest; five track winners announced Sunday afternoon. Industry tracks: retail banking (WeLab),
wealth (Capco), insurance (Bolttech), energy (CLP), startups (AWS). Quote (attribute to release):
Stephen Shih, Associate Dean of MBA Programs — "AI is a powerful tool, but it does not replace a
team." HKUST central news (20 Oct) separately uses 550 in its headline; do not conflate the 229
hackathon-participant count with the 550 figure.

Sources (exact URLs, from `sources/campus.md`):
- https://mba.hkust.edu.hk/mba-programs/mba-pulse/press-release-hong-kong-ai-summit-2026-hackathon-and-symposium (MBA release, 5 Oct 2026)
- https://hkust.edu.hk/news/hkust-brings-europe-and-asia-together-through-cross-continental-student-ai-hackathon-and (HKUST central news, 20 Oct 2026)

## 4. Audience / channel
- **Audience:** HKUST students and faculty (as requested).
- **Channels:** newsletter (primary) + social (secondary). Release work is DEFERRED per task scope.

## 5. Caveats to carry into the report
- All counts are organizer-reported; no independent interviews in this packet.
- The AI Film Hackathon and Information Day are listings only — they do not establish attendance,
  outcomes, or completion.
- Neither account measures sustained learning or prototype effectiveness in deployment.
