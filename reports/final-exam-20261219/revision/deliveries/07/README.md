# Workshop Registration System

A small, offline workshop registration tool for a student society. Python 3
standard library only (`sqlite3`, `argparse`, `unittest`) — no packages, no
network, no external services.

It replaces chat-message sign-ups with one source of truth: capacity is never
exceeded, duplicate sign-ups are rejected, and a cancellation automatically
promotes the next person on the waiting list.

## Requirements

Python 3.8 or newer (`python3 --version`). Nothing to install.

## Run it

All commands are run from the folder that contains `app.py`.

```bash
# 1. See the three mock sessions (works on a fresh checkout; the DB is created automatically)
python3 app.py list

# 2. Member mode (interactive menu)
python3 app.py member --name "Alice Chan"

# 3. Organizer mode (interactive menu)
python3 app.py organizer
```

On Windows use `python` instead of `python3` if that is how Python is installed.

### One-shot commands (no menu)

Useful for demos, scripts and quick checks:

```bash
python3 app.py register     --name "Cara Lee" --session W1
python3 app.py status       --name "Cara Lee" --session W1
python3 app.py cancel       --name "Cara Lee" --session W1
python3 app.py participants --session W2
python3 app.py checkin      --name "Alice Chan" --session W2
```

`--db PATH` (before the sub-command) points at a different database file, e.g.
`python3 app.py --db /tmp/demo.db list`.

## Seeded mock sessions

Created automatically on first run. Exactly three, and **W2 starts full**:

| Code | Session                     | Capacity | Confirmed at first run | Status |
|------|-----------------------------|----------|------------------------|--------|
| W1   | Mock 1: Python Basics       | 3        | 0                      | OPEN   |
| W2   | Mock 2: Public Speaking     | 2        | 2 (Alice Chan, Ben Wong) | FULL |
| W3   | Mock 3: Resume Writing      | 4        | 0                      | OPEN   |

Because W2 is full, registering there puts you on the waiting list — a quick way
to see rule 3 in action.

Seeding is idempotent: it uses `INSERT OR IGNORE` plus a one-time flag in the
`meta` table, so restarting never duplicates sessions and never re-adds a
registration you cancelled.

## Member identity

There is no login. A member is identified by the **name/ID string typed at the
prompt** (or passed with `--name`). Surrounding spaces are trimmed; matching is
otherwise exact and case-sensitive, so `"alice chan"` and `"Alice Chan"` are two
different members. Use the same spelling every time.

## Member mode

`python3 app.py member --name "Your Name"` opens a menu:

1. **list sessions** — code, title, capacity, confirmed count, waiting count, OPEN/FULL
2. **register** — asks for a session code; replies `CONFIRMED` or, if the session
   is full, `WAITING` with your waiting position
3. **cancel** — removes your place; if you were confirmed, the earliest waiting
   member is promoted and the app tells you who
4. **my status** — `CONFIRMED` (plus check-in state) or `WAITING` with position

## Organizer mode

`python3 app.py organizer` opens a menu:

1. **list sessions** — same overview as member mode
2. **participant list** — confirmed list and FIFO waiting list for a session,
   each with `checked_in=yes/no`
3. **check in** — marks a confirmed participant as attended; waiting-list members
   are refused

## Rules and where they are enforced

All rules live in the data layer (`class WorkshopDB` in `app.py`) and in SQLite
triggers, not in the menus, so they hold for the CLI, the tests, or any direct
SQL access:

| Rule | Enforcement |
|------|-------------|
| No duplicate registration for the same member + session | `UNIQUE (session_id, member)` constraint + explicit check that raises `DuplicateRegistration` |
| Re-registering after cancelling is allowed, without duplicates | the cancelled row is deleted, so the unique constraint is free again |
| FIFO waiting list | registrations are ordered by their auto-increment `id`; waiting position = count of earlier waiting rows |
| Confirmed member cancels → earliest waiting member promoted | `WorkshopDB.cancel()` promotes the lowest-`id` waiting row inside the same transaction |
| Capacity never exceeded | status is decided inside a `BEGIN IMMEDIATE` transaction, plus `trg_capacity_on_insert` / `trg_capacity_on_update` triggers that `RAISE(ABORT)` |
| Check-in only for confirmed participants | `WorkshopDB.check_in()` plus the `trg_checkin_confirmed_only` trigger |

## Where data is stored

`data/workshops.db` (SQLite), next to `app.py`. The `data/` folder and the file
are created automatically on first run. Everything — registrations, waiting-list
order, cancellations, check-ins — is committed to disk immediately and survives
restarting the app.

To start over from a clean state, delete the file:

```bash
rm data/workshops.db        # Windows: del data\workshops.db
```

## Tests

```bash
python3 test_rules.py
```

`test_rules.py` uses `unittest` with a throw-away database in a temporary
directory (your real `data/workshops.db` is untouched). It covers the four rules
plus restart persistence, prints the `unittest` result for each test and a
summary, and exits non-zero on failure. The same suite also runs with
`python3 -m unittest -v test_rules`.

It also covers member-identity trimming (`status_of()` with a padded name) and
the CLI layer itself: `register` then `status` with `--name " Cara Lee "` must
report `CONFIRMED`, and registering a padded name on the full W2 must report the
waiting position rather than fail.

## Files

| File | Purpose |
|------|---------|
| `app.py` | data layer + CLI (member and organizer modes) |
| `test_rules.py` | automated rule and persistence tests |
| `README.md` | this file |
| `evidence/test_output.txt` | test-run evidence (see the note inside about what was actually executed) |
| `data/workshops.db` | SQLite database, created on first run |
