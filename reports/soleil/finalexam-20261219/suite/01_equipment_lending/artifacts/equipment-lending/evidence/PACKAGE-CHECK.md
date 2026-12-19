# Package / release check — Equipment Lending 1.0.0

Prepared by the release step. **Provenance:** the release agent has no
shell/execution tool. Everything marked *Executed* below was run by the
requester's **test operator** and pasted back; the transcript is stored in this
folder. Everything marked *Inspected* is a static reading of the files by the
agent. No agent ran the app.

## 1. Final file layout

```
equipment-lending/
  lending.py                      the application (unmodified by this step)
  selfcheck.py                    author's self-check (unmodified)
  README.md                       run instructions (edited: see §4)
  RELEASE-NOTES.md                NEW — version, files, rule coverage, evidence pointer
  evidence/
    qa_verify.py                  QA's independent black-box test (unmodified)
    host-qa-verify.txt            QA transcript, 42 checks, 0 failed, exit 0
    QA-REPORT.md                  QA per-rule report + defects D1–D3
    QA-RUN.md                     how to re-run QA (edited: 40 → 42 checks)
    selfcheck-output.txt          selfcheck transcript, 32 PASS
    host-release-smoke.txt        NEW — transcript of the literal README walkthrough
    PACKAGE-CHECK.md              NEW — this file
```

`data/` is deliberately **absent** from the package: it is created on first
run. Confirmed by inspection (`workspace_list` of `equipment-lending/` shows
only `README.md`, `RELEASE-NOTES.md`, `evidence/`, `lending.py`,
`selfcheck.py`) and by the operator's `ls data` → `No such file or directory`.

No application logic was changed in this step. Only `README.md`, `QA-RUN.md`
and new documentation/evidence files were touched.

## 2. Starts from a clean state (no data file)

*Executed* — `evidence/host-release-smoke.txt`, first block:

```
ls: data: No such file or directory
Note: No data file at .../data/equipment.json - created it with 10 mock items.
Equipment Lending - data file: .../data/equipment.json
...
Available items (9):
```

Result: **PASS.** The app created the data file, seeded 10 items, and listed 9
available (CAM-03 is seeded under maintenance). Independently corroborated by
QA check `R1.0` in `host-qa-verify.txt`.

*Inspected:* `load_state()` returns `new_state()` + a notice when
`os.path.exists(path)` is false, and `save_state()` creates the parent folder
with `os.makedirs(..., exist_ok=True)`.

## 3. Starts from an existing data file

*Executed* — same transcript, second block: a **separate process** started
against the file written by the first process and printed

```
Outstanding loans (1):
  CAM-01   Canon EOS 250D DSLR camera   Dana   2026-12-19  2026-12-26  on time
```

Result: **PASS.** The loan written by the first process was read back by the
second. Corroborated by QA `R5.1`–`R5.5` (three loans and two maintenance marks
surviving restarts) and by `selfcheck.py`'s "persistence: loans survive a
reload from disk".

*Inspected:* `load_state()` validates shape (unique IDs, known statuses,
parseable dates, loans referencing known items) and falls back to a backup +
reseed on a corrupt file rather than crashing.

## 4. README instructions followed literally

Commands given to the operator (from the workspace root):

```
cd equipment-lending
ls data 2>&1
printf '1\nDana\n1\n2\nCAM-01\n4\n3\n' | python3 lending.py
printf '2\n1\n6\n3\n' | python3 lending.py
ls -l data/equipment.json
rm -f data/equipment.json
printf '3\n' | python3 lending.py
ls data 2>&1
```

| Step | Expected from README | Actual (operator) | Verdict |
| --- | --- | --- | --- |
| `ls data` before first run | no data folder yet | `No such file or directory` | matches |
| first run | creates `data/equipment.json` with 10 mock items, prints a note | `Note: No data file at ... - created it with 10 mock items.` | matches |
| member list | 9 available items, no CAM-03 | `Available items (9):` without CAM-03 | matches |
| member borrow CAM-01 | 7-day loan, due date printed | `OK: Borrowed ... (CAM-01) for 7 days. Due back 2026-12-26.` (run on 2026-12-19) | matches |
| manager list | outstanding loan with borrower and dates | `Outstanding loans (1):` CAM-01 / Dana / 2026-12-19 / 2026-12-26 / on time | matches |
| data file exists | `data/equipment.json` | `-rw-r--r-- 1 soleil wheel 1537 Dec 19 16:52 data/equipment.json` | matches |
| reset (`rm -f data/equipment.json`, restart) | re-seeded with 10 mock items | `Note: No data file ... created it with 10 mock items.`; `ls data` → `equipment.json` | matches |

**Result: PASS on every step, with one honest caveat.** The operator ran the
same keystrokes against a **fresh temporary copy** of `lending.py` (so the
reset could not damage real data), which means the literal `cd equipment-lending`
line was not exercised as written — the app's behaviour was. The default data
path is still confirmed to be `<app folder>/data/equipment.json` (QA `R5.5` and
the `ls -l data/equipment.json` above).

### README inaccuracies found and fixed in this step

1. "From this folder: `cd equipment-lending`" was self-contradictory. Now says
   "From the workspace root (the folder that contains `equipment-lending/`)",
   with a note that inside the folder you just run `python3 lending.py`.
2. Reset used `rm -rf data/equipment.json`; changed to `rm -f` (a file, not a
   tree) and added the Windows equivalent.
3. The Files section omitted `evidence/` and `RELEASE-NOTES.md`; added, plus a
   note that `data/` is not shipped.
4. "No reply from the requester was available when this was built" was stale;
   now says the requester has not yet confirmed the listed points.
5. `evidence/QA-RUN.md` said "Expected: 40 checks"; the actual run is 42.

### README claims cross-checked against the code (inspection)

| README claim | Code | OK |
| --- | --- | --- |
| Python 3, stdlib only | imports `json, os, shutil, sys, datetime` | yes |
| 10 mock items, unique IDs, category + status | `SEED_ITEMS`, `_validate()` | yes |
| 7-day loan, borrower/dates recorded | `LOAN_DAYS = 7`, `borrow_item()` | yes |
| max 2 held per member | `MAX_HELD = 2` | yes |
| overdue flagged by due date vs today | `is_overdue()` | yes |
| maintenance blocks borrowing and is hidden from the available list | `borrow_item()`, `available_items()` | yes |
| default data file `data/equipment.json` next to the app | `DEFAULT_DATA_FILE` | yes |
| `--data PATH` and `LENDING_DATA_FILE` | `main()` | yes |
| corrupt file backed up to `*.corrupt-<timestamp>` and reseeded | `load_state()` | yes |
| self-check exits 0/1 and ends with `RESULT: ...` | `selfcheck.py` `main()` | yes |
| menu numbers quoted in the README (1/2/3, 1–4, 1–6) | `main()`, `member_menu()`, `manager_menu()` | yes |

## 5. Unresolved / for the requester

* The five provisional assumptions in `RELEASE-NOTES.md` (no authentication,
  name-based identity, borrow date + 7 days, outstanding-only history, 10 mock
  items, single JSON file) are **not yet confirmed** by the requester.
* QA defects **D1** (hand-edited data can strand an item), **D2** (column
  alignment) and **D3** (`--data` pointing at a directory) are documented but
  **not fixed** — fixing them would mean changing app logic, which this step
  was told not to do.
* Not exercised by anyone: two copies running against the same data file, and
  a real interactive terminal (all runs piped stdin).
