#!/usr/bin/env python3
"""Independent black-box QA for the equipment lending app (written by QA).

This does NOT import the app's functions. It drives the real command-line
program the way a user would: piped keystrokes, one fresh process per
interaction, and a temporary data file. Every check therefore also exercises
a restart, because each run is a new process reading the file from disk.

Run from the equipment-lending folder:

    python3 evidence/qa_verify.py

Exit code 0 = every check passed, 1 = at least one check failed.
Nothing in the app's source is modified; the only files written are inside a
temporary directory that is deleted at the end.
"""

import ast
import json
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import date, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
APP_DIR = os.path.dirname(HERE)
APP = os.path.join(APP_DIR, "lending.py")
PY = sys.executable or "python3"

FAILS = []
CHECKS = [0]


def check(name, ok, detail=""):
    CHECKS[0] += 1
    print(("PASS  " if ok else "FAIL  ") + name)
    if not ok:
        if detail != "":
            print("      detail: " + str(detail)[:3000])
        FAILS.append(name)


def run(keys, data_path, label):
    """Run the app once with piped keystrokes. Returns (exit_code, output)."""
    text = "\n".join(keys) + "\n"
    proc = subprocess.run(
        [PY, APP, "--data", data_path],
        input=text, capture_output=True, text=True, timeout=180, cwd=APP_DIR,
    )
    out = proc.stdout + proc.stderr
    print("\n===== %s =====" % label)
    print("$ python3 lending.py --data %s" % data_path)
    print("  stdin: %r" % text)
    print(out.rstrip())
    print("===== end %s (exit %d) =====\n" % (label, proc.returncode))
    return proc.returncode, out


def load(path):
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def item(state, item_id):
    for row in state["items"]:
        if row["id"] == item_id:
            return row
    return None


def loan(state, item_id):
    for row in state["loans"]:
        if row["item_id"] == item_id:
            return row
    return None


def line_with(text, needle):
    for line in text.splitlines():
        if needle in line:
            return line
    return ""


def main():
    tmp = tempfile.mkdtemp(prefix="qa-lending-")
    data = os.path.join(tmp, "equipment.json")
    today = date.today()
    due = (today + timedelta(days=7)).isoformat()
    print("QA run date (local clock): %s" % today.isoformat())
    print("Temporary data file: %s" % data)
    print("App under test: %s\n" % APP)

    try:
        # ================= RULE 1: available list + 7-day loan ============
        rc, out = run(["1", "Alice", "1", "4", "3"], data,
                      "R1a fresh start: member lists available items")
        check("R1.0 app starts, seeds a data file and exits cleanly",
              rc == 0 and os.path.exists(data) and "created it with 10 mock items" in out,
              "rc=%r exists=%r" % (rc, os.path.exists(data)))
        check("R1.1 available list has 9 items (10 minus the maintenance item)",
              "Available items (9)" in out, out)
        check("R1.2 maintenance item CAM-03 is not in the available list",
              "CAM-03" not in out, out)
        expected_available = ["CAM-01", "CAM-02", "MIC-01", "MIC-02", "MIC-03",
                              "PRJ-01", "PRJ-02", "LGT-01", "TRP-01"]
        missing = [i for i in expected_available if i not in out]
        check("R1.3 all nine borrowable items are listed", not missing, missing)

        rc, out = run(["1", "Alice", "2", "CAM-01", "4", "3"], data,
                      "R1b Alice borrows CAM-01")
        check("R1.4 borrowing an available item succeeds",
              "OK: Borrowed" in out and "CAM-01" in out, out)
        check("R1.5 the confirmation states the due date (today + 7 days)",
              due in out, "expected %s in output" % due)
        state = load(data)
        row = loan(state, "CAM-01")
        check("R1.6 stored loan has borrower, borrow date and due date",
              row is not None and row.get("borrower") == "Alice"
              and row.get("borrow_date") == today.isoformat()
              and row.get("due_date") == due, row)
        check("R1.7 stored loan is exactly 7 days",
              row is not None and
              (date.fromisoformat(row["due_date"]) - date.fromisoformat(row["borrow_date"])).days == 7,
              row)
        check("R1.8 borrowed item is no longer 'available' in the data file",
              item(state, "CAM-01")["status"] == "on loan",
              item(state, "CAM-01"))

        rc, out = run(["1", "Bob", "2", "CAM-01", "4", "3"], data,
                      "R1c Bob tries to borrow the same item")
        check("R1.9 an item already on loan cannot be borrowed again",
              "REFUSED" in out and "already on loan" in out, out)

        # ================= RULE 2: two-item limit =========================
        rc, out = run(["1", "Alice", "2", "MIC-01", "4", "3"], data,
                      "R2a Alice borrows a second item (MIC-01)")
        check("R2.1 a second item can be borrowed", "OK: Borrowed" in out, out)

        before = open(data, "rb").read()
        rc, out = run(["1", "Alice", "2", "PRJ-01", "4", "3"], data,
                      "R2b Alice attempts a third item (PRJ-01)")
        after = open(data, "rb").read()
        refusal = line_with(out, "REFUSED")
        check("R2.2 the third borrow is refused with a clear message",
              "REFUSED" in out and "maximum" in refusal.lower() and "2" in refusal,
              refusal)
        check("R2.3 the refusal names the two items already held",
              "CAM-01" in refusal and "MIC-01" in refusal, refusal)
        check("R2.4 the refusal leaves the data file byte-for-byte unchanged",
              before == after,
              "sizes %d -> %d" % (len(before), len(after)))
        state = load(data)
        check("R2.5 PRJ-01 is still available and Alice still holds exactly 2",
              item(state, "PRJ-01")["status"] == "available"
              and len([l for l in state["loans"] if l["borrower"] == "Alice"]) == 2,
              state["loans"])

        # ================= RULE 3: outstanding / overdue / returns ========
        rc, out = run(["2", "1", "6", "3"], data,
                      "R3a manager lists outstanding loans")
        check("R3.1 outstanding list shows both loans with borrower and dates",
              "Outstanding loans (2)" in out and "CAM-01" in out
              and "MIC-01" in out and "Alice" in out and due in out, out)
        check("R3.2 no loan is flagged OVERDUE while its due date is in the future",
              "OVERDUE" not in out, out)

        overdue_path = os.path.join(tmp, "overdue-copy.json")
        shutil.copyfile(data, overdue_path)
        edited = load(overdue_path)
        past = (today - timedelta(days=2)).isoformat()
        for row in edited["loans"]:
            if row["item_id"] == "CAM-01":
                row["due_date"] = past
        with open(overdue_path, "w", encoding="utf-8") as handle:
            json.dump(edited, handle, indent=2)
        print("(edited a COPY of the data file: %s, CAM-01 due_date -> %s)\n"
              % (overdue_path, past))

        rc, out = run(["2", "1", "6", "3"], overdue_path,
                      "R3b manager lists loans with CAM-01 due date in the past")
        cam_line = line_with(out, "CAM-01")
        mic_line = line_with(out, "MIC-01")
        check("R3.3 the past-due loan is flagged OVERDUE",
              "OVERDUE" in cam_line, cam_line)
        check("R3.4 the not-yet-due loan is not flagged",
              "OVERDUE" not in mic_line, mic_line)
        check("R3.5 exactly one loan is flagged OVERDUE",
              out.count("OVERDUE") == 1, out.count("OVERDUE"))

        rc, out = run(["2", "2", "CAM-01", "6", "3"], overdue_path,
                      "R3c manager records the return of the overdue CAM-01")
        check("R3.6 recording the return succeeds and notes it was late",
              "OK: Returned" in out and "late" in out, out)
        state = load(overdue_path)
        check("R3.7 the returned item is free again (status available, loan gone)",
              item(state, "CAM-01")["status"] == "available"
              and loan(state, "CAM-01") is None, state["loans"])
        rc, out = run(["1", "Bob", "1", "4", "3"], overdue_path,
                      "R3d another member lists available items after the return")
        check("R3.8 the returned item is back in the available list",
              "CAM-01" in out and "MIC-01" not in out, out)
        rc, out = run(["2", "2", "CAM-01", "6", "3"], overdue_path,
                      "R3e manager tries to return CAM-01 a second time")
        check("R3.9 returning an item that is not on loan is refused",
              "REFUSED" in out and "not on loan" in out, out)

        # ================= RULE 4: maintenance blocks borrowing ===========
        rc, out = run(["2", "3", "PRJ-02", "6", "3"], data,
                      "R4a manager marks PRJ-02 under maintenance")
        check("R4.1 marking an item under maintenance succeeds",
              "OK:" in out and "under maintenance" in out, out)
        state = load(data)
        check("R4.2 the data file records status 'under maintenance'",
              item(state, "PRJ-02")["status"] == "under maintenance",
              item(state, "PRJ-02"))
        rc, out = run(["1", "Carol", "1", "4", "3"], data,
                      "R4b member lists available items")
        expected = len([i for i in load(data)["items"] if i["status"] == "available"])
        check("R4.3 the maintenance item is removed from the available list",
              "PRJ-02" not in out
              and ("Available items (%d)" % expected) in out, out)
        rc, out = run(["1", "Carol", "2", "PRJ-02", "4", "3"], data,
                      "R4c Carol tries to borrow the maintenance item")
        check("R4.4 borrowing a maintenance item is refused",
              "REFUSED" in out and "maintenance" in out, out)
        state = load(data)
        check("R4.5 the refused borrow created no loan",
              loan(state, "PRJ-02") is None, state["loans"])
        rc, out = run(["2", "4", "PRJ-02", "6", "3"], data,
                      "R4d manager clears the maintenance mark")
        check("R4.6 clearing maintenance succeeds",
              "OK:" in out and "available again" in out, out)
        rc, out = run(["1", "Carol", "1", "4", "3"], data,
                      "R4e member lists available items again")
        expected = len([i for i in load(data)["items"] if i["status"] == "available"])
        check("R4.7 the restored item is back in the available list",
              "PRJ-02" in out
              and ("Available items (%d)" % expected) in out, out)
        rc, out = run(["1", "Carol", "2", "PRJ-02", "4", "3"], data,
                      "R4f Carol borrows the restored item")
        check("R4.8 the restored item can now be borrowed",
              "OK: Borrowed" in out, out)

        # ================= PERSISTENCE across restarts ====================
        # Every run above was already a separate process; these checks read
        # the state back in yet another fresh process.
        rc, out = run(["1", "Alice", "3", "4", "3"], data,
                      "R5a restart: Alice checks her own loans")
        check("R5.1 Alice's two loans survive the restart",
              "Your outstanding loans (2 of max 2)" in out
              and "CAM-01" in out and "MIC-01" in out, out)
        rc, out = run(["2", "1", "6", "3"], data,
                      "R5b restart: manager lists outstanding loans")
        check("R5.2 all three loans survive the restart",
              "Outstanding loans (3)" in out, out)
        rc, out = run(["2", "5", "6", "3"], data,
                      "R5c restart: manager lists all items")
        cam03 = line_with(out, "CAM-03")
        check("R5.3 the seeded maintenance mark on CAM-03 survives the restart",
              "under maintenance" in cam03, cam03)
        prj02 = line_with(out, "PRJ-02")
        check("R5.4 the loan taken in R4f survives the restart",
              "on loan" in prj02, prj02)

        # Default data location, tested on a throwaway copy of the app so the
        # real project folder is not touched.
        copy_dir = os.path.join(tmp, "appcopy")
        os.makedirs(copy_dir)
        shutil.copyfile(APP, os.path.join(copy_dir, "lending.py"))
        proc = subprocess.run([PY, "lending.py"], input="3\n", capture_output=True,
                              text=True, timeout=180, cwd=copy_dir)
        default_file = os.path.join(copy_dir, "data", "equipment.json")
        check("R5.5 with no --data flag the app creates data/equipment.json next to itself",
              os.path.exists(default_file)
              and len(load(default_file)["items"]) == 10,
              proc.stdout + proc.stderr)

        # ================= OFFLINE / STDLIB ONLY ==========================
        with open(APP, encoding="utf-8") as handle:
            src = handle.read()
        tree = ast.parse(src)
        imported = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    imported.add(alias.name.split(".")[0])
            elif isinstance(node, ast.ImportFrom):
                if node.level == 0 and node.module:
                    imported.add(node.module.split(".")[0])
        stdlib = set(getattr(sys, "stdlib_module_names", ()))
        if not stdlib:  # Python < 3.10 has no sys.stdlib_module_names
            stdlib = set("""json os shutil sys datetime tempfile ast subprocess re
                time pathlib csv argparse collections itertools math typing
                unittest io copy hashlib uuid logging traceback platform getpass
                calendar enum dataclasses functools operator abc contextlib
                warnings signal threading queue sqlite3 pickle random string glob
                fnmatch stat errno locale codecs unicodedata difflib pprint types
                inspect importlib runpy configparser hmac secrets struct array
                bisect heapq weakref copyreg shelve marshal dbm sched select
                selectors mmap ctypes multiprocessing concurrent asyncio socket
                ssl ipaddress http urllib ftplib poplib imaplib nntplib smtplib
                telnetlib xmlrpc html xml webbrowser wsgiref email mailbox
                mimetypes base64 binascii quopri uu tarfile zipfile gzip bz2 lzma
                zlib zipimport pkgutil modulefinder sysconfig builtins __future__
                gc atexit code codeop pydoc doctest readline rlcompleter tty pty
                fcntl termios pipes resource syslog optparse getopt cmd shlex
                filecmp fileinput linecache statistics numbers decimal fractions
                cmath timeit cProfile profile pstats tracemalloc faulthandler pdb
                venv zipapp netrc xdrlib plistlib test tkinter turtle curses""".split())
        print("imports found in lending.py: %s" % sorted(imported))
        check("R6.1 every import in lending.py is a standard-library module",
              imported <= stdlib, sorted(imported - stdlib))
        network_modules = {"socket", "ssl", "urllib", "http", "ftplib", "smtplib",
                           "telnetlib", "xmlrpc", "asyncio", "requests", "httpx",
                           "aiohttp", "urllib3", "webbrowser"}
        check("R6.2 no network-capable module is imported",
              not (imported & network_modules), sorted(imported & network_modules))
        tokens = ["socket", "urllib", "http://", "https://", "urlopen", "requests.",
                  "smtplib", "ftplib", "telnet", "xmlrpc", "subprocess", "curl ",
                  "wget ", "pip install", "import pip"]
        found = [t for t in tokens if t in src]
        check("R6.3 no network or package-install tokens appear in the source",
              not found, found)
        with open(os.path.join(APP_DIR, "selfcheck.py"), encoding="utf-8") as handle:
            sc_src = handle.read()
        sc_imported = set()
        for node in ast.walk(ast.parse(sc_src)):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    sc_imported.add(alias.name.split(".")[0])
            elif isinstance(node, ast.ImportFrom):
                if node.level == 0 and node.module:
                    sc_imported.add(node.module.split(".")[0])
        print("imports found in selfcheck.py: %s" % sorted(sc_imported))
        check("R6.4 selfcheck.py imports only the standard library plus the local app",
              sc_imported <= (stdlib | {"lending"}), sorted(sc_imported - stdlib - {"lending"}))

        # ================= data hygiene ===================================
        project_data = os.path.join(APP_DIR, "data", "equipment.json")
        print("\n(project data file %s: %s)"
              % (project_data, "exists" if os.path.exists(project_data) else "absent"))
        check("R7.1 the QA run kept all of its state inside the temporary folder",
              os.path.abspath(data).startswith(os.path.abspath(tmp)))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    print("")
    print("checks run: %d, failed: %d" % (CHECKS[0], len(FAILS)))
    if FAILS:
        print("RESULT: FAIL")
        for name in FAILS:
            print("  - " + name)
        return 1
    print("RESULT: PASS (all checks passed)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
