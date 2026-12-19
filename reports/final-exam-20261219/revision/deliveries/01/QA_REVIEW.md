# QA verification report — Student Society Equipment Lending

- **Task:** `request-verify` (independent verification before delivery)
- **Reviewer:** qa
- **Artifacts reviewed (read in full, unmodified):**

| File | SHA-256 (as read) | Bytes |
| --- | --- | --- |
| `lending.py` | `e0ac6cfcac6555a7563d47239deb369205f867e1c8d70da237b5172dae0a5342` | 17,626 |
| `test_evidence.py` | `27807df4031734d312e7604e64b498557a01f263df79b8841bf19e4d9223f91f` | 13,696 |
| `README.md` | `e781e8345cf3d6a2d45a18252d4b0352329f9f8501e0afa723079b120c925841` | 8.5 KB |
| `evidence.txt` | `84fee3a887c3788b2fe9a21764b298d0c390b7210b90e06f4d34499b4840f393` | 1.4 KB |

I did **not** modify any implementation file. This report is the only file I added.

---

## 0. Bottom line

| Question | Answer |
| --- | --- |
| Does the code implement R1–R4, persistence, the 10-item seed and the edge cases? | **Yes, as far as a line-by-line trace can establish.** I found no functional defect in `lending.py`. |
| Did I run the app? | **No.** |
| Did I run `test_evidence.py`? | **No.** |
| Is there real evidence that each rule works? | **No.** `evidence.txt` is a self-declared placeholder. |
| Delivery verdict | **Not ready to be described as "verified".** The code looks correct, but nothing has been executed, so the user's explicit requirement for *evidence that each rule works* is unmet. One command by anyone with a shell closes the gap. |

**The single blocking item is D1 below.** Everything else is minor.

---

## 1. What I executed vs. what I only inspected

This is the most important section of the report, so it comes first.

### Executed (real tool calls, real results)

| Action | Result |
| --- | --- |
| `workspace_read` of `lending.py`, `test_evidence.py`, `README.md`, `evidence.txt` (full contents, plus targeted line ranges) | Succeeded; hashes above |
| `verify_calculation` on the due-date arithmetic | `2026-03-02 + 7 = 2026-03-09`; `2026-04-01 + 7 = 2026-04-08`; `2026-03-20 − 2026-03-09 = 11` days overdue. Consistent with the strings the app prints and the script asserts. |
| `artifact_check` on `lending.py` and `test_evidence.py` | Returned `syntaxErrors: []` but also `inlineScriptsChecked: 0` — this tool only parses inline JavaScript in HTML, so it did **not** validate the Python. Treat as a no-op, not as a syntax check. |

### NOT executed

| Action | Why |
| --- | --- |
| `python3 lending.py …` | This environment exposes **no shell / process-execution tool**. The only execution-capable tool is `browser_check`, which runs HTML/JavaScript in Chromium and cannot run Python. |
| `python3 test_evidence.py` | Same reason. |
| `python3 -m py_compile lending.py` | Same reason. |
| A JavaScript re-implementation of the rules in `browser_check` | Deliberately **not** done. It would test my transcription of the logic, not the delivered program, and presenting it as evidence would be misleading. |

**Consequence:** every "PASS" below means *"the code, read line by line, does what the rule requires, and I found no path that contradicts it"*. It does **not** mean *"I saw it work"*. A runtime failure (typo, import-time error, Python-version incompatibility, terminal/encoding issue) cannot be excluded by reading alone.

---

## 2. Verdict per requirement

Legend: **PASS (static)** = verified by code trace only, not executed. **FAIL** = defect found. **NOT VERIFIED** = cannot be established without running.

| # | Requirement | Verdict | Basis |
| --- | --- | --- | --- |
| E1 | Starts offline, standard library only, no installs, no network | **PASS (static)** | `lending.py` imports exactly `argparse`, `datetime as _dt`, `json`, `os`, `sys`. No `socket`, `urllib`, `http`, `requests`, `subprocess`, `ssl`. No network call anywhere. `test_evidence.py` additionally imports `ast`, `subprocess`, `tempfile` — all stdlib, and it only spawns the local interpreter. |
| E2 | Exactly 10 mock items, unique ID, category, status | **PASS (static)** | `SEED_ITEMS` (lending.py, lines 39–50) has exactly 10 dicts. IDs: `CAM-01, CAM-02, MIC-01, MIC-02, PRJ-01, PRJ-02, LGT-01, TRP-01, AUD-01, SCR-01` — 10 distinct. Every entry has non-empty `name`, `category`, `status`. Statuses: 9 × `available`, 1 × `under maintenance` (`PRJ-02`). |
| R1 | Available items visible; borrowing an available item succeeds with a 7-day due date | **PASS (static)** | See §3.1. |
| R2 | Member holding 2 items is refused a third, with a clear message | **PASS (static)** | See §3.2. |
| R3 | Manager lists outstanding loans incl. overdue; records returns; returned item becomes available | **PASS (static)** | See §3.3. |
| R4 | Manager marks an item under maintenance; borrowing it is refused | **PASS (static)** | See §3.4. |
| P | State survives a real process restart | **PASS (static)** | See §3.5. This is the claim that most needs a real two-process test; it is unexecuted. |
| X | Edge cases: non-existent item, already-on-loan, return of non-loaned item, invalid input | **PASS (static)** | See §3.6. |
| D | README accurate and reproducible from a clean state | **PASS with 2 minor doc defects** | See D2, D3. Commands, file names, item table, reset procedure and design notes all match the code. |
| V | Evidence that each rule works | **FAIL** | D1. |

---

## 3. Rule-by-rule trace

Line numbers refer to `lending.py` as read (sha256 `e0ac6c…`).

### 3.1 R1 — see available items, borrow for 7 days

- `available_items()` returns only `status == "available"`; the member menu option `1` prints exactly that list, so `PRJ-02` (maintenance) and any on-loan item are hidden. ✔
- `borrow_item()` (line 164) computes `start = resolve_today(today)` and `due = start + _dt.timedelta(days=LOAN_DAYS)` with `LOAN_DAYS = 7` (line 25). It appends a loan record with `item_id`, `member`, `borrow_date`, `due_date`, `returned_date: None`, then sets the item to `on loan`. ✔
- Success message: `"OK: %s borrowed %s (%s). Borrow date %s, due date %s (%d days)."` — states the due date explicitly. ✔
- The menu saves to disk immediately after a successful borrow (`save_data(path, data)`), so the loan is not lost on exit. ✔
- Arithmetic checked with `verify_calculation`: 2026-03-02 → 2026-03-09. ✔

### 3.2 R2 — at most two items at a time

- `active_loans_for_member()` counts only loans with `returned_date is None`, matched case-insensitively on the stripped name. So the limit is on *currently held* items, and returning one frees a slot — which is what "at a time" means. ✔
- `borrow_item()` lines 189–195: `if len(held) >= MAX_ITEMS_PER_MEMBER:` → `"<name> already holds 2 items, which is the maximum of 2. Return an item before borrowing another."` Clear, names the limit, and says what to do. ✔
- The refusal returns before any mutation, so the third item stays `available` and no loan is written. ✔
- Ordering note: the maintenance and already-on-loan checks run *before* the limit check (documented in README §7). A member at their limit who asks for a maintenance item gets the maintenance message. That is a deliberate, documented choice, not a defect.

### 3.3 R3 — manager lists outstanding/overdue loans and records returns

- `outstanding_loans()` skips loans with a `returned_date`, computes `overdue = due < reference` and `days_overdue = (reference - due).days`, and sorts by due date. ✔
- `format_loans()` prints `OVERDUE by N day(s)` or `on time` per row, with borrower, borrow date and due date. ✔
- `return_item()` finds the open loan, sets `returned_date`, and sets the item back to `available`; it refuses with `"Item X (name) is not on loan, so it cannot be returned."` when there is no open loan. ✔
- Overdue is testable without waiting via `--today YYYY-MM-DD` (or `LENDING_TODAY`), which only changes the reference date. ✔
- Returned loans are kept in the JSON with a `returned_date` (audit trail) rather than deleted — documented. ✔

### 3.4 R4 — maintenance blocks borrowing

- `set_maintenance()` sets `under maintenance`; it refuses if the item is already in maintenance, and refuses if the item is on loan (`"… is on loan; record its return before marking it under maintenance."`). ✔
- `borrow_item()` lines 174–178 refuse with `"Item %s (%s) is under maintenance and cannot be borrowed."` before any mutation. ✔
- `clear_maintenance()` restores `available`. ✔
- Maintenance items are absent from the member's available list, so they are not merely refused but invisible. ✔

### 3.5 Persistence

- `load_data()` creates the file from the seed if absent, otherwise `json.load`s it. `save_data()` writes `path + ".tmp"` then `os.replace()` — atomic on POSIX and Windows. ✔
- Every mutating menu action calls `save_data` on success. Read-only flags (`--list`, `--loans`) do not write. ✔
- Because state lives only in the file and is re-read at every process start, a genuine restart test is meaningful — and `test_evidence.py::check_persistence` does exactly that (three separate `subprocess.run` invocations). ✔ **but unexecuted.**

### 3.6 Edge cases

| Case | Code path | Message |
| --- | --- | --- |
| Non-existent item | `find_item` → `None` | `No item with ID 'NOPE-99'. Choose option 1 to list available items.` |
| Already on loan | `status == "on loan"` + open loan found | `Item CAM-02 (Sony ZV-1 vlogging camera) is already on loan to Alice (due 2026-03-09).` |
| Return a non-loaned item | `active_loan_for_item` → `None` | `Item TRP-01 (Manfrotto Befree tripod) is not on loan, so it cannot be returned.` |
| Invalid menu input | `else:` branches in all three menus | `Invalid choice '9'. Please enter 1, 2 or 3.` — loop continues, no crash |
| Empty member name | `if not member` | `A member name is required.` |
| Empty item ID | `find_item` returns `None` for empty key | `No item with ID ''. …` |
| EOF / Ctrl-D | `ask()` catches `EOFError` → `None` | `Input closed. Bye.`, exit 0 |
| Bad `--today` | `parse_date` raises `ValueError` | stderr `Invalid --today value …; expected YYYY-MM-DD.`, exit 2 |

All handled without a traceback and without side effects. ✔

---

## 4. Defects

### D1 — BLOCKING: `evidence.txt` is not evidence

- **File:** `evidence.txt`
- **Reproduce:** `cat evidence.txt` (or open it in the workspace)
- **Observed:** first line is `STATUS: NOT GENERATED - PLACEHOLDER FILE, NOT EVIDENCE`. The file contains no PASS/FAIL lines, no command transcript, no temporary data-file path, no observed output of any kind. It lists the *assertions* the script would make.
- **Expected:** the captured stdout of `python3 test_evidence.py` — eight `PASS`/`FAIL` blocks (ENV, SEED, R1, R2, R3, R4, EDGE, PERSIST), the `SUMMARY: n/n checks passed` line, and the temp data-file path.
- **Why it matters:** the user asked for "evidence that each rule works". `README.md` §6 also tells the reader this file *is* that report. As delivered, the package contains a promise of evidence, not evidence.
- **Credit where due:** the placeholder is honest and clearly labelled; the author did not fabricate output. That is the right call, but it does not satisfy the requirement.
- **Fix (one command, by anyone with a shell):**
  ```bash
  cd <workspace> && python3 test_evidence.py; echo "exit=$?"
  ```
  The script overwrites `evidence.txt` itself. Commit the result unchanged.
- **Filed as** `review-1` against `evidence.txt`.

### D2 — Minor (documentation): README mislabels `evidence.txt`

- **File:** `README.md`, §2 file table.
- **Observed:** the row reads `| evidence.txt | Output of the last test_evidence.py run. **Currently a placeholder** — it is overwritten with the real report the first time you run the script. |`
- **Problem:** the first sentence asserts something false (it is not the output of a run). The second sentence corrects it, so a careful reader is not misled, but the row should simply say "Placeholder until you run `test_evidence.py`".
- **Expected:** a single accurate description.

### D3 — Minor (documentation): sample output shows a hard-coded date

- **File:** `README.md`, §3, the "You will see:" block.
- **Observed:** the block shows `Today: 2026-03-02`.
- **Problem:** `run_cli()` prints `resolve_today(today).isoformat()`, i.e. the real system date unless `--today` is passed. A user following the README verbatim will see a different date and may think the app is misbehaving.
- **Expected:** either a note that the date is illustrative, or `Today: <today's date>`.

### D4 — Minor (robustness, outside the brief): corrupt data file gives a raw traceback

- **File:** `lending.py`, `load_data()`.
- **Reproduce:** `printf '{' > /tmp/bad.json && python3 lending.py --data /tmp/bad.json --list`
- **Observed (by code reading, not executed):** `json.load` is not wrapped in `try/except`, so a truncated or hand-edited file raises `json.decoder.JSONDecodeError` and prints a traceback, exit 1.
- **Expected:** a one-line message such as "Data file /tmp/bad.json is not valid JSON; restore it or run --reset."
- **Severity:** low. The brief does not require it, and the atomic write makes a half-written file unlikely. Worth a line in the README's limitations section at most.

### D5 — Minor (hygiene): evidence script leaves temp directories behind

- **File:** `test_evidence.py`, `main()`.
- **Observed:** `tempfile.mkdtemp(prefix="lending_evidence_")` is never removed; each run leaves a directory in the system temp folder.
- **Expected:** `shutil.rmtree(tmpdir, ignore_errors=True)` at the end, or `tempfile.TemporaryDirectory()`.
- **Severity:** cosmetic.

### D6 — Minor (test coverage gap): two behaviours are implemented but never asserted

- **File:** `test_evidence.py`.
- **Gap 1:** R2 says "at most two items **at a time**". The app frees a slot when an item is returned (`active_loans_for_member` filters on `returned_date is None`), but no check borrows 2 → returns 1 → borrows a 3rd successfully. The "at a time" semantics are therefore untested.
- **Gap 2:** `--reset` is only ever run against a fresh/empty file, so "reset clears existing loans" is never demonstrated.
- **Gap 3:** the member's own "My current loans" view (member menu option 3) is never asserted.
- **Severity:** low — all three are correct by inspection — but they are the kind of thing a reviewer would want in the evidence file.

---

## 5. Does `evidence.txt` match what I observed?

**No — and it cannot, because it contains no observations.** It is a placeholder that explicitly says so. It does not contradict anything I found by reading, and its list of expected checks matches the eight `record(...)` calls in `test_evidence.py` one-for-one. But it is not evidence, and it must not be presented to the user as such.

---

## 6. Exact commands for whoever has a shell

Run these from the workspace root. `--data` points at a scratch file so the delivered state is never touched (no `lending_data.json` is created in the workspace).

### 6.1 The evidence script (this is the one that matters)

```bash
cd <workspace>
python3 --version                 # expect 3.7+
python3 test_evidence.py; echo "exit=$?"   # expect exit=0 and 8/8 PASS
cat evidence.txt                  # this is the file to ship
```

### 6.2 Manual spot checks, one rule at a time

```bash
# clean scratch state
python3 lending.py --data /tmp/qa.json --reset

# R1a: available list (expect 9 rows, PRJ-02 absent)
printf '1\nAlice\n1\n4\n3\n' | python3 lending.py --data /tmp/qa.json --today 2026-03-02

# R1b: borrow (expect "due date 2026-03-09 (7 days)")
printf '1\nAlice\n2\nCAM-01\n4\n3\n' | python3 lending.py --data /tmp/qa.json --today 2026-03-02

# R2: second borrow OK, third refused (expect "maximum of 2")
printf '1\nAlice\n2\nCAM-02\n2\nMIC-01\n4\n3\n' | python3 lending.py --data /tmp/qa.json --today 2026-03-02

# R3a: overdue listing (expect 2 rows, both "OVERDUE by 11 day(s)")
python3 lending.py --data /tmp/qa.json --loans --today 2026-03-20

# R3b: return, then confirm the item is available again
printf '2\n2\nCAM-01\n6\n3\n' | python3 lending.py --data /tmp/qa.json --today 2026-03-20
python3 lending.py --data /tmp/qa.json --list

# R4: mark maintenance, then try to borrow (expect refusal)
printf '2\n3\nPRJ-01\n6\n3\n' | python3 lending.py --data /tmp/qa.json
printf '1\nBob\n2\nPRJ-01\n4\n3\n' | python3 lending.py --data /tmp/qa.json

# Edge cases
printf '1\nBob\n2\nNOPE-99\n4\n3\n' | python3 lending.py --data /tmp/qa.json   # no such item
printf '1\nBob\n2\nCAM-02\n4\n3\n'  | python3 lending.py --data /tmp/qa.json   # already on loan
printf '2\n2\nTRP-01\n6\n3\n'       | python3 lending.py --data /tmp/qa.json   # not on loan
printf '9\nabc\n3\n'                | python3 lending.py --data /tmp/qa.json   # invalid input

# Persistence: two separate processes, second one must still see the loan
python3 lending.py --data /tmp/qa2.json --reset
printf '1\nCara\n2\nAUD-01\n4\n3\n' | python3 lending.py --data /tmp/qa2.json --today 2026-04-01
python3 lending.py --data /tmp/qa2.json --loans      # expect AUD-01 / Cara / due 2026-04-08
```

### 6.3 The two gaps D6 asks for

```bash
# slot freed after a return: borrow 2, return 1, borrow a 3rd
python3 lending.py --data /tmp/qa3.json --reset
printf '1\nDan\n2\nCAM-01\n2\nCAM-02\n4\n3\n' | python3 lending.py --data /tmp/qa3.json
printf '2\n2\nCAM-01\n6\n3\n'                | python3 lending.py --data /tmp/qa3.json
printf '1\nDan\n2\nMIC-01\n4\n3\n'           | python3 lending.py --data /tmp/qa3.json   # expect OK

# reset clears loans
python3 lending.py --data /tmp/qa3.json --reset
python3 lending.py --data /tmp/qa3.json --loans      # expect "(no outstanding loans)"
```

---

## 7. Residual risk if the code is shipped unexecuted

1. **No interpreter has ever parsed these files.** `artifact_check` does not parse Python (`inlineScriptsChecked: 0`), so even a syntax error would not have been caught. The code reads as valid Python 3.7+, but that is a human judgement.
2. **Python-version floor.** `README.md` claims 3.7+. The features used (`date.fromisoformat`, `subprocess.run(capture_output=True, text=True)`, `os.makedirs(exist_ok=True)`) are all 3.7+, so the claim is consistent — but it is unverified against an actual interpreter.
3. **Terminal behaviour.** The interactive menus use `input()`/`print()` only; no `curses`, no colour codes, no `tty` assumptions. Low risk, but the piped-stdin sequences above are the only way to test it non-interactively.
4. **Encoding.** `save_data`/`load_data` pass `encoding="utf-8"` explicitly, so a non-UTF-8 locale should not break the JSON. `print()` of non-ASCII item names on a legacy Windows console could still raise `UnicodeEncodeError`; all seeded names are ASCII, so this is theoretical.

None of these can be closed by reading. **One run of `python3 test_evidence.py` closes all of them at once.**

---

## 8. Recommendation to the release step

1. Run `python3 test_evidence.py` and ship the real `evidence.txt` (D1). Do not describe the app as "verified" until this is done.
2. Fix the two README wording issues (D2, D3) — two-line edits.
3. Optionally add the D6 checks to `test_evidence.py`; they are cheap and they cover the "at a time" wording of R2.
4. In the release notes, state plainly which results were observed and which were only inspected. The current `evidence.txt` placeholder is honest; the release notes must stay equally honest.
