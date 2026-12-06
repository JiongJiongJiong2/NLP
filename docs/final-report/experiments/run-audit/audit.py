"""Read-only retrospective audit of the 2026-11-24 claim-first Mid_Test run."""

import argparse
from collections import Counter
from datetime import datetime
from hashlib import sha256
import json
from pathlib import Path
import re


HERE = Path(__file__).resolve().parent
DEFAULT_ARCHIVE = HERE.parents[3] / "output/cxq-test-artifacts/runs/cxq-claim-first-acceptance-20261124"
SCENARIOS = ("software", "newsroom", "fund")
PLANNING = "member.soleil.blackboard.planning"
DELIVERY = "member.soleil.blackboard.delivered"
ARTIFACT = "member.soleil.fusion.artifact"


def read_json(path):
    return json.loads(path.read_bytes())


def read_lines(path):
    return [json.loads(line) for line in path.read_bytes().splitlines() if line]


def check(condition, message):
    if not condition:
        raise ValueError(message)


def timestamp(iso_time):
    return datetime.fromisoformat(iso_time.replace("Z", "+00:00"))


def elapsed_ms(start, finish):
    return round((timestamp(finish) - timestamp(start)).total_seconds() * 1000)


def verify_delivery(event, directory):
    files = {}
    for entry in event["data"]["files"]:
        name = entry["path"]
        path = (directory / name).resolve()
        check(directory.resolve() in path.parents, f"Path outside submission: {name}")
        content = path.read_bytes()
        check(len(content) == entry["bytes"] and sha256(content).hexdigest() == entry["sha256"],
              f"Submission hash/size mismatch: {path}")
        check(name not in files, f"Duplicate receipt path: {name}")
        files[name] = entry["sha256"]
    saved = {p.relative_to(directory).as_posix() for p in directory.rglob("*") if p.is_file()}
    check(files.keys() == saved, f"Submission directory and receipt disagree: {directory}")
    return files


def audit_stage(events, end, board, directory):
    task = board["rootTaskId"]
    types = Counter(e["type"] for e in events)
    tools = Counter(e["data"]["toolName"] for e in events if e["type"] == "pi.tool_execution_start")
    started = Counter((e["taskId"], e["agentId"]) for e in events if e["type"] == "task.started")
    finished = Counter((e["taskId"], e["agentId"]) for e in events
                       if e["type"] in ("task.completed", "task.failed"))
    check(started == finished, f"Unmatched role execution in {directory}")
    completed = {(e["taskId"], e["agentId"]) for e in events if e["type"] == "task.completed"}
    steps = [(task + "-" + s["id"], s["agentId"]) for s in board["plan"]["steps"]]
    board_completed = {(t["task"]["id"], t["assignedAgentId"]) for t in board["board"]["tasks"]
                       if t["status"] == "success"}
    check(all((s in board_completed) == (s in completed) for s in steps),
          f"Board and trace disagree on planned work in {directory}")
    deliveries = [e for e in events if e["type"] == DELIVERY and e["taskId"] == task]
    check(len(deliveries) == 1, f"Expected one frozen receipt in {directory}")
    delivery = deliveries[0]
    files = verify_delivery(delivery, directory)
    planning = events[0]
    check(planning["type"] == PLANNING and planning["taskId"] == task
          and timestamp(planning["timestamp"]) <= timestamp(delivery["timestamp"]) <= timestamp(end["timestamp"]),
          f"Invalid planning or delivery boundary in {directory}")
    stage = {
        "task": task,
        "wallMs": elapsed_ms(planning["timestamp"], end["timestamp"]),
        "planningSequence": planning["sequence"], "planningAt": planning["timestamp"],
        "deliveredAt": delivery["timestamp"],
        "timeToReceiptMs": elapsed_ms(planning["timestamp"], delivery["timestamp"]),
        "rootCompleted": any(task_id == task for task_id, _ in completed),
        "plannedSteps": len(steps), "stepsCompleted": sum(s in completed for s in steps),
        "roleExecutions": types["task.started"], "executionsCompleted": types["task.completed"],
        "failures": [{"task": e["taskId"], "agent": e["agentId"], "sequence": e["sequence"],
                      "reason": e["data"]["error"]} for e in events if e["type"] == "task.failed"],
        "modelCalls": types["runtime.model_call_started"], "toolCalls": sum(tools.values()),
        "memorySearch": tools["memory_search"], "memoryWrite": tools["memory_write"],
        "askHuman": tools["ask_human"], "receipt": delivery["sequence"],
        "verifiedFiles": len(files),
    }
    return stage, files


def reuse_evidence(events, first_files, second_files):
    """First successful direct read of the identical path and version in stage two."""
    reads = {}
    for event in events:
        if event["type"] != ARTIFACT:
            continue
        receipt = event["data"]["receipt"]
        name = receipt.get("artifact")
        if (receipt.get("tool") == "workspace_read" and receipt.get("status") == "executed"
                and name in first_files and receipt["sha256"] == first_files[name]):
            reads.setdefault(name, {"sequence": event["sequence"], "agent": event["agentId"]})
    unchanged = sorted(n for n, digest in first_files.items() if second_files.get(n) == digest)
    return {"eligibleFirstStageFiles": len(first_files), "observedStageTwoReads": reads,
            "identicalFilesInSecondSubmission": unchanged}


def software_case(archive, events, memory, files):
    notes = [m for m in memory["entries"] if m["id"].startswith("note:")]
    dashboard_note, = (m for m in notes if "Task-2" in m["content"] and "index.html" in m["content"])
    capture = re.search(r"index\.html \(sha256 ([a-f0-9]{64})\)", dashboard_note["content"])
    check(capture is not None, "Cannot locate saved dashboard hash in the memory note")
    note_hash = capture.group(1)
    writes = [e["sequence"] for e in events if e["type"] == "member.soleil.blackboard.artifact_saved"
              and e["data"].get("path") == "index.html" and e["data"].get("sha256") == note_hash]
    check(writes, "Dashboard note does not refer to a saved file version")
    booking = read_json(archive / "independent-booking.json")
    dashboard = read_json(archive / "independent-dashboard.json")
    check(all(r["entryHash"] == files[0]["index.html"] for r in booking["results"]),
          "Booking audit did not check the submitted version")
    check(all(r["entryHash"] == files[1]["index.html"] for r in dashboard),
          "Dashboard audit did not check the submitted version")
    findings = [{"sequence": e["sequence"], "role": e["agentId"],
                 "kind": e["data"]["receipt"].get("kind") or e["data"]["receipt"].get("reason")}
                for e in events if e["type"] == "member.soleil.fusion.review"
                and e.get("taskId", "").startswith("task-2")]
    cancellation, = (r for r in dashboard if r["name"] == "cancellation-only-day")
    return {
        "noteId": dashboard_note["id"], "noteVersion": note_hash, "recordedWriteEvents": writes,
        "deliveredVersion": files[1]["index.html"],
        "noteMatchesFinalVersion": note_hash == files[1]["index.html"], "agentReviewEvents": findings,
        "hostBookingSameSlotAcrossClients": booking["sameSlotAcrossClients"],
        "hostDashboardCancellationOnly": {"status": cancellation["status"],
             "assertions": [{k: obs[k] for k in ("selector", "expected", "matched", "visibleText")}
                            for obs in cancellation["observations"] if obs["action"] == "expect"]},
    }


def audit_scene(archive, directory, index):
    events = read_lines(directory / "events.jsonl")
    run = read_json(directory / "report.json")
    check(events[0]["type"] == "run.started" and events[-1]["type"] == "run.completed",
          f"Missing run boundary: {directory}")
    check(all(e["sequence"] == i and e["runId"] == run["runId"] for i, e in enumerate(events, 1)),
          f"Noncontiguous or mixed trace: {directory}")
    boundaries = [i for i, e in enumerate(events) if e["type"] == PLANNING]
    boards = read_json(directory / "boards.json")
    check(len(boundaries) == len(boards) == 2, f"Expected two stages in {directory}")
    stages, files = [], []
    for start, stop, board in zip(boundaries, boundaries[1:] + [len(events) - 1], boards):
        task = events[start]["taskId"]
        check(board["rootTaskId"] == task, f"Task order mismatch at {start}")
        stage, delivered = audit_stage(events[start:stop], events[stop], board,
                                       archive / "submitted" / str(index) / task)
        stages.append(stage)
        files.append(delivered)
    for key in ("modelCalls", "toolCalls"):
        check(sum(s[key] for s in stages) == run["usage"][key], f"Mismatched {key} in {directory}")
    memory = read_json(directory / "artifacts.memory.json")
    entry_types = Counter(m["id"].split(":", 1)[0] for m in memory["entries"])
    answers = Counter(e["status"] for e in read_lines(directory / "research.jsonl") if e["tool"] == "ask_human")
    check(sum(answers.values()) == sum(s["askHuman"] for s in stages), "Human question counts differ")
    scene = {
        "domain": SCENARIOS[index - 1], "runId": run["runId"],
        "eventsSha256": sha256((directory / "events.jsonl").read_bytes()).hexdigest(),
        "runStartedAt": events[0]["timestamp"], "runClosedAt": events[-1]["timestamp"],
        "elapsedMs": run["elapsedMs"], "modelCalls": run["usage"]["modelCalls"],
        "toolCalls": run["usage"]["toolCalls"], "qualityEvaluation": run["evaluation"],
        "stages": stages, "humanQuestions": dict(answers),
        "finalMemoryEntries": dict(sorted(entry_types.items())),
        "noteScopes": dict(Counter(m["scope"] for m in memory["entries"] if m["id"].startswith("note:"))),
        "reuse": reuse_evidence(events[boundaries[1]:], *files),
    }
    if index == 1:
        scene["softwareCase"] = software_case(archive, events, memory, files)
    return scene


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, default=DEFAULT_ARCHIVE)
    parser.add_argument("--output", type=Path, help="Save UTF-8 JSON. Default is stdout.")
    args = parser.parse_args()
    scenes = []
    for index in range(1, 4):
        directory, = (args.archive / "live").glob(f"mid-test-scenario_{index}_*")
        scenes.append(audit_scene(args.archive, directory, index))
    stages = [s for scene in scenes for s in scene["stages"]]
    totals = {k: sum(s[k] for s in stages) for k in ("rootCompleted", "plannedSteps", "stepsCompleted",
              "roleExecutions", "executionsCompleted", "modelCalls", "toolCalls", "memorySearch",
              "memoryWrite", "askHuman", "verifiedFiles")}
    first_start = min((s["runStartedAt"] for s in scenes), key=timestamp)
    last_close = max((s["runClosedAt"] for s in scenes), key=timestamp)
    totals.update({"rootTasks": len(stages), "stagesWithReceipts": sum(bool(s["receipt"]) for s in stages),
                   "sceneElapsedMs": round(sum(s["elapsedMs"] for s in scenes), 4),
                   "firstRunStartedAt": first_start, "lastRunClosedAt": last_close,
                   "runStartToLastCloseMs": elapsed_ms(first_start, last_close)})
    summary = {"archive": args.archive.name, "scenes": scenes, "totals": totals}
    body = json.dumps(summary, indent=2, ensure_ascii=False) + "\n"
    if args.output:
        args.output.write_bytes(body.encode("utf-8"))
    else:
        print(body, end="")


if __name__ == "__main__":
    main()
