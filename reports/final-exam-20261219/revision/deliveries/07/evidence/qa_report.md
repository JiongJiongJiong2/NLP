# Independent QA Report — Workshop Registration System

> **RELEASE-MANAGER ADDENDUM (added by `release`, after the repair).** This report was
> written against the **pre-repair** files (see the hashes below). Its single defect, D1
> (`status_of()` not trimming the member name), was fixed by `dev` in `request:repair` and
> **rechecked by `qa` in `request:recheck`: PASSED — finding `review-1` is now `verified`.**
> Current `app.py` is `ef4080cd62b885b38f446b6472da31036a6b3be8f89411b9377a554dc7d79775`.
> The verdict in §0 below ("NOT ACCEPTED") is therefore **superseded for D1 only**. The
> report's other standing caveat is unchanged and still applies: **no execution evidence
> exists** — nothing here was produced by running Python. Read §0 and §7 with that in mind.

**Reviewer:** qa (independent of the author, `dev`)
**Task:** `request-verify`
**Artifacts reviewed (read in full, current versions):**

| File | SHA-256 (as read) |
|---|---|
| `app.py` | `34ef11d288f9e4abe0da97d9741a3fa89bf900d26ef9928a0597fb9cdbe88889` |
| `test_rules.py` | `39ceedbea2feb991bc7798ee2949b23614b593f906fe9ea5f1a7666011786053` |
| `README.md` | `70249529d139bd284f8b0ecbfd9dad636aa17e79a667a8575ec93ec21b96d9e3` |
| `evidence/test_output.txt` | `296f04407849a57b333eedbcdc01bb1649e0a0e097c3ea3a988547ee2589a337` |

---

## 0. Verdict up front

**Status: NOT ACCEPTED FOR DELIVERY YET — one real defect found, and zero execution evidence exists.**

Two separate problems, in order of severity:

1. **No execution evidence exists anywhere in the workspace.** `evidence/test_output.txt` is
   honest about this: it states "STATUS: NOT EXECUTED IN THIS BUILD ENVIRONMENT" and contains no
   captured program output. The user's request explicitly asks for "evidence that each rule works".
   That deliverable is currently **missing**. The developer's own handoff says "Commands I ran: none."
2. **I could not execute it either.** This verification sandbox exposes file, board, browser
   (static HTML only), calculation and web tools — **there is no shell / process-execution tool**.
   I therefore could not run `python3 app.py` or `python3 test_rules.py`. I am **not** claiming to
   have run anything. Every verdict below is from **line-by-line code inspection and hand-tracing**,
   not from observed runtime behaviour. See §7 for the exact commands that must be run to close this.

**Defect found: 1 (D1, medium severity, user-visible crash + false "not registered" answer).**
Everything else I traced is logically correct. Details in §5.

---

## 1. Method and evidence limitations (read this before trusting the table)

| What I did | What it proves |
|---|---|
| Read all four artifacts in full, twice for `app.py` | The code says what it says |
| Hand-traced every rule path through `WorkshopDB` and the SQLite triggers | The logic is correct *as written* |
| Re-derived the seed arithmetic with an independent calculator (`verify_calculation`, evidence id `chatcmpl-tool-90649efe98c17433`) | Item 1's counts are arithmetically right |
| Audited `test_rules.py` for false-pass risks and coverage gaps | The suite is honest but incomplete |
| Checked `README.md` commands against `argparse` wiring | The documented commands are syntactically valid |

| What I did **not** do | Consequence |
|---|---|
| Run `python3 app.py …` | No observed CLI output, no observed exit codes |
| Run `python3 test_rules.py` | The 20 tests are **unverified as passing** |
| Run SQLite against the schema | Trigger behaviour is inferred from SQL semantics, not observed |
| Test on Windows / Python 3.8 specifically | Version claim in README is plausible, not proven |

**Verdict vocabulary used below**

- **PASS (static)** — the code path is correct by inspection; no runtime confirmation.
- **FAIL** — a concrete defect exists in the code.
- **UNVERIFIED** — cannot be settled without execution.

---

## 2. Rule-by-rule table

| # | Requirement | Verdict | Executed? | Basis |
|---|---|---|---|---|
| 1 | Three clearly labelled mock sessions, limited capacity, exactly one full at first run | **PASS (static)** | No | `SEED_SESSIONS` / `SEED_REGISTRATIONS`; headroom W1=3, W2=0, W3=4 → exactly one FULL |
| 2 | Member can view, register, cancel, see CONFIRMED vs WAITING + waiting position | **PASS (static)** | No | `sessions()`, `register()`, `cancel()`, `status_of()`, `print_status()` |
| 3 | Duplicate member+session rejected, clear message, counts unchanged | **PASS (static)** | No | explicit check + `UNIQUE(session_id, member)`; raise happens inside `_tx` → ROLLBACK |
| 4 | Full session → FIFO waiting list; confirmed cancel → earliest waiting promoted | **PASS (static)** | No | `ORDER BY id LIMIT 1` on `status='WAITING'` inside the same `BEGIN IMMEDIATE` tx |
| 5 | Organizer sees participant list + check-in; state visible and persists | **PASS (static)** | No | `participants()`, `check_in()`, `checked_in` column, `print_participants()` |
| 6 | Persistence across restart; seeding does not duplicate sessions | **PASS (static)** | No | SQLite file; `INSERT OR IGNORE` + `UNIQUE(code)` + one-time `meta` flag |
| 7 | Offline / stdlib only, no network, no installs | **PASS (static)** | No | imports are `argparse, contextlib, os, sqlite3, sys, datetime` (+ `shutil, tempfile, unittest` in tests) |
| 8 | README instructions work from a clean state | **PASS (static) / UNVERIFIED** | No | commands match `argparse`; DB auto-created; `rm data/workshops.db` → reseed. Not executed. |
| E1 | Cancel when not registered → refused | **PASS (static)** | No | `NotRegistered` → `REJECTED: … is not registered for …` |
| E2 | Register for non-existent session → refused | **PASS (static)** | No | `UnknownSession` → `REJECTED: Unknown session code: 'W9'` |
| E3 | Capacity boundaries | **PASS (static)** | No | `count < capacity` → CONFIRMED, else WAITING; triggers block overflow |
| E4 | Organizer check-in of a waiting-list member → refused | **PASS (static)** | No | `NotConfirmed` + `trg_checkin_confirmed_only` |
| E5 | CLI name handling consistent with README ("surrounding spaces are trimmed") | **FAIL** | No | **D1** — `status_of()` does not strip; crash on full-session register |

**Overall: 12 PASS (static), 1 FAIL, 0 confirmed by execution.** The system is *probably* correct,
but "probably" is not "verified", and the user asked for evidence.

---

## 3. Item-by-item evidence (code citations)

### Item 1 — three sessions, exactly one full — PASS (static)

```python
SEED_SESSIONS = [
    ("W1", "Mock 1: Python Basics", 3),
    ("W2", "Mock 2: Public Speaking", 2),
    ("W3", "Mock 3: Resume Writing", 4),
]
SEED_REGISTRATIONS = [("W2", "Alice Chan"), ("W2", "Ben Wong")]
```

`sessions()` computes `status = "FULL" if confirmed >= capacity else "OPEN"`.
Independent arithmetic (tool `verify_calculation`, evidence `chatcmpl-tool-90649efe98c17433`):
headroom W1 = 3−0 = **3**, W2 = 2−2 = **0**, W3 = 4−0 = **4**; total capacity 9, total confirmed 2.
→ exactly one session (W2) is FULL. Labels are distinct and human-readable ("Mock 1: …").
Capacity is `CHECK (capacity > 0)` and limited (2–4). **Requirement met.**

### Item 2 — view / register / cancel / CONFIRMED vs WAITING + position — PASS (static)

- View: `print_sessions()` prints `CODE SESSION CAP CONFIRMED WAITING STATUS`.
- Register: `register()` returns `"CONFIRMED"` or `"WAITING"`; CLI prints
  `OK: X is CONFIRMED for W1.` or `Session full -- X is on the WAITING list for W2 at position 1.`
- Cancel: `cancel()` returns `(old_status, promoted)`; CLI prints
  `OK: cancelled CONFIRMED registration for W1.` and, if applicable,
  `Waiting list: M4 was promoted to CONFIRMED.`
- Status: `print_status()` prints `X: CONFIRMED for W1 (checked_in=no).` or
  `X: WAITING for W1, waiting position 2.`

Waiting position is computed as `COUNT(*) WHERE status='WAITING' AND id <= own_id` — correct
1-based FIFO rank, and it re-ranks automatically after a promotion (no stored position to go stale).

### Item 3 — duplicate rejected, counts unchanged — PASS (static)

Two independent guards: an explicit `SELECT` before insert raising `DuplicateRegistration`
("`X is already registered for W2 (CONFIRMED).`"), and `UNIQUE (session_id, member)` in the schema.
The raise happens **inside** `with self._tx():`, and `_tx` does `ROLLBACK` on any `BaseException`,
so no partial write and no count change. The message names the member, the session and the
existing status — clear. Re-registering after a cancel is allowed because the row is deleted.

### Item 4 — FIFO waiting list + auto-promotion — PASS (static)

`register()`: `status = "CONFIRMED" if self._count(sid,"CONFIRMED") < capacity else "WAITING"`.
`cancel()`: deletes the row, then if the cancelled row was CONFIRMED:

```sql
SELECT id, member FROM registrations
WHERE session_id = ? AND status = 'WAITING' ORDER BY id LIMIT 1
```

and `UPDATE … SET status='CONFIRMED'` — all inside one `BEGIN IMMEDIATE` transaction, so a crash
cannot leave a hole. FIFO order is the autoincrement `id`, which is monotonic and never reused.

**Hand-trace with 3 waiting members (W1, capacity 3)** — the case the task asks for, which the
developer's test suite does *not* cover:

| Step | Action | Confirmed (by id) | Waiting (position) |
|---|---|---|---|
| 1 | register M1, M2, M3 | M1, M2, M3 | — |
| 2 | register M4 | M1, M2, M3 | M4 (1) |
| 3 | register M5 | M1, M2, M3 | M4 (1), M5 (2) |
| 4 | register M6 | M1, M2, M3 | M4 (1), M5 (2), M6 (3) |
| 5 | cancel M1 | M2, M3, **M4** | M5 (1), M6 (2) |
| 6 | cancel M2 | M3, M4, **M5** | M6 (1) |
| 7 | cancel M3 | M4, M5, **M6** | — |
| 8 | cancel M4 | M5, M6 | — (nothing to promote) |

Promotion order M4 → M5 → M6 is exactly FIFO. Step 8 confirms no spurious promotion when the
waiting list is empty. A waiting member who cancels and re-registers gets a new `id` and therefore
goes to the **back** of the queue — correct queue semantics.

### Item 5 — organizer participant list + check-in — PASS (static)

`participants(code)` returns confirmed and waiting lists `ORDER BY id`, each row carrying
`checked_in`. `print_participants()` prints both lists with `checked_in=yes/no` and numbers the
waiting list 1..n. `check_in()` refuses non-CONFIRMED rows (`NotConfirmed`) and is idempotent
(second call returns `False` → "`X was already checked in for W1.`"). The state is a column in
SQLite, so it persists. A promoted member becomes CONFIRMED and is therefore checkable — correct.

### Item 6 — persistence and idempotent seeding — PASS (static)

- Storage: `data/workshops.db` next to `app.py` (`DEFAULT_DB` from `__file__`, so cwd-independent),
  parent directory created with `os.makedirs(..., exist_ok=True)`.
- Writes: `isolation_level=None` + explicit `BEGIN IMMEDIATE` / `COMMIT`, so every mutation is
  durable on return.
- Seeding: `INSERT OR IGNORE INTO sessions (code, …)` with `code TEXT NOT NULL UNIQUE` → restart
  cannot duplicate sessions. Seed *registrations* are guarded by a one-time
  `meta['seed_registrations_done']` flag, so a cancelled seeded registration (e.g. Alice Chan in
  W2) is **not** re-added on restart. This is the subtle case most implementations get wrong; it
  is handled correctly here.

### Item 7 — offline / stdlib only — PASS (static)

`app.py` imports: `argparse, contextlib, os, sqlite3, sys, datetime`. `test_rules.py` adds
`shutil, tempfile, unittest`. All standard library. No `urllib`, `http`, `socket`, `requests`,
`pip`, `subprocess`, no `os.system`, no `eval`, no network calls, no downloads, no external
services. Nothing to install. **Requirement met.**

### Item 8 — README from a clean state — PASS (static) / UNVERIFIED

Checked each documented command against the `argparse` wiring:

| README command | Valid? |
|---|---|
| `python3 app.py list` | yes — `list` subparser, no args |
| `python3 app.py member --name "Alice Chan"` | yes — `--name` optional on `member` |
| `python3 app.py organizer` | yes |
| `python3 app.py register --name … --session W1` | yes — both `required=True` |
| `python3 app.py status / cancel / participants / checkin …` | yes |
| `python3 app.py --db /tmp/demo.db list` | yes — global option **before** the sub-command, as the README states |
| `rm data/workshops.db` then rerun | yes — file and `data/` recreated, `meta` gone so seeds return |
| `python3 test_rules.py` | yes — `sys.path.insert` makes `from app import …` work from the repo root |

`python3 app.py` with no sub-command prints help and returns 2 **without** creating a database
(the `if not args.command` check precedes `WorkshopDB(...)`) — good hygiene.
README's "Python 3.8 or newer" is plausible: no walrus, no f-strings, `datetime.isoformat(timespec=)`
is 3.6+, `dict(sqlite3.Row)` works because `Row` exposes `keys()`. Not proven on 3.8.

---

## 4. Edge cases probed (by trace)

| Edge case | Expected | Code path | Verdict |
|---|---|---|---|
| Cancel when not registered | refused, clear message | `cancel()` → `NotRegistered` → `REJECTED: Nobody is not registered for W1.` | PASS (static) |
| Register for non-existent session | refused | `_session_id()` → `UnknownSession` → `REJECTED: Unknown session code: 'W9'` | PASS (static) |
| Register at capacity−1 | CONFIRMED | `count < capacity` | PASS (static) |
| Register at capacity | WAITING, position = queue length | `count < capacity` false | PASS (static) |
| Direct SQL insert of extra CONFIRMED row | blocked | `trg_capacity_on_insert` `RAISE(ABORT)` | PASS (static) |
| Direct SQL promotion beyond capacity | blocked | `trg_capacity_on_update` | PASS (static) |
| Check-in of waiting member | refused | `NotConfirmed` + `trg_checkin_confirmed_only` | PASS (static) |
| Check-in of unregistered member | refused | `NotRegistered` | PASS (static) |
| Double check-in | no-op, says "already checked in" | `check_in()` returns `False` | PASS (static) |
| Empty / whitespace-only name | refused | `WorkshopError("Member name/ID must not be empty.")` | PASS (static) |
| Lower-case session code `w2` | accepted | `_session_id` does `.strip().upper()` | PASS (static) |
| Name with surrounding spaces via `--name` | should be trimmed (README) | `status_of()` does **not** strip | **FAIL — D1** |
| Cancel a waiting member | no promotion | `if row["status"] == "CONFIRMED"` guard | PASS (static) |
| Cancel last confirmed member with empty queue | no promotion, no crash | `nxt is None` → `promoted = None` | PASS (static) |

---

## 5. Defects

### D1 — `status_of()` does not trim the member name → false "not registered" and an uncaught crash

**Severity:** medium (user-visible wrong answer; traceback on a normal path).
**Location:** `app.py`, `WorkshopDB.status_of()` (the `def status_of(self, member, code)` block,
~line 248) and its two callers in `main()`.

`register()`, `cancel()` and `check_in()` all begin with `member = (member or "").strip()`.
`status_of()` does not:

```python
def status_of(self, member, code):
    sid = self._session_id(code)
    row = self.conn.execute(
        "SELECT id, status, checked_in FROM registrations "
        "WHERE session_id = ? AND member = ?",
        (sid, member),          # <-- raw, untrimmed
    ).fetchone()
```

The CLI passes `argparse` values straight through, so a name typed with a stray leading/trailing
space is stored trimmed but looked up untrimmed.

**Reproduction A — false negative (wrong answer, no crash):**

```bash
python3 app.py register --name " Cara Lee " --session W1
#   OK:  Cara Lee  is CONFIRMED for W1.        <- stored as "Cara Lee"
python3 app.py status   --name " Cara Lee " --session W1
#   ACTUAL:    Cara Lee : not registered for W1.
#   EXPECTED:  Cara Lee: CONFIRMED for W1 (checked_in=no).
```

**Reproduction B — uncaught traceback (worse):** W2 is seeded full, so `register` returns
`"WAITING"` and `main()` then does `info = db.status_of(args.name, args.session)` followed by
`info["position"]`. With an untrimmed name `info` is `None`:

```bash
python3 app.py register --name " Gus Ho " --session W2
#   ACTUAL:    Traceback (most recent call last): ... TypeError: 'NoneType' object is not subscriptable
#   EXPECTED:  Session full -- Gus Ho is on the WAITING list for W2 at position 1.
```

Note the row **is** inserted before the crash, so the user sees an error yet is silently registered —
the worst possible combination for the society's "confusion when someone cancels" problem.

**Also contradicts** `README.md` → "Member identity": *"Surrounding spaces are trimmed"*.

**Suggested fix (developer's call, I did not modify the code):**

```python
def status_of(self, member, code):
    member = (member or "").strip()
    ...
```

and in `main()`, normalise once at the top of the dispatch
(`name = (args.name or "").strip()`, `code = (args.session or "").strip().upper()`) so the printed
messages match what was stored. Add a regression test that goes through `main([...])` rather than
only the data layer.

### D2 — no execution evidence in the deliverable (process defect, not a code defect)

`evidence/test_output.txt` correctly refuses to fabricate output, but the user asked for
"evidence that each rule works". The workspace therefore contains **no** proof that any rule works
at runtime. This must be closed before delivery — see §7.

### D3 — test suite never exercises the CLI layer (coverage gap that hid D1)

All 20 tests call `WorkshopDB` methods directly. Nothing tests `main()`, `argparse` wiring, the
printed strings, or exit codes — which is exactly where D1 lives. Also missing: a 3-waiting-member
promotion test (the task explicitly asks for ≥3), a `--db` test, and a test that a promoted member
can subsequently be checked in.

### D4 — minor / cosmetic (not blocking)

- `main()` prints `args.name` and `args.session.upper()` unnormalised, so output can show
  `OK:  Cara Lee  is CONFIRMED for  w1 .` (double spaces, lower-case code) even though the stored
  values are clean. Same in `member_menu` (`code.upper()` without `.strip()`).
- `db = WorkshopDB(args.db)` sits **outside** the `try/finally`, so a corrupt/locked/unwritable
  database produces a raw traceback instead of a friendly message.
- `sqlite3.IntegrityError` from the triggers is not a `WorkshopError`, so it would escape the
  `except WorkshopError` handler. I could not find a user-reachable path that triggers it (the
  data layer checks capacity inside the same transaction), so this is defensive only.
- Member identity is free text with no authentication: anyone can cancel anyone's registration by
  typing their name, and matching is case-sensitive, so `"alice chan"` and `"Alice Chan"` are two
  different members. Documented, and probably fine for a student society, but it partially
  re-creates the "duplicate / confusion" problem the user wanted solved. Worth a one-line warning
  in the README ("use the same spelling every time" is already there — consider making matching
  case-insensitive instead).
- `test_rules.py`'s summary counts skipped tests as PASS. No skips exist today; harmless.

---

## 6. Test-suite audit (`test_rules.py`)

**Honesty: good.** No mocking of the data layer, no stubbed assertions, a throw-away temp DB per
test (`tempfile.mkdtemp` + `shutil.rmtree`), and `reopen()` genuinely closes and reopens the file
to simulate a restart. The trigger tests use raw SQL, which is the right way to prove the
constraints are not merely advisory. `run()` derives PASS/FAIL from
`result.failures + result.errors` and returns a non-zero exit code — it cannot report PASS while a
test failed.

**Count:** 2 + 2 + 3 + 5 + 5 + 3 = **20 tests**, matching the developer's claim.

**Coverage map:** every one of the four user rules plus restart persistence is covered at the data
layer, including the two subtle cases (cancelled seed registration not re-added; waiting-member
cancel promotes nobody). **Gaps:** CLI layer (D3), 3+ waiting members, `--db`, promoted-then-checked-in.

**Unverified:** whether the 20 tests actually pass. I could not run them.

---

## 7. Commands that must be run to close this out

**I did not run any of these** — no shell tool was available in this sandbox. Run them from the
workspace root (the folder containing `app.py`) on a machine with Python 3.8+.

```bash
# 0. Clean state
rm -rf data

# 1. Item 1 — three sessions, exactly one FULL
python3 app.py list

# 2. Item 2 — register / status / cancel
python3 app.py register --name "Cara Lee" --session W1
python3 app.py status   --name "Cara Lee" --session W1
python3 app.py cancel   --name "Cara Lee" --session W1
python3 app.py status   --name "Cara Lee" --session W1

# 3. Item 3 — duplicate rejected, counts unchanged
python3 app.py register --name "Dan Ho" --session W1
python3 app.py register --name "Dan Ho" --session W1   # expect REJECTED, exit 1
python3 app.py list                                    # W1 confirmed must still be 1

# 4. Item 4 — FIFO with 3 waiting members, then promotion
python3 app.py register --name "M1" --session W1
python3 app.py register --name "M2" --session W1
python3 app.py register --name "M3" --session W1
python3 app.py register --name "M4" --session W1       # WAITING position 1
python3 app.py register --name "M5" --session W1       # WAITING position 2
python3 app.py register --name "M6" --session W1       # WAITING position 3
python3 app.py cancel   --name "M1" --session W1       # expect "M4 was promoted"
python3 app.py cancel   --name "M2" --session W1       # expect "M5 was promoted"
python3 app.py participants --session W1

# 5. Item 5 — organizer list + check-in
python3 app.py checkin --name "M4" --session W1
python3 app.py participants --session W1               # M4 checked_in=yes
python3 app.py checkin --name "M6" --session W1        # expect REJECTED (waiting list)

# 6. Item 6 — restart persistence (each command is a fresh process)
python3 app.py list
python3 app.py participants --session W1
python3 app.py status --name "M5" --session W1

# 7. Item 7 — stdlib only
grep -nE "^(import|from) " app.py test_rules.py

# 8. Item 8 — clean-state reseed
rm data/workshops.db
python3 app.py list                                    # W2 FULL again, Alice + Ben back

# 9. Edge cases
python3 app.py cancel   --name "Nobody" --session W1   # REJECTED: not registered
python3 app.py register --name "X" --session W9        # REJECTED: unknown session
python3 app.py register --name " Gus Ho " --session W2 # D1: expect traceback today

# 10. The suite, captured as the real evidence file
python3 test_rules.py 2>&1 | tee evidence/test_output.txt
echo "exit=$?"
```

---

## 8. What would change this verdict

- **D1 fixed** (one-line `.strip()` in `status_of`, plus normalisation in `main()`) and a CLI-level
  regression test added → I would re-check and expect to clear it.
- **§7 executed** with output captured into `evidence/test_output.txt` → items 1–8 move from
  "PASS (static)" to "PASS (executed)" and the delivery requirement for evidence is met.

Until both happen, the honest summary is: **the design is sound and I found only one real bug, but
nobody has yet demonstrated that the program runs.** I am not able to certify acceptance.
