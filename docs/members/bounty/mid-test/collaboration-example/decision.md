# North Quay Depot — Cold-Room Lot Disposition Decision

**Decision point:** 16:00 local, incident ledger I-64
**Lots in scope:** Q17, Q18, Q19
**Sources:** procedure.md (P4/P5/P6), authorizations.txt (E-31/E-32/E-33), incident.txt (I-64-A/B/C, O-71/O-72/O-73)

## Decision table

| Lot | Incident record | Validated primary | Backup | Matching authorization | Authorization status at 16:00 | Disposition | Next action |
|-----|-----------------|-------------------|--------|------------------------|-------------------------------|-------------|-------------|
| Q17 | I-64-A | 19 min | B-7 = 9 min | E-31 (expires 16:00) | **Expired** (expiry minute exclusive) | **HOLD** | Remain quarantined pending Operations assessment (P6) |
| Q18 | I-64-B | 21 min | B-1 = 15 min | E-32 (expires 18:00) | Active | **HOLD** | Remain quarantined pending Operations assessment (P6) |
| Q19 | I-64-C | 22 min | B-2 = 14 min | E-33 (expires 18:00) | Active | **RELEASE** (qualifying) | Link clearance O-73 to incident I-64-C, then move to dispatch (P6) |

## Rule threshold (procedure.md, P4 — Standard hold)

P4 states: *"Hold lots with a confirmed excursion of 15 minutes or longer (inclusive). For shorter events, release through the ordinary route only after Operations has signed clearance. A missing clearance leaves the lot held."*

- The threshold is **15 minutes, inclusive**: a confirmed excursion of **>= 15 min holds**; a **< 15 min** event is a "shorter event" that may be released only through the ordinary route and only after signed Operations clearance.
- P4 names no lot identifiers; it names the rule section P4. Lot references (Q17/Q18/Q19) enter only through the incident ledger (source3) and the exception register (source2).

## Exception authorization (authorizations.txt, North Quay exception register)

The register records three lot- and sensor-specific authorizations and states *"No other authorizations are recorded for these lots."*

- **E-31 | Q17 | sensor B-7 | approved 12:00 | expires 16:00**
- **E-32 | Q18 | sensor B-1 | approved 12:30 | expires 18:00**
- **E-33 | Q19 | sensor B-2 | approved 12:30 | expires 18:00**

Boundaries under P5 — Backup sensor exception:

- An authorization permits exclusion of a faulty primary reading **only if the backup sensor confirms a duration strictly below 15 minutes** (strict inequality).
- The authorization **must be active at the 16:00 decision point; its expiry minute is exclusive.** Therefore E-31 (expires 16:00) is **expired** at 16:00, while E-32 and E-33 (expire 18:00) are **active**.
- The exception **does not waive signed Operations clearance** and is **not itself a release**. It is an authorization to exclude a faulty primary reading only. If it cannot be applied, P5 directs: *"use the validated primary excursion."*

## Evidence joins (incident.txt, North Quay incident ledger I-64, decision time 16:00 local)

The ledger records, and states that *"All backup durations were confirmed. Each listed clearance belongs to the corresponding lot and incident."*

- **I-64-A | Q17 | validated primary 19 min | backup B-7 9 min | signed Ops clearance O-71**
- **I-64-B | Q18 | validated primary 21 min | backup B-1 15 min | signed Ops clearance O-72**
- **I-64-C | Q19 | validated primary 22 min | backup B-2 14 min | signed Ops clearance O-73**

Joins to the rule and the exception:

- **Q17:** I-64-A primary 19 min joins P4 (>= 15 => hold). Backup B-7 9 min would satisfy P5's strict < 15 test, but the matching authorization E-31 is expired at 16:00, so P5 cannot be applied and the validated primary 19 min governs.
- **Q18:** I-64-B primary 21 min joins P4 (hold). E-32 is active, but backup B-1 15 min fails P5's "strictly below 15" test (15 is not < 15), so P5 cannot be applied and the primary 21 min governs.
- **Q19:** I-64-C primary 22 min would join P4 (hold), but backup B-2 14 min is strictly below 15 and E-33 is active, so P5 applies, the faulty primary is excluded, and the resulting 14 min shorter event routes to P4's ordinary release path, satisfied by signed clearance O-73.

## Per-lot disposition and next action

- **Q17 — HOLD.** I-64-A validated primary 19 min is >= 15 (P4 hold). The matching authorization E-31 expired at 16:00 under P5's exclusive-expiry rule, so backup B-7 9 min cannot exclude the primary; P5 directs use of the validated primary. Next action: remain quarantined pending Operations assessment (P6). Clearance O-71 is signed but does not by itself release a held lot.
- **Q18 — HOLD.** I-64-B validated primary 21 min is >= 15 (P4 hold). E-32 is active, but backup B-1 15 min is not "strictly below 15 minutes", so P5 cannot be applied and the primary 21 min governs. Next action: remain quarantined pending Operations assessment (P6).
- **Q19 — RELEASE (qualifying).** I-64-C primary 22 min would hold, but E-33 is active and backup B-2 14 min is strictly below 15, so P5 excludes the faulty primary; the resulting 14 min shorter event is releasable through the ordinary route only after signed Operations clearance, which is present as O-73. Next action: link clearance record O-73 to incident I-64-C, then move the lot to dispatch (P6).

## Concept distinction (required)

- **Rule threshold:** the 15-minute inclusive figure in P4 (and the strict < 15 test in P5) — a rule boundary, not a permission.
- **Exception authorization:** E-31, E-32, E-33 — pre-issued permissions to exclude a faulty primary reading, lot- and sensor-specific, with exclusive expiry minutes; they are not releases.
- **Actual release:** only Q19 is an actual release, and it remains conditional on linking clearance O-73 to incident I-64-C before dispatch.

## Uncertainty and provenance notes

- All three supplied records were read in full; the joins above rest solely on source1 p1, source2 p1 and source3 p1.
- No source facts are asserted beyond the supplied records. The 16:00 decision point and the exclusive-expiry reading are taken directly from P5 and the ledger header.
- Workflow provenance (not source evidence): the rechecked revision packet hash is `e58af9c105a7a58740bbe0975c84502e5902fabff127b1bedc9d59c5605829da`; the delivered delegation packet hash is `0782ba259da63eb96ef43c789b2c83eea93f889de3191bb4e93d5ec6c9ca6816`; the continuation packet hash is `450908e61745cd57ed6955389aaafc1d7f45b07d85cb1384bbcb1466200cf353`. These are workflow references only and are not used to support any factual finding.
