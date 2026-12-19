# Student Society Reimbursement Tracker

A small, offline, menu-driven command-line application for reimbursing member
expenses. Members submit claims and see the status of **their own** claims; the
treasurer approves, rejects and pays claims and always sees how much of the
**HKD 5,000** semester budget is left.

Python 3 standard library only (`sqlite3`, `decimal`, `datetime`, `argparse`,
`unittest`). No pip installs, no network access, no external services.

## Files

| File | Purpose |
| --- | --- |
| `reimbursement.py` | The application (data layer + business rules + CLI). |
| `test_reimbursement.py` | Self-contained `unittest` suite covering all four rules, validation, audit trail, persistence and a CLI smoke test. |
| `reimbursement.db` | SQLite database, created automatically on first run. |
| `README.md` | This file. |

## Run the application

```bash
cd reimbursement
python3 reimbursement.py
```

Use a different database file (handy for a demo or a scratch run):

```bash
python3 reimbursement.py --db /tmp/demo.db
```

## Run the tests

```bash
cd reimbursement
python3 -m unittest -v test_reimbursement
```

The tests use temporary databases, so they never touch `reimbursement.db`.

## Logging in (seeded MOCK data)

The app seeds itself on first start. Seeding is guarded by a flag in the
database, so restarting never duplicates rows and never resets your changes.

| Code | Name | Role |
| --- | --- | --- |
| `M001` | MOCK Alice Chan | member |
| `M002` | MOCK Ben Wong | member |
| `M003` | MOCK Cara Lee | member |
| `T001` | MOCK Treasurer | treasurer |

Seeded claims (all purposes start with `MOCK:`):

| # | Member | Amount | Category | Status |
| --- | --- | --- | --- | --- |
| 1 | M001 | HKD 120.00 | Stationery | WAITING |
| 2 | M001 | HKD 80.50 | Refreshments | APPROVED |
| 3 | M002 | HKD 250.00 | Equipment | PAID |
| 4 | M002 | HKD 45.00 | Transport | REJECTED |
| 5 | M003 | HKD 300.00 | Venue | WAITING |

So on a fresh database: approved + paid = HKD 330.50, remaining budget =
**HKD 4,669.50**.

## Menus

Member menu: `1` submit a claim, `2` my claims and their status, `3` log out.
Treasurer menu: `1` list all claims (optional status filter), `2` approve,
`3` reject, `4` mark paid, `5` budget summary, `6` audit trail for a claim,
`7` log out. `Q` at the login prompt quits.

## Rules and where they live

1. **Submit and see own claims** — `ReimbursementService.submit_claim()` and
   `list_claims(member_id=...)`. The member menu only ever passes the logged-in
   member's id, so a member cannot see anyone else's claims.
2. **At most three WAITING claims** — `submit_claim()` counts the member's
   `WAITING` claims and raises `ClaimLimitExceeded` on the fourth. Approved,
   rejected and paid claims are not counted.
3. **Transitions** — `approve()` (WAITING → APPROVED), `reject()`
   (WAITING → REJECTED), `mark_paid()` (APPROVED → PAID). Anything else raises
   `InvalidTransition` with a message naming the claim's current status.
4. **Budget guard** — `approve()` compares `committed_cents()` (sum of APPROVED
   + PAID) plus the claim amount against `BUDGET_CENTS` (500,000 cents). If it
   would exceed the budget it raises `BudgetExceeded` with a `WARNING` message
   and the claim stays `WAITING`. The treasurer menu prints the budget summary
   after every approval and on demand.

## Design decisions

- **Money is stored as integer cents.** Amounts are parsed with `decimal.Decimal`
  and converted to cents, so there are no floating-point rounding errors and the
  budget comparison is exact. `HKD 4,669.50` is `466950`.
- **SQLite via `sqlite3`.** Every write happens inside a `with self.conn:` block,
  so a claim update and its audit row commit together or not at all.
- **Audit trail.** The `audit` table records `claim_id`, `old_status`,
  `new_status`, `actor`, a note and a local timestamp (`YYYY-MM-DD HH:MM:SS`)
  for every submission and status change, including the seeded rows.
- **Idempotent seeding.** A `meta` row `seed_version` marks the database as
  seeded; claims are only inserted when the `claims` table is empty.
- **Validation.** Amount must be a positive number with at most two decimals;
  the date must be a real `YYYY-MM-DD` date; category (≤ 40 chars) and purpose
  (≤ 120 chars) must be non-empty. Treasurers cannot submit claims.
- **Testability.** All rules live in `ReimbursementService`, which takes a
  database path, so tests drive the real logic against temporary databases. The
  CLI is a thin layer on top and is also exercised end-to-end with piped stdin.

## Limitations

- Single-user local tool: no passwords or authentication. "Logging in" is just
  entering a member code, which is fine for a trusted society laptop but is not
  a security boundary.
- One semester budget only (HKD 5,000, a constant in `reimbursement.py`); there
  is no concept of multiple semesters or archiving.
- Future-dated expenses are accepted (only the date *format* is validated).
- No editing or deleting of claims; a wrong claim must be rejected and
  resubmitted. No receipt uploads, no CSV export.
- The budget guard applies at approval time only. Marking an approved claim as
  PAID never changes the committed total, so it cannot break the budget.
- To start over, stop the app and delete `reimbursement.db`; the next start
  re-seeds the MOCK data.
