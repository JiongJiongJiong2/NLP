# EVIDENCE — does each rule work?

This file maps the four requested rules to the evidence that actually exists in
this workspace. **Read §0 first: there is no runtime transcript anywhere in this
package, and this document does not pretend otherwise.**

---

## 0. What evidence exists — and what does not

| Kind of evidence | Exists? | Where |
| --- | --- | --- |
| QA's independent verification report | **Yes** | `reimbursement/VERIFICATION.md` (sha256 `f9bcd0e9…`) |
| QA's independent arithmetic recomputation | **Yes** | `VERIFICATION.md` §5, tool evidence `chatcmpl-tool-9394fe7990821632` |
| Release's independent arithmetic recheck | **Yes** | §1–§4 below, tool evidence `chatcmpl-tool-953a2de9a6de3f64` |
| Source code and a 28-case test suite | **Yes** | `reimbursement/reimbursement.py`, `reimbursement/test_reimbursement.py` |
| **A recorded run of the app or of the test suite** | **No** | — |
| **A `reimbursement.db` produced by a real run** | **No** | — |

QA states this plainly in `VERIFICATION.md` §0:

> **I could not execute the application or the test suite.** My toolset in this
> run has no shell, no Python interpreter and no code-execution tool. […] I am
> therefore **not** reporting any runtime transcript, and nothing below is a
> claim that I observed the program run.

and:

> Consequently the verdicts below are **"PASS by inspection"** or **"FAIL by
> inspection"**, not "PASS by execution". […] Treat the app as *not yet accepted*
> until that is done.

The developer's handoff says the same about the build step. The release step
(this document) also had no Python interpreter, so it could not close the gap
either.

**Therefore:** every verdict below is *PASS by inspection* — a statement-by-
statement trace of the code path plus independent arithmetic. The output blocks
quoted are the **exact strings the code will print** (taken from the f-strings in
`reimbursement.py`), not captured terminal output. They are labelled
`[expected output — traced from source, not observed]` wherever they appear.
Section 6 lists the commands that turn this into executed evidence.

---

## 1. Rule 1 — submit a claim; member sees only their own claims

**QA verdict:** `PASS (by inspection)` — `VERIFICATION.md` §1 and §2.

QA's evidence, quoted:

> `submit_claim()` […] does, in order: `get_member(code)` → role must be
> `member` → `parse_amount` → `_require_text` category (≤40) → `_require_text`
> purpose (≤120) → `parse_date` → waiting-limit check → `INSERT` with
> `status = WAITING` → audit row. All four required fields are captured, and the
> insert and its audit row share one `with self.conn:` transaction.

> Visibility: `_member_menu` calls `svc.list_claims(member_id=member["id"])` and
> nothing else. `list_claims` adds `WHERE c.member_id = ?` when `member_id` is
> given. The member menu has no code path that can pass another member's id, and
> no "list all claims" option exists on the member menu (that option is only on
> the treasurer menu). The heading printed is `Claims for M001 only:`, so the
> isolation is also visible to the user.

Release's own re-read of the source confirms both points: `submit_claim` takes
`member_code`, resolves it, rejects `role != "member"`, and inserts all four
fields; `_member_menu` has exactly three branches (`1` submit, `2` list own,
`3` log out) and the only `list_claims` call in it passes `member_id=member["id"]`.

Expected output for a successful submission
`[expected output — traced from source, not observed]`:

```
  OK: claim #6 submitted and is now WAITING.
  Waiting claims: 2/3
```

Covering tests (not yet executed): `TestRule1SubmissionAndVisibility` — 5 cases,
including `test_member_sees_only_own_claims` and
`test_submit_creates_waiting_claim_with_all_fields`.

---

## 2. Rule 2 — at most three WAITING claims per member

**QA verdict:** `PASS (by inspection)` — `VERIFICATION.md` §3.

QA's evidence, quoted:

> `waiting_count()` is `SELECT COUNT(*) ... WHERE member_id = ? AND status =
> 'WAITING'`, and `submit_claim` refuses when `waiting >= MAX_WAITING_CLAIMS`
> (3). Because the count is filtered on `status = 'WAITING'`, APPROVED, REJECTED
> and PAID claims are structurally excluded — the limit cannot be wrongly applied
> to non-waiting claims. The count is per `member_id`, so one member filling their
> quota does not block another.

Refusal message `[expected output — traced from source, not observed]`:

```
Refused: M003 already has 3 claims waiting for a decision (limit is 3). Wait for the treasurer to approve or reject one before submitting another.
```

QA also noted, and release agrees, that the limit is checked *after* field
validation, so a member at the limit who also types a bad amount sees the amount
error first — a reasonable ordering, not a defect.

Covering tests (not yet executed): `TestRule2WaitingLimit` — 4 cases:
`test_fourth_waiting_claim_is_refused`, `test_limit_frees_up_after_decision`,
`test_non_waiting_claims_do_not_count`, `test_limit_is_per_member`.

---

## 3. Rule 3 — approve / reject / pay, and no double transitions

**QA verdict:** `PASS (by inspection)` — `VERIFICATION.md` §4.

QA's transition table, quoted:

> | Requested | Guard | Result |
> | approve WAITING | `status != WAITING` → `InvalidTransition` | allowed |
> | approve APPROVED / REJECTED / PAID | same guard | refused |
> | reject WAITING | `status != WAITING` → `InvalidTransition` | allowed |
> | reject APPROVED / REJECTED / PAID | same guard | refused |
> | mark_paid APPROVED | `status != APPROVED` → `InvalidTransition` | allowed |
> | mark_paid PAID | explicit `status == PAID` branch first | refused, "already PAID" |
> | mark_paid WAITING / REJECTED | `status != APPROVED` branch | refused |

> Each names the claim, its current status, and the rule. No `UPDATE` runs before
> the guard, so a refused transition leaves the row untouched. The CLI catches
> `ReimbursementError` and prints the message with a two-space indent, so the user
> sees the refusal rather than a traceback.

The four refusal messages `[expected output — traced from source, not observed]`:

```
Refused: claim #7 is PAID, not WAITING; only a WAITING claim can be approved.
Refused: claim #7 is already PAID; it cannot be paid again.
Refused: claim #7 is REJECTED, not WAITING; only a WAITING claim can be approved.
Refused: claim #7 is WAITING; only an APPROVED claim can be marked as paid.
```

Release's own re-read confirms the ordering that makes "already PAID" specific:
`mark_paid()` tests `status == PAID` before the generic `status != APPROVED`
branch, and `approve()`/`reject()` raise before any `UPDATE`.

Covering tests (not yet executed): `TestRule3Transitions` — 6 cases, including
`test_paid_claim_cannot_be_approved_or_paid_again` and
`test_waiting_claim_cannot_be_marked_paid`.

---

## 4. Rule 4 — over-budget approval warns instead of approving

**QA verdict:** `PASS (by inspection)` — `VERIFICATION.md` §5.

QA's evidence, quoted:

> `committed_cents()` = `SUM(amount_cents) WHERE status IN ('APPROVED','PAID')`.
> `approve()` refuses when `committed + claim.amount_cents > BUDGET_CENTS`
> (500,000 cents = HKD 5,000.00). The comparison is strict `>`, so a total of
> exactly 500,000 is allowed — the exact-boundary case is correct. The refusal
> happens before the `UPDATE`, so the claim stays WAITING.

> Money is integer cents throughout […] so there is no float rounding at the
> boundary.

QA's arithmetic table, quoted from `VERIFICATION.md` §5:

> | Quantity | Cents | HKD |
> | Seed committed (8,050 APPROVED + 25,000 PAID) | 33,050 | 330.50 |
> | Seed remaining (500,000 − 33,050) | 466,950 | 4,669.50 |
> | After approving a 400,000 claim | 433,050 | 4,330.50 |
> | Remaining after that approval | 66,950 | 669.50 |
> | Proposed total with a further 70,000 claim | 503,050 | 5,030.50 |
> | Amount over budget | 3,050 | 30.50 |
> | Exact-boundary fill (33,050 + 466,950) | 500,000 | 5,000.00 |

**Release rechecked this arithmetic independently** with `verify_calculation`
(evidence `chatcmpl-tool-953a2de9a6de3f64`), reading the constants and seed rows
from `reimbursement.py` myself: seed committed `33,050`; seed remaining
`466,950`; after a 400,000-cent approval `433,050`; remaining `66,950`; proposed
total with a further 70,000 `503,050`; over by `3,050`. **All six figures match
QA's table and the README's stated baseline of HKD 330.50 committed / HKD 4,669.50
remaining.**

The warning the treasurer sees `[expected output — traced from source, not observed]`:

```
WARNING: approving claim #7 (HKD 700.00) would raise approved+paid spending to HKD 5,030.50, which is HKD 30.50 over the HKD 5,000.00 semester budget. Claim #7 was NOT approved and stays WAITING. Remaining budget: HKD 669.50.
```

This satisfies "warn the treasurer instead of approving it": it names the claim,
the resulting total, the overshoot, the budget, the claim's resulting status and
the remaining budget.

Covering tests (not yet executed): `TestRule4Budget` — 3 cases, including
`test_approval_over_budget_warns_and_keeps_waiting` and
`test_approval_exactly_at_budget_is_allowed`.

---

## 5. Known Issues

Nothing below is hidden or softened. Items D1–D5 are QA's findings from
`VERIFICATION.md` §9; the last item is the evidence gap.

### D1 — Test suite contained an assertion that could not pass — **FIXED and QA-rechecked (review-1: `verified`)**

QA's finding, quoted:

> `test_reimbursement.py`, `TestCliSmoke.test_treasurer_sees_budget_and_over_budget_warning`:
> `self.assertIn("HKD 4,669.50", out)   # remaining after approving 4,000`
> […] Committed becomes HKD 4,330.50 and `_print_budget()` prints
> `Remaining       : HKD 669.50` […] HKD 4,669.50 is the *pre-approval* remaining
> figure and is never printed anywhere in that run, so this assertion should fail
> and `python3 -m unittest` should report 1 failure.

**Release confirmed this independently** (arithmetic above, plus a trace of
`_print_budget` and of the `BudgetExceeded` message: neither prints HKD 4,669.50
in that scenario). The defect was real.

**Action taken:** the release step changed that one assertion to
`self.assertIn("HKD 4,330.50", out)` — the "Approved + paid" line that *is*
printed after approving HKD 4,000.00 — and corrected the trailing comment. The
following assertion on `"HKD 669.50"` is unchanged, so the test still checks the
post-refusal remaining budget. **No application source was modified.**

Consequences you should know:

- `reimbursement/test_reimbursement.py` sha256 changed from `430e66c5…` (the
  version QA first reviewed) to `4382a412…` (release's first edit) and then to
  `af908945…` (the developer's repair, which replaced the single `assertIn` with
  spacing-tolerant `assertRegex` checks on `Approved + paid : HKD 4,330.50` and
  `Remaining : HKD 669.50`, plus `assertNotIn("HKD 4,669.50")` as a regression
  guard). `VERIFICATION.md` still cites the original hash; that is expected.
- **QA rechecked the repaired file and reported PASSED** (finding `review-1`,
  status `verified`): each assertion was re-traced against the app's actual
  output and the stdin/menu sequence was re-walked end to end. That recheck is
  still a static trace, not an executed run.
- The fix is **by inspection and arithmetic only**. Treat "the suite is green" as
  **unproven** until you run §6.1.

### D2 — Test count in the developer's report was wrong (low, documentation)

The developer's handoff said "24 unittest cases"; the file defines **28** test
methods. This package uses 28 throughout. No code impact.

### D3 — `--db` into a missing directory crashes with a traceback (low, open)

`main()` constructs `ReimbursementService(args.db)` outside any `try`, so
`python3 reimbursement.py --db /no/such/dir/x.db` raises an uncaught
`sqlite3.OperationalError: unable to open database file` and prints a traceback
instead of a friendly message. **Not fixed** — it is in the application source,
which this step was told not to rewrite. Workaround: point `--db` at a directory
that exists.

### D4 — Audit trail silently empty for an unknown claim id (low, open)

Treasurer menu option `6` with an id that does not exist prints nothing at all
instead of "no such claim". **Not fixed** (application source). Cosmetic.

### D5 — No `reimbursement.db` in the workspace (informational)

The app creates the database on first start; its absence is consistent with the
fact that nothing was ever executed here. It is not a code defect, but it means
**no runtime evidence exists yet for any rule**.

### Evidence gap — the headline limitation

**No rule in this package has been demonstrated by an actual run.** All four
verdicts are *PASS by inspection*: full source trace plus independent arithmetic.
QA's own bottom line, quoted:

> Because I could not execute anything, this is **not** an acceptance sign-off.
> The release step should run §10 and attach the real output before the app is
> described to the requester as verified.

That step could not be completed here (no Python interpreter in the packaging
environment). Section 6 is the exact, copy-pasteable way to close it.

---

## 6. How to turn this into executed evidence

Run these from the package root. Paste the real output next to each rule above;
that converts *PASS by inspection* into *PASS by execution*.

```bash
cd reimbursement

# 6.1 The suite — expect 28 tests, 0 failures (D1's assertion is now fixed)
python3 -m unittest -v test_reimbursement

# 6.2 Rule 1 + isolation: M001 sees only M001's claims, then submits one
printf 'M001\n2\n1\n55.50\nRefreshments\n2026-09-15\nMOCK: tea\n3\nQ\n' \
  | python3 reimbursement.py --db /tmp/v1.db

# 6.3 Rule 2: fill M003 to 3 waiting, then a 4th is refused
printf 'M003\n1\n10\nStationery\n2026-09-15\na\n1\n10\nStationery\n2026-09-15\nb\n1\n10\nStationery\n2026-09-15\nc\n3\nQ\n' \
  | python3 reimbursement.py --db /tmp/v2.db

# 6.4 Rule 3: approve, pay, then try to pay again and approve again
printf 'T001\n2\n1\n4\n1\n4\n1\n2\n1\n7\nQ\n' \
  | python3 reimbursement.py --db /tmp/v3.db

# 6.5 Rule 4: 4,669.50 fills the budget exactly, then 0.01 is refused
printf 'M001\n1\n4669.50\nEquipment\n2026-09-15\nfill\n3\nM002\n1\n0.01\nEquipment\n2026-09-15\ncent\n3\nT001\n2\n6\n2\n7\n7\nQ\n' \
  | python3 reimbursement.py --db /tmp/v4.db

# 6.6 Persistence: restart twice on the same file, confirm no duplication
printf 'M001\n2\n3\nQ\n' | python3 reimbursement.py --db /tmp/v4.db
printf 'T001\n5\n7\nQ\n' | python3 reimbursement.py --db /tmp/v4.db

# 6.7 Offline / stdlib only: no third-party imports, no network
grep -nE '^(import|from) ' reimbursement.py test_reimbursement.py
grep -nE 'urllib|requests|socket|http|pip' reimbursement.py
```

(These commands are QA's §10 list, reproduced so the package is self-contained.
They have not been run here.)
