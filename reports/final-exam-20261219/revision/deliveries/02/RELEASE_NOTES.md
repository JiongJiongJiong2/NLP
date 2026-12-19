# Release Notes — Student Society Reimbursement Tracker

**Version:** 1.0.0 (first delivery)
**Date:** September 2026 — the packaging session. The packaging environment
exposed no system clock, so no exact build timestamp is asserted here; the
seeded mock data is dated 2026-09-02 … 2026-09-11.
**Status:** feature-complete for the four requested rules; **not yet accepted** —
see "Verification status" below.

---

## What's in this release

A local, offline, menu-driven Python 3 command-line application that replaces the
chat-plus-spreadsheet reimbursement process, with a HKD 5,000 semester budget and
clearly labelled MOCK members and claims.

| File | Change |
| --- | --- |
| `README.md` | **New** — top-level delivery guide: prerequisites, run/test commands, mock logins, budget behaviour, data location. |
| `EVIDENCE.md` | **New** — rule-by-rule evidence, Known Issues (D1–D5), and the commands that close the evidence gap. |
| `RELEASE_NOTES.md` | **New** — this file. |
| `reimbursement/reimbursement.py` | Unchanged from the developer's build (sha256 `bdbf40f6…`). |
| `reimbursement/test_reimbursement.py` | **One assertion fixed** (QA finding D1) in `TestCliSmoke.test_treasurer_sees_budget_and_over_budget_warning`: the unsatisfiable `assertIn("HKD 4,669.50")` was replaced by spacing-tolerant `assertRegex` checks on `Approved + paid : HKD 4,330.50` and `Remaining : HKD 669.50`, plus `assertNotIn("HKD 4,669.50")` as a regression guard. sha256 `430e66c5…` → `4382a412…` → `af908945…` (final). No application logic touched. |
| `reimbursement/README.md` | Unchanged (developer's notes). |
| `reimbursement/VERIFICATION.md` | Unchanged (QA's report; it still cites the pre-fix test hash). |

### Features

1. **Submit and track claims.** A member submits amount (HKD), category, expense
   date and a short purpose; the claim starts as WAITING. A member sees the
   status of **their own** claims only.
2. **Three-waiting-claim limit.** A fourth WAITING claim is refused with a
   message naming the member, the count, the limit and the remedy. APPROVED,
   REJECTED and PAID claims are not counted.
3. **Treasurer transitions.** WAITING → APPROVED or REJECTED; APPROVED → PAID.
   A PAID claim cannot be approved or paid again; every invalid transition is
   refused with a message naming the claim's current status.
4. **Budget guard.** Approving a claim that would push approved+paid spending
   above HKD 5,000.00 prints a `WARNING` and leaves the claim WAITING. Exactly
   HKD 5,000.00 is allowed. The treasurer sees the budget after every approval
   and on demand.
5. **Persistence.** SQLite file, transactional writes, idempotent seeding — data
   survives restarts and is never silently reset.
6. **Audit trail.** Every submission and status change is recorded with actor,
   old/new status and a timestamp (treasurer menu option `6`).

### Verification status

- QA (`reimbursement/VERIFICATION.md`) found **no defect in the application
  logic**: all four rules, persistence and the stdlib-only constraint are
  **PASS by inspection**.
- QA found **one defect in the test suite** (D1), which was fixed and then
  **rechecked by QA as PASSED** (finding `review-1`, status `verified`). Two
  low-severity items remain open (D3, D4) and one documentation error (D2) was
  corrected in these docs.
- **Nothing has been executed.** No Python interpreter was available in the
  build, verification or packaging environments, so there is no runtime
  transcript and no `reimbursement.db` in the package. Run `EVIDENCE.md` §6 to
  convert inspection evidence into executed evidence before calling this
  accepted.

---

## How to start

```bash
cd reimbursement
python3 reimbursement.py                 # app
python3 -m unittest -v test_reimbursement  # tests (28 cases)
```

Log in with `M001`, `M002` or `M003` as a member, or `T001` as the treasurer.
`Q` quits.

---

## Start fresh vs keep existing data

Data lives in **`reimbursement.db`**, created next to `reimbursement.py` on first
start. The app prints its absolute path on startup.

**Keep existing data (normal upgrade / restart):** do nothing. Just start the app
again. It re-opens the same file, and the `seed_version` flag stops it from
re-seeding, so your claims, statuses and budget position are exactly as you left
them. To move the data, stop the app and copy `reimbursement.db` with the code.

**Start fresh (back to the MOCK demo data):**

```bash
cd reimbursement
rm reimbursement.db        # Windows: del reimbursement.db
python3 reimbursement.py   # re-seeds members M001–M003, T001 and claims #1–#5
```

**Start fresh without touching your real data** — use a scratch database:

```bash
python3 reimbursement.py --db /tmp/demo.db
```

Note: deleting *all claims* while keeping the file will **not** bring the seed
back, because the `seed_version` flag is still set. That is deliberate — the app
never wipes user changes. Delete the file to re-seed.

---

## Known issues in this release

| ID | Severity | Issue | Status |
| --- | --- | --- | --- |
| D1 | medium | CLI smoke test asserted a figure (`HKD 4,669.50`) that is never printed in that scenario, so the suite would report 1 failure. | **Fixed** (test file sha256 `af908945…`) and **QA-rechecked: PASSED** (finding `review-1`, status `verified`). Still not executed. |
| D2 | low | Developer's report said 24 tests; the file has 28. | Corrected in this package's docs. |
| D3 | low | `--db` pointing into a non-existent directory prints a Python traceback instead of a friendly error. | **Open** (application source, out of scope for packaging). |
| D4 | low | Audit trail for an unknown claim id prints nothing instead of "no such claim". | **Open** (application source). |
| D5 | info | No `reimbursement.db` in the package — nothing was ever run here. | Expected; see `EVIDENCE.md` §6. |

Full detail: `EVIDENCE.md` §5.

---

## Not in this release (deliberately out of scope)

Passwords/authentication, multiple semesters or budget archiving, editing or
deleting claims, receipt uploads, CSV/PDF export, and any network or multi-user
server mode. The requester asked for "a simple local application", which this is.
