"""Audit the independent repeat's actual events and archived agent deliveries."""
import argparse
from collections import Counter
from datetime import datetime
from hashlib import sha256
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]
ORIGINAL = REPO / "output/cxq-test-artifacts/runs/cxq-claim-first-acceptance-20261124/live"
RAW = REPO / ".cache/report-midterm-repeat-20261207"
START = "member.soleil.blackboard.planning"
DELIVER = "member.soleil.blackboard.delivered"

def records(file):
    return [json.loads(line) for line in file.read_bytes().splitlines() if line.strip()]

def seconds(start, end):
    return round((datetime.fromisoformat(end["timestamp"]) - datetime.fromisoformat(start["timestamp"])).total_seconds(), 3)

def read_scenario(directory, baseline):
    ledger = records(directory / "transport.jsonl")
    attempts = [e["id"] for e in ledger if e["kind"] == "attempt"]
    assert attempts == list(range(1, len(attempts) + 1)) and len(attempts) <= 300
    terminal = [e for e in ledger if e["kind"] in {"budget_stop", "network_error"}]
    log, = directory.glob("mid-test-*/events.jsonl")
    run = log.parent
    cfg = json.loads((run / "config.json").read_bytes())
    original = json.loads((baseline / "config.json").read_bytes())
    assert cfg['resumedFrom'] is None
    for key in ('runtime', 'roleMapping', 'sourceHashes', 'controls', 'fusion', 'contextPool', 'streamIdleTimeoutMs'):
        assert cfg[key] == original[key], f"Experimental settings changed for {key}"
    report = json.loads((run / "report.json").read_bytes()) if (run / "report.json").is_file() else None
    events = records(log)
    assert [e['sequence'] for e in events] == list(range(1, len(events)+1))
    assert all(e['runId'] == run.name for e in events)
    assert report or terminal, "Scenario is still live or has an unexplained exit."
    rows = []
    for task in ('task-1', 'task-2'):
        reported = next((r for r in (report or {}).get('results',[]) if r['taskId']==task),None)
        starts = [i for i,e in enumerate(events) if e['type'] == START and e.get('taskId') == task]
        if not starts:
            rows.append(dict(task=task, execution=(reported or {}).get('status','unreached'), submitted=False, files=[], modelCalls=0, toolCalls=0,
                             planned=0, plannedCompleted=0, rolesStarted=0, rolesCompleted=0))
            continue
        start, = starts
        end = next((i for i in range(start+1,len(events)) if events[i]['type'] == START), len(events))
        stage=events[start:end]
        counts=Counter(e['type'] for e in stage)
        successful={(e.get('taskId'), e.get('agentId')) for e in stage if e['type']=='task.completed'}
        roleFailures=[{k:e[k] for k in ('sequence','taskId','agentId')} | {'reason':e['data']['error']} for e in stage if e['type']=='task.failed']
        plans=[s for e in stage if e['type'].endswith('.plan_published') for s in e['data']['plan']['steps']]
        receipts=[e for e in stage if e['type']==DELIVER and e['taskId']==task]
        assert len(receipts)<=1
        files=[]
        if receipts:
            for f in receipts[0]['data']['files']:
                digest=f['sha256']
                assert len(digest)==64 and all(c in '0123456789abcdef' for c in digest)
                matches=[p for p in (run/'artifact-versions'/'objects').rglob('*') if p.is_file() and p.stem==digest]
                assert len(matches)==1, (digest,matches)
                data=matches[0].read_bytes()
                assert len(data)==f['bytes'] and sha256(data).hexdigest()==digest
                files.append(f)
        rootSuccess=any(t==task for t,_ in successful)
        if reported:
            assert (reported['status']=='success') == rootSuccess
        rows.append(dict(task=task, execution=(reported or {}).get('status','success' if rootSuccess else 'incomplete'),
                         rootError=(reported or {}).get('error'),
                         submitted=bool(receipts), receiptEvent=receipts[0]['sequence'] if receipts else None, files=files,
                         timeToDeliverySeconds=seconds(stage[0],receipts[0]) if receipts else None,
                         planned=len(plans), plannedCompleted=sum((task+'-'+s['id'],s['agentId']) in successful for s in plans),
                         rolesStarted=counts['task.started'], rolesCompleted=counts['task.completed'], roleFailures=roleFailures,
                         modelCalls=counts['runtime.model_call_started'], toolCalls=counts['pi.tool_execution_start']))
    counts=Counter(e['type'] for e in events)
    if report:
        assert report['usage']['modelCalls']==counts['runtime.model_call_started']
        assert report['usage']['toolCalls']==counts['pi.tool_execution_start']
    return dict(runId=run.name, sameInputHashes=cfg['sourceHashes'], eventsSha256=sha256(log.read_bytes()).hexdigest(),
                httpAttempts=len(attempts), httpStatuses=dict(Counter(str(e['status']) for e in ledger if e['kind']=='http')),
                guardEvents=terminal, logicalModelCalls=counts['runtime.model_call_started'],
                agentToolCalls=counts['pi.tool_execution_start'], runtimeStatus=report['status'] if report else 'interrupted',
                elapsedSeconds=round(report['elapsedMs']/1000,3) if report else None,
                observedTraceSeconds=seconds(events[0],events[-1]), measuredFrom=events[0]['timestamp'],
                observedUntil=events[-1]['timestamp'], requestLedgerUntil=ledger[-1]['at'],
                evaluation=report.get('evaluation') if report else None, stages=rows)

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--raw', type=Path, default=RAW)
    ap.add_argument('--output',type=Path)
    options=ap.parse_args()
    original=sorted(p.parent for p in ORIGINAL.glob('*/config.json'))
    assert len(original)==3
    runs=[read_scenario(options.raw/f'scenario-{i}', base) for i,base in enumerate(original,1)]
    totals={'assigned':6,'submitted':sum(s['submitted'] for r in runs for s in r['stages']),
            'rootCompleted':sum(s['execution']=='success' for r in runs for s in r['stages']),
            'planned':sum(s['planned'] for r in runs for s in r['stages']),
            'plannedCompleted':sum(s['plannedCompleted'] for r in runs for s in r['stages']),
            'httpAttempts':sum(r['httpAttempts'] for r in runs),'logicalModelCalls':sum(r['logicalModelCalls'] for r in runs),
            'agentToolCalls':sum(r['agentToolCalls'] for r in runs)}
    output=json.dumps({'unit':'assigned task within a two-stage scenario','runs':runs,'totals':totals},indent=2,ensure_ascii=False)+'\n'
    if options.output: options.output.write_text(output,encoding='utf-8')
    else: print(output,end='')
if __name__=='__main__':
    main()
