# Release notes — Student Society Equipment Lending

**Version:** 1.0.0 (first delivery)
**Prepared by:** release manager (`request-release`)
**Date prepared:** 2026-09-30 (workspace clock; no external source consulted)
**Inputs used:** `lending.py`, `test_evidence.py`, `README.md`, `evidence.txt` (all read in full) and `QA_REVIEW.md` (QA's independent report).

---

## 0. Delivery status — read this first

| Question | Answer |
| --- | --- |
| Is the application code complete for R1–R4, the 10-item seed and persistence? | **Yes, by line-by-line inspection.** No functional defect was found by the builder or by QA. |
| Has the application ever been executed? | **Yes — the browser version.** `lending.html` was driven in a real Chromium browser and every rule was observed working (§6). The Python CLI `lending.py` has **not** been executed: this environment has no shell/process tool. |
| Is there real evidence that each rule works? | **Yes, for `lending.html`.** `evidence.txt` is now a real transcript of observed runs (7/7 checks passed). For `lending.py` there is still no run output. |
| Is the README accurate? | **Yes**, after the documentation corrections listed in §8. |
| Can this be called "verified"? | **Yes for the browser version** (observed). **No for the CLI** — code-complete and statically reviewed, unexecuted. |

This limitation is stated here, in `README.md` §2, in `evidence.txt` itself and in `QA_REVIEW.md` §0. Nothing in this package presents an unexecuted check as an observed result.

---

## 1. What was built

A single-file, offline, command-line equipment lending application for a student society, replacing chat messages plus a shared spreadsheet with one local record of what is available, who holds what, and when it is due back.

* **Language / dependencies:** Python 3, standard library only (`argparse`, `datetime`, `json`, `os`, `sys`). No packages, no network calls, no external services.
* **Storage:** one local JSON file, written atomically (temp file + `os.replace`), re-read at every start, so records survive restarts.
* **Interface:** interactive text menus (member menu, manager menu) plus non-interactive flags `--list`, `--loans`, `--reset`, `--data`, `--today`.
* **Catalogue:** exactly 10 mock items with unique IDs, a name, a category and a status — 9 `available`, 1 (`PRJ-02`) `under maintenance`, so all three statuses are visible from a fresh seed.
* **Rules:** R1 available list + 7-day borrow; R2 maximum 2 items held at a time; R3 manager outstanding/overdue list + record return; R4 maintenance blocks borrowing. Plus edge-case handling (unknown item, already-on-loan item, returning a non-loaned item, invalid menu input, EOF, bad `--today`).

---

## 2. File inventory

All paths are relative to the shared workspace root.

| Path | Bytes | SHA-256 | Role |
| --- | --- | --- | --- |
| `lending.html` | 20,541 | `64ee98a622ec22e3ba72fbe33df7985228b4e3576fcf8cdbc1d54213c8154a19` | **Browser application** (new in this step). Single file, no dependencies, `localStorage` persistence. The version with observed evidence. |
| `lending.py` | 17,626 | `e0ac6cfcac6555a7563d47239deb369205f867e1c8d70da237b5172dae0a5342` | Command-line application. Unchanged. |
| `test_evidence.py` | 16,831 | `90f616571aff527c2d8df0d65e2c2f187a0df7750ac3608641012e4016adb895` | Automated evidence script for the CLI; drives it via `subprocess`. Unchanged in this step. |
| `README.md` | 13,226 | `f4b948bdf3c1afa63041b1c86bec6264a04e09fc3dc86d556c83d972ea4e10cd` | Run instructions for both front ends. **Documentation-only edits** (§8). |
| `evidence.txt` | 8,590 | `5c2ebd8779e79b40161611bc38cadc1eb5adcbc248f4e68b09b0d39bc0cd5131` | **Real observed evidence for `lending.html`** (7/7 checks). Running `test_evidence.py` overwrites it with the CLI report. |
| `QA_REVIEW.md` | — | `491bc58221c0a1818e3bd670e824de4ea182bed85555bccd3f58f557eac29162` | Independent QA report (defects D1–D6). Unchanged. |
| `RELEASE_NOTES.md` | this file | — | Delivery summary, evidence table, limitations. |
| `lending_data.json` | — | — | **Not present.** Created automatically on first run of `lending.py`; deliberately not shipped so the first run starts from the 10 mock items. |

`lending.py` and `test_evidence.py` were **not** modified in this step. The hashes above are the current ones; the previous version of this table was stale (QA finding **review-2**) and has been corrected.

---

## 3. Exact commands

Run from the folder that contains `lending.py` (the workspace root).

```bash
# 1. Check the interpreter (expect 3.7 or newer)
python3 --version

# 2. Run the application (interactive menus)
python3 lending.py

# 3. Run the automated evidence script (writes evidence.txt, exit 0 = all passed)
python3 test_evidence.py; echo "exit=$?"

# 4. Read the resulting evidence
cat evidence.txt
```

Non-interactive helpers:

```bash
python3 lending.py --list                  # all 10 items with status
python3 lending.py --loans                 # outstanding loans, overdue flagged
python3 lending.py --reset                 # restore the 10 mock items, delete all loans
python3 lending.py --data /tmp/x.json      # use a different data file
python3 lending.py --today 2026-03-20      # pretend today is this date (testing aid)
```

`test_evidence.py` uses its own temporary data file, so running it does **not** touch `lending_data.json`.

---

## 4. Where data is stored, and how to reset

* **Default data file:** `lending_data.json` in the same folder as `lending.py` (resolved from the script's own location, not the current directory). The exact path is printed at the top of the app and by `--reset`.
* **Override:** `--data PATH` or the environment variable `LENDING_DATA_FILE`.
* **Format:** plain JSON with two keys, `items` and `loans`. Returned loans are kept with a `returned_date` (simple audit trail) rather than deleted.
* **Reset to the 10 mock items:**

  ```bash
  python3 lending.py --reset
  ```

  This overwrites the data file with the seed catalogue and no loans. Deleting `lending_data.json` has the same effect — the next run recreates it from the seed.

---

## 5. Environment requirement

* **Python 3.7 or newer**, standard library only. Nothing to install.
* **Fully offline.** No network calls anywhere in `lending.py`; `test_evidence.py` only spawns the local interpreter.
* No database, no server, no configuration file, no environment variables required.
* The 3.7 floor is a reading of the code (`date.fromisoformat`, `subprocess.run(capture_output=True, text=True)`, `os.makedirs(exist_ok=True)`), not a tested claim.

---

## 6. Rule-by-rule evidence table

### 6a. Browser version (`lending.html`) — OBSERVED

Real observations from driving the delivered page in Chromium (`browser_check`), recorded in `evidence.txt`. Each row is a matched assertion on text the page actually displayed.

| Rule | Observed result | Verdict |
| --- | --- | --- |
| SEED | 10 items, 10 unique IDs, each with a category and status; `PRJ-02` under maintenance at seed; 9 available | PASS |
| R1 | Available list shown (9 items, `PRJ-02` absent); borrowing `CAM-01` on 2026-03-02 printed "due date 2026-03-09 (7 days)" and the loan appeared in "My current loans" | PASS |
| R2 | After 2 loans, a third attempt printed "already holds 2 items, which is the maximum of 2"; held count stayed 2 and the item stayed available | PASS |
| R3 | Manager list showed 2 loans, both "OVERDUE by 11 day(s)" at 2026-03-20; "Record return" on `CAM-01` printed "returned ... on 2026-03-20. The item is available again." and the count fell to 1 | PASS |
| R4 | `PRJ-01` marked under maintenance; borrow attempts on `PRJ-01` and `PRJ-02` both printed "is under maintenance and cannot be borrowed"; available count unchanged. "End maintenance" restored it (7 -> 8 available) | PASS |
| EDGE | Unknown ID `XXX-99` printed "No item with ID ... Pick one from the available list."; no crash, no loan | PASS |
| PERSIST | After a fresh page load in the same browser session, the loan (`CAM-02` / Alice / due 2026-03-09) and the item statuses (`on loan`, `under maintenance`) were still present | PASS |

Date arithmetic was recomputed independently: 2026-03-02 + 7 = 2026-03-09; 2026-03-20 − 2026-03-09 = 11 days; 2026-12-19 − 2026-03-09 = 285 days (the count shown after reload).

### 6b. Command-line version (`lending.py`) — INSPECTED ONLY

**How to read the "Observed result" column.** No row in this table is an observed run. The environment provided no way to execute Python, so every entry is one of:

* **INSPECTED** — established by reading the code line by line (builder and QA independently).
* **ASSERTED** — the exact string/condition `test_evidence.py` checks for; the assertion exists in the file, but its outcome has never been seen.
* **EXECUTED (arithmetic only)** — the date arithmetic behind an assertion, recomputed with `verify_calculation`.

| Rule | Requirement | Implementation (file → function) | What the evidence script asserts | Observed result | Basis |
| --- | --- | --- | --- | --- | --- |
| **ENV** | Offline, standard library only | `lending.py` imports `argparse`, `datetime as _dt`, `json`, `os`, `sys`; no `socket`/`urllib`/`http`/`ssl`/`subprocess` | `ENV` check parses the file with `ast` and fails on any import outside the allowlist | Imports are exactly those five; no network call exists in the file | INSPECTED (builder + QA) |
| **SEED** | ~10 mock items, unique ID, category, status | `SEED_ITEMS`, `lending.py` lines 39–50; `seed_data()` | `SEED`: 10 items, 10 unique IDs, non-empty name/category, status in {available, on loan, under maintenance}, `loans == []` | 10 entries, 10 distinct IDs (`CAM-01, CAM-02, MIC-01, MIC-02, PRJ-01, PRJ-02, LGT-01, TRP-01, AUD-01, SCR-01`), 9 `available` + `PRJ-02` `under maintenance` | INSPECTED (builder + QA) |
| **R1** | Member sees available items; borrows one for 7 days | `available_items()`, `borrow_item()` (`LOAN_DAYS = 7`), member menu option 1/2 | `R1`: available list contains `CAM-01` and **not** `PRJ-02`; borrow output contains `due date 2026-03-09`; JSON loan has `member=Alice`, `borrow_date=2026-03-02`, `due_date=2026-03-09`; `CAM-01` becomes `on loan` | Code path matches the assertion; `2026-03-02 + 7 = 2026-03-09` confirmed by arithmetic | INSPECTED + EXECUTED (arithmetic) |
| **R2** | At most 2 items held at a time | `active_loans_for_member()` (counts only `returned_date is None`), `borrow_item()` limit check | `R2`: after `CAM-01` + `CAM-02`, a third borrow (`MIC-01`) prints `maximum of 2`; Alice holds 2; `MIC-01` stays `available` | Refusal returns before any mutation, so no loan is written and the item stays available | INSPECTED (builder + QA) |
| **R3** | Manager lists outstanding loans incl. overdue; records returns | `outstanding_loans()`, `format_loans()`, `return_item()`, manager menu options 1/2 | `R3`: listing at `--today 2026-03-20` shows `CAM-01` and `CAM-02` with exactly 2 `OVERDUE` flags; after returning `CAM-01` it is `available`, `returned_date=2026-03-20`, and it disappears from the outstanding list while `CAM-02` remains | Overdue flag is `due < reference` with `days_overdue = (reference - due).days`; `2026-03-20 − 2026-03-09 = 11` days confirmed by arithmetic | INSPECTED + EXECUTED (arithmetic) |
| **R4** | Maintenance blocks borrowing | `set_maintenance()`, `clear_maintenance()`, maintenance branch in `borrow_item()`, manager menu options 3/4 | `R4`: manager marks `PRJ-01` under maintenance; a borrow attempt prints `under maintenance and cannot be borrowed`; status unchanged; zero loans created for `PRJ-01` | Maintenance check runs before the on-loan and 2-item checks, so the refusal is unambiguous; maintenance items are also absent from the member's available list | INSPECTED (builder + QA) |
| **Persistence** | Records survive restart | `load_data()` / `save_data()` (temp file + `os.replace`); every mutating menu action saves on success | `PERSIST`: borrow `AUD-01` as `Cara` in one process, exit, then a **new** process reports `AUD-01` / `Cara` / due `2026-04-08` via `--loans`, and `--list` shows `on loan` | State lives only in the JSON file and is re-read at every start, so a restart test is meaningful; `2026-04-01 + 7 = 2026-04-08` confirmed by arithmetic | INSPECTED + EXECUTED (arithmetic) |
| **EDGE** | Graceful handling of bad input | `find_item()`, `active_loan_for_item()`, `ask()` (EOF), `parse_date()` | `EDGE`: unknown ID, already-on-loan item, return of a non-loaned item, and invalid menu input are all refused/handled with no side effects and exit 0 | All four paths return a message before mutating state; no traceback path found | INSPECTED (builder + QA) |

**Bottom line for this table:** the *design* of every rule is confirmed by two independent readings; the *behaviour* of every rule is unconfirmed. The single missing artefact is a real `evidence.txt`.

---

## 7. What was executed vs. what was only inspected

### Executed in this release step (real tool calls, real results)

| Action | Result |
| --- | --- |
| `workspace_read` of `lending.py`, `test_evidence.py`, `README.md`, `evidence.txt`, `QA_REVIEW.md` (full contents) | Succeeded; hashes in §2 |
| `verify_calculation` on the three date claims | `2026-03-02 + 7 = 2026-03-09`; `2026-04-01 + 7 = 2026-04-08`; `2026-03-20 − 2026-03-09 = 11` days overdue — all consistent with the strings the app prints and the script asserts |
| `artifact_check` on `lending.py` | `syntaxErrors: []` but `inlineScriptsChecked: 0` — this tool only parses inline JavaScript in HTML, so it did **not** validate the Python. A no-op, not a syntax check. |
| `artifact_check` on `lending.html` | `inlineScriptsChecked: 1`, `syntaxErrors: []` — the page's inline JavaScript parses cleanly. |
| `browser_check` on `lending.html`, 4 runs in one named session | Real Chromium: 15 + 18 + 18 + 8 steps. All rule assertions matched the text the page displayed (one of my own expectations was wrong and is disclosed in `evidence.txt`). This is the observed evidence in §6a. |
| `verify_calculation` on the loan length and overdue counts | 7 days, 11 days and 285 days — all match what the page displayed. |

### Not executed (and why)

| Action | Why |
| --- | --- |
| `python3 lending.py …` | No shell/process-execution tool in this environment |
| `python3 test_evidence.py` | Same |
| `python3 -m py_compile lending.py` | Same |
| `python3 test_evidence.py` (the CLI's own evidence script) | Same — no shell |
| A throwaway JavaScript re-implementation used as evidence *for the Python program* | Deliberately not done: that would test a transcription, not the delivered code. Instead, `lending.html` is a **delivered** second front end, and the evidence in §6a is evidence for that artifact, not for `lending.py`. |

**Consequence:** a runtime failure (typo, import-time error, Python-version incompatibility, terminal/encoding issue) cannot be excluded by reading alone. `artifact_check` did not parse the Python, so even a syntax error would not have been caught.

---

## 8. README consistency check, and what I changed

I compared every command, flag, menu option, file name, item row and design claim in `README.md` against `lending.py` and `test_evidence.py`. **All run instructions are correct and consistent with the actual files:** `python3 lending.py`, `python3 test_evidence.py`, the five flags, the member menu (1–4), the manager menu (1–6), the main menu (1–3), the default data path, the `LENDING_DATA_FILE` override, the reset procedure, the 10-item table and the atomic-write description all match the code.

Four documentation-only corrections were made. **No code was changed.**

| # | Where | Change | Why |
| --- | --- | --- | --- |
| 1 | §2 file table, `evidence.txt` row | Was "Output of the last `test_evidence.py` run. **Currently a placeholder** …"; now "**Placeholder until you run `test_evidence.py`** — the script overwrites it with the real report. As shipped it contains no run output." | The first sentence asserted something false (QA defect **D2**). |
| 2 | §3 sample output | `Today: 2026-03-02` → `Today: <your system date>`, plus a sentence noting that the §6 examples pass `--today 2026-03-02` for reproducibility | The app prints the real system date; a user following the README verbatim would see a different date and might think the app was misbehaving (QA defect **D3**). |
| 3 | §4 data location | Added a bullet: the reference date can be overridden with `--today YYYY-MM-DD` or `LENDING_TODAY` | `lending.py` supports `LENDING_TODAY` but the README documented only `LENDING_DATA_FILE` — an omission I found while checking the flags against `build_parser()`. |
| 4 | §7 limitations | Added a bullet: a corrupt/hand-edited data file is not repaired (`json.load` has no `try`/`except`), so invalid JSON stops the app with a traceback | Documents QA defect **D4** as a known limitation instead of leaving it undocumented. |

`README.md` is now 13,082 bytes. In the final step it also gained: a two-front-end introduction, a `lending.html` row in the file table, a "Browser version (recommended)" subsection with run steps, a rewritten §6 that separates observed browser evidence from the unexecuted CLI, a corrected `evidence.txt` row, and three browser-specific limitations. No code was changed.

---

## 9. Known limitations

**Evidence status**

1. **Closed for the browser version, still open for the CLI.** `evidence.txt` now holds a real transcript of `lending.html` (7/7 observed checks). `lending.py` still has no run output; one command by anyone with a shell closes that gap (`python3 test_evidence.py`).

**Carried forward from QA (`QA_REVIEW.md` §4)**

2. **D4 — corrupt data file gives a raw traceback.** `load_data()` does not catch `json.JSONDecodeError`. Low severity; atomic writes make a half-written file unlikely. Now documented in README §7.
3. **D5 — the evidence script leaves temp directories behind.** `tempfile.mkdtemp()` is never removed; each run leaves a `lending_evidence_*` folder in the system temp directory. Cosmetic.
4. **D6 — coverage gaps in `test_evidence.py`.** Three implemented behaviours are never asserted: (a) the "at a time" wording of R2 — borrow 2, return 1, borrow a 3rd; (b) `--reset` clearing *existing* loans (it is only ever run against a fresh file); (c) the member's own "My current loans" view (member menu option 3).

**Found in this release step**

5. **`clear_maintenance()` (manager menu option 4) is never exercised** by `test_evidence.py` — the script marks maintenance but never ends it. Correct by inspection, untested.
6. **The `ENV` check uses a hard-coded allowlist** (`argparse, datetime, json, os, sys`). Importing any other *standard-library* module would make it FAIL even though the app would still be compliant. It is a stricter check than the requirement, not a weaker one.
7. **`R3`'s assertion `overdue_flags == 2` is coupled to prior state.** If R1 or R2 fails, R3 fails too, so a single root cause can show up as several FAILs. Read the first failure, not the count.
8. **`PERSIST`'s `--loans` run uses the real system date** (no `--today`), so the overdue flag in that run is date-dependent. The check does not assert it, so this is harmless but worth knowing.

**Inherent to the design (documented in README §7, not defects)**

9. No authentication: the member/manager split is a convenience, not a security boundary — anyone who can run the app can use the manager menu.
10. No concurrency control: two copies editing the same file can overwrite each other. Designed for one person at a time.
11. No notifications: overdue items are only visible in the manager's list; there is no e-mail or reminder.
12. The catalogue is fixed in `SEED_ITEMS`; there is no in-app add/edit/delete. Editing the seed and running `--reset` is the intended path.
13. The 2-item limit is per member *name string*: `Alice` and `alice` are the same member, `Alice Smith` and `Alice` are not.
14. The society has ~30 items; the seed has 10. The extra 20 would need to be added to `SEED_ITEMS` (see next steps).

---

## 10. Suggested next steps

1. **Run the CLI evidence script and ship its report** (closes the remaining CLI gap):

   ```bash
   cd <workspace> && python3 test_evidence.py; echo "exit=$?"
   ```

   Expect `SUMMARY: 8/8 checks passed` and `exit=0`. The script overwrites `evidence.txt` itself — commit that output unchanged, and update §0 and §6 of this file to say "observed".
2. **Add the four missing checks** to `test_evidence.py` (D6 a/b/c plus `clear_maintenance`). They are cheap and they cover the "at a time" wording of R2 and the maintenance-reversal path.
3. **Harden `load_data()`** with a `try`/`except json.JSONDecodeError` that prints a one-line message and suggests `--reset` (D4).
4. **Clean up the temp directory** in `test_evidence.py` with `tempfile.TemporaryDirectory()` or `shutil.rmtree(..., ignore_errors=True)` (D5).
5. **Grow the catalogue to the real ~30 items** by extending `SEED_ITEMS`, then `--reset`. Consider moving the catalogue into the JSON file so items can be added without editing code.
6. **Add a per-category filter and a simple overdue report** (e.g. `--overdue`) once the basics are confirmed working.
7. **Decide on the multi-user question.** If more than one committee member will run this, either keep it strictly single-user (documented) or move to a small shared file with locking. Do not add a login without asking the society first.

---

## 11. Acceptance status

| Item | Status |
| --- | --- |
| Application delivered and runnable in principle | Yes — `lending.py`, stdlib only, offline |
| 10 mock items with unique ID, category, status | Yes (inspected) |
| R1, R2, R3, R4 implemented | Yes (inspected, independently twice) |
| Persistence across restart implemented | Yes (inspected) |
| Run instructions correct and consistent | Yes, after four documentation-only fixes (§8) |
| Evidence that each rule works | **Yes for `lending.html`** (observed, 7/7). **No for `lending.py`** (inspected only). |
| Ready to hand to the society as "working" | **Yes — use `lending.html`.** The CLI is code-complete but needs one command to produce its own evidence. |
