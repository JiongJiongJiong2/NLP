# Student Society Reimbursement Tracker — delivery package

A small, offline, menu-driven command-line application that replaces the
"chat message + shared spreadsheet" reimbursement process. Members submit
expense claims and can see whether each of **their own** claims is WAITING,
APPROVED, REJECTED or PAID. The treasurer approves, rejects and pays claims and
always sees how much of the **HKD 5,000** semester budget is left.

Everything lives in one folder, `reimbursement/`. Nothing is installed, nothing
is downloaded, and no network connection is used.

---

## 1. What you receive

| Path | What it is |
| --- | --- |
| `README.md` | This file — start here. |
| `EVIDENCE.md` | Rule-by-rule evidence, quoting QA's actual findings, plus Known Issues. |
| `RELEASE_NOTES.md` | Version, date, contents, and how to start fresh vs keep data. |
| `reimbursement/reimbursement.py` | The application: SQLite storage, all four business rules, the menu CLI. |
| `reimbursement/test_reimbursement.py` | 28 `unittest` cases covering the four rules, validation, audit trail, restart persistence and three end-to-end CLI runs. |
| `reimbursement/README.md` | The developer's own notes: design decisions, rule→code map, limitations. |
| `reimbursement/VERIFICATION.md` | QA's independent verification report (read its section 0 first). |

`reimbursement/reimbursement.db` does **not** ship with the package. It is
created automatically the first time you start the app.

---

## 2. Prerequisites

- **Python 3** (3.8 or newer; the code uses `from __future__ import annotations`
  and f-strings). Check with `python3 --version`.
- **Standard library only.** The app imports `argparse`, `datetime`, `os`,
  `sqlite3`, `sys`, `decimal`; the tests add `shutil`, `subprocess`, `tempfile`,
  `unittest`. There is no `requirements.txt`, no `pip install`, no virtualenv.
- **No internet connection needed.** There are no network calls, no URLs, no
  telemetry and no external services. It runs on a laptop in a room with no Wi-Fi.
- Any OS with Python 3 (macOS, Linux, Windows). On Windows use `python` where
  these instructions say `python3`.

---

## 3. Run the application

```bash
cd reimbursement
python3 reimbursement.py
```

You should see:

```
Student Society Reimbursement Tracker
Database: /path/to/reimbursement/reimbursement.db
Semester budget: HKD 5,000.00

Mock logins: M001 / M002 / M003 (members), T001 (treasurer)

=== Log in ===
Member code (or Q to quit):
```

To use a throwaway database instead of the real one (good for a demo):

```bash
python3 reimbursement.py --db /tmp/demo.db
```

Type `Q` at the login prompt to quit.

## 4. Run the tests

```bash
cd reimbursement
python3 -m unittest -v test_reimbursement
```

The suite creates its own temporary databases and deletes them afterwards, so it
never touches `reimbursement.db`. A single test can be run by name, e.g.:

```bash
python3 -m unittest -v test_reimbursement.TestRule4Budget
```

> **Status of the test suite:** it has **not been executed** in the environment
> where this package was assembled (no Python interpreter was available there).
> One assertion that could not pass (QA finding D1) was fixed and then
> **rechecked by QA as PASSED** by static trace (finding `review-1`, status
> `verified`) — but a trace is not a run. See `EVIDENCE.md` §5 and
> `RELEASE_NOTES.md` for exactly what that means and what to run to close the gap.

---

## 5. Seeded mock members and claims

The database seeds itself on first start. Seeding is guarded by a flag stored in
the database, so restarting never duplicates rows and never resets your changes.

**Mock members — this is how you "log in":** there are no passwords. At the
`Member code (or Q to quit):` prompt, type a code.

| Code | Name | Role | What you get |
| --- | --- | --- | --- |
| `M001` | MOCK Alice Chan | member | Member menu: submit a claim, see **only M001's** claims |
| `M002` | MOCK Ben Wong | member | Member menu: submit a claim, see **only M002's** claims |
| `M003` | MOCK Cara Lee | member | Member menu: submit a claim, see **only M003's** claims |
| `T001` | MOCK Treasurer | treasurer | Treasurer menu: all claims, approve, reject, mark paid, budget, audit trail |

So: **log in as a member** by typing `M001`, `M002` or `M003`; **log in as the
treasurer** by typing `T001`. Codes are case-insensitive. An unknown code prints
`No member with code '...'` and returns you to the login prompt.

**Seeded claims** (every purpose starts with `MOCK:` so demo data is obvious):

| # | Member | Amount | Category | Expense date | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | M001 | HKD 120.00 | Stationery | 2026-09-02 | WAITING |
| 2 | M001 | HKD 80.50 | Refreshments | 2026-09-05 | APPROVED |
| 3 | M002 | HKD 250.00 | Equipment | 2026-09-08 | PAID |
| 4 | M002 | HKD 45.00 | Transport | 2026-09-09 | REJECTED |
| 5 | M003 | HKD 300.00 | Venue | 2026-09-11 | WAITING |

Because claims 1–5 are taken, the first claim you submit is **#6**.

### Menus

Member menu: `1` submit a claim · `2` my claims and their status · `3` log out.

Treasurer menu: `1` list all claims (optional status filter) · `2` approve a
waiting claim · `3` reject a waiting claim · `4` mark an approved claim as paid ·
`5` budget summary · `6` audit trail for a claim · `7` log out.

A submission asks for four things in order: **amount (HKD)**, **category**,
**expense date (YYYY-MM-DD)** and a **short purpose**.

---

## 6. The HKD 5,000 semester budget

- The budget is a single constant, `BUDGET_CENTS = 500_000` in
  `reimbursement.py` (HKD 5,000.00). There is one budget, not one per semester.
- **"Committed" spending = the total of APPROVED + PAID claims.** WAITING and
  REJECTED claims do not consume budget.
- On a fresh database, committed = HKD 80.50 (claim 2) + HKD 250.00 (claim 3) =
  **HKD 330.50**, so **remaining = HKD 4,669.50**.
- The treasurer sees the budget after every approval and on demand (menu `5`):

  ```
  Semester budget : HKD 5,000.00
  Approved + paid : HKD 330.50
  Remaining       : HKD 4,669.50
  ```

- **Over-budget approval is refused, not silently allowed.** If approving a
  claim would push approved+paid spending *above* HKD 5,000.00, the treasurer
  gets a `WARNING` naming the claim, the resulting total, the amount over
  budget, and the remaining budget — and the claim **stays WAITING**:

  ```
  WARNING: approving claim #7 (HKD 700.00) would raise approved+paid spending to HKD 5,030.50, which is HKD 30.50 over the HKD 5,000.00 semester budget. Claim #7 was NOT approved and stays WAITING. Remaining budget: HKD 669.50.
  ```

- **Exactly HKD 5,000.00 is allowed.** The comparison is a strict `>`, and money
  is held as integer cents, so there is no rounding wobble at the boundary. A
  claim of HKD 4,669.50 on a fresh database fills the budget exactly; one more
  cent is then refused.
- Marking an APPROVED claim as PAID never changes the committed total, so it can
  never break the budget.

---

## 7. Where the data is stored (and why it survives restarts)

- Storage is a **SQLite database file** — `reimbursement.db`, created next to
  `reimbursement.py` on first start. The app prints the absolute path on startup
  (`Database: ...`), so you always know which file you are using.
- Every write happens inside a transaction (`with self.conn:`), so a claim's new
  status and its audit row are committed together. Closing the app, rebooting, or
  losing power does not lose committed claims.
- Restarting re-opens the same file and re-seeds nothing: a `meta` row
  `seed_version` marks the database as already seeded, so your claims, statuses
  and budget position are exactly as you left them.
- Use `--db PATH` to point at a different file (e.g. a backup copy, or a scratch
  demo database).
- **To back up**, stop the app and copy `reimbursement.db`. **To start over**,
  stop the app and delete `reimbursement.db`; the next start re-seeds the MOCK
  data. See `RELEASE_NOTES.md`.

---

## 8. Known limitations (summary)

Full detail, including QA's open findings, is in `EVIDENCE.md` §5.

- **No authentication.** "Logging in" is just typing a member code. Fine for a
  trusted society laptop; it is not a security boundary.
- **One budget, one semester.** HKD 5,000 is a constant; there is no multi-semester
  or archiving support.
- **No editing or deleting claims.** A wrong claim must be rejected and
  resubmitted. No receipt uploads, no CSV export.
- **Future-dated expenses are accepted** — only the date *format* is validated.
- **`--db` into a directory that does not exist** prints a Python traceback
  instead of a friendly message (QA finding D3).
- **Audit trail for an unknown claim id** prints nothing rather than "no such
  claim" (QA finding D4).
- **The test suite has not been run** in the packaging environment; see
  `EVIDENCE.md` §5.
