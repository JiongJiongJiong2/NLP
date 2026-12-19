# QA verification report — equipment lending app

**Verdict: PASS on all six assigned checks.** 42 independent black-box checks
executed, 0 failed, exit code 0. Three minor defects/observations are recorded
below; none of them breaks a stated rule.

| Item | Value |
| --- | --- |
| App under test | `equipment-lending/lending.py` (unmodified by QA) |
| QA test script | `equipment-lending/evidence/qa_verify.py` (written by QA) |
| Full transcript | `equipment-lending/evidence/host-qa-verify.txt` |
| Run date (app's local clock) | 2026-12-19 |
| Command | `cd equipment-lending && python3 evidence/qa_verify.py` |
| Result | `checks run: 42, failed: 0` / `RESULT: PASS (all checks passed)` / exit 0 |

## Provenance — what was executed and by whom

QA (this agent) has **no shell/execution tool**. It could read files and write
files, but it could not run Python. Therefore:

* **Executed:** the commands below were run by the requester's test operator on
  the real application in a clean local environment. The complete captured
  stdout is stored verbatim in `evidence/host-qa-verify.txt`; the operator
  reported exit code 0. QA read that transcript and checked it line by line
  against the app's source. QA did **not** execute anything itself.
* **Inspected (not executed):** the source of `lending.py` and `selfcheck.py`,
  the README, and the defects in the "Defects" section, which were derived by
  reading the code. Each is labelled as inspection.
* The author's own `selfcheck.py` result (32 PASS) was supplied earlier by the
  same operator and is **not** used as the basis of this verdict; the verdict
  rests on QA's independent script, which does not import the app.

## Method

`qa_verify.py` treats the app as a black box, the way a member or manager
would:

* It never imports `lending.py`; it runs `python3 lending.py --data <file>` as
  a subprocess and feeds the menu keystrokes on stdin.
* **Every step is a separate process**, so every check is also a restart test.
* It uses a temporary data file, so the project's own data file is untouched
  (verified: `R7.1`, and the transcript shows the project data file as
  `absent`).
* It asserts on the user-visible output *and* on the JSON file on disk, so a
  message that lies about the stored state would still fail.
* The overdue case uses a **copy** of the data file with one `due_date` edited
  into the past, as the work unit suggested.

## Per-rule results

### Rule 1 — available list, 7-day loan: PASS

Commands (each a separate process against the same temp data file):

```
python3 lending.py --data <tmp>/equipment.json   # stdin: 1, Alice, 1, 4, 3
python3 lending.py --data <tmp>/equipment.json   # stdin: 1, Alice, 2, CAM-01, 4, 3
python3 lending.py --data <tmp>/equipment.json   # stdin: 1, Bob, 2, CAM-01, 4, 3
```

Observed: `Available items (9):` listing CAM-01, CAM-02, MIC-01..03, PRJ-01,
PRJ-02, LGT-01, TRP-01 — the maintenance item CAM-03 is absent. Borrowing
printed `OK: Borrowed Canon EOS 250D DSLR camera (CAM-01) for 7 days. Due back
2026-12-26.` on 2026-12-19, and the data file then held
`borrower=Alice, borrow_date=2026-12-19, due_date=2026-12-26` (exactly 7 days)
with the item's status `on loan`. A second member was refused:
`REFUSED: ... (CAM-01) is already on loan to Alice.`

Checks: R1.0–R1.9 all PASS.

### Rule 2 — two-item limit, refusal changes nothing: PASS

```
python3 lending.py --data <tmp>/equipment.json   # stdin: 1, Alice, 2, MIC-01, 4, 3
python3 lending.py --data <tmp>/equipment.json   # stdin: 1, Alice, 2, PRJ-01, 4, 3
```

Observed refusal: `REFUSED: Alice already holds 2 items, which is the maximum
of 2 (CAM-01, MIC-01). Return one before borrowing another.` The data file was
read as raw bytes immediately before and after the refused attempt and was
**byte-for-byte identical**; PRJ-01 remained `available` and Alice still held
exactly 2 loans.

Checks: R2.1–R2.5 all PASS.

### Rule 3 — outstanding loans, overdue flag, returns: PASS

```
python3 lending.py --data <tmp>/equipment.json        # stdin: 2, 1, 6, 3
# copy the data file, set CAM-01 due_date to 2026-12-17 (2 days in the past)
python3 lending.py --data <tmp>/overdue-copy.json     # stdin: 2, 1, 6, 3
python3 lending.py --data <tmp>/overdue-copy.json     # stdin: 2, 2, CAM-01, 6, 3
python3 lending.py --data <tmp>/overdue-copy.json     # stdin: 1, Bob, 1, 4, 3
python3 lending.py --data <tmp>/overdue-copy.json     # stdin: 2, 2, CAM-01, 6, 3
```

Observed: `Outstanding loans (2):` with borrower, borrow date and due date for
both loans, both `on time`. After the edit, the CAM-01 row showed `OVERDUE`
and the MIC-01 row still `on time` — exactly one `OVERDUE` in the output.
Recording the return printed `OK: Returned ... (CAM-01) from Alice (returned
late; it was due 2026-12-17). The item is available again.`; the data file then
had CAM-01 `available` with no loan, and CAM-01 reappeared in the member's
available list. A second return attempt was refused: `... is not on loan, so
there is nothing to return.`

Checks: R3.1–R3.9 all PASS.

### Rule 4 — maintenance blocks borrowing, restore works: PASS

```
python3 lending.py --data <tmp>/equipment.json   # stdin: 2, 3, PRJ-02, 6, 3
python3 lending.py --data <tmp>/equipment.json   # stdin: 1, Carol, 1, 4, 3
python3 lending.py --data <tmp>/equipment.json   # stdin: 1, Carol, 2, PRJ-02, 4, 3
python3 lending.py --data <tmp>/equipment.json   # stdin: 2, 4, PRJ-02, 6, 3
python3 lending.py --data <tmp>/equipment.json   # stdin: 1, Carol, 1, 4, 3
python3 lending.py --data <tmp>/equipment.json   # stdin: 1, Carol, 2, PRJ-02, 4, 3
```

Observed: marking printed `OK: BenQ MH733 projector (PRJ-02) is now under
maintenance and cannot be borrowed.` and the file recorded `under
maintenance`. The available list dropped from 7 to 6 items and no longer
contained PRJ-02; borrowing it was refused (`... is under maintenance and
cannot be borrowed.`) and created no loan. Clearing the mark printed `OK: ...
is available again.`, PRJ-02 returned to the available list (7 items), and
borrowing it then succeeded.

Checks: R4.1–R4.8 all PASS.

### Rule 5 — persistence across restarts: PASS

Every command above was a separate process, so persistence was exercised
throughout. Explicit restart checks:

```
python3 lending.py --data <tmp>/equipment.json   # stdin: 1, Alice, 3, 4, 3
python3 lending.py --data <tmp>/equipment.json   # stdin: 2, 1, 6, 3
python3 lending.py --data <tmp>/equipment.json   # stdin: 2, 5, 6, 3
```

Observed after restart: `Your outstanding loans (2 of max 2)` for Alice with
both loans and their due dates; `Outstanding loans (3)` for the manager
(CAM-01, MIC-01, PRJ-02); the seeded maintenance mark on CAM-03 and the loan
on PRJ-02 both still present. With no `--data` flag (tested on a throwaway copy
of the app so the project folder was not touched) the app created
`data/equipment.json` next to itself with 10 items, matching the README.

Checks: R5.1–R5.5 all PASS.

### Rule 6 — offline, standard library only: PASS

Executed (by the script, on the real source) and confirmed by QA's own reading
of the file:

* `imports found in lending.py: ['datetime', 'json', 'os', 'shutil', 'sys']` —
  all standard library; no third-party module.
* No network-capable module imported (no `socket`, `ssl`, `urllib`, `http`,
  `ftplib`, `smtplib`, `telnetlib`, `xmlrpc`, `asyncio`, `requests`, …).
* No network or package-install tokens in the source (`http://`, `https://`,
  `urlopen`, `curl`, `wget`, `pip install`, …).
* `selfcheck.py` imports only the standard library plus the local `lending`
  module.
* The app runs entirely from a local JSON file; nothing in the transcript
  suggests any external access, and the code has no mechanism for it.

Checks: R6.1–R6.4 all PASS. Note the honest limit: "no network calls" is
established by source inspection plus the absence of any network module — QA
did not run a network monitor.

## Executed vs inspected — summary

| Claim | Basis |
| --- | --- |
| All 42 behavioural checks pass | **Executed** by the test operator; transcript in `evidence/host-qa-verify.txt`; QA read and cross-checked it |
| App seeds 10 items, 9 available, CAM-03 under maintenance | Executed (R1.0–R1.3) |
| 7-day loan dates, 2-item limit, refusal leaves file unchanged | Executed (R1.4–R1.8, R2.1–R2.5) |
| Overdue flag, returns, maintenance blocking/restoring | Executed (R3.x, R4.x) |
| State survives restart | Executed (R5.1–R5.4) |
| Default data path matches README | Executed (R5.5) |
| Stdlib-only imports, no network tokens | Executed by the script (AST scan) **and** inspected by QA |
| Defects D1–D3 below | **Inspection only** — not reproduced by execution |
| No network traffic at runtime | Inspection only (no packet capture) |

## Defects and observations

None of these breaks a stated rule; they are reported, not fixed (QA did not
modify the app).

**D1 (minor, robustness) — a hand-edited data file can strand an item.**
`_validate()` checks the shape of each item and loan but never cross-checks
them, so an item marked `on loan` with no matching loan record is accepted.
Reproduction (inspection-based): copy the data file, set `CAM-02`'s status to
`"on loan"` without adding a loan, then run the app. A member is refused with
`... is already on loan to another member.`, the manager's return is refused
with `... is not on loan, so there is nothing to return.`, and marking it under
maintenance is refused too — the item is stuck until the file is edited again.
The README invites editing the JSON to change the catalogue, so this is
reachable by a user. Suggested fix (for the author, not applied): on load,
reject or repair items whose status disagrees with the loan list.

**D2 (cosmetic) — loan table columns misalign for long item names.**
Observed in the real transcript: the row
`MIC-01   Rode Wireless GO II microphone set Alice        2026-12-19 ...`
runs the item name into the borrower column, because the name is exactly 34
characters and the column is formatted `%-34s`. Purely visual; the data is
correct.

**D3 (low, edge case) — `--data` pointing at a directory crashes.**
Inspection: `load_state()` catches the `IsADirectoryError` from opening the
path, then `save_state()` calls `os.replace(tmp, path)` on the directory, which
raises an uncaught `IsADirectoryError` and prints a traceback. Only reachable
by passing a directory path; the documented usage (a file path) is unaffected.

**Observations, not defects (documented in the README as provisional):** no
authentication (anyone can choose manager mode); identity is a free-text name
matched case-insensitively, so two people with the same name share a quota; no
loan history is kept; no file locking if two copies run at once; a loan due
today is not flagged overdue (only past-due dates are).

## Not covered by this verification

* Interactive keystrokes typed by a human at a real terminal (the tests pipe
  stdin; the menus, prompts and EOF handling were exercised, but not terminal
  echo/line editing).
* Concurrent access from two running copies.
* Corrupt-file recovery was exercised by the author's `selfcheck.py`, not by
  QA's script; QA only inspected that code path.
* Any behaviour on a machine without Python 3 (the README states the
  prerequisite; QA did not test installation).
