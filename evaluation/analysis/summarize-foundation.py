"""Post-freeze artifact-foundation audit. No hidden tests or model calls."""
import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path

def digest(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def read(path):
    assert digest(path)==path.with_suffix(path.suffix+'.sha256').read_text().strip(),path
    return json.loads(path.read_text())

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--plan',type=Path,required=True);args=parser.parse_args();base=args.plan
    plan=read(base/'plan.json');execution=read(base/'execution.json');grading=read(base/'grading.json') if (base/'grading.json').exists() else {'grades':[]}
    grades={row['runId']:row for row in grading['grades']};rows=[]
    for attempt in execution['attempts']:
        if not attempt.get('frozen'):rows.append(attempt);continue
        directory=Path(attempt['directory']);seal=read(directory/'completion.json')
        for name,expected in seal['files'].items(): assert digest(directory/name)==expected,(directory,name)
        manifest=read(directory/'manifest.json');output=read(directory/'output.json');report=json.loads((directory/'report.json').read_text())
        events=[json.loads(line) for line in (directory/'events.jsonl').read_text().splitlines()]
        def count(kind,**fields):return sum(e['type']==kind and all(e['data'].get(k)==v for k,v in fields.items()) for e in events)
        responses=[e['data'] for e in events if e['type']=='pi.response_integrity']
        parameters=[e['data'] for e in events if e['type']=='pi.tool_arguments']
        root=report['results'][0];grade=grades.get(attempt['runId'])
        rows.append(dict(**attempt,source=manifest['source'],profile=manifest['profile'],prior=manifest['prior'],taskSha256=manifest['taskSha256'],
                         manifestSha256=digest(directory/'manifest.json'),completionSha256=digest(directory/'completion.json'),
                         model=manifest['config']['runtime']['model'],execution=root.get('execution'),completedBy=root.get('completedBy'),rootError=root.get('error'),
                         elapsedMs=output['elapsedMs'],recoveredElapsedMs=output['recoveredElapsedMs'],phases=output['phases'],
                         rootReceipt=output.get('receipt'),rootPassed=grade['passed'] if grade else None,gradeReason=grade['reason'] if grade else None,
                         workGrades=grade['work'] if grade else [],
                         httpRequests=count('pi.http_request.started'),stopReasons=dict(Counter(r['stopReason'] for r in responses)),
                         reportedUsageAvailability=dict(Counter(r['usageAvailability'] for r in responses)),
                         toolRequests=len(parameters),integrityBlocked=sum(not p['integrityValid'] for p in parameters),
                         invalidJSON=sum(p['jsonComplete'] is False for p in parameters),authorizationDenied=sum(not p['allowed'] for p in parameters),
                         draftEdits=count('artifact.edited',state='draft'),publicChecks=count('artifact.public_checked'),publicPasses=count('artifact.public_checked',passed=True),
                         submissions=count('artifact.submitted'),rejections=count('artifact.submission_rejected'),
                         bountySubmitted=count('member.bounty.submitted'),accepted=count('member.bounty.verified',status='accepted'),
                         integrations=count('member.bounty.artifact.integrated'),restores=count('artifact.restored')))
    result=dict(version=2,source=plan['source'],analysisSha256=digest(Path(__file__)),kind=plan['kind'],plannedMaximum=12,
                actualAttempts=execution['actualAttempts'],frozenAttempts=execution['frozenAttempts'],gate=execution['gate'],reason=execution['reason'],
                externalBlock=execution['externalBlock'],unrun=execution['unrun'],attempts=rows,
                newCalls=sum(a.get('newCalls',0) for a in rows),httpRequests=sum(a.get('httpRequests',0) for a in rows),
                interpretation='Engineering calibration with new artifact criterion; snapshot attempts include prior consumption and are not autonomous-help trials. No mechanism efficacy claim.')
    path=base/'summary.json';path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n');path.with_suffix('.json.sha256').write_text(digest(path)+'\n')
    print(json.dumps({k:result[k] for k in ['actualAttempts','frozenAttempts','gate','reason','externalBlock','newCalls','httpRequests']},ensure_ascii=False))
    for row in rows:print(row['order'],row['kind'],row.get('taskId',row.get('sourceOrder')),row['codeTokens'],row.get('artifactTerminal'),row.get('rootPassed'),row.get('newCalls'))
