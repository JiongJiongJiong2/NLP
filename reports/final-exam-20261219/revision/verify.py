"""Validate the revision manifest and repeat the focused offline acceptance checks."""

import argparse
import csv
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory


ROOT = Path(__file__).resolve().parent
DELIVERIES = ROOT / "deliveries"


def require(ok, detail):
    if not ok:
        raise ValueError(detail)


def read(relative_path):
    return (DELIVERIES / relative_path).read_text(encoding="utf-8")


def rows(relative_path):
    with (ROOT / relative_path).open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def verify_manifest():
    manifest = rows("manifest.csv")
    actual = {path.relative_to(ROOT).as_posix() for path in DELIVERIES.rglob("*") if path.is_file()}
    require(len(manifest) == len(actual) == 49, "Expected 49 unique delivery files")
    touched = set()
    for entry in manifest:
        name = entry["path"]
        require(name in actual, f"Unknown manifest path: {name}")
        actual.remove(name)
        digest = hashlib.sha256((ROOT / name).read_bytes()).hexdigest()
        require(digest == entry["revision_sha256"], f"Revision hash mismatch: {name}")
        if digest != entry["original_receipt_sha256"]:
            touched.add(name)
    require(not actual, f"Unlisted files: {actual}")
    require(len(touched) == 9, "Expected nine edited files")
    print("Manifest: 49 files verified, 40 match the original receipts, 9 have revision hashes")


def section(text, title):
    headings = list(re.finditer(r"^(#{1,6})[ \t]+(.+)$", text, re.M))
    current = next(i for i, heading in enumerate(headings) if heading[2] == title)
    start = headings[current]
    end = next((h.start() for h in headings[current+1:] if len(h[1]) <= len(start[1])), len(text))
    return text[start.start():end].strip()


def word_range(label, text, low, high):
    count = len(text.split())
    require(low <= count <= high, f"{label}: {count} outside {low}–{high}")
    return count


def verify_content():
    article = read("03/final-article.md")
    short = read("03/final-social-summary.md")
    require("drew 41 responses" in article and
            "Of 7 respondents with a mobility impairment, 5 reported arriving late or missing class" in article and
            "this building this term" in article, "03 C08: missing MOCK 6 counts or scope")
    require("self-selected" in article and "cannot be generalised" in article,
            "03 C09: missing limitations")
    a = word_range("03 article", article, 400, 500)
    s = word_range("03 social", short, 80, 120)
    print(f"03 C08: 41 / 7 / 5 documented in final article; article/social {a}/{s} words")

    analysis = read("05/01_analysis.md")
    client = read("05/proposal_client.md")
    require("may also hold" in analysis and
            "no index methodology, constituents or weights" in analysis and
            "shared names and indirect technology exposure are unverified" in analysis,
            "05 C04: analysis fails to separate holdings from inference")
    require("may hold some of the same companies" in client and
            "Without both funds’ holdings and weights" in client,
            "05 C04: client-facing overlap is not qualified")
    for obsolete in ("market-capitalisation-weighted", "largest US-listed companies", "above 50% but below"):
        require(obsolete not in analysis and obsolete not in client,
                f"05 C04: unsupported claim present: {obsolete}")
    body = "\n".join(line for line in client.splitlines()
                     if not re.match(r"^\||^\*Table|^\*Body word count|^---", line))
    w = word_range("05 client proposal", body, 400, 500)
    stated = re.search(r"\*Body word count: (\d+)", client)
    require(stated and int(stated[1]) == w, "05 C10: reported proposal length differs")
    for tech, broad, cash in ((150000, 300000, 550000), (200000, 499000, 301000)):
        fee = (abs(500000-tech) + abs(300000-broad)) // 1000
        available = cash - fee
        stressed = int((tech+broad) * 0.75) + available
        require(all(f"{value:,}" in client for value in (fee, available, stressed)),
                "05 C06–C08: displayed cost, cash or stress total differs from independent arithmetic")
    print(f"05 C04: analysis and client qualify overlap; allocation and arithmetic retained; client text {w} words")

    cups = read("09/factcheck_reusable_cups.md")
    body = section(cups, "Fact-check")
    short = section(cups, "Social media summary")
    a = word_range("09 full fact-check section", body, 400, 500)
    s = word_range("09 full social section", short, 80, 120)
    require("from 23 uses for the ceramic mug, 61 for cold-washed steel and 121 for hot-washed steel" in short
            and "ties disposables at 60 and 120" in short, "09 C10: threshold or exact tie missing from short post")
    require(all(s in body for s in ("2.8 kg CO2e", "8.4 kg", "6.4 kg", "4.4 kg", "4,000", "self-selected")),
            "09: earlier figure or limitation missing from complete headed section")
    print(f"09 C02/C10: full sections {a}/{s} words; steel ties at 60/120, lower at 61/121")

    clinic = read("10/health_service_briefing.md")
    a = word_range("10 full briefing section", section(clinic, "1. Briefing"), 400, 500)
    s = word_range("10 full social section", section(clinic, "3. Social media post"), 80, 120)
    require(all(s in clinic for s in ("## 2. Fee table", "HKD 60", "HKD 250", "HKD 150", "80%", "90 days", "HKD 2,000")),
            "10: one or more source values missing")
    print(f"10 C02: full briefing/social sections {a}/{s} words")


def run_native(label, directory, interpreter, args, expected):
    env = {"PATH": os.defpath, "PYTHONDONTWRITEBYTECODE": "1",
           "PYTHONIOENCODING": "utf-8"}
    proc = subprocess.run([interpreter, *args], cwd=directory, env=env,
                          capture_output=True, text=True, encoding="utf-8", timeout=90)
    log = proc.stdout + proc.stderr
    if proc.returncode != 0 or expected not in log or re.search(r"\bskipped=\d+", log):
        raise RuntimeError(f"{label}: exit {proc.returncode}\n{log}")
    print(f"{label}: {expected}, exit 0, no skips")


def run_software(interpreters):
    with TemporaryDirectory(prefix="finalexam-revision-") as temp:
        copy = Path(temp)/"deliveries"
        shutil.copytree(DELIVERIES, copy)
        primary = sys.executable
        run_native("01 CLI regression", copy/"01", primary, ["test_evidence.py"], "8/8 checks passed")
        run_native("02 reimbursement regression", copy/"02/reimbursement", primary,
                   ["-m", "unittest", "-q", "test_reimbursement"], "Ran 28 tests")
        for interpreter in interpreters:
            version = subprocess.check_output([interpreter, "--version"], text=True).strip()
            run_native(f"07 C10 README entry ({version})", copy/"07", interpreter,
                       ["test_rules.py"], "Ran 26 tests")
            run_native(f"07 C10 unittest entry ({version})", copy/"07", interpreter,
                       ["-m", "unittest", "-q", "test_rules"], "Ran 26 tests")
            run_native(f"08 C10 discovery ({version})", copy/"08", interpreter,
                       ["-m", "unittest", "discover", "-s", "lost_and_found/tests", "-t", ".", "-v"],
                       "Ran 33 tests")
            run_native(f"08 C10 direct script ({version})", copy/"08", interpreter,
                       ["lost_and_found/tests/test_rules.py"], "Ran 33 tests")


def verify_quality_record():
    checks = rows("checks.csv")
    original_pass = sum(row["original_grade"] == "通过" for row in checks)
    revision_pass = sum(row["revision_grade"] == "通过" for row in checks)
    expected_ids = {(f"{t:02}", f"C{i:02}") for t in range(1, 11) for i in range(1, 11)}
    require(len(checks) == 100 and {(r["task"], r["criterion"]) for r in checks} == expected_ids,
            "Quality register must have 100 unique task/criterion pairs")
    fixed = {(r["task"], r["criterion"]) for r in checks if r["original_grade"] != "通过"}
    require(fixed == {("03","C08"), ("05","C04"), ("07","C10"), ("08","C10"),
                      ("09","C02"), ("09","C10"), ("10","C02")}, "Unexpected original findings")
    require(original_pass == 93 and revision_pass == 100, "Quality results do not reconcile")
    print(f"Review register: original {original_pass}/100; revised {revision_pass}/100")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--python", action="append", default=[],
                        help="Additional Python interpreter for workshop and lost-and-found checks")
    args = parser.parse_args()
    verify_manifest()
    verify_content()
    run_software(dict.fromkeys([sys.executable, *args.python]))
    verify_quality_record()


if __name__ == "__main__":
    main()
