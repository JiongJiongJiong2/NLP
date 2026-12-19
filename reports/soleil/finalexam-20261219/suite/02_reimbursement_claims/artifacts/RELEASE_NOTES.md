# Release notes — Student Society Reimbursement App v1.0.0

Packaged by the release step (`request-package-release`) from the build
(`request-build-app`) and independent verification (`request-verify-rules`)
artifacts. **No application file was modified during packaging**; only
documentation was added or corrected.

* **Version:** 1.0.0 (data file schema `version: 1`)
* **Budget:** fixed HKD 5,000.00 per semester
* **Runtime:** Python 3.8+ standard library only; offline; no installs, no
  network calls, no external services
* **Storage:** one local JSON file, reloaded on every start

## What is included

| File | What it is |
| --- | --- |
| `reimbursement.py` | The app: interactive menu (log in as `M1`/`M2`/`M3`/`TREASURER`) plus sub-commands (`submit`, `my-claims`, `approve`, `reject`, `pay`, `queue`, `budget`, `claims`, `members`, `reset`). |
| `README.md` | Quick start, account table, seeded data, rule-to-code map, data-file/reset instructions, assumptions, limitations. |
| `RELEASE_NOTES.md` | This file. |
| `EVIDENCE.md` | Reproduction recipe for the per-rule evidence, with the evidence status. |
| `SELFCHECK_TRANSCRIPT.txt` | Verbatim `selfcheck.py` output, run by the test operator. |
| `selfcheck.py` | 55 in-process checks on a throw-away data file. |
| `qa_verify.py` | Independent CLI-level verifier (one fresh process per step). **Written, not executed.** |
| `QA_REPORT.md` | Independent verification: rule verdicts, 10 findings, evidence provenance. |
| `reimbursement_data.json` | Not shipped; created on first run with the seeded mock data. |

Mock data: three members (`M1` Alice Chan, `M2` Ben Lee, `M3` Chloe Wong) plus
`TREASURER` Dana Ip, and seven claims `C1`–`C7` in waiting/approved/paid/rejected
states. Committed total at start HKD 550.00, remaining HKD 4,450.00. `C4`
(HKD 4,800.00) is a deliberate over-budget demo claim.

## How to run (short)

```bash
cd <folder containing reimbursement.py>
python3 reimbursement.py          # then log in as M1, M2, M3 or TREASURER
python3 selfcheck.py              # optional: 55 checks on a temp data file
```

Data file: `reimbursement_data.json` next to `reimbursement.py`; the path is
printed at startup and can be overridden with `--data PATH` (before the
sub-command). Reset with `python3 reimbursement.py reset --yes` or by deleting
the file. Full details in `README.md`.

## How each of the four rules is covered

| Rule | Enforced in | Automated checks | Evidence status |
| --- | --- | --- | --- |
| 1. Submit a claim (amount, category, expense date, purpose) and see only your own claims with status | `submit_claim()`, `parse_*()` validators, `member_claims()` | `G1.1`–`G1.5` (13 checks) | Operator-run self-check passed; QA static review; CLI check in `qa_verify.py` not yet run |
| 2. At most three waiting claims per member, fourth refused with a clear message | `submit_claim()` + `waiting_claims()` (`MAX_WAITING_CLAIMS = 3`) | `G2.1`–`G2.9` | Same as above |
| 3. Treasurer approves/rejects waiting claims, marks approved claims paid; paid is terminal | `approve_claim()`, `reject_claim()`, `pay_claim()` | `G3.1`–`G3.10` | Same as above |
| 4. Approval that would push approved + paid above HKD 5,000 warns and leaves the claim waiting | `committed_cents()` + guard in `approve_claim()` | `G4.1`–`G4.11` (incl. exact-5,000 boundary and one cent over) | Same as above |
| Persistence and offline constraints | `Store.load()`/`Store.save()` (atomic `os.replace`), stdlib-only imports | `G5.1`–`G5.8` | Same as above |

**Evidence provenance — please read before quoting any result.**

* **Executed, but not by an agent:** `python3 selfcheck.py` → `RESULT: 55 passed,
  0 failed, 55 checks total`, exit 0. Run by the test operator in a clean local
  environment and supplied in reply to the QA agent's question; the verbatim
  transcript is in `SELFCHECK_TRANSCRIPT.txt` and `QA_REPORT.md` §2.1. This is
  second-hand evidence: no agent in this workspace saw the process run.
* **Executed by the QA agent:** file reads only (full static review of all
  sources plus a hand-trace of all 55 expectations). That is code review, not a
  test.
* **Not executed:** `qa_verify.py`, the CLI-level and cross-process verifier.
  It was written after the operator's run and has not been run since. One
  command closes this gap: `python3 qa_verify.py` (exit 0 = all checks passed);
  paste the transcript into `QA_REPORT.md` §2.2.
* No agent in this workspace has a shell, so **no agent claims to have run the
  app**. No transcript was fabricated.

## Provisional assumptions

No requester clarification was received, so these are provisional (full list in
`README.md`):

1. Rejected claims do not count toward the three-waiting limit and do not consume budget.
2. Committed total = approved + paid; waiting claims are not committed.
3. Exactly HKD 5,000.00 is allowed; only strictly above is refused.
4. `paid` is terminal for approve, pay and reject.
5. Amount must be > 0, at most 2 decimals, and not more than the whole budget; money is integer cents.
6. Expense date must be a valid ISO date; future dates are accepted.
7. Category is free text (≤ 40 characters) with a suggested list, not an enumeration.
8. No authentication: logging in is typing a mock id; member isolation is a UI convenience, not a security boundary.
9. The treasurer account cannot submit claims.
10. One semester, one budget; no archiving.
11. Rejection reason is optional and stored in the claim history.
12. Claims cannot be edited or cancelled; the treasurer rejects instead.

## Known limitations

* **No authentication or authorisation** (`QA_REPORT.md` G-1, Medium): the
  interactive menu hides other members' claims, but `my-claims --member M2` and
  the treasurer sub-commands have no role check. Do not describe member
  isolation as a security guarantee.
* **CLI-level evidence not yet captured** (G-2, High for the evidence goal):
  run `python3 qa_verify.py` and record the output.
* No file locking; two concurrent copies are last-write-wins (G-5).
* A hand-edited data file with non-numeric `amount_cents`/`budget_cents` can
  raise a traceback instead of a clean error (G-3).
* On Python 3.11+ the date parser accepts some extra ISO forms (G-4).
* CLI transitions record the actor as `TREASURER` in claim history; only the
  interactive menu records the real account id (G-6).
* Category is truncated to 12 characters in the printed table; stored data is
  intact (G-7). `reset --yes` deletes the data file with no backup (G-8).
* No export, no receipt upload, no notifications; single semester only.

## Packaging changes made in this step

* `README.md`: added a five-step quick start (offline machine, `python3` vs
  `python` on Windows, login ids, where the data file is, how to reset); added
  the missing files to the file table; stated plainly that member isolation is a
  UI convenience, not a security boundary; documented the `2` exit code for an
  unreadable data file; noted that the data file path is printed at startup and
  is resolved from the script location; added the evidence-status summary.
* Added `RELEASE_NOTES.md` (this file) and `SELFCHECK_TRANSCRIPT.txt`.
* `EVIDENCE.md`: added a pointer to the operator transcript; original text kept.
* No change to `reimbursement.py`, `selfcheck.py`, `qa_verify.py` or
  `QA_REPORT.md`, so the verified behaviour and the QA findings are unchanged.
