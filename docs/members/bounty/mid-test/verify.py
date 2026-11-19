"""Verify the published course artifacts and their binding to the recorded reviews."""

import hashlib
import json
from pathlib import Path
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parent
PACK = ROOT.parents[3] / "benchmarks/mid-test/pack.json"
TRACE_FILES = ["session-report.json", "session-config.json", "events.jsonl", "transcript.json"]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def load(path):
    return json.loads(path.read_bytes())


def check(condition, message):
    if not condition:
        raise ValueError(message)


def verify(folder):
    review = load(folder / "review.json")
    report = load(folder / "session-report.json")
    provenance = load(folder / "provenance.json")
    stage, = report["stages"]
    check(report["runId"] == review["runId"] and stage["stageId"] == review["stageId"], "review identity")
    check(stage["execution"] == "completed" and review["verdict"] == "passed", "recorded result")
    check(stage == load(folder / "submission.json"), "owner submission")
    rubric = (ROOT / "RUBRIC.md").read_bytes()
    check(review["rubric"] == {"text": rubric.decode(), "sha256": sha(rubric)}, "rubric")
    plan = folder / "plan.json"
    check(sha(plan.read_bytes()) == provenance["planSha256"], "run plan")
    check(load(plan)["packSha256"] == report["packSha256"] == sha(PACK.read_bytes()), "teacher pack")

    files = {p.relative_to(folder / "final").as_posix(): p for p in (folder / "final").rglob("*") if p.is_file()}
    check(set(files) == {a["path"] for a in stage["artifacts"]}, "frozen file list")
    for artifact in stage["artifacts"]:
        data = files[artifact["path"]].read_bytes()
        check(len(data) == artifact["bytes"] and sha(data) == artifact["sha256"], artifact["path"])

    evidence = list(provenance["traceDigests"])
    check([e["path"] for e in evidence] == TRACE_FILES, "trace list")
    check(evidence[0]["hash"] == sha((folder / "session-report.json").read_bytes()), "session report")
    evidence.append({"stage": stage["stageId"], "artifacts": stage["artifacts"],
                     "submissionHash": sha((folder / "submission.json").read_bytes())})
    encoded = json.dumps(evidence, ensure_ascii=False, separators=(",", ":")).encode()
    check(sha(encoded) == review["sessionEvidenceSha256"], "review evidence digest")

    archive = folder / provenance["archive"]
    check(sha(archive.read_bytes()) == provenance["archiveSha256"], "ZIP digest")
    with ZipFile(archive) as package:
        for entry in package.infolist():
            if entry.is_dir():
                continue
            name = entry.filename.removeprefix(archive.stem + "/")
            source = files.get(name, folder / name)
            check(source.is_file() and source.read_bytes() == package.read(entry), entry.filename)
    return report["scenarioId"], stage["stageId"]


if __name__ == "__main__":
    expected = {(s, t) for s in ("software", "newsroom", "fund") for t in ("task-1", "task-2")}
    found = []
    for folder in sorted(ROOT.glob("owned-*")):
        found.append(verify(folder))
        print("OK", *found[-1])
    check(set(found) == expected and len(found) == len(expected), "six reviewed tasks")
