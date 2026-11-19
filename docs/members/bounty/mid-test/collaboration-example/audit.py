"""Independent trace audit. Semantic judgments use frozen acceptance.md."""
import hashlib
import json
import sys
from pathlib import Path


def digest(value):
    if not isinstance(value, bytes):
        value = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(value).hexdigest()


def graph(plan):
    scope = {n["id"]: (n["actor"], tuple(sorted(n["targetIds"]))) for n in plan["nodes"]}
    return sorted((scope[n["id"]], sorted(scope[d] for d in n["dependsOn"])) for n in plan["nodes"])


def delegation_ok(request, result, helper, continuation):
    return bool(result and helper and continuation and request["id"] == result["id"]
                and result["status"] == "delivered" and result["helperUnit"] == helper["unitId"]
                and request["requester"] != request["recipient"]
                and helper["actor"] == request["recipient"]
                and set(request["targetIds"]) <= {c["targetId"] for c in helper["claims"]}
                and continuation["actor"] == request["requester"]
                and any(helper["hash"] in c["explanation"] for c in continuation["claims"]))


def recheck_ok(review, revision, recheck, before, after):
    return bool(review and revision and recheck and before and after
                and review["issue"] and not recheck["issue"]
                and before["actor"] == after["actor"]
                and review["packetHash"] == revision["beforeHash"] == recheck["beforeHash"] == before["hash"]
                and revision["packetHash"] == recheck["packetHash"] == after["hash"]
                and before["claims"] != after["claims"])


def audit(run, plan_path, journal_path):
    frozen = Path(__file__).parent
    for line in (frozen / "freeze.sha256").read_text().splitlines():
        hashed, name = line.split()
        assert digest((frozen / name).read_bytes()) == hashed, name
    raw = plan_path.read_bytes()
    plan = json.loads(raw)
    assert plan["kind"] == "live-proposal-unapproved" and plan["collaboration"]
    assert plan["input"] == json.loads((frozen / "input.json").read_bytes())
    for source in plan["sourceManifest"]:
        assert source["rawSha256"] == digest((frozen / source["name"]).read_bytes())
    root = plan["input"]["id"]
    output_bytes = (run / "output.json").read_bytes()
    output = json.loads(output_bytes)
    assert output["input"] == plan["input"]
    trace, = (run / "trace").glob("*/events.jsonl")
    events = [json.loads(line) for line in trace.read_text().splitlines()]
    run_id = trace.parent.name
    assert all(e["runId"] == run_id and e["sequence"] == i for i, e in enumerate(events, 1))
    rows = [json.loads(line) for line in journal_path.read_text().splitlines()]
    previous = "0" * 64
    for i, row in enumerate(rows, 1):
        body = {k: v for k, v in row.items() if k != "hash"}
        assert row["sequence"] == i and row["previousHash"] == previous and row["hash"] == digest(body)
        previous = row["hash"]
    assert rows[0]["data"]["planSha256"] == digest(raw) and rows[0]["data"]["mode"] == "live"
    assert json.loads((run / "started.json").read_bytes())["scopeHash"] == digest(raw)
    assert rows[-1]["kind"] == "attempt_ended" and rows[-1]["data"]["outputSha256"] == digest(output_bytes)
    assert rows[-1]["data"]["attemptId"] == root
    live = {row["data"]["reservationId"]: row["data"]["request"] for row in rows if row["kind"] == "logical_reserved"}
    http = [row["data"] for row in rows if row["kind"] == "http_reserved"]
    started = [e for e in events if e["type"] == "pi.http_request.started"]
    wire = [e for e in events if e["type"] == "pi.wire_response"]
    assert 0 < len(http) == len(started) == output["httpAttempts"]
    assert sorted((live[h["reservationId"]]["unitId"], h["logicalCall"]) for h in http) == sorted(
        (e["taskId"], e["data"]["logicalCall"]) for e in started)

    def find(suffix, unit=None):
        return next((e for e in events if (e["type"] == "task." + suffix if suffix in {"started", "completed", "failed", "skipped"}
                         else e["type"].startswith("member.bounty.") and e["type"].endswith("." + suffix))
                     and (unit is None or e.get("taskId") == unit)), None)

    def ordered(*chain):
        if not all(chain):
            return False
        numbers = [e["sequence"] for e in chain]
        return numbers == sorted(set(numbers))

    def model(event):
        return any(e.get("taskId") == event.get("taskId") and e.get("agentId") == event.get("agentId")
                   and e["data"]["stopReason"] in ("stop", "toolUse")
                   and e["sequence"] < event["sequence"] for e in wire)

    refs = {(d["id"], p["id"]): p["textSha256"] for d in plan["corpus"]["documents"] for p in d["passages"]}
    packets = {p["unitId"]: p for p in output["packets"]}
    for p in packets.values():
        event = find("packet_published", p["unitId"])
        assert p["rootId"] == root and event and model(event)
        assert p == {k: v for k, v in event["data"].items() if k != "semanticVerdict"}
        assert digest({k: v for k, v in p.items() if k != "hash"}) == p["hash"]
        for claim in p["claims"]:
            for ref in claim["citations"]:
                assert refs[ref["docId"], ref["passageId"]] == ref["passageSha256"]

    initial, counter, confirm, executed = (find(k) for k in ("initial_plan", "counterplan", "confirmed_plan", "plan"))
    negotiated = ordered(initial, counter, confirm, executed) and all(map(model, (initial, counter, confirm)))
    if negotiated:
        i, c, f, x = [e["data"]["plan"] for e in (initial, counter, confirm, executed)]
        negotiated = (graph(i) != graph(c) and graph(i) != graph(f) and f == x
                      and [initial["agentId"], counter["agentId"], confirm["agentId"]] == ["owner", "verifier", "owner"])
        for idx, n in enumerate(f["nodes"]):
            unit = f"{root}.work.node{idx}"
            bound, work = find("node_bound", unit), find("unit_queued", unit)
            negotiated &= ordered(executed, bound, work) and bound["data"]["nodeId"] == n["id"] and (
                work["agentId"] == n["actor"] and work["data"]["targetIds"] == n["targetIds"])

    req, result = find("delegation_requested"), find("delegation_result")
    helper = packets.get(result["data"]["helperUnit"]) if result else None
    resumed = packets.get(req["taskId"] + ".continue") if req else None
    tool = next((e for e in events if req and e.get("taskId") == req["taskId"]
                 and e["type"] == "pi.tool_arguments" and e["data"]["toolName"] == "delegate_task"
                 and e["data"].get("allowed") is True), None)
    tool_end = next((e for e in events if tool and e.get("taskId") == tool["taskId"]
                     and e["type"] == "pi.tool_execution_end" and e["data"]["toolCallId"] == tool["data"]["toolCallId"]
                     and e["data"].get("isError") is False), None)
    delegated = bool(result and req and helper and resumed and delegation_ok(req["data"], result["data"], helper, resumed)
                     and ordered(tool, req, tool_end, find("packet_published", helper["unitId"]), result,
                                 find("started", resumed["unitId"]), find("packet_published", resumed["unitId"]),
                                 find("completed", resumed["unitId"])))

    review, revision, recheck = (find(k) for k in ("packet_review", "packet_revision", "packet_recheck"))
    before = next((p for p in packets.values() if review and p["hash"] == review["data"]["packetHash"]), None)
    after = packets.get(revision["taskId"]) if revision else None
    rechecked = bool(before and after and ordered(find("packet_published", before["unitId"]), review,
                     find("packet_published", after["unitId"]), revision, recheck)
                     and model(review) and model(recheck) and review["agentId"] == recheck["agentId"] == "verifier"
                     and before["actor"] == after["actor"] == revision["agentId"] == "researcher"
                     and recheck_ok(review["data"], revision["data"], recheck["data"], before, after))

    file = run / "decision.md"
    root_completed = find("completed", root)
    delivery = bool(file.is_file() and output["structuralDeliveryValid"] and root_completed
                    and root_completed["agentId"] == "owner" and model(root_completed)
                    and any(a["filename"] == file.name and a["sha256"] == digest(file.read_bytes()) for a in output["artifacts"])
                    and all(p and p["hash"] in file.read_text() for p in (helper, resumed, after)))
    evidence = dict(initial=initial, counter=counter, confirm=confirm, executed=executed, tool=tool,
                    request=req, toolCompleted=tool_end, delegationResult=result, review=review, revision=revision,
                    recheck=recheck, rootCompletion=root_completed)
    errors = [dict(sequence=e["sequence"], unit=e.get("taskId"), **e["data"])
              for e in events if e["type"] == "pi.http_error"]
    return dict(runId=run_id, root=root, http=len(http), logical=len(live), usage=output["report"]["usage"],
                elapsedMs=output["elapsedMs"], structural=dict(negotiated=negotiated, delegated=delegated,
                rechecked=rechecked, delivery=delivery), fileSHA256=digest(file.read_bytes()) if file.is_file() else None,
                sequences={k: e["sequence"] for k, e in evidence.items() if e},
                httpErrors=errors, requestsWithUnknownUsage=len(http) - sum(
                    bool(e["data"].get("providerUsage")) for e in wire),
                unitStatuses={e["taskId"]: e["type"] for e in events
                              if e["type"] in ("task.completed", "task.failed", "task.skipped")},
                semantic="See frozen acceptance.md and independent run review")


if __name__ == "__main__":
    print(json.dumps(audit(*(Path(arg) for arg in sys.argv[1:])), indent=2))
