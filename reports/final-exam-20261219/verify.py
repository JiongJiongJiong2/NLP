from collections import Counter
from pathlib import Path
import csv
import hashlib

root = Path(__file__).resolve().parent

def load(name):
    with (root / name).open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))

def check(condition, label):
    if not condition:
        raise ValueError(label)

runs = load("runs.csv")
checks = load("checks.csv")
receipts = load("receipts.csv")
selected = {}
for phase, count, successes, calls in [("initial", 10, 6, 754), ("retry", 4, 4, 501)]:
    group = [r for r in runs if r["round"] == phase]
    check(len(group) == len({r["task"] for r in group}) == count, phase)
    check(sum(int(r["model_calls"]) for r in group) == calls, phase)
    ok = [r for r in group if r["status"] == "success" and r["receipt_event"]]
    check(len(ok) == successes, phase)
    for r in ok:
        selected[r["task"]] = r

ids = {f"{i:02}" for i in range(1, 11)}
check(len(runs) == 14 and set(selected) == ids, "coverage")
check({r["task"] for r in runs if r["round"] == "retry"} ==
      {r["task"] for r in runs if r["status"] != "success"}, "retry selection")
for task in ids:
    check(len({r["task_sha256"] for r in runs if r["task"] == task}) == 1, task)
    check({r["criterion"] for r in checks if r["task"] == task} ==
          {f"C{i:02}" for i in range(1, 11)}, task)
    check(sum(r["task"] == task for r in receipts) == int(selected[task]["files"]), task)
check(Counter(r["grade"] for r in checks) == {"通过": 93, "部分": 5, "未过": 2}, "review")
check(len(receipts) == len({r["path"] for r in receipts}) == 49, "file count")
for r in receipts:
    s = selected[r["task"]]
    check(all(r[k] == s[k] for k in ("run_id", "receipt_event")), r["path"])
    file = root / r["path"]
    check(file.resolve().is_relative_to(root / "deliveries" / r["task"]), r["path"])
    check(hashlib.sha256(file.read_bytes()).hexdigest() == r["sha256"], r["path"])
print("OK: 14 runs, 10 selected deliveries, 49 hashes, 93/100 checks passed")
