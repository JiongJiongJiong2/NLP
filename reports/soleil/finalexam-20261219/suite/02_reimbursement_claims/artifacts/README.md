# Student Society Reimbursement App

A small offline reimbursement tracker for a student society with a fixed
**HKD 5,000.00 semester budget**. Members submit claims and see the status of
their own claims; the treasurer approves, rejects and marks claims as paid, and
the app refuses any approval that would push the committed total over budget.

* Python 3 **standard library only** — no installs, no network, no external services.
* All records live in one local JSON file and are reloaded on every start.
* All members and claims shipped with the app are **clearly labelled mock data**.

## Quick start (fresh offline machine)

1. Copy this folder to the machine. Nothing to install: Python 3.8+ and its
   standard library are all that is needed, and the app never uses the network.
2. Open a terminal in the folder and run `python3 reimbursement.py`
   (on Windows use `python reimbursement.py` if `python3` is not on PATH).
3. At `Log in as (M1 / M2 / M3 / TREASURER, q to quit):` type `M1`, `M2`, `M3`
   or `TREASURER` and press Enter. There are no passwords.
4. The first run creates `reimbursement_data.json` in the same folder and prints
   its full path at the top of the screen. That one file holds every record and
   is reloaded on the next start.
5. To start over from the seeded mock data, run
   `python3 reimbursement.py reset --yes` (or just delete
   `reimbursement_data.json`; it is re-created on the next start).

## Files

| File | Purpose |
| --- | --- |
| `reimbursement.py` | The application (interactive menu + command line). |
| `selfcheck.py` | Automated self-check that exercises every rule on a temporary data file. |
| `qa_verify.py` | Independent CLI-level verifier: one fresh process per step, prints real output. **Not yet executed** (see `QA_REPORT.md`). |
| `reimbursement_data.json` | Created automatically on first run; holds all records. |
| `README.md` | This file. |
| `DELIVERY.md` | One-page handoff: goal-by-goal status, evidence provenance, remaining work. |
| `RELEASE_NOTES.md` | Version, contents, rule coverage, assumptions and limitations. |
| `EVIDENCE.md` | How to reproduce the per-rule evidence, and the current evidence status. |
| `SELFCHECK_TRANSCRIPT.txt` | Verbatim `selfcheck.py` transcript, run by the test operator (not by an agent). |
| `QA_REPORT.md` | Independent verification report: rule verdicts, defects, evidence provenance. |

## Requirements

Python 3.8 or newer, nothing else. Check with `python3 --version`.

## Run it

```bash
cd <folder containing reimbursement.py>
python3 reimbursement.py
```

You get a login prompt. Type a mock account id:

| Account | Who | Can do |
| --- | --- | --- |
| `M1` | Mock Member Alice Chan | submit claims, view own claims |
| `M2` | Mock Member Ben Lee | submit claims, view own claims |
| `M3` | Mock Member Chloe Wong | submit claims, view own claims |
| `TREASURER` | Mock Treasurer Dana Ip | approve / reject / mark paid, see budget |

Member menu: `1` submit a claim, `2` my claims and their status, `0` log out.
Treasurer menu: `1` waiting claims + budget, `2` approve, `3` reject,
`4` mark paid, `5` budget summary, `6` all claims, `0` log out.

There are no passwords: this is a local single-user demo. Logging in only picks
which menu you see, so member isolation is a **UI convenience, not a security
boundary** — the command line can read any member's claims with
`my-claims --member M2`, and the treasurer sub-commands have no role check (see
provisional assumption 8 and `QA_REPORT.md` finding G-1).

## Seeded mock data

| Claim | Member | Amount | Category | Date | Status | Purpose |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | M1 | HKD 120.00 | Printing | 2026-09-08 | waiting | Print 60 event posters |
| C2 | M1 | HKD 300.00 | Transport | 2026-09-05 | approved | Van hire for outreach visit |
| C3 | M2 | HKD 250.00 | Refreshments | 2026-09-02 | paid | Drinks for welcome night |
| C4 | M2 | HKD 4,800.00 | Venue | 2026-09-10 | waiting | Venue deposit for semester-end dinner |
| C5 | M3 | HKD 90.00 | Stationery | 2026-09-09 | waiting | Folders and markers |
| C6 | M3 | HKD 200.00 | Transport | 2026-08-30 | rejected | Taxi to supplier |
| C7 | M3 | HKD 60.00 | Printing | 2026-09-11 | waiting | Name badges |

Committed total at start = approved + paid = HKD 300.00 + HKD 250.00 =
**HKD 550.00**, so **HKD 4,450.00 remains**. C4 is deliberately a mock
over-budget claim: approving it would need HKD 5,350.00, so the treasurer gets a
warning and C4 stays waiting.

## Command line (handy for scripts and evidence)

`--data` goes **before** the sub-command.

```bash
python3 reimbursement.py members
python3 reimbursement.py budget
python3 reimbursement.py queue
python3 reimbursement.py claims
python3 reimbursement.py my-claims --member M1
python3 reimbursement.py submit --member M1 --amount 45.50 \
        --category Printing --date 2026-09-12 --purpose "Flyers for open day"
python3 reimbursement.py approve C1
python3 reimbursement.py reject C1 --reason "no receipt"
python3 reimbursement.py pay C1
python3 reimbursement.py --data /tmp/demo.json budget   # use another data file
python3 reimbursement.py reset --yes                    # wipe and re-seed mock data
```

Exit code is `0` when the action succeeded and `1` when it was refused, so a
refusal is visible to scripts as well as in the message. A data file that cannot
be read (bad JSON, missing keys) exits with `2` and an `Error:` line on stderr.

## The four rules and where they are enforced

1. **Submit and see your own claims.** `submit_claim()` validates amount
   (positive, at most 2 decimals, not more than the whole budget), category,
   ISO expense date and a short purpose, then stores the claim as `waiting`.
   `member_claims()` is the only view a member gets, so a member never sees
   another member's claims.
2. **At most three waiting claims per member.** `submit_claim()` counts only
   claims whose status is `waiting`; a fourth submission is refused with a
   message naming the limit and the waiting claim ids.
3. **Treasurer transitions.** `approve_claim()` and `reject_claim()` accept only
   `waiting` claims; `pay_claim()` accepts only `approved` claims. `paid` is
   terminal: approving or paying a paid claim is refused, and so is rejecting it.
4. **Budget guard.** `committed_cents()` = sum of `approved` + `paid`. If
   approving a waiting claim would make that total exceed HKD 5,000.00, the
   treasurer gets a `WARNING` naming the total and the excess, the claim stays
   `waiting`, and nothing is written. `print_budget()` shows budget, committed
   and remaining to the treasurer.

## Data file and reset

* Default location: `reimbursement_data.json` next to `reimbursement.py`
  (resolved from the script's own path, so it does not depend on the directory
  you start the app from). The interactive screen prints the full path on start.
* Override with `--data PATH` (before the sub-command).
* The file is rewritten atomically (temp file + `os.replace`), so an interrupted
  save cannot leave a half-written file.
* Delete the file, or run `python3 reimbursement.py reset --yes`, to return to
  the seeded mock data. Deleting it is safe: it is re-created on next start.

## Self-check and evidence

```bash
python3 selfcheck.py     # in-process checks on a throw-away data file
python3 qa_verify.py     # CLI-level checks, one fresh process per step
```

`selfcheck.py` works on a throw-away file in a temporary directory (your real
data file is never touched), prints one `[PASS]`/`[FAIL]` line per check, and
exits non-zero if anything fails. It covers submission and validation, the
own-claims view, the three-waiting limit and the fourth-claim refusal, rejected
claims not counting toward the limit, approve/reject/pay plus the
paid-is-terminal refusals, the budget guard including the exact-HKD-5,000
boundary, reload from disk, a fresh process reading the same file, and a check
that only standard-library modules are imported.

`qa_verify.py` complements it by driving the app as a separate process per step,
so it also exercises the CLI wiring, the exit codes and cross-process
persistence. It has **not been run yet**; `QA_REPORT.md` §2.2 lists the commands
and expected output.

Evidence status in one line: the 55-check self-check was run by the test
operator (55 passed, 0 failed, exit 0; verbatim transcript in
`SELFCHECK_TRANSCRIPT.txt`), the QA agent performed a static review only, and no
agent in this workspace executed the app. See `QA_REPORT.md` §0 for the full
provenance table.

## Provisional assumptions

No clarification was received from the requester, so these interpretation
choices are **provisional** and easy to change:

1. **Rejected claims do not count** toward the three-waiting limit; only
   `waiting` claims count. (Rejected claims also do not consume budget.)
2. **Committed total = approved + paid**, as stated in the request. Waiting
   claims are not committed, so the budget is checked at the moment of approval.
3. **Exactly HKD 5,000.00 is allowed**; only a total strictly above the budget
   is refused.
4. **Paid is terminal** for every transition: a paid claim cannot be approved,
   paid again, or rejected.
5. **Amount validation**: greater than zero, at most 2 decimal places, and not
   larger than the whole semester budget. Money is stored as integer cents.
6. **Expense date** must be a valid `YYYY-MM-DD` date. Future dates are accepted
   (the request did not ask to block them).
7. **Category** is free text up to 40 characters, with a suggested list shown,
   rather than a fixed enumeration.
8. **No authentication**: logging in is typing a mock account id. Suitable for a
   local single-user demo only.
9. **The treasurer account cannot submit claims.**
10. **One semester, one budget**: no multi-semester history or archiving.
11. **Rejection reason is optional** and is stored in the claim history.
12. **No editing or cancelling** of a submitted claim; the treasurer rejects it
    instead.

## Known limitations

* Single local user; no file locking, so two copies running at once could
  overwrite each other's last save.
* No export (CSV/PDF), no receipts upload, no notifications.
* Claim ids are sequential (`C1`, `C2`, ...) and are never reused.
* A hand-edited data file with a non-numeric `amount_cents`/`budget_cents` can
  raise a traceback instead of a clean error (`QA_REPORT.md` G-3).
* On Python 3.11+ the date parser also accepts some non-`YYYY-MM-DD` ISO forms
  (`QA_REPORT.md` G-4).
