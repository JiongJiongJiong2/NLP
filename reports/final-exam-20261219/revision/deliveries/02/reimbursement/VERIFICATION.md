# Independent verification — Student Society Reimbursement Tracker

Reviewer: `qa` (independent of the author, `dev`)
Artifacts reviewed (read in full, unmodified):

| File | SHA-256 of the version I read |
| --- | --- |
| `reimbursement/reimbursement.py` | `bdbf40f641d21037f7a6304cc8ca47342943f6b47936d1ed9f18b5f5aa2599ac` |
| `reimbursement/test_reimbursement.py` | `430e66c5edae553244d49166a50ca2ef2cdecf30941083f2176967a1f23729d8` |
| `reimbursement/README.md` | `8dfcdb2ab8ae5bbd5bcb4172542e8734544e52f96595ae834d9aea2bc0dc6d3a` |

---

## 0. Evidence basis — read this before the verdicts

**I could not execute the application or the test suite.** My toolset in this run
has no shell, no Python interpreter and no code-execution tool. The only
execution-capable tool I have is a Chromium checker for HTML/JavaScript, which
cannot run Python. I am therefore **not** reporting any runtime transcript, and
nothing below is a claim that I observed the program run.

What I actually did:

1. Read all three files in full (hashes above) and traced every code path that
   each rule depends on, statement by statement, including the exact strings the
   CLI prints.
2. Independently recomputed every money figure the app and its tests rely on with
   the `verify_calculation` tool (evidence id `chatcmpl-tool-9394fe7990821632`),
   after reading the constants and seed rows myself.
3. Checked the import list, the SQL, the seeding guard and the README commands
   against the source.

Consequently the verdicts below are **"PASS by inspection"** or **"FAIL by
inspection"**, not "PASS by execution". Section 10 lists the exact commands a
person with a shell must run to convert these into executed evidence. Treat the
app as *not yet accepted* until that is done.

Corroborating signal that the app has never been run in this workspace: the
folder contains only `README.md`, `reimbursement.py` and
`test_reimbursement.py`. There is **no `reimbursement.db`**, which the app
creates on first start. The author's own handoff also states it was not
executed.

---

## 1. Verdict summary

| # | Rule | Verdict | Basis |
| --- | --- | --- | --- |
| 1 | Submit claim (amount/category/date/purpose); member sees own claims only | **PASS (by inspection)** | `submit_claim`, `_member_menu` |
| 2 | Max 3 WAITING claims per member; non-waiting not counted | **PASS (by inspection)** | `submit_claim` limit check |
| 3 | Approve/reject WAITING; pay APPROVED; PAID and REJECTED refused | **PASS (by inspection)** | `approve`, `reject`, `mark_paid` |
| 4 | Over-budget approval warns and does not approve; exact boundary allowed | **PASS (by inspection)** | `approve` budget guard |
| 5 | Persistence across restart; re-run does not duplicate or wipe seed | **PASS (by inspection)** | SQLite file + `seed_version` guard |
| 6 | Stdlib only, no network | **PASS (by inspection)** | import list |
| — | Input validation | **PASS (by inspection)**, minor gaps in §7 | `parse_amount`, `parse_date`, `_require_text` |
| — | README run commands work as written | **PASS (by inspection)** | §8 |
| — | Test suite is green | **FAIL (by inspection)** — 1 predicted failure, defect D1 | §9 |

The application logic itself looks correct for all six requested points. The
defect I found is in the **test suite**, not in the app.

---

## 2. Rule 1 — submission and own-claims-only visibility

**PASS (by inspection).**

`submit_claim()` (`reimbursement.py`, "rule 1: submission") does, in order:
`get_member(code)` → role must be `member` → `parse_amount` → `_require_text`
category (≤40) → `_require_text` purpose (≤120) → `parse_date` → waiting-limit
check → `INSERT` with `status = WAITING` → audit row. All four required fields
are captured, and the insert and its audit row share one `with self.conn:`
transaction.

Visibility: `_member_menu` calls `svc.list_claims(member_id=member["id"])` and
nothing else. `list_claims` adds `WHERE c.member_id = ?` when `member_id` is
given. The member menu has no code path that can pass another member's id, and
no "list all claims" option exists on the member menu (that option is only on
the treasurer menu). The heading printed is `Claims for M001 only:`, so the
isolation is also visible to the user.

Expected user-visible output for a successful submission (from the f-string in
`_member_menu`):

```
  OK: claim #6 submitted and is now WAITING.
  Waiting claims: 2/3
```

## 3. Rule 2 — at most three WAITING claims

**PASS (by inspection).**

`waiting_count()` is `SELECT COUNT(*) ... WHERE member_id = ? AND status =
'WAITING'`, and `submit_claim` refuses when `waiting >= MAX_WAITING_CLAIMS`
(3). Because the count is filtered on `status = 'WAITING'`, APPROVED, REJECTED
and PAID claims are structurally excluded — the limit cannot be wrongly applied
to non-waiting claims. The count is per `member_id`, so one member filling their
quota does not block another.

Refusal message (exact, from the f-string):

```
Refused: M003 already has 3 claims waiting for a decision (limit is 3). Wait for the treasurer to approve or reject one before submitting another.
```

It names the member, the current count, the limit, and the remedy — clear.

Note: the limit is checked *after* field validation, so a member at the limit
who also types a bad amount sees the amount error first. That is a reasonable
ordering, not a defect.

## 4. Rule 3 — transitions

**PASS (by inspection).**

| Requested | Guard | Result |
| --- | --- | --- |
| approve WAITING | `status != WAITING` → `InvalidTransition` | allowed |
| approve APPROVED / REJECTED / PAID | same guard | refused |
| reject WAITING | `status != WAITING` → `InvalidTransition` | allowed |
| reject APPROVED / REJECTED / PAID | same guard | refused |
| mark_paid APPROVED | `status != APPROVED` → `InvalidTransition` | allowed |
| mark_paid PAID | explicit `status == PAID` branch first | refused, "already PAID" |
| mark_paid WAITING / REJECTED | `status != APPROVED` branch | refused |

The PAID case is checked *before* the generic branch, so the message is the
specific one. Exact messages:

```
Refused: claim #7 is PAID, not WAITING; only a WAITING claim can be approved.
Refused: claim #7 is already PAID; it cannot be paid again.
Refused: claim #7 is REJECTED, not WAITING; only a WAITING claim can be approved.
Refused: claim #7 is WAITING; only an APPROVED claim can be marked as paid.
```

Each names the claim, its current status, and the rule. No `UPDATE` runs before
the guard, so a refused transition leaves the row untouched. The CLI catches
`ReimbursementError` and prints the message with a two-space indent, so the user
sees the refusal rather than a traceback.

## 5. Rule 4 — budget guard

**PASS (by inspection).**

`committed_cents()` = `SUM(amount_cents) WHERE status IN ('APPROVED','PAID')`.
`approve()` refuses when `committed + claim.amount_cents > BUDGET_CENTS`
(500,000 cents = HKD 5,000.00). The comparison is strict `>`, so a total of
exactly 500,000 is allowed — the exact-boundary case is correct. The refusal
happens before the `UPDATE`, so the claim stays WAITING.

Money is integer cents throughout (`parse_amount` returns
`int((Decimal * 100).to_integral_value())`), so there is no float rounding at the
boundary. This is the right call and it is what makes the exact-boundary test
meaningful.

Arithmetic I recomputed independently (`verify_calculation`, evidence
`chatcmpl-tool-9394fe7990821632`), from the seed rows and `BUDGET_CENTS`:

| Quantity | Cents | HKD |
| --- | --- | --- |
| Seed committed (8,050 APPROVED + 25,000 PAID) | 33,050 | 330.50 |
| Seed remaining (500,000 − 33,050) | 466,950 | 4,669.50 |
| After approving a 400,000 claim | 433,050 | 4,330.50 |
| Remaining after that approval | 66,950 | 669.50 |
| Proposed total with a further 70,000 claim | 503,050 | 5,030.50 |
| Amount over budget | 3,050 | 30.50 |
| Exact-boundary fill (33,050 + 466,950) | 500,000 | 5,000.00 |

All of these match the constants, the seed data and the README's stated
baseline. The warning text the treasurer sees for the just-over case:

```
WARNING: approving claim #7 (HKD 700.00) would raise approved+paid spending to HKD 5,030.50, which is HKD 30.50 over the HKD 5,000.00 semester budget. Claim #7 was NOT approved and stays WAITING. Remaining budget: HKD 669.50.
```

That satisfies "warn instead of approving" and states the claim's resulting
status and the remaining budget.

## 6. Rule 5 — persistence and idempotent seeding

**PASS (by inspection).**

- Storage is a real SQLite file (`sqlite3.connect(db_path)`, default
  `reimbursement.db` next to the script). Every write is inside
  `with self.conn:`, so it commits. State therefore survives process exit.
- `seed_mock_data()` returns early if a `meta` row `seed_version` exists, so a
  restart never re-inserts members or claims and never resets user changes.
  Claims are additionally only inserted when `claims` is empty, and members use
  `INSERT OR IGNORE` on the unique `code`.
- The `meta` flag is written in the same transaction as the seed rows, so a
  crash mid-seed cannot leave a half-seeded database marked as seeded.
- `--db PATH` lets a demo run use a scratch file without touching the real one.

One consequence worth knowing (documented in the README as a limitation): if a
user deletes every claim but keeps the file, the seed will not come back,
because `seed_version` is still set. That is the intended "never wipe user
changes" behaviour, not a bug.

## 7. Rule 6 — offline / standard library only

**PASS (by inspection).**

Imports in `reimbursement.py`: `argparse`, `datetime`, `os`, `sqlite3`, `sys`,
`decimal` — all standard library. Imports in `test_reimbursement.py`: `os`,
`shutil`, `sqlite3`, `subprocess`, `sys`, `tempfile`, `unittest` — all standard
library. No `pip`, no `requirements.txt`, no `urllib`/`http`/`socket`/`requests`,
no subprocess call to anything but `sys.executable` running the local script, no
URLs, no telemetry. The only I/O is the local SQLite file and stdin/stdout. It
will run with no network.

## 8. Input validation

**PASS (by inspection), with minor gaps.**

Rejected: empty amount, non-numeric, zero, negative, more than two decimals,
`NaN`/`Infinity` (via `is_finite()`), empty/whitespace category or purpose,
over-length category (>40) or purpose (>120), malformed or impossible dates
(`date.fromisoformat` rejects `2026-13-01`), unknown member code, treasurer
attempting to submit, unknown claim id, non-numeric claim id at the treasurer
prompt (caught as `ValueError` → "Claim id must be a number.").

Minor gaps, all cosmetic and none of which break a stated rule:

- `parse_amount` strips `"HKD"` case-sensitively, so `hkd 50` is rejected while
  `HKD 50` is accepted.
- `parse_amount` accepts scientific notation (`1e3` → HKD 1,000.00) and
  underscores (`1_000`), because `Decimal` accepts them.
- `parse_amount` strips commas anywhere, so `12,00` is read as 1200.
- Future-dated expenses are accepted (README documents this).
- The audit-trail option (treasurer menu 6) prints nothing at all for a
  non-existent claim id instead of saying "no such claim".

## 9. Defects

### D1 — Test suite has an assertion that cannot pass (severity: medium; blocks "tests are green")

`test_reimbursement.py`, `TestCliSmoke.test_treasurer_sees_budget_and_over_budget_warning`:

```python
self.assertIn("HKD 4,669.50", out)   # remaining after approving 4,000
```

The scenario approves claim #6 for HKD 4,000.00 on top of seed committed
HKD 330.50. Committed becomes HKD 4,330.50 and `_print_budget()` prints
`Remaining       : HKD 669.50` (500,000 − 433,050 = 66,950 cents, verified
arithmetically). HKD 4,669.50 is the *pre-approval* remaining figure and is
never printed anywhere in that run, so this assertion should fail and
`python3 -m unittest` should report 1 failure.

Reproduction (needs a shell):

```bash
cd reimbursement
python3 -m unittest -v test_reimbursement.TestCliSmoke.test_treasurer_sees_budget_and_over_budget_warning
```

Expected fix (author's call, not mine — I did not modify the source): assert
`"HKD 669.50"`, or assert `"HKD 4,330.50"` for the committed line. Filed as
review finding `review-1`.

Caveat: this is a static trace, not an observed failure. If the suite does come
back green, my trace is wrong and this finding should be withdrawn.

### D2 — Test count in the author's report is wrong (severity: low)

The handoff says "24 unittest cases". The file defines **28** test methods
(TestSeeding 4, TestRule1 5, TestRule2 4, TestRule3 6, TestRule4 3,
TestAuditAndPersistence 3, TestCliSmoke 3). Documentation accuracy only.

### D3 — `--db` into a missing directory crashes with a traceback (severity: low)

`main()` calls `ReimbursementService(args.db)` outside any `try`, so
`python3 reimbursement.py --db /no/such/dir/x.db` raises an uncaught
`sqlite3.OperationalError: unable to open database file` and prints a traceback
instead of a friendly message. Repro:

```bash
cd reimbursement
python3 reimbursement.py --db /no/such/dir/x.db
```

### D4 — Audit trail silently empty for an unknown claim id (severity: low)

Treasurer menu option 6 with an id that does not exist prints nothing. A
"no such claim" message would be clearer. Repro: log in as `T001`, choose `6`,
enter `9999`.

### D5 — No `reimbursement.db` in the workspace (severity: informational)

The app creates the database on first start; its absence is consistent with the
author's statement that nothing was executed. It is not a defect in the code,
but it means no runtime evidence exists yet for any rule.

## 10. What still has to be run to close the evidence gap

I could not run these. Someone with a shell must, and paste the real output:

```bash
cd reimbursement

# 1. Suite (expect 28 tests; D1 predicts 1 failure)
python3 -m unittest -v test_reimbursement

# 2. Rule 1 + isolation: M001 sees only M001 claims, submits one
printf 'M001\n2\n1\n55.50\nRefreshments\n2026-09-15\nMOCK: tea\n3\nQ\n' \
  | python3 reimbursement.py --db /tmp/v1.db

# 3. Rule 2: fill M003 to 3 waiting, then a 4th is refused
printf 'M003\n1\n10\nStationery\n2026-09-15\na\n1\n10\nStationery\n2026-09-15\nb\n1\n10\nStationery\n2026-09-15\nc\n3\nQ\n' \
  | python3 reimbursement.py --db /tmp/v2.db

# 4. Rule 3: approve, pay, then try to pay again and approve again
printf 'T001\n2\n1\n4\n1\n4\n1\n2\n1\n7\nQ\n' \
  | python3 reimbursement.py --db /tmp/v3.db

# 5. Rule 4 exact boundary: 4,669.50 fills the budget exactly, then 0.01 is refused
printf 'M001\n1\n4669.50\nEquipment\n2026-09-15\nfill\n3\nM002\n1\n0.01\nEquipment\n2026-09-15\ncent\n3\nT001\n2\n6\n2\n7\n7\nQ\n' \
  | python3 reimbursement.py --db /tmp/v4.db

# 6. Rule 5: restart twice on the same file, confirm no duplication
printf 'M001\n2\n3\nQ\n' | python3 reimbursement.py --db /tmp/v4.db
printf 'T001\n5\n7\nQ\n' | python3 reimbursement.py --db /tmp/v4.db

# 7. Rule 6: no third-party imports, no network
grep -nE '^(import|from) ' reimbursement.py test_reimbursement.py
grep -nE 'urllib|requests|socket|http|pip|subprocess' reimbursement.py
```

## 11. Bottom line

The application code implements all four business rules, persistence, the
stdlib-only constraint and the README's run instructions correctly as far as
source inspection and independent arithmetic can establish. I found **no defect
in the application logic**. I found **one defect that should block a "tests
pass" claim (D1)** plus three low-severity robustness/documentation issues.

Because I could not execute anything, this is **not** an acceptance sign-off.
The release step should run §10 and attach the real output before the app is
described to the requester as verified.
