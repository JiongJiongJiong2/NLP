# Lost-and-Found Log (student society)

A small, fully **local** lost-and-found log. It runs offline, uses **only the
Python standard library** (no `pip install`, no network calls, no external
services), and stores everything in a single **SQLite** file so records survive
restarts.

## Requirements

* Python 3.8 or newer. The code uses only `sqlite3`, `argparse`, `pathlib`,
  `unittest` and `subprocess` from the standard library. (Python 3.8 is the
  minimum the syntax targets; the suite has not yet been run on any version —
  see "Evidence status" below.)
* Nothing else. No internet connection is needed at any point.

## File layout

```
lost_and_found/
├── __init__.py          package marker
├── __main__.py          entry point for `python3 -m lost_and_found`
├── cli.py               command-line interface + interactive menu
├── service.py           the four business rules
├── store.py             SQLite persistence layer (schema, seed, queries)
├── seed_data.py         the ten deterministic mock items
├── tests/
│   ├── __init__.py
│   └── test_rules.py    end-to-end evidence for every rule + persistence
├── data/                created on first run; holds lost_and_found.db
├── README.md            this file
├── VERIFICATION.md      independent QA report (static review)
└── DELIVERY.md          delivery note: scope, evidence status, limitations
```

## Run the application

From the directory that contains the `lost_and_found/` folder:

```bash
# Interactive menu (recommended for a quick look)
python3 -m lost_and_found

# One-shot commands
python3 -m lost_and_found list
python3 -m lost_and_found list --status stored
python3 -m lost_and_found show LF-001
```

The database is created automatically at `lost_and_found/data/lost_and_found.db`
and seeded with the ten mock items the first time it is used.

### Member commands

```bash
# Rule 1: file a claim on a stored item
python3 -m lost_and_found claim LF-001 --member alice

# Rule 1: see the status of your claims (PENDING / ACCEPTED / REJECTED)
python3 -m lost_and_found my-claims --member alice
python3 -m lost_and_found claim-status 1
```

### Organizer commands

```bash
# Pending claims + flagged conflicts (Rule 2)
python3 -m lost_and_found organizer

# Rule 3: accept / reject a claim
python3 -m lost_and_found accept 1
python3 -m lost_and_found reject 2 --reason "no proof of ownership"

# Rule 4: dispose of a stored item
python3 -m lost_and_found dispose LF-003
```

### Reset the mock data

```bash
# Wipe all items and claims, then reload the ten mock items deterministically
python3 -m lost_and_found reset --yes

# Load the mock items only if the database is empty
python3 -m lost_and_found seed
```

`reset` always produces exactly the same ten items (same IDs, dates,
descriptions and statuses), so demos are repeatable.

### Using a different database file

```bash
python3 -m lost_and_found --db /tmp/demo.db list
# or
LOST_AND_FOUND_DB=/tmp/demo.db python3 -m lost_and_found list
```

## The ten mock items

| ID     | Category   | Date found | Status   | Description (all marked MOCK ITEM) |
|--------|------------|------------|----------|------------------------------------|
| LF-001 | electronics| 2026-09-02 | stored   | Black wireless earbuds in a scuffed charging case |
| LF-002 | clothing   | 2026-09-03 | stored   | Navy blue hoodie, size M, society logo |
| LF-003 | stationery | 2026-09-05 | stored   | Green A5 notebook with graph paper |
| LF-004 | keys       | 2026-09-08 | stored   | Keyring with two brass keys, red tag |
| LF-005 | bottle     | 2026-09-09 | stored   | Stainless steel water bottle, dented lid |
| LF-006 | documents  | 2026-09-11 | stored   | Plastic folder with lecture handouts |
| LF-007 | electronics| 2026-09-12 | stored   | USB-C phone charger, frayed cable |
| LF-008 | accessories| 2026-09-15 | stored   | Silver analogue wristwatch, cracked strap |
| LF-009 | clothing   | 2026-08-28 | returned | Grey scarf, already collected |
| LF-010 | stationery | 2026-08-21 | disposed | Broken plastic ruler, thrown away |

## How the rules are implemented

| Rule | Behaviour | Where |
|------|-----------|-------|
| 1 | A member files a claim on a `stored` item; the claim becomes `pending` and the item becomes `claim_pending`. `my-claims` / `claim-status` show `pending`, `accepted` or `rejected`. | `service.LostAndFound.file_claim`, `member_claims`, `claim_status` |
| 2 | A second member claiming an item that already has a pending claim creates a **conflict record**. Nothing is decided: both claims stay `pending`, the item stays `claim_pending`, and the conflict appears in `organizer`. | `service.LostAndFound.file_claim` + `organizer_view` |
| 3 | The organizer accepts or rejects a pending claim. Accepting sets the claim to `accepted`, the item to `returned`, and rejects (voids) every other pending claim on that item. A partial unique index in SQLite makes "at most one accepted claim per item" a database guarantee. Rejecting returns the item to `stored` when no pending claim remains. | `service.LostAndFound.accept_claim`, `reject_claim`; `store.SCHEMA` |
| 4 | The organizer can dispose of a `stored` item. `returned` and `disposed` items refuse new claims with a clear error, e.g. `Item LF-010 is disposed and accepts no new claims.` | `service.LostAndFound.dispose_item`, `file_claim` |

## Run the evidence script

The evidence suite uses `unittest` only and runs against a **temporary
database**, so it never touches your real data.

```bash
# From the directory that contains the lost_and_found/ folder:
python3 -m unittest discover -s lost_and_found/tests -t . -v
```

or, equivalently:

```bash
python3 lost_and_found/tests/test_rules.py
```

What it covers:

* seed data: ten items, unique IDs, category / date / description / valid status
* **Rule 1**: claim on a stored item is `pending` and visible to the member;
  accepted and rejected statuses are visible too
* **Rule 2**: a second member's claim is flagged as a conflict, both claims stay
  pending, the item stays `claim_pending`, and the conflict is visible in the
  organizer view (nothing is auto-decided)
* **Rule 3**: accepting marks the item `returned`, voids the other claim, and
  leaves exactly one accepted claim; a second accept is refused; rejecting
  returns the item to `stored`
* **Rule 4**: disposing a stored item works; claims on `returned` and `disposed`
  items are refused with a clear message; disposing an item with a pending claim
  is refused
* **Persistence**: the store is closed and reopened on the same file and all
  items, claims and conflicts are still there
* **CLI**: the real `python3 -m lost_and_found ...` entry point is exercised in a
  subprocess (list, claim, conflict, organizer view, refused claim)
* **Offline/stdlib-only**: the package source is scanned to prove no third-party
  or network imports

## Evidence status (important)

The evidence suite above is complete and self-contained, but **it was not
executed in the environment where this code was written**: that environment
provided file, browser and calculation tools only, with no shell or Python
interpreter. No test output is claimed here, and none should be inferred.

To produce the evidence, run the command in "Run the evidence script" above on
any machine with Python 3.8+ (no packages needed). The expected result is a
`unittest` run in which every test reports `ok` and the final line reads
`OK`. If any test fails, the failure message names the rule that broke.

## Notes and limitations

* There is no authentication: a member simply types a name or ID. The requester
  asked for "a simple local application", so name/ID entry was chosen as the
  simplest thing that works; it is not a security control.
* The organizer role is not protected either; anyone using the CLI can run the
  organizer commands. This is a single-user local tool.
* One member cannot hold two pending claims on the same item (a clear error is
  shown); this prevents accidental duplicates.
* An item with a pending claim cannot be disposed of until the claim is accepted
  or rejected, so a claim is never silently lost.
* **Defect D1 (fixed):** with three or more claims on one item, rejecting one of
  them used to leave stale rows in the organizer view's CONFLICTS section, which
  overstated the open-conflict count and printed a "both claims pending" line
  that could be false. `reject_claim` now closes every conflict row that names
  the rejected claim (`store.resolve_conflicts_for_claim`), `organizer_view`
  ignores any row whose claims are not both pending, and the CLI prints the real
  statuses. Regression tests:
  `test_reject_one_of_three_clears_only_its_own_conflicts` and
  `test_cli_organizer_reports_real_claim_statuses`. The original report is in
  `VERIFICATION.md` §10 and `DELIVERY.md` §9.

See `DELIVERY.md` for the delivery note (scope, evidence status, limitations) and
`VERIFICATION.md` for the independent static review.
