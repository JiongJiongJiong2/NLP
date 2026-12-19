# Evidence status and how to reproduce it

> **Update from independent verification (`request-verify-rules`):** see
> `QA_REPORT.md` for the current evidence status, the rule-by-rule verdicts and
> the defect list. A test operator has since run `python3 selfcheck.py` and
> reported `RESULT: 55 passed, 0 failed, 55 checks total` (exit 0); that
> transcript is recorded in `QA_REPORT.md` §2.1. The CLI-level, cross-process
> checks live in `qa_verify.py` and had not been run when this note was added.
> The text below is the original build-time status and is kept unchanged.
>
> **Release packaging note (`request-package-release`):** the operator's full
> 55-check transcript is now stored verbatim in `SELFCHECK_TRANSCRIPT.txt`, and
> `RELEASE_NOTES.md` summarises version, contents, rule coverage and the
> evidence status. The "What still needs doing" list at the bottom is therefore
> partly done: `selfcheck.py` has been run by the operator (not by an agent);
> `qa_verify.py` and the interactive walkthrough on a real terminal are still
> outstanding.

## Status: not yet executed

**No command output is reported here, because none was produced.** The
environment in which this app was written had file read/write tools only — no
shell or Python execution — so the developer could not run `reimbursement.py`
or `selfcheck.py`. Everything below is therefore a *reproduction recipe* with
*expected* results, not observed results. The independent verification step
(`request-verify-rules`) must run the commands and record the real output.

What *was* done in the build step: the source was written and then re-read in
full and traced by hand against each rule (including the numeric expectations in
`selfcheck.py`). That is a code review, not a test.

## Reproduce the evidence

From the folder containing the files:

```bash
python3 --version          # expect Python 3.8+
python3 selfcheck.py       # expect: RESULT: 55 passed, 0 failed, 55 checks total
echo "exit code: $?"       # expect: exit code: 0
```

`selfcheck.py` uses a temporary data file, so it never touches
`reimbursement_data.json`. Each line is `[PASS] <check name>` or
`[FAIL] <check name>  -> <detail>`.

## Which check covers which rule

| Rule | Checks in `selfcheck.py` | What a pass proves |
| --- | --- | --- |
| 1. Submit + own-claims view | `G1.1`–`G1.5` | A claim with amount, category, date and purpose is stored as `waiting`; the member view contains only that member's claims, each with a status; bad amount/date/purpose/category/member are refused. |
| 2. Three waiting claims | `G2.1`–`G2.9` | The third waiting claim is accepted, the fourth is refused with a message naming the limit, the refused claim is not stored, a rejected claim frees a slot, and other members are unaffected. |
| 3. Treasurer transitions | `G3.1`–`G3.10` | Approve and reject work on waiting claims; pay works on approved claims; approving or paying a paid claim is refused; paying a waiting claim and approving a rejected claim are refused. |
| 4. Budget guard | `G4.1`–`G4.11` | Committed = approved + paid; an over-budget approval prints a `WARNING`, leaves the claim `waiting` and leaves the committed total unchanged; exactly HKD 5,000.00 is allowed and one cent more is refused; remaining budget is reported. |
| 5. Persistence / offline | `G5.1`–`G5.8` | Data reloads from disk with the same claims, statuses and committed total; a brand-new process reads the same file; the app imports only standard-library modules and no network modules. |

## Manual walkthrough (interactive)

```bash
python3 reimbursement.py
```

Expected, in order:

1. Log in as `M1`, choose `2` — only C1, C2 and the new claims appear, never C3
   (which belongs to M2).
2. Choose `1` and submit `45.50` / `Printing` / `2026-09-12` / `Flyers` —
   `Submitted claim C8 ... status: WAITING`.
3. Submit two more claims as `M1` (C1 plus these make three waiting), then a
   fourth — `Refused: Mock Member Alice Chan already has 3 claims waiting for a
   decision (limit is 3: ...)`.
4. Log in as `TREASURER`, choose `1` — the waiting queue plus
   `Semester budget : HKD 5,000.00`, `Committed : HKD 550.00`,
   `Remaining : HKD 4,450.00`.
5. Choose `2` and approve `C4` (HKD 4,800.00) — a `WARNING` that the committed
   total would be HKD 5,350.00, exceeding the budget by HKD 350.00, and C4 stays
   `waiting`.
6. Approve `C1`, then choose `4` and pay `C1` — `Marked claim C1 ... as PAID`.
   Approve `C1` again or pay it again — `Refused: claim C1 is already PAID`.
7. Quit and start the app again — every claim and status is still there.

## Command-line equivalent (one line per rule)

```bash
D=/tmp/reimb-evidence.json
python3 reimbursement.py --data $D reset --yes
python3 reimbursement.py --data $D my-claims --member M1
python3 reimbursement.py --data $D submit --member M1 --amount 45.50 --category Printing --date 2026-09-12 --purpose "Flyers"
python3 reimbursement.py --data $D submit --member M1 --amount 10 --category Stationery --date 2026-09-12 --purpose "Pens"
python3 reimbursement.py --data $D submit --member M1 --amount 10 --category Stationery --date 2026-09-12 --purpose "Glue"   # refused: 3 waiting
python3 reimbursement.py --data $D approve C4      # refused: WARNING, over budget
python3 reimbursement.py --data $D approve C1
python3 reimbursement.py --data $D pay C1
python3 reimbursement.py --data $D pay C1          # refused: already PAID
python3 reimbursement.py --data $D budget          # committed/remaining after restart
```

Each refusal exits with status `1` and prints a message starting with
`Refused:` or `WARNING:`.

## What still needs doing

* Run `selfcheck.py` and paste the real output (with the command and exit code)
  into this file or into the QA report.
* Confirm the interactive walkthrough above on a real terminal.
