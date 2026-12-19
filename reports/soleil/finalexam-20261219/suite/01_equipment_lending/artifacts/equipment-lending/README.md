# Equipment Lending (student society)

A small, offline, menu-driven command-line app for lending society equipment.
It uses **Python 3 and the standard library only** — no packages to install, no
network access, no external services.

## What it does

* Ships with **10 clearly labelled mock items** (cameras, microphones,
  projectors, lighting, tripod). Each has a unique ID (e.g. `CAM-01`), a
  category and a status: `available`, `on loan` or `under maintenance`.
* **Member mode**: list available items, borrow an available item for exactly
  **7 days**, and see your own current loans.
* **Two-item limit**: a member may hold at most **2** items at once. A third
  borrow attempt is refused with a message naming the items already held.
* **Manager mode**: list all outstanding loans (overdue ones flagged
  `OVERDUE` by comparing the due date with today), record returns (the item
  becomes `available` again), mark an item `under maintenance`, and clear that
  mark. Maintenance items are never borrowable and never appear in the
  available list.
* **Persistence**: all state is written to one local JSON file and reloaded on
  start, so loans, returns and maintenance survive a restart.

## Requirements

* Python 3 (any recent 3.x; developed against the standard library only).
* Check it is present:

  ```
  python3 --version
  ```

## Run it

From the workspace root (the folder that contains `equipment-lending/`):

```
cd equipment-lending
python3 lending.py
```

If you are already inside `equipment-lending/`, just run `python3 lending.py`.

You will see a main menu:

```
Main menu
  1) Member
  2) Manager
  3) Quit
```

* Choose **1**, type your name, then list available items and borrow by ID
  (for example `CAM-01`). The app prints the borrow date and the due date.
* Choose **2** for the manager menu: list outstanding loans, record a return
  by item ID, mark an item under maintenance, or clear maintenance.
* Choose **3** (or press Ctrl-D) to quit.

### Where the data lives

By default: `equipment-lending/data/equipment.json` (created automatically on
first run). To use a different file:

```
python3 lending.py --data /path/to/equipment.json
# or
LENDING_DATA_FILE=/path/to/equipment.json python3 lending.py
```

### Resetting to the mock data

Delete the data file and start the app again; it is re-seeded with the 10 mock
items:

```
rm -f data/equipment.json
python3 lending.py
```

(On Windows: `del data\equipment.json`.)

### Missing or corrupt data file

* **Missing** file: the app creates it with the 10 mock items and prints a
  note.
* **Corrupt / unreadable** file (bad JSON, wrong shape, unknown status,
  duplicate IDs, unparseable dates): the app copies it to
  `equipment.json.corrupt-<timestamp>`, starts again from the mock data and
  prints a note. It does not crash.

## Self-check

`selfcheck.py` exercises each rule against a **temporary** data file (your real
data file is never touched) and prints one `PASS`/`FAIL` line per check. From
the workspace root:

```
cd equipment-lending
python3 selfcheck.py
```

It exits with status 0 when every check passes and 1 otherwise, and ends with
`RESULT: all checks passed` or a list of the failed checks. The checks cover:
seed data and unique IDs, the available list, the 7-day loan dates, the
two-item limit (including that a refusal changes nothing), maintenance
blocking borrowing, the outstanding/overdue loan list, returns, persistence
across a reload, and recovery from a missing or corrupt data file.

Independent QA evidence (a separate black-box test that drives the real menus)
is in `evidence/` — start with `evidence/QA-REPORT.md`.

## Rules, as implemented

| Rule | Where |
| --- | --- |
| Member sees available items and borrows for 7 days | `available_items()`, `borrow_item()` |
| At most 2 items held per member | `borrow_item()` (`MAX_HELD = 2`) |
| Manager lists outstanding/overdue loans and records returns | `format_loans()`, `is_overdue()`, `return_item()` |
| Manager marks maintenance; maintenance blocks borrowing | `set_maintenance()`, `borrow_item()` |
| State survives restart | `load_state()` / `save_state()` (atomic write) |

## Provisional assumptions

The requester has not yet confirmed the points below (the only replies so far
were about running the tests), so they are **provisional** and easy to change:

1. **No authentication.** Anyone at the keyboard can pick member or manager
   mode. This is a local, single-user tool for a trusted society.
2. **Identity by name string.** A member types their name; the same name
   (case-insensitive, surrounding spaces ignored) is the same member. There is
   no member list or password.
3. **Dates use the local system clock.** "Today" is `date.today()`; a loan
   borrowed today is due 7 days later (borrow date + 7 days).
4. **One loan per item.** An item on loan cannot be borrowed by anyone else
   until the manager records its return.
5. **Maintenance only applies to items that are not on loan.** The manager
   must record the return first; the app refuses otherwise.
6. **Returns are final.** A return closes the loan and deletes it from the
   outstanding list; no loan history is kept (the request only asked for
   outstanding loans).
7. **The 10 mock items are the starting catalogue.** There is no add/edit item
   screen; edit `SEED_ITEMS` in `lending.py` (or the JSON file) to change the
   catalogue.

## Files

```
equipment-lending/
  lending.py         the application (CLI + rules + JSON persistence)
  selfcheck.py       rule-by-rule self-check on a temporary data file
  README.md          this file
  RELEASE-NOTES.md   version, delivered files, rule coverage, evidence pointer
  evidence/          QA evidence: independent test, transcripts, reports
  data/              created on first run; holds equipment.json
```

`data/` does not exist in the delivered package; it appears the first time you
run the app. See `RELEASE-NOTES.md` for the version and the evidence index.

## Known limitations

* Single user at a time; no locking if two copies run against the same file.
* Plain-text JSON with no history/audit trail.
* Overdue items are flagged but not automatically blocked or fined.
