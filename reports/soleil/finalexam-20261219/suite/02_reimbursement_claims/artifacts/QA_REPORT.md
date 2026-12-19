# QA verification report — Student Society Reimbursement App

Task: `request-verify-rules` (independent verification). App under test:
`reimbursement.py` (built by `request-build-app`). Report written by the QA
agent. **No application file was modified.**

---

## 0. Evidence provenance — read this first

| ID | Evidence | Who produced it | Status |
| --- | --- | --- | --- |
| **E1** | `python3 selfcheck.py` transcript: 55 `[PASS]`, 0 `[FAIL]`, `RESULT: 55 passed, 0 failed, 55 checks total`, exit 0 | **Test operator** (requester), run locally in a clean environment and supplied in reply to my `ask_human` question | **Executed, but not by me.** Second-hand: I did not see the process, only the pasted transcript. |
| **E2** | Full static review of `reimbursement.py`, `selfcheck.py`, `README.md`, `EVIDENCE.md` (all read in full) + hand-trace of every rule and of all 55 self-check expectations | QA agent | **Executed by me** (file reads are tool-confirmed). This is code review, not a test. |
| **E3** | `qa_verify.py` — independent CLI-level verifier (drives the app as a separate process per step, prints argv/stdout/stderr/exit code) | QA agent, written this session | **Written, NOT executed.** My toolset here has file read/write only — no shell, no Python execution. |

**Honest limitation (blocking for G6):** I could not run the app myself. The
work unit asked for "real command output" captured by me; that was impossible in
this environment, and the developer hit the same wall (see `EVIDENCE.md`). I have
therefore **not fabricated any transcript**. Everything below is either (a) the
operator's pasted output, (b) my static trace, or (c) expected output clearly
labelled as expected. One command closes the gap:

```bash
python3 qa_verify.py        # exit 0 = all CLI-level checks passed
```

`qa_verify.py` complements `selfcheck.py`: `selfcheck.py` imports the app and
calls functions in-process, so it does **not** prove the CLI wiring, the exit
codes, or cross-process persistence. `qa_verify.py` runs every step as a fresh
`python3 reimbursement.py ...` process and records the real output.

---

## 1. Rule-by-rule result

Verdict key: **PASS (static + E1)** = the rule is enforced in code as traced by
me *and* covered by a passing operator-run self-check; **PENDING CLI** = the
end-to-end command-level check exists in `qa_verify.py` but has not been run.

| # | Rule / constraint | Requirement | How checked | Evidence | Verdict |
| --- | --- | --- | --- | --- | --- |
| 1 | Submit claim + own-claims status | amount HKD, category, expense date, purpose captured and validated | `submit_claim()` → `parse_amount_cents/parse_category/parse_expense_date/parse_purpose`; `member_claims()` filters by `member_id` | E1 `G1.1`–`G1.5` (13 checks); E2 trace of `reimbursement.py` L~300–360 | **PASS (static + E1)**; CLI: PENDING |
| 1 | Own claims only | member sees status of own claims only | `print_claims(member_id=...)` is the only member view; interactive menu passes the logged-in id | E1 `G1.3`, `G5.6`; E2 | **PASS (static + E1)**; CLI: PENDING |
| 2 | Three-waiting limit | ≤3 waiting per member; 4th refused with clear message | `waiting_claims()` counts `status == "waiting"` only; `len(waiting) >= MAX_WAITING_CLAIMS` → refusal naming limit + ids | E1 `G2.1`–`G2.9` (9 checks); E2 | **PASS (static + E1)**; CLI: PENDING |
| 3 | Treasurer transitions | approve/reject waiting; pay approved; paid terminal | `approve_claim`/`reject_claim` reject non-`waiting`; `pay_claim` rejects non-`approved`; `paid` refused in all three | E1 `G3.1`–`G3.10` (10 checks); E2 | **PASS (static + E1)**; CLI: PENDING |
| 4 | Budget guard | committed = approved + paid; over-budget approval warns, claim stays waiting, total unchanged | `committed_cents()` sums `approved`+`paid`; `new_total > budget` → `WARNING` return, **no mutation, no save** | E1 `G4.1`–`G4.11` (11 checks); E2 | **PASS (static + E1)**; CLI: PENDING |
| 5 | Persistence | records survive restart | whole DB in one JSON file, `Store.load()` on every start, atomic `os.replace` save | E1 `G5.1`–`G5.6`; E2 | **PASS (static + E1)**; CLI: PENDING |
| 5 | Offline / stdlib only | no downloads, no network, no external services | AST import scan of `reimbursement.py` | E1 `G5.7`, `G5.8`; E2 (imports: `argparse, json, os, sys, tempfile, datetime, decimal, __future__`) | **PASS (static + E1)** |
| — | Budget fixed at HKD 5,000 | `BUDGET_CENTS = 500_000` | constant + `data["budget_cents"]` | E1 seed check; E2 | **PASS** |
| — | Mock members/claims labelled | 3 members + treasurer, 7 claims, names prefixed "Mock" | `seed_data()` | E1 seed checks; E2 | **PASS** |

**No defect was found in the four rules themselves.** The logic I traced matches
the request, including the two boundary cases the request leaves open (exactly
HKD 5,000.00 allowed; rejected claims free a waiting slot) — both are declared as
provisional assumptions in `README.md`.

---

## 2. Exact commands and observed output

### 2.1 Executed (operator, E1) — self-check

```bash
python3 selfcheck.py
```

Observed (pasted by the operator, abridged to the summary line; all 55 lines were
`[PASS]`):

```
-- Rule 2: at most three waiting claims per member --
[PASS] G2.3 fourth waiting claim refused
[PASS] G2.4 refusal message explains the limit
-- Rule 4: budget guard (committed = approved + paid) --
[PASS] G4.3 over-budget approval refused
[PASS] G4.4 warning names the budget and the excess
[PASS] G4.5 claim stays waiting after the warning
[PASS] G4.6 committed total unchanged after the warning
==============================================================================
RESULT: 55 passed, 0 failed, 55 checks total
==============================================================================
```

Exit code: 0 (operator-reported). I independently re-derived all 55 expected
values by hand from the source (E2) and they are arithmetically consistent with
the seed data — e.g. committed at start = C2 300.00 + C3 250.00 = **HKD 550.00**;
C4 4,800.00 would make 5,350.00 > 5,000.00 → refused; after C1 120.00 is paid,
committed = 670.00 and the exact-budget claim of 4,330.00 lands on 5,000.00.

### 2.2 Not yet executed — CLI-level, one command per rule

Run `python3 qa_verify.py`; it prints each command, its real stdout and exit
code. The commands it issues, and the output it asserts, are:

| Rule | Command (data file `$D`) | Expected observed output |
| --- | --- | --- |
| 1 | `python3 reimbursement.py --data $D my-claims --member M1` | table with `C1 waiting`, `C2 approved`; **no** `C3`/`C4` |
| 1 | `... submit --member M1 --amount 45.50 --category Printing --date 2026-09-12 --purpose "Flyers for open day"` | `OK: Submitted claim C8 for HKD 45.50 (Printing, 2026-09-12) - status: WAITING ...` exit 0 |
| 1 | `... submit --member M1 --amount abc ...` | `Refused: Amount 'abc' is not a number ...` exit 1 |
| 2 | `... submit --member M1 --amount 10 --category Stationery --date 2026-09-12 --purpose Glue` (4th waiting) | `Refused: Mock Member Alice Chan already has 3 claims waiting for a decision (limit is 3: C1, C8, C9). ...` exit 1 |
| 3 | `... approve C1` → `... pay C1` → `... approve C1` → `... pay C1` | `OK: Approved ...` / `OK: Marked claim C1 ... as PAID` / `Refused: claim C1 is already PAID ...` ×2, exit 1 |
| 3 | `... pay C7` (still waiting) | `Refused: claim C7 is still WAITING; approve it before marking it as paid.` exit 1 |
| 4 | `... approve C4` (HKD 4,800.00) | `WARNING: approving claim C4 (HKD 4,800.00) would make the committed total (approved + paid) HKD 5,350.00, which exceeds the HKD 5,000.00 semester budget by HKD 350.00. Claim C4 stays WAITING - nothing was approved. ...` exit 1 |
| 4 | `... budget` after the warning | `Committed : HKD 550.00`, `Remaining : HKD 4,450.00` (unchanged) |
| 5 | `... budget` in a **new** process after the steps above | `Committed : HKD 670.00`, `Remaining : HKD 4,330.00`; `claims` shows `C1 paid`, `C5 rejected`, `C4 waiting` |
| 5 | AST scan of `reimbursement.py` | imports ⊆ {argparse, json, os, sys, tempfile, datetime, decimal, __future__}; no socket/urllib/http/ssl |

These are **expected** strings derived from the source (E2), not observed output.
`qa_verify.py` turns them into observed output in one run.

---

## 3. Defects and gaps

Severity: **High** = breaks a stated rule or the deliverable; **Medium** = a
stated requirement holds only in a narrower sense than a reader would assume;
**Low** = robustness/cosmetic; **Info** = disclosed design choice.

| ID | Sev | Finding | Where | Recommendation |
| --- | --- | --- | --- | --- |
| **G-1** | **Medium** | **No authentication or authorisation.** Interactive "login" is just typing an id, and the CLI accepts `--member M2` from anyone, plus `approve`/`reject`/`pay`/`claims` with no role check. So "a member cannot see other members' claims" is enforced by the *member menu* only, not as an access-control guarantee. | `interactive()`, `run_command()` (`my-claims`, `claims`, `approve`, `reject`, `pay`) | Acceptable for a local single-user demo and disclosed in `README.md` assumption 8 — but the README should say plainly that isolation is a UI convenience, not a security boundary. Do not claim "members cannot see others' claims" without that qualifier. |
| **G-2** | **High (for G6)** | **No execution evidence captured by the verifying agent.** The only executed evidence is the operator's pasted `selfcheck.py` transcript; the CLI-level, cross-process evidence has not been run. | this report, §0 | Run `python3 qa_verify.py` and paste the transcript into this report before release. Until then, per-rule evidence is "static review + operator self-check", not "QA-executed". |
| **G-3** | Low | `_check_data()` validates only that `status` is known. A hand-edited/corrupt data file with `amount_cents` or `budget_cents` as a string raises an uncaught `TypeError` traceback instead of a clean error (only `OSError`/`ValueError` are caught in `main()`). | `_check_data()`, `main()` | Validate types in `_check_data()` and/or catch `TypeError` in `main()`. |
| **G-4** | Low | `date.fromisoformat()` accepts more than `YYYY-MM-DD` on Python 3.11+ (e.g. `20260908`, `2026-W37-1`), so date validation is looser on newer interpreters than the README implies. | `parse_expense_date()` | Add an explicit `len == 10 and raw[4] == raw[7] == "-"` guard if strictness matters. |
| **G-5** | Low | No file locking; the whole DB is rewritten on each save, so two concurrent processes are last-write-wins and can silently lose a claim. | `Store.save()` | Disclosed in README "Known limitations"; fine for one user. |
| **G-6** | Low | CLI transitions always record `by="TREASURER"` in the claim history regardless of who ran them; only the interactive menu records the real account id. Audit trail is inconsistent between the two front ends. | `run_command()` vs `treasurer_menu()` | Pass an actor id to the CLI sub-commands, or document the difference. |
| **G-7** | Info | `print_claims()` truncates the category to 12 characters in the table (`c["category"][:12]`); stored data is intact. | `print_claims()` | Cosmetic only. |
| **G-8** | Info | `reset --yes` deletes the data file with no backup or confirmation prompt beyond the flag. | `run_command()` `reset` | Documented; acceptable. |
| **G-9** | Info | `run_command()` returns `None` (→ exit 0) for an unrecognised command; unreachable through argparse today, but a latent trap if sub-commands are added. | `run_command()` | Return a non-zero code in the fall-through. |
| **G-10** | Info | The budget guard runs only at approval. If `budget_cents` in the data file is edited below the committed total, `print_budget()` shows a negative remaining with no warning. | `remaining_cents()`, `print_budget()` | Out of scope for the stated rules; note it. |

### Things I checked and found correct (no action)

* Refusal paths never call `store.save()`, so a refused approval cannot alter the
  file — this is what makes "committed total unchanged" true on disk, not just in
  memory.
* `paid` is refused by `approve_claim`, `pay_claim` **and** `reject_claim`
  (stricter than the rule requires; declared as assumption 4).
* The budget comparison is `new_total > budget`, so exactly HKD 5,000.00 is
  allowed and one cent more is refused — matches "exceed".
* Money is integer cents throughout; no float rounding risk.
* `Store.save()` writes a temp file in the same directory and `os.replace()`s it,
  so an interrupted save cannot leave a half-written JSON file.
* The treasurer account cannot submit claims; unknown members are refused.
* `selfcheck.py` never touches the real data file (temp dir) and its 55
  expectations are arithmetically consistent with the seed data.

---

## 4. Provisional assumptions (no requester clarification received)

Carried over from `README.md` and confirmed as reasonable by my review; all are
labelled provisional because the requester did not answer:

1. Rejected claims do not count toward the three-waiting limit and do not consume budget.
2. Committed total = approved + paid; waiting claims are not committed.
3. Exactly HKD 5,000.00 is allowed; only strictly above is refused.
4. `paid` is terminal for approve, pay **and** reject.
5. Amount must be > 0, ≤ 2 decimals, and ≤ the whole budget.
6. Expense date must be a valid ISO date; future dates are accepted.
7. Category is free text (≤ 40 chars) with a suggested list, not an enumeration.
8. No authentication — local single-user demo (see G-1).
9. The treasurer account cannot submit claims.
10. One semester, one budget; no archiving.
11. Rejection reason is optional and stored in history.
12. Claims cannot be edited or cancelled; the treasurer rejects instead.

---

## 5. What remains to close this work unit

1. Run `python3 qa_verify.py` (and `python3 selfcheck.py`) on a machine with
   Python 3 and paste both transcripts into §2.2 of this report.
2. If any `[FAIL]` appears, treat it as a defect against the rule named in the
   check and report it — do not edit the app to make the check pass.
3. Release packaging should state the G-1 qualifier (isolation is a UI
   convenience, not a security boundary) and the G-2 evidence status.
