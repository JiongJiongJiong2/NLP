"""Freeze the last native delivery only after matching the receipt to its files."""
from hashlib import sha256
from pathlib import Path
import json
import sys

run = Path(sys.argv[1]).resolve()
events = [json.loads(line) for line in (run / "events.jsonl").read_bytes().splitlines()]
deliveries = [event for event in events if event["type"] == "member.soleil.blackboard.delivered"]
if not deliveries or json.loads((run / "result.json").read_bytes())["status"] != "success":
    raise ValueError("No successfully delivered root to freeze.")
event = deliveries[-1]
entries = event["data"]["files"]
if not entries:
    raise ValueError("The terminal receipt contains no files.")
workspace = (run / "workspace").resolve()
output = run / "frozen-submission"
output.mkdir(exist_ok=True)
for entry in entries:
    relative = Path(entry["path"])
    if relative.is_absolute() or ".." in relative.parts:
        raise ValueError("Unexpected relative path.")
    path = (workspace / relative).resolve()
    if not path.is_relative_to(workspace):
        raise ValueError("A receipt path escapes the workspace.")
    data = path.read_bytes()
    assert len(data) == entry["bytes"] and sha256(data).hexdigest() == entry["sha256"]
    target = output / relative
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.is_file():
        assert target.read_bytes() == data
    else:
        target.write_bytes(data)
(run / "frozen-submission-manifest.json").write_text(
    json.dumps({"run": run.name, "sequence": event["sequence"], "agentId": event["agentId"],
                "files": entries}, indent=2, ensure_ascii=False) + "\n", encoding="utf8"
)
print("Verified", len(entries), "files from", event["agentId"], "event", event["sequence"])
