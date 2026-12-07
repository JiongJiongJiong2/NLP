"""Match the supplied final package and Downloads copies to the recorded in-class run."""

import argparse
from collections import Counter
from datetime import datetime
from hashlib import sha256
import json
from pathlib import Path
from zipfile import ZipFile


HERE = Path(__file__).resolve().parent
RUN = HERE.parents[3] / "output/final-report-sources/campus-clinic"
INPUTS = ("README.md", "01_role_initialization.md", "02_task.md")
DOWNLOADS = ("fee_table.md", "social_post.md", "source_fact_sheet.md", "social_post (1).md")
REQUIRED = ("briefing.md", "fee_table.md", "social_post.md")


def identity(data):
    return {"bytes": len(data), "sha256": sha256(data).hexdigest()}


def load_run():
    events = [json.loads(line) for line in (RUN / "events.jsonl").read_bytes().splitlines()]
    report = json.loads((RUN / "report.json").read_bytes())
    if any(e["sequence"] != n or e["runId"] != report["runId"] for n, e in enumerate(events, 1)):
        raise ValueError("Mixed or incomplete trace")
    submission, = (e for e in events if e["type"] == "member.soleil.blackboard.delivered")
    return events, report, submission


def trace_measures(events, report, submission):
    run_start, = (e for e in events if e["type"] == "run.started")
    planning, = (e for e in events if e["type"] == "member.soleil.blackboard.planning")
    delivered = datetime.fromisoformat(submission["timestamp"])

    def to_receipt_ms(timestamp):
        return round((delivered - datetime.fromisoformat(timestamp)).total_seconds() * 1000)

    durable = {"memory_search": [], "memory_write": []}
    kinds = Counter()
    publications = []
    lookups = []
    calculations = {}
    accepted = []
    rejected = []
    for event in events:
        kind, data = event["type"], event["data"]
        marker = {"sequence": event["sequence"], "agent": event.get("agentId")}
        if kind == "pi.tool_execution_start" and data["toolName"] in durable:
            durable[data["toolName"]].append(marker)
        elif kind == "member.soleil.context.published":
            kinds[data["kind"]] += 1
            publications.append({**marker, "entryId": data["entryId"], "kind": data["kind"]})
        elif kind == "member.soleil.context.lookup":
            lookup = {**marker, "entryIds": data["entryIds"]}
            if "observationId" in data:
                lookup["observationId"] = data["observationId"]
            lookups.append(lookup)
        elif kind == "member.soleil.fusion.calculation":
            receipt = data["receipt"]
            calculations[data["toolCallId"]] = {
                **marker, "artifact": receipt["reviewArtifact"], "sha256": receipt["artifactSha256"],
                "inputs": receipt["inputs"], "steps": receipt["steps"],
            }
        elif kind == "member.soleil.fusion.check":
            receipt = data["receipt"]
            if receipt.get("recorded") is True:
                evidence = calculations[receipt["evidenceCallId"]]
                if receipt["evidenceTool"] != "verify_calculation" or evidence["agent"] != event["agentId"]:
                    raise ValueError("Unexpected evidence type or author on a registered classroom check")
                accepted.append({**marker, "check": receipt["check"], "outcome": receipt["outcome"],
                                 "evidenceCallId": receipt["evidenceCallId"], "evidenceTool": receipt["evidenceTool"],
                                 "evidence": evidence})
            elif receipt.get("status") == "failed":
                rejected.append({**marker, "error": receipt["error"]})
            else:
                raise ValueError("Unrecognized classroom check receipt")
    check_starts = sum(e["type"] == "pi.tool_execution_start" and e["data"]["toolName"] == "review_record_check"
                       for e in events)
    if check_starts != len(accepted) + len(rejected):
        raise ValueError("Check registrations do not account for the tool calls")
    return {
        "deliveryTiming": {
            "reportStartedAt": report["startedAt"], "runStartedEvent": run_start["sequence"],
            "planningEvent": planning["sequence"], "deliveryEvent": submission["sequence"],
            "reportStartToReceiptMs": to_receipt_ms(report["startedAt"]),
            "runStartedEventToReceiptMs": to_receipt_ms(run_start["timestamp"]),
            "planningToReceiptMs": to_receipt_ms(planning["timestamp"]),
            "reportedTotalElapsedMs": report["elapsedMs"],
        },
        "onsiteMemory": {
            "durableToolStarts": durable, "contextPublicationsByKind": dict(sorted(kinds.items())),
            "contextPublications": publications, "contextLookups": lookups,
        },
        "checkRegistrations": {
            "attempts": check_starts, "recorded": len(accepted), "rejected": len(rejected),
            "recordedReceipts": accepted, "rejectedReceipts": rejected,
        },
    }


def verify(downloads):
    archive = HERE / "nlp-final-test.zip" if downloads is None else downloads / "nlp final test.zip"
    task, = json.loads((RUN / "tasks.json").read_bytes())
    members = {}
    texts = []
    with ZipFile(archive) as package:
        if sorted(package.namelist()) != sorted(INPUTS):
            raise ValueError("Unexpected final package members")
        for name in INPUTS:
            raw = package.read(name)
            members[name] = identity(raw)
            texts.append(raw.decode("utf-8").strip())
    joined = "\n\n".join(texts)
    if joined != task["prompt"]:
        raise ValueError("Source package and recorded prompt disagree")
    events, report, submission = load_run()
    questions = json.loads((RUN / "workspace-excerpt.json").read_bytes())["questions"]
    artifacts = {}
    for receipt in submission["data"]["files"]:
        name = receipt["path"]
        data = (RUN / "submitted" / name).read_bytes()
        ident = identity(data)
        if ident != {k: receipt[k] for k in ident}:
            raise ValueError(f"Receipt mismatch: {name}")
        writes = [e for e in events if e["type"] == "member.soleil.blackboard.artifact_saved"
                  and e["data"].get("path") == name and e["data"].get("sha256") == ident["sha256"]]
        author = writes[0]
        artifacts[name] = {**ident, "firstMatchingWrite": author["sequence"], "writer": author["agentId"]}
    downloads_map = {}
    if downloads is not None:
        for name in DOWNLOADS:
            digest = identity((downloads / name).read_bytes())
            matching, = (n for n, a in artifacts.items() if all(a[k] == v for k, v in digest.items()))
            downloads_map[name] = {"receiptFile": matching, **digest}
    tools = Counter(e["data"]["toolName"] for e in events if e["type"] == "pi.tool_execution_start")
    models = sum(e["type"] == "runtime.model_call_started" for e in events)
    if (models, sum(tools.values())) != (report["usage"]["modelCalls"], report["usage"]["toolCalls"]):
        raise ValueError("Run totals and event counts disagree")
    words = {name: len((RUN / "submitted" / name).read_text(encoding="utf-8").split())
             for name in ("briefing.md", "social_post.md")}
    plan, = (e["data"]["plan"] for e in events if e["type"] == "member.soleil.blackboard.plan_published")
    return {
        "archive": {"name": archive.name, **identity(archive.read_bytes()), "members": members},
        "assembledPromptMatches": True, "promptSha256": sha256(joined.encode()).hexdigest(),
        "runId": report["runId"], "deliverySequence": submission["sequence"],
        "deliveredBy": submission["agentId"], "receiptFiles": artifacts,
        "downloads": downloads_map,
        "requiredFilesInDownloads": sorted(set(REQUIRED) & {x["receiptFile"] for x in downloads_map.values()}),
        "requiredFilesInDelivery": sorted(set(REQUIRED) & artifacts.keys()),
        "wordCountsWhitespaceIncludingHeadings": words,
        "toolStarts": dict(sorted(tools.items())), "modelCalls": models, "toolCalls": sum(tools.values()),
        "elapsedMs": report["elapsedMs"], "questions": dict(Counter(q["status"] for q in questions)),
        "roleIdentities": sorted({e["agentId"] for e in events if e["type"] == "task.started"}),
        "plannedSteps": len(plan["steps"]),
        "completedPlannedSteps": sum(any(e["type"] == "task.completed"
                                        and e["taskId"] == task["id"] + "-" + step["id"]
                                        and e["agentId"] == step["agentId"] for e in events) for step in plan["steps"]),
        "roleExecutionStarts": sum(e["type"] == "task.started" for e in events),
        "roleExecutionCompletions": sum(e["type"] == "task.completed" for e in events),
        "rootTaskStatus": report["results"][0]["status"], "recordedEvaluation": report["evaluation"],
        **trace_measures(events, report, submission),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--downloads", type=Path, default=Path.home() / "Downloads")
    modes.add_argument("--archive-only", action="store_true",
                       help="Verify the bundled instructor input, traces and delivered file hashes")
    modes.add_argument("--trace-only", action="store_true",
                       help="Recompute timing, memory and check registrations only")
    parser.add_argument("--output", type=Path)
    options = parser.parse_args()
    result = trace_measures(*load_run()) if options.trace_only else verify(None if options.archive_only else options.downloads)
    body = json.dumps(result, indent=2, ensure_ascii=False) + "\n"
    if options.output:
        options.output.write_bytes(body.encode("utf-8"))
    else:
        print(body, end="")
