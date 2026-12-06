"""Audit existing traces and copy only outputs covered by the native delivery record."""
from collections import Counter
from hashlib import sha256
from pathlib import Path
import json
import re
import shutil

here = Path(__file__).resolve().parent
root = here.parents[3] / "runs" / "final-clinic-20261207"

def load(path):
    return json.loads(path.read_bytes())

def fingerprint(path):
    return sha256(path.read_bytes()).hexdigest()

def text_stats_arguments(paths):
    for path in paths:
        tool_calls = {}
        for line in path.read_text(encoding="utf-8").splitlines():
            if not line.startswith("data:") or line.endswith("[DONE]"):
                continue
            try:
                event = json.loads(line[5:].strip())
            except json.JSONDecodeError:
                continue
            for choice in event.get("choices", []):
                for call in (choice.get("delta") or {}).get("tool_calls") or []:
                    function = call.get("function") or {}
                    item = tool_calls.setdefault(call.get("index", 0), ["", ""])
                    item[0] += function.get("name") or ""
                    item[1] += function.get("arguments") or ""
        for name, arguments in tool_calls.values():
            if name == "text_stats":
                try:
                    yield path.name, json.loads(arguments)["text"]
                except (ValueError, KeyError):
                    continue

def section_matches(name, content, measured):
    """Match an actual native measurement to a full file or complete Markdown section."""
    value = measured.strip()
    if value == content.strip():
        return [{"file": name, "match": "full text excluding outer whitespace"}]
    headings = list(re.finditer(r"^(#{1,6})\s+(.+)$", content, re.M))
    for index, heading in enumerate(headings):
        end = next((h.start() for h in headings[index+1:] if len(h[1]) <= len(heading[1])), len(content))
        if content[heading.start():end].strip() == value:
            return [{"file": name, "match": "complete headed section", "heading": heading[2]}]
    return [{"file": name, "match": "contiguous passage"}] if value and value in content else []


def reservations(run, kind):
    return sum(p.read_text(encoding="utf8") == run.name for p in (root / "ledger").glob(kind + "-*"))


output = []
for settings_path in sorted(root.glob("*/settings.json")):
    run = settings_path.parent
    settings = load(settings_path)
    path = run / "result.json"
    if path.is_file():
        result = load(path)
    elif run.name == "audit-repeat-29340232":
        # Shell session 11267 exited 1 before producing a terminal run result.
        result = {"arm": settings["arm"], "status": "interrupted before native delivery",
                  "logical": reservations(run, "logical"), "wireAttempts": reservations(run, "http")}
    else:
        raise RuntimeError("Wait for a terminal run or document the interruption: " + run.name)
    events = [json.loads(line) for line in (run / "events.jsonl").read_bytes().splitlines()]
    assert all(e["sequence"] == i for i, e in enumerate(events, 1))
    assert sum(e["type"] == "runtime.model_call_started" for e in events) == result["logical"]
    assert reservations(run, "http") == result["wireAttempts"]
    locked = settings["locked"]
    audit_snapshot = run / "workspace" / "submission"
    if audit_snapshot.is_dir():
        for filename, expected in locked.items():
            assert fingerprint(audit_snapshot / filename) == expected
    deliveries = [e for e in events if e["type"] == "member.soleil.blackboard.delivered"]
    sources = sorted(run.glob("http-*.response.txt"))
    report = {
        "run": run.name, "arm": result["arm"], "status": result["status"],
        "logical": result["logical"], "httpAttempts": result["wireAttempts"], "responseBodies": len(sources),
        "elapsedMs": result.get("elapsedMs"), "usage": result.get("usage"),
        "events": len(events), "eventSha256": fingerprint(run / "events.jsonl"),
        "archivePath": "runs/final-clinic-20261207/" + run.name,
        "runnerSha256":fingerprint(run / "runner.mjs"), "settingsSha256":fingerprint(settings_path),
        "originalConfigSha256":settings["configDigest"],"engineSha256":settings["engineDigest"],
        "packageSnapshotSha256":settings["packageDigest"],"rubricSha256":settings["rubricDigest"],
        "frozenInputHashes":locked,"contextWindow":settings["contextWindow"],
        "rootTaskFileSha256":fingerprint(run / "tasks.json"),
        "toolStarts": dict(Counter(e["data"]["toolName"] for e in events if e["type"] == "pi.tool_execution_start")),
        "rawResponseDigests": {p.name: fingerprint(p) for p in sources},
        "blockedExternalRequests": (run / "blocked-external.jsonl").exists(),
        "actorSegments": [
            [e["sequence"],e.get("agentId"),e["type"],e.get("taskId")]
            for e in events if e["type"] in ("task.started","task.completed","task.failed")
        ],
        "writtenVersions": [
            {"sequence":e["sequence"],"agent":e.get("agentId"),"task":e.get("taskId"),**e["data"]}
            for e in events if e["type"] == "member.soleil.blackboard.artifact_saved"
        ],
        "reviewEvents": [],
        "contextActions":dict(Counter(e["type"].split(".")[-1] for e in events if e["type"].startswith("member.soleil.context."))),
    }
    if (run / "workspace.memory.json").exists():
        memory = load(run / "workspace.memory.json")
        report["memoryEntryIds"] = [item["id"] for item in memory.get("entries",[])]
    for e in events:
        if e["type"] != "member.soleil.fusion.review":
            continue
        receipt = e["data"]["receipt"]
        finding = receipt.get("finding") or {}
        if not isinstance(finding, dict):
            finding = {}
        report["reviewEvents"].append({
            "sequence":e["sequence"],"agent":e.get("agentId"),"task":e.get("taskId"),
            "kind":receipt.get("kind"),"toolCallId":e["data"].get("toolCallId"),
            **{k:finding[k] for k in ("findingId","artifact","producerId","reviewerId","status") if k in finding}
        })
    role_records = run / "role-visibility.jsonl"
    if role_records.exists():
        original_tasks = here.parents[3] / "output/final-report-sources/campus-clinic/tasks.json"
        package = load(original_tasks)[0]["prompt"]
        teacher_blocks = re.findall(r"^```text\n(.*?)\n```",package,flags=re.M|re.S)
        assert len(teacher_blocks)==5
        sent = load(run / "tasks.json")[0]["prompt"]
        assert sent == teacher_blocks[-1]
        role_ids = ["chief_editor","reporter","fact_checker","editor"]
        assert {key:sha256(value.encode()).hexdigest() for key,value in zip(role_ids,teacher_blocks[:4])} == settings["strictPackageInput"]["rolePromptSha256"]
        assert sha256(sent.encode()).hexdigest() == settings["strictPackageInput"]["taskBodySha256"]
        exposures = []
        for line in role_records.read_bytes().splitlines():
            req = json.loads(line)
            visibility = req["visibility"]
            own = [role for msg in visibility if msg["author"] == "system" for role in msg["prompts"]]
            assert len(own)==1
            extras = sorted({role for msg in visibility if msg["author"] != "system" for role in msg["prompts"] if role != own[0]})
            exposures.append({"request":req["http"],"systemRole":own[0],"otherFullRolePrompts":extras,
                              "readmeSeen":any(msg["readmeHeading"] for msg in visibility)})
        report["protocolInput"] = settings["strictPackageInput"]
        report["roleVisibility"] = exposures
    if (run / "clarifications.jsonl").exists():
        report["clarifications"] = [json.loads(line) for line in (run / "clarifications.jsonl").read_bytes().splitlines()]
    if deliveries:
        delivered = deliveries[-1]
        report["delivery"] = {k: delivered[k] for k in ("sequence", "agentId", "taskId")}
        report["delivery"]["files"] = delivered["data"]["files"]
        frozen = run / "frozen-submission"
        if not frozen.exists():
            raise RuntimeError("First run freeze.py on " + run.name)
        for entry in report["delivery"]["files"]:
            raw = frozen / entry["path"]
            assert fingerprint(raw) == entry["sha256"]
            out = here / "outputs" / run.name / entry["path"]
            out.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(raw, out)
    if audit_snapshot.is_dir():
        artifacts = {str(p.relative_to(audit_snapshot).as_posix()): p.read_text(encoding="utf-8")
                     for p in audit_snapshot.rglob("*") if p.is_file()}
        report["reviewedHashes"] = locked
        report["textStatsInputMatches"] = []
        for source, value in text_stats_arguments(sources):
            matches = []
            for name, artifact in artifacts.items():
                matches.extend(section_matches(name, artifact, value))
            report["textStatsInputMatches"].append({
                "response":source, "words":len(value.split()), "matches":matches,
            })
    output.append(report)

summary = {
    "rubricSha256":fingerprint(here / "rubric.json"),
    "aggregateLogical":sum(r["logical"] for r in output),
    "aggregateHttpAttempts":sum(r["httpAttempts"] for r in output),
    "aggregateResponses":sum(r["responseBodies"] for r in output),
    "runs":output,
}
assert summary["aggregateLogical"] == len(list((root / "ledger").glob("logical-*")))
assert summary["aggregateHttpAttempts"] == len(list((root / "ledger").glob("http-*")))
(here / "results.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n",encoding="utf8")
print(len(output), "attempts,", summary["aggregateLogical"], "logical,", summary["aggregateHttpAttempts"], "HTTP")
