"""Read-only audit of sealed public traces. No hidden tests or model requests."""
from pathlib import Path
from datetime import datetime
import argparse
import hashlib
import json
import subprocess

def sha(data): return hashlib.sha256(data).hexdigest()
def syntax(code):
    result = subprocess.run(['node', '--check', '--input-type=module'], input=code, text=True, capture_output=True, timeout=10)
    return dict(valid=result.returncode == 0, error=next((line.strip() for line in result.stderr.splitlines() if 'SyntaxError:' in line), None))
def milliseconds(start, end):
    return (datetime.fromisoformat(end.replace('Z', '+00:00'))-datetime.fromisoformat(start.replace('Z', '+00:00'))).total_seconds()*1000

if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--matrix', type=Path, required=True); parser.add_argument('--out', type=Path, required=True)
    args=parser.parse_args(); args.out.mkdir(parents=True, exist_ok=False)
    summary=json.loads((args.matrix/'summary.json').read_text()); rows=[]; snapshots=[]
    for row in summary['attempts']:
        if row['taskId']!='dev-patch-01': continue
        directory=Path(row['directory']); seal=json.loads((directory/'completion.json').read_text())
        for name, expected in seal['files'].items(): assert sha((directory/name).read_bytes())==expected, (directory,name)
        artifact=json.loads((directory/'final-artifact.json').read_text()); assert sha(artifact['code'].encode())==artifact['sha256']
        events=[json.loads(line) for line in (directory/'events.jsonl').read_text().splitlines()]
        writes=[event for event in events if event['type']=='member.bounty.file_tool' and event['data'].get('name')=='write_file']
        candidate_writes=[e for e in writes if e['data']['file']=='candidate.js']
        audit=dict(order=row['order'],directory=str(directory),finalHash=artifact['sha256'],syntax=syntax(artifact['code']),
                   fileWrites=len(writes),candidateWrites=len(candidate_writes),uniqueWriteHashes=len({e['data']['sha256'] for e in writes}),helpers=[],resourceDenials=[])
        for event in events:
            if event['type']=='member.bounty.v2.request_not_scheduled':audit['resourceDenials'].append(event['data'])
            if event['type']!='member.bounty.claimed':continue
            actor=event['agentId']; contract=next(e['data']['bounty'] for e in events if e['type']=='member.bounty.posted')
            base=contract['target']['artifactHash']; public_source=(directory/'workspaces/published'/f'{base}.js').read_text();assert sha(public_source.encode())==base
            ended=[e for e in events if e['sequence']<event['sequence'] and e['type'] in ['task.completed','task.failed']]
            usage={key:sum(e['data']['usage'][key] for e in ended) for key in ['inputTokens','outputTokens','totalTokens','modelCalls','toolCalls']}
            started=json.loads((args.matrix/f"attempt-{row['order']}-started.json").read_text())['at']
            helper_file=directory/'workspaces'/f"private-{['A','B','C'].index(actor)}"/'candidate.js'
            code=helper_file.read_text();last_write=next((e for e in reversed(candidate_writes) if e.get('agentId')==actor),None)
            bound=sha(code.encode())==(last_write['data']['sha256'] if last_write else base);assert bound
            helper_events=[e for e in events if e.get('agentId')==actor and e.get('taskId','').startswith('bounty2-solve-')]
            audit['helpers'].append(dict(actor=actor,privateHash=sha(code.encode()),eventBound=bound,formalSubmission=False,syntax=syntax(code),
                                         tools=[e['data'].get('toolName') for e in helper_events if e['type']=='pi.tool_execution_end']))
            snapshot=dict(version=1,sourceOrder=row['order'],sourceRun=row['runId'],sourceCompletionSha256=sha((directory/'completion.json').read_bytes()),
                          contract=contract,source=public_source,baseHash=base,task=json.loads((directory/'task-package.json').read_text()),
                          priorUsage=usage,elapsedBeforeMs=milliseconds(started,event['timestamp']),
                          dispatchesBefore=sum(e['type']=='task.started' for e in events if e['sequence']<event['sequence']),
                          toolUnitsBefore=usage['toolCalls']+sum(e['type'] in ['member.bounty.v2.coordination_operation','member.bounty.v2.public_checked'] for e in events if e['sequence']<event['sequence']))
            path=args.out/f"snapshot-{row['order']}.json";path.write_text(json.dumps(snapshot,ensure_ascii=False,indent=2)+'\n');path.with_suffix('.json.sha256').write_text(sha(path.read_bytes())+'\n');snapshots.append(str(path))
        rows.append(audit)
    output=dict(source=str(args.matrix),sourceData='Sealed public records, syntax-only compile, private helper hashes bound to sealed write events. No hidden tests.',rows=rows,snapshots=snapshots)
    path=args.out/'audit.json';path.write_text(json.dumps(output,ensure_ascii=False,indent=2)+'\n');path.with_suffix('.json.sha256').write_text(sha(path.read_bytes())+'\n')
    print(json.dumps(dict(finalSyntaxInvalid=[r['order'] for r in rows if not r['syntax']['valid']],snapshots=snapshots,single21=next(r for r in rows if r['order']==21)),ensure_ascii=False))
