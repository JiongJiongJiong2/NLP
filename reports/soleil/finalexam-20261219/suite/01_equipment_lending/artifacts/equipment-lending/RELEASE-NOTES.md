# Release notes — Equipment Lending 1.0.0

| | |
| --- | --- |
| Version | **1.0.0** (first handover release) |
| Status | Verified — QA verdict PASS, 42/42 independent checks, exit 0 |
| Language / deps | Python 3, standard library only, no network, no installs |
| Package root | `equipment-lending/` |
| Run | `cd equipment-lending && python3 lending.py` (see `README.md`) |

## Delivered files

| File | What it is |
| --- | --- |
| `lending.py` | The application: menu-driven CLI, the four lending rules, JSON persistence. ~430 lines, stdlib only. |
| `selfcheck.py` | Author's self-check: 32 PASS/FAIL checks on a temporary data file; exit 0/1. |
| `README.md` | Prerequisites, start command, member and manager usage, data location, reset, assumptions, limitations. |
| `RELEASE-NOTES.md` | This file. |
| `evidence/qa_verify.py` | QA's independent black-box test (does not import the app; drives the real CLI, one process per step). |
| `evidence/host-qa-verify.txt` | Full captured transcript of the QA run (42 checks, 0 failed, exit 0). |
| `evidence/QA-REPORT.md` | Per-rule PASS/FAIL, executed-vs-inspected table, defects D1–D3. |
| `evidence/QA-RUN.md` | How to re-run the QA test. |
| `evidence/selfcheck-output.txt` | Captured `selfcheck.py` output (32 PASS). |
| `evidence/PACKAGE-CHECK.md` | Release check: file layout, clean-start vs existing-file start, literal README walkthrough result. |

`data/` is **not** shipped; it is created on first run at
`equipment-lending/data/equipment.json`.

## How each of the four rules is covered

| Rule | Implementation | Evidence (all executed by the test operator) |
| --- | --- | --- |
| **1.** Member sees available items and borrows for 7 days | `available_items()` filters `status == "available"`; `borrow_item()` sets `due_date = today + 7 days` and records borrower, borrow date, due date | `R1.0`–`R1.9`: 9 of 10 items listed (CAM-03 excluded), borrow 2026-12-19 → due 2026-12-26, stored fields correct, item leaves the available list, second borrower refused |
| **2.** At most 2 items held per member | `borrow_item()` counts `loans_of(state, member)` against `MAX_HELD = 2` before mutating anything | `R2.1`–`R2.5`: second borrow OK, third refused with a message naming the two held items, data file **byte-for-byte unchanged**, limit is per member not global |
| **3.** Manager lists outstanding/overdue loans and records returns | `format_loans()` + `is_overdue()` (due date < today) for the list; `return_item()` closes the loan and frees the item | `R3.1`–`R3.9`: both loans listed with borrower and dates; with a copy of the data file edited so CAM-01 was due 2026-12-17, exactly one row showed `OVERDUE`; return freed the item and noted it was late; repeat return refused |
| **4.** Manager marks maintenance; maintenance blocks borrowing | `set_maintenance()` sets/clears the status (refused while on loan); `borrow_item()` refuses `under maintenance` items, which are also excluded from the available list | `R4.1`–`R4.8`: mark succeeded and persisted, available list 7→6 without PRJ-02, borrow refused with no loan created, clearing restored it (6→7) and borrowing then succeeded |
| **Persistence** (cross-cutting requirement) | `load_state()` / `save_state()` — one JSON file, atomic write via `os.replace` | `R5.1`–`R5.5`: every QA step was a separate process, so each check is also a restart test; loans and maintenance marks survived; default path `data/equipment.json` confirmed |
| **Offline / stdlib only** | Imports: `json, os, shutil, sys, datetime` | `R6.1`–`R6.4`: AST scan of imports, no network module, no network/install tokens |

## Evidence folder

All evidence is in **`equipment-lending/evidence/`**. Start with
`evidence/QA-REPORT.md` (verdict and per-rule detail) and
`evidence/host-qa-verify.txt` (raw transcript). Re-run with:

```
cd equipment-lending
python3 evidence/qa_verify.py; echo "EXIT=$?"   # expect 42 checks, 0 failed, EXIT=0
python3 selfcheck.py; echo "EXIT=$?"            # expect 32 PASS, EXIT=0
```

## Provenance — what was executed and what was only inspected

The agents in this workspace had **no shell/execution tool**. Every command
result quoted in the evidence folder was run by the **requester's test
operator** on a clean local machine and pasted back; the agents read those
transcripts and cross-checked them against the source. Specifically:

* **Executed (by the test operator):** `python3 selfcheck.py` (32 PASS, exit 0)
  and `python3 evidence/qa_verify.py` (42 checks, 0 failed, exit 0), plus the
  manual walkthrough recorded in `evidence/PACKAGE-CHECK.md`.
* **Inspected only (by the agents):** the source of `lending.py` and
  `selfcheck.py`, the README, the file layout, and defects D1–D3 in
  `QA-REPORT.md`. No agent ran the app itself.

## Known limitations

1. **No authentication.** Anyone at the keyboard can choose Manager mode. It is
   a local, single-user tool for a trusted society.
2. **Identity is a free-text name**, matched case-insensitively with
   surrounding spaces ignored. Two members with the same name share one
   two-item quota; there is no member list or password.
3. **No loan history.** A return deletes the loan record; only outstanding
   loans are kept (as requested).
4. **One loan per item**, and maintenance can only be set on an item that is
   not on loan (record the return first).
5. **No file locking.** Two copies running against the same data file can
   overwrite each other.
6. **Overdue is a flag, not an enforcement.** Overdue items are labelled
   `OVERDUE` in the manager list but are not blocked or fined; a loan due
   *today* is not overdue (only past-due dates are).
7. **Catalogue is fixed in code.** There is no add/edit-item screen; edit
   `SEED_ITEMS` in `lending.py` or the JSON file.
8. **Hand-edited data can strand an item** (QA defect D1): an item set to
   `on loan` with no matching loan record is accepted on load and then cannot
   be borrowed, returned or marked under maintenance until the file is fixed.
9. **Cosmetic:** the loan table columns misalign for item names of 34+
   characters (QA defect D2). `--data` pointing at a *directory* raises an
   uncaught error (QA defect D3); a file path, as documented, is fine.
10. **Dates use the local system clock** (`date.today()`); there is no
    timezone handling.

## Provisional assumptions for the requester to confirm

* No authentication and name-based identity are acceptable (limitations 1–2).
* A 7-day loan means borrow date + 7 days, with no renewals or extensions.
* "Outstanding loans" is enough; no history or audit trail is needed.
* Ten mock items are the intended starting catalogue.
* A single local JSON file is an acceptable store (no database, no sharing
  between machines).

If any of these is wrong, say which and it can be changed without touching the
rule logic.
