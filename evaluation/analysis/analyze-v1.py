"""Reconstruct public decisions/stage waits from v1 traces, without scoring data."""
from pathlib import Path
from datetime import datetime
import json,sys,hashlib
root=Path(sys.argv[1]);rows=[]
def ms(a,b):return (datetime.fromisoformat(b.replace('Z','+00:00'))-datetime.fromisoformat(a.replace('Z','+00:00'))).total_seconds()*1000
for p in sorted(root.glob('local-*/*/events.jsonl')):
    events=[json.loads(l) for l in p.read_text().splitlines() if l.strip()]
    report=json.loads(p.with_name('report.json').read_text())
    stages={};pending={};waits=[]
    for e in events:
        tid=e.get('taskId');t=e['type'];data=e['data']
        if t=='task.started':stages[tid]={'taskId':tid,'agentId':e.get('agentId'),'startedAt':e['timestamp']}
        if t=='pi.message_start' and data.get('role')=='assistant':pending[tid]=e['timestamp']
        if t=='pi.message_end' and data.get('role')=='assistant':pending.pop(tid,None)
        if t in ['task.completed','task.failed','task.skipped'] and tid in stages:
            stages[tid].update({'status':t,'elapsedMs':ms(stages[tid]['startedAt'],e['timestamp']),'error':data.get('error')})
            if tid in pending:waits.append({'taskId':tid,'openAssistantWaitMs':ms(pending[tid],e['timestamp'])})
    owner_checks=[e['data']['result']['passed'] for e in events if e['type']=='member.bounty.file_tool' and e.get('agentId')=='A' and e['data'].get('name')=='run_public']
    rows.append({'runId':report['runId'],'method':report['strategy'],'taskId':report['results'][0]['taskId'],
        'eventsSha256':hashlib.sha256(p.read_bytes()).hexdigest(),'elapsedMs':report['elapsedMs'],
        'rootStatus':report['results'][0]['status'],'posts':sum(e['type']=='member.bounty.posted' for e in events),
        'ownerPublicChecks':owner_checks,'stages':list(stages.values()),'openAssistantWaits':waits})
out={'source':str(root),'sourceData':'public events and execution report only; no grader, hidden tests or answers loaded','rows':rows}
path=Path(sys.argv[2]);path.parent.mkdir(parents=True,exist_ok=True);path.write_text(json.dumps(out,indent=2)+'\n')
b=[r for r in rows if r['method']=='bounty.solve.v1']
print(json.dumps({'bountyRuns':len(b),'posts':sum(r['posts'] for r in b),'ownerFinalPublicPass':sum(bool(r['ownerPublicChecks']) and r['ownerPublicChecks'][-1] for r in b),'openResponseWaits':[round(w['openAssistantWaitMs']/1000,1) for r in rows for w in r['openAssistantWaits']],'stageCallLimitFailures':sum('Model call limit' in (s.get('error') or '') for r in rows for s in r['stages'])}))
