# Student Society Equipment Lending

A small offline application for lending society equipment (cameras,
microphones, projectors, ...). It replaces the chat messages and shared
spreadsheet with one local record of what is available, who has what, and when
it is due back.

Two front ends, same rules and same 10 items:

* **`lending.html` — browser version (recommended).** Double-click the file (or
  open it in any browser). No install, no server, no network. Records are kept
  in the browser's `localStorage`. **This is the version with observed
  evidence** — see §6.
* **`lending.py` — command-line version** for Python 3 (standard library only).
  Records are kept in one local JSON file. Reviewed by reading, not yet
  executed (see §6).

* Storage: one local JSON file, or the browser's `localStorage` — no database,
  no server, no network
* Interface: a browser page, or interactive text menus plus a few flags

---

## 1. Requirements

* **Browser version:** any modern browser (Chrome, Edge, Firefox, Safari). No
  Python, no install, no internet connection.
* **Command-line version:** Python 3.7 or newer (`python3 --version`). Nothing
  else — it imports only `argparse`, `datetime`, `json`, `os` and `sys`.
* No packages to install and no network access in either version.

## 2. Files

| File | Purpose |
| --- | --- |
| `lending.html` | **Browser application** (all rules, both views, persistence). Single file, no dependencies. Open it in a browser. |
| `lending.py` | Command-line application (all rules, menus, persistence). |
| `test_evidence.py` | Automated evidence script; drives the real CLI and prints PASS/FAIL per rule. |
| `evidence.txt` | Observed evidence for the browser version (a real transcript). Running `test_evidence.py` overwrites it with the CLI report. |
| `lending_data.json` | The data file. Created automatically on first run. |
| `README.md` | This file. |

## 3. Running the app

### Browser version (recommended)

1. Open `lending.html` in any modern browser — double-click it, or drag it into
   a browser window. Nothing to install, no server to start, no network needed.
2. **Member tab:** type your name, press *Use this name*, then press
   *Borrow 7 days* on a row of *Available items* (or type an item ID into
   *Borrow by item ID*). Your loans and due dates appear under
   *My current loans*.
3. **Manager tab:** *Outstanding loans* lists every unreturned loan, with
   `OVERDUE by N day(s)` where applicable; *Record return* closes a loan;
   *All items* has *Mark under maintenance* / *End maintenance*.
4. **Reference date (today)** at the top lets you pretend it is another day, so
   overdue loans can be demonstrated without waiting a week. It resets to the
   real system date whenever the page is reloaded.
5. **Reset to 10 mock items** restores the seed catalogue and deletes all loans.

Records are stored in this browser's `localStorage` under the key `lending.v1`,
so they survive closing the tab, reloading and restarting the computer. They are
per browser and per profile: a different browser or a private window starts from
the 10 mock items, and clearing the site's data resets the app.

### Command-line version

From the folder that contains `lending.py`:

```bash
python3 lending.py
```

You will see:

```
=== Student Society Equipment Lending ===
Data file: /path/to/lending_data.json
Today: <your system date>

Main menu
  1) Member menu
  2) Manager menu
  3) Quit
Choose 1-3:
```

The `Today:` line shows your system date. The examples in section 6 pass
`--today 2026-03-02` so that the dates are reproducible.

### Member menu (rules 1 and 2)

Choosing `1` asks for a member name (any name; it is just a label used to
record who holds what), then offers:

```
  1) List available items
  2) Borrow an item (7 days)
  3) My current loans
  4) Back to main menu
```

* `1` prints only items whose status is `available`.
* `2` asks for an item ID (e.g. `CAM-01`) and, if the item is available and the
  member holds fewer than 2 items, records the loan with the borrower name,
  the borrow date and a due date **7 days later**.
* `3` shows that member's open loans, with overdue ones flagged.

### Manager menu (rules 3 and 4)

Choosing `2` on the main menu opens the manager menu:

```
  1) List outstanding loans (overdue flagged)
  2) Record a return
  3) Mark an item under maintenance
  4) Mark an item available again (end maintenance)
  5) List all items
  6) Back to main menu
```

* `1` lists every loan that has not been returned, with borrower, borrow date,
  due date and either `on time` or `OVERDUE by N day(s)`.
* `2` records a return: the loan is closed and the item becomes `available`.
* `3` marks an item `under maintenance`; such items disappear from the member's
  available list and any borrow attempt is refused with a clear message.
* `4` ends maintenance and makes the item available again.

### Non-interactive flags (handy for scripting and checking state)

```bash
python3 lending.py --list                 # print all 10 items with status
python3 lending.py --loans                # print outstanding loans
python3 lending.py --reset                # restore the 10 mock items, delete all loans
python3 lending.py --data /tmp/x.json     # use a different data file
python3 lending.py --today 2026-03-20     # pretend today is this date (testing aid)
```

`--today` exists so overdue loans can be demonstrated without waiting; it only
changes the reference date used for due dates and overdue checks.

## 4. Where the data lives, and how to reset

* Default data file: **`lending_data.json` in the same folder as `lending.py`**.
  The exact path is printed at the top of the app and by `--reset`.
* Override it with `--data PATH` or the environment variable `LENDING_DATA_FILE`.
* The reference date can be overridden with `--today YYYY-MM-DD` or the
  environment variable `LENDING_TODAY` (a testing aid, see below).
* The file is plain JSON (`items` + `loans`) and is rewritten atomically after
  every successful change, so records survive restarts.
* **Reset to the 10 mock items:**

  ```bash
  python3 lending.py --reset
  ```

  This overwrites the data file with the seed catalogue and no loans. You can
  also simply delete `lending_data.json`; the next run recreates it from the
  seed.

## 5. The 10 mock items

| ID | Item | Category | Status at seed |
| --- | --- | --- | --- |
| CAM-01 | Canon EOS 250D DSLR camera | Camera | available |
| CAM-02 | Sony ZV-1 vlogging camera | Camera | available |
| MIC-01 | Rode Wireless GO II mic kit | Microphone | available |
| MIC-02 | Shure SM58 vocal microphone | Microphone | available |
| PRJ-01 | Epson EB-X51 projector | Projector | available |
| PRJ-02 | BenQ MH733 projector | Projector | under maintenance |
| LGT-01 | Godox SL-60W LED video light | Lighting | available |
| TRP-01 | Manfrotto Befree tripod | Tripod | available |
| AUD-01 | Zoom H5 audio recorder | Audio Recorder | available |
| SCR-01 | 100-inch portable projector screen | Screen | available |

Nine items start `available` and one (`PRJ-02`) starts `under maintenance`, so
all three statuses (`available`, `on loan`, `under maintenance`) are visible
from a fresh seed. `on loan` is produced by borrowing.

## 6. Evidence

### Browser version — observed

`evidence.txt` holds the real transcript of `lending.html` being driven in a
Chromium browser: the clicks performed and the text the page actually displayed.
All seven checks passed.

| Check | Observed result |
| --- | --- |
| `SEED` | 10 items, 10 unique IDs, each with a category and status; `PRJ-02` under maintenance at seed |
| `R1` | Available list shown; borrowing `CAM-01` on 2026-03-02 gave "due date 2026-03-09 (7 days)" |
| `R2` | Third borrow refused: "already holds 2 items, which is the maximum of 2"; no loan created |
| `R3` | Manager list showed 2 loans "OVERDUE by 11 day(s)"; recording a return made the item available |
| `R4` | Borrowing `PRJ-01` / `PRJ-02` under maintenance refused; ending maintenance made it borrowable |
| `EDGE` | Unknown ID `XXX-99` refused with a clear message, no crash |
| `PERSIST` | After a page reload the loan (borrower, dates) and the item statuses were still there |

The date arithmetic was also recomputed independently: 2026-03-02 + 7 =
2026-03-09, and 2026-03-20 − 2026-03-09 = 11 days overdue.

### Command-line version — not yet executed

```bash
python3 test_evidence.py
```

The script creates a temporary data file, drives the real CLI as a subprocess
for every scenario, prints `PASS`/`FAIL` per rule, and writes the same report to
`evidence.txt`. It exits with status 0 only if every check passed.

> **`lending.py` has never been executed.** The environment in which this
> package was built had no shell, so `python3 test_evidence.py` could not be run
> and no `PASS`/`FAIL` result for the CLI has been observed. Running the command
> above produces that report (it overwrites `evidence.txt`). Until then, treat
> the CLI as "reviewed by reading, not observed working".

Checks the CLI script performs:

| Check | What it proves |
| --- | --- |
| `ENV` | `lending.py` imports only standard-library modules. |
| `SEED` | Exactly 10 items, 10 unique IDs, each with a name, category and a valid status; no loans at seed; `--reset` also clears a loan that already exists. |
| `R1` | Available list shows `CAM-01` and hides the maintenance item; borrowing sets borrower, borrow date and a due date 7 days later; the member's own "My current loans" view shows the loan. |
| `R2` | A member holding 2 items is refused a third with a "maximum of 2" message; the third item stays available; returning one item frees a slot for a third borrow. |
| `R3` | Manager list shows both loans flagged `OVERDUE`; recording a return makes the item available and removes it from the outstanding list. |
| `R4` | Manager marks `PRJ-01` under maintenance; a borrow attempt is refused and no loan is created; ending maintenance makes the item borrowable again. |
| `EDGE` | Non-existent item, already-on-loan item, returning an item that is not on loan, and invalid menu input are all handled without crashing or side effects. |
| `PERSIST` | Borrow in one process, exit, then a **new** process still reports the loan. |

## 7. Design choices and limitations

**Design choices**

* *Member vs manager* is deliberately simple: the member menu asks for a name
  and the manager menu is a separate top-level option. There is **no password
  or login** — this is a single-user local tool for a small society, and the
  distinction is a convenience, not a security boundary.
* *One JSON file* keeps the whole state inspectable and easy to back up or
  e-mail to the next committee member.
* *Writes are atomic* (write to `lending_data.json.tmp`, then `os.replace`), so
  an interrupted write cannot leave a half-written file.
* *Item IDs are matched case-insensitively* and surrounding spaces are ignored,
  so `cam-01` works as well as `CAM-01`.
* *Check order when borrowing* is: item exists → not under maintenance → not
  already on loan → member under the 2-item limit. This means a maintenance
  item is reported as maintenance even if the member is also at their limit,
  which gives the more useful message.
* *Maintenance cannot be applied to an item that is on loan*; the manager is
  asked to record the return first, so an item can never be both on loan and
  under maintenance.
* *Returned loans are kept* in the JSON with a `returned_date` rather than being
  deleted, so the file is a simple audit trail.

**Limitations**

* No authentication or per-user accounts; anyone who can run the app can use
  the manager menu.
* No concurrency control: two copies of the app editing the same file at the
  same time can overwrite each other. It is designed for one person at a time.
* Dates come from the system clock; there is no timezone handling and no
  reminder/e-mail notification when something is overdue — overdue items are
  only visible in the manager's list.
* The item catalogue is fixed in `lending.py` (`SEED_ITEMS`); there is no
  in-app way to add, edit or delete items. Editing the seed list and running
  `--reset` is the intended way to change it.
* No search, no per-category filter, and no reporting/export beyond the JSON
  file itself.
* The 2-item limit is per member *name string*; `Alice` and `alice` are treated
  as the same member, but `Alice Smith` and `Alice` are different members.
* A corrupt or hand-edited data file is not repaired: `load_data()` calls
  `json.load` without a `try`/`except`, so invalid JSON stops the app with a
  traceback. Restore the file from a backup or run `--reset`.
* Browser version only: records live in one browser profile's `localStorage`,
  so they are not shared between committee members' machines and are lost if
  the browser's site data is cleared. Export/backup is not implemented.
* Browser version only: the reference date is not saved — it returns to the
  real system date on every reload. Loans and item statuses *are* saved.
* Browser version only: the two front ends keep separate records. Data entered
  in `lending.html` does not appear in `lending.py` and vice versa.
