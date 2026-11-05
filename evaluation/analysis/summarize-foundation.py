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

def repair_attempt(directory):
    directory=Path(directory);seal=read(directory/'completion.json')
    for name,expected in seal['files'].items():assert digest(directory/name)==expected,(directory,name)
    output=read(directory/'output.json');manifest=read(directory/'manifest.json')
    events=[json.loads(l) for l in (directory/'events.jsonl').read_text().splitlines()]
    diagnostics=[e['data'] for e in events if e['type']=='pi.tool_diagnostic']
    identities=[(d['workUnitId'],d['logicalCall'],d['toolCallId']) for d in diagnostics]
    assert len(identities)==len(set(identities)),'Diagnostics must be deduplicated'
    checks=[e['data'] for e in events if e['type']=='artifact.checks_ran']
    phases=output.get('phases',[])
    responses=[e['data'] for e in events if e['type']=='pi.response_integrity']
    cases=[p['recovery']['customCases'] for p in phases if p.get('recovery') and p['recovery'].get('customCases')]
    return dict(directory=str(directory),source=manifest['source'],profile=manifest['profile'],completionSha256=digest(directory/'completion.json'),
                artifactTerminal=output.get('artifactTerminal',False),rootStatus=output.get('rootStatus'),syntax=output.get('syntax'),
                decision=output.get('decision'),protocolError=output.get('protocolError'),candidateHash=output.get('candidateHash'),
                httpRequests=sum(e['type']=='pi.http_request.started' for e in events),
                reportedUsageAvailability=dict(Counter(r['usageAvailability'] for r in responses)),
                providerReportedNewTokens={k:output.get('resources',output.get('usage'))[k]-(manifest.get('prior') or {}).get('usage',{}).get(k,0) for k in ['inputTokens','outputTokens','totalTokens']}
                    if responses and all(r['usageAvailability']=='available' for r in responses) else None,
                wireFinishReasons=dict(Counter(r.get('wireFinishReason') for r in responses)),
                diagnosticCodes=dict(Counter(d['code'] for d in diagnostics)),diagnosticStages=dict(Counter(d['stage'] for d in diagnostics)),
                diagnostics=diagnostics,changedFiles=sum(d['fileChanged'] for d in diagnostics),
                recoveryExhaustions=sum('tool_recovery_exhausted' in str(p.get('error','')) for p in phases),
                checks=[{k:c.get(k) for k in ['id','artifactHash','mode','expectationSource','passed','status','current','elapsedMs','shared']} for c in checks],
                customCaseUsage=cases[-1] if cases else None,
                checkRejections=[e['data'] for e in events if e['type']=='artifact.checks_rejected'],
                integrationVersions=[dict(ownerHash=e['data']['input']['currentOwner']['hash'],candidateHash=e['data']['input']['proposedCandidate']['hash'],
                                          publicCheckHash=e['data']['input']['proposedCandidate']['publicCheck']['artifactHash']) for e in events if e['type']=='member.bounty.artifact.integration_input'],
                integrationDecisions=[e['data'] for e in events if e['type']=='member.bounty.artifact.integration_decision'],
                protocolErrors=[e['data'] for e in events if e['type']=='member.bounty.artifact.protocol_error'],
                phases=phases,resources=output.get('resources',output.get('usage')))

def repair_summary(base,manual=False):
    plan=read(base/('manual-plan.json' if manual else 'plan.json'))
    if (base/'execution.json').exists():execution=read(base/'execution.json');stage='completed'
    elif (base/'awaiting-review.json').exists():execution=read(base/'awaiting-review.json');stage='awaiting_human_a_review'
    else:execution={'attempts':[]};stage='prepared_not_run'
    grading=read(base/'grading.json') if (base/'grading.json').exists() else None
    attempts=[]
    for row in execution['attempts']:
        attempts.append({**row,**repair_attempt(row['directory'])} if row.get('frozen') else row)
    result=dict(version=3,stage=stage,plan=plan,analysisSha256=digest(Path(__file__)),execution={k:v for k,v in execution.items() if k!='attempts'},
                attempts=attempts,grading=grading,httpRequests=sum(a.get('httpRequests',0) for a in attempts),
                interpretation='Offline fixture and real provider evidence remain distinct; custom expectations are not independent correctness.')
    path=base/'repair-summary.json';path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n');path.with_suffix('.json.sha256').write_text(digest(path)+'\n')
    print(json.dumps({'stage':stage,'attempts':len(attempts),'httpRequests':result['httpRequests']},ensure_ascii=False))

def aggregate(rows):
    available=bool(rows) and all(r['httpRequests']==r['reportedUsageAvailability'].get('available',0)
                               and r['httpRequests']==sum(r['reportedUsageAvailability'].values()) for r in rows)
    return dict(attempts=len(rows),terminalArtifacts=sum(r['artifactTerminal'] for r in rows),
                independentPassed=sum(r['rootPassed'] is True for r in rows) if all(r['rootPassed'] is not None for r in rows) else None,
                newCalls=sum(r['newCalls'] for r in rows),httpRequests=sum(r['httpRequests'] for r in rows),
                seededCalls=sum((r['prior'] or {}).get('usage',{}).get('modelCalls',0) for r in rows),
                wallMs=sum(r['elapsedMs'] for r in rows),seededElapsedMs=sum(r['recoveredElapsedMs'] for r in rows),
                reportedNewTokens={k:sum(r['totalRootUsage'][k]-(r['prior'] or {}).get('usage',{}).get(k,0) for r in rows) if available else None
                                   for k in ['inputTokens','outputTokens','totalTokens']},
                publicChecks=sum(r['publicChecks'] for r in rows),publicPasses=sum(r['publicPasses'] for r in rows),
                serviceSubmissions=sum(r['submissions'] for r in rows),bountySubmissions=sum(r['bountySubmitted'] for r in rows),
                publicAcceptances=sum(r['accepted'] for r in rows),integrations=sum(r['integrations'] for r in rows),
                invalidJSON=sum(r['invalidJSON'] for r in rows),toolExecutionErrors=sum(r['toolExecutionErrors'] for r in rows),
                phaseTimeouts=sum(p['phaseTimedOut'] for r in rows for p in r['phases']))

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);group=parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--plan',type=Path);group.add_argument('--repair-plan',type=Path);group.add_argument('--manual',type=Path);args=parser.parse_args()
    if args.repair_plan or args.manual:
        repair_summary(args.repair_plan or args.manual,bool(args.manual));raise SystemExit(0)
    base=args.plan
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
        response_failures=[];pending=[];response_index=0
        for event in events:
            if event['type']=='pi.tool_arguments':pending.append(event['data'])
            if event['type']=='pi.response_integrity':
                response_index+=1;response=event['data']
                if not response['normalEnd'] or any(not p['integrityValid'] for p in pending):
                    response_failures.append(dict(responseIndex=response_index,response=response,tools=pending))
                pending=[]
        root=report['results'][0];grade=grades.get(attempt['runId'])
        rows.append(dict(**attempt,source=manifest['source'],profile=manifest['profile'],prior=manifest['prior'],taskSha256=manifest['taskSha256'],
                         manifestSha256=digest(directory/'manifest.json'),completionSha256=digest(directory/'completion.json'),
                         model=manifest['config']['runtime']['model'],execution=root.get('execution'),completedBy=root.get('completedBy'),rootError=root.get('error'),
                         elapsedMs=output['elapsedMs'],recoveredElapsedMs=output['recoveredElapsedMs'],phases=output['phases'],
                         rootReceipt=output.get('receipt'),rootPassed=grade['passed'] if grade else None,gradeReason=grade['reason'] if grade else None,
                         workGrades=grade['work'] if grade else [],
                         httpRequests=count('pi.http_request.started'),stopReasons=dict(Counter(r['stopReason'] for r in responses)),
                         wireFinishReasons=dict(Counter(r.get('wireFinishReason') for r in responses)),
                         responseFailures=response_failures,maxReportedResponseOutput=max((r['outputTokens'] for r in responses),default=None),
                         reportedUsageAvailability=dict(Counter(r['usageAvailability'] for r in responses)),
                         toolRequests=len(parameters),integrityBlocked=sum(not p['integrityValid'] for p in parameters),
                         invalidJSON=sum(p['jsonComplete'] is False for p in parameters),authorizationDenied=sum(not p['allowed'] for p in parameters),
                         toolExecutionErrors=count('pi.tool_execution_end',isError=True),
                         integrationDecisions=[e['data'] for e in events if e['type']=='member.bounty.artifact.integration_decision'],
                         editStates=dict(Counter(e['data']['state'] for e in events if e['type']=='artifact.edited')),
                         draftEdits=count('artifact.edited',state='draft'),changedDraftEdits=count('artifact.edited',state='draft',changed=True),
                         unchangedDraftEdits=count('artifact.edited',state='draft',changed=False),
                         publicChecks=count('artifact.public_checked'),publicPasses=count('artifact.public_checked',passed=True),
                         submissions=count('artifact.submitted'),rejections=count('artifact.submission_rejected'),
                         bountySubmitted=count('member.bounty.submitted'),accepted=count('member.bounty.verified',status='accepted'),
                         integrations=count('member.bounty.artifact.integrated'),restores=count('artifact.restored')))
    frozen_rows=[r for r in rows if r.get('frozen')]
    result=dict(version=2,source=plan['source'],analysisSha256=digest(Path(__file__)),kind=plan['kind'],plannedMaximum=plan['maxAttempts'],
                actualAttempts=execution['actualAttempts'],frozenAttempts=execution['frozenAttempts'],gate=execution['gate'],reason=execution['reason'],
                externalBlock=execution['externalBlock'],unrun=execution['unrun'],attempts=rows,
                newCalls=sum(a.get('newCalls',0) for a in rows),httpRequests=sum(a.get('httpRequests',0) for a in rows),
                groups={name:aggregate(selected) for name,selected in {
                    'single_2048':[r for r in frozen_rows if r['kind']=='single' and r['codeTokens']==2048],
                    'single_8192':[r for r in frozen_rows if r['kind']=='single' and r['codeTokens']==8192],
                    'snapshots':[r for r in frozen_rows if r['kind']=='snapshot'],
                    'all':frozen_rows}.items()},
                interpretation='Engineering calibration with new artifact criterion; snapshot attempts include prior consumption and are not autonomous-help trials. No mechanism efficacy claim.')
    path=base/'summary.json';path.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n');path.with_suffix('.json.sha256').write_text(digest(path)+'\n')
    print(json.dumps({k:result[k] for k in ['actualAttempts','frozenAttempts','gate','reason','externalBlock','newCalls','httpRequests']},ensure_ascii=False))
    for row in rows:print(row['order'],row['kind'],row.get('taskId',row.get('sourceOrder')),row['codeTokens'],row.get('artifactTerminal'),row.get('rootPassed'),row.get('newCalls'))
