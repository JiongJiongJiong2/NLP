"""Post-freeze time ablation analysis. Loads no hidden tests and calls no models."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
from statistics import median


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read(path, frozen=False):
    if frozen and sha(path) != path.with_suffix(path.suffix + '.sha256').read_text().strip():
        raise ValueError(f'Checksum mismatch: {path}')
    return json.loads(path.read_text())


def summarize(directory):
    plan = read(directory / 'time-plan.json', True)
    execution = read(directory / 'execution.json', True)
    matrix = read(directory / 'matrix.json', True)
    grades = {}
    grading_paths = []
    for suite in matrix['suites']:
        paths = list((directory / suite['suiteId']).glob('grading-*/summary.json'))
        if len(paths) != 1:
            raise ValueError(f'Expected one independent grading summary per suite: {suite}')
        grading_paths.append(str(paths[0]))
        for grade in read(paths[0], True)['grades']:
            grades[grade['runId']] = grade
    rows = []
    for attempt in execution['attempts']:
        if 'runId' not in attempt:
            rows.append(dict(**attempt, artifactFrozen=False, passed=None))
            continue
        run = Path(attempt['directory'])
        seal = read(run / 'completion.json', True)
        for name, expected in seal['files'].items():
            if sha(run / name) != expected:
                raise ValueError(f'Completion seal mismatch: {run / name}')
        manifest = read(run / 'manifest.json', True)
        if manifest['timeAblation'] != dict(condition=attempt['condition'], repeat=attempt['repeat'], order=attempt['order'], planSha256=sha(directory / 'time-plan.json')):
            raise ValueError('Attempt/plan identity mismatch')
        report = read(run / 'report.json') if (run / 'report.json').exists() else None
        cooperation = read(run / 'cooperation.json', True) if (run / 'cooperation.json').exists() else {}
        phases = cooperation.get('phases', [])
        events = [json.loads(line) for line in (run / 'events.jsonl').read_text().splitlines() if line.strip()]
        checks = []
        for event in events:
            if event['type'] == 'member.bounty.v2.public_checked':
                checks.append(event['data'])
            elif event['type'] == 'member.bounty.file_tool' and event.get('agentId') == 'A' and event['data'].get('name') == 'run_public':
                checks.append(event['data']['result'])
        final = read(run / 'final-artifact.json', True)
        last = next((check for check in reversed(checks) if check.get('artifactHash') == final['sha256']), None)

        def count(kind, **fields):
            return sum(event['type'] == kind and all(event['data'].get(k) == v for k, v in fields.items()) for event in events)

        grade = grades[attempt['runId']]
        usage = read(run / 'usage.json', True)
        decisions = cooperation.get('decisions', [])
        rows.append(dict(**attempt, artifactFrozen=True, source=manifest['source'], manifestSha256=sha(run / 'manifest.json'),
                         configSha256=manifest['configSha256'], taskSha256=manifest['taskSha256'],
                         model=report['model'] if report else None, runtime=read(run / 'config.json')['runtime'],
                         startedAt=report.get('startedAt') if report else None,
                         rootStatus=report['results'][0]['status'] if report else None,
                         rootError=report['results'][0].get('error') if report else 'report_unavailable',
                         passed=grade['passed'], gradeReason=grade.get('reason'), scorerVersion=grade['scorerVersion'],
                         elapsedMs=usage['elapsedMs'], logicalCalls=usage['logicalCalls'], toolCalls=usage['toolCalls'],
                         tokenUsageAvailable=usage['tokenUsageAvailable'], reportedUsage=usage['reportedUsage'],
                         publicPassed=last['passed'] if last else None, publicHash=last['artifactHash'] if last else None,
                         finalArtifactHash=final['sha256'], completionSha256=sha(run / 'completion.json'),
                         phases=phases, phaseTimeouts=sum(phase['phaseTimedOut'] for phase in phases),
                         phaseFailures=sum(phase['status'] != 'success' for phase in phases),
                         ownerWorkRounds=cooperation.get('ownerWorkRounds'), dispatches=cooperation.get('dispatches'),
                         stopReason=cooperation.get('stopReason'), decisions=decisions,
                         decisionCounts=dict(Counter(decision['action'] for decision in decisions)),
                         decisionDiagnostics=cooperation.get('decisionDiagnostics', []), offers=cooperation.get('offers', []),
                         posts=count('member.bounty.posted'), bids=count('member.bounty.v2.bid_decision', action='bid'),
                         declines=count('member.bounty.v2.bid_decision', action='decline'), claims=count('member.bounty.claimed'),
                         submissions=count('member.bounty.submitted'), accepted=count('member.bounty.verified', status='accepted'),
                         rejected=count('member.bounty.verified', status='rejected'), integrated=count('member.bounty.v2.integrated'),
                         requestNotScheduled=count('member.bounty.v2.request_not_scheduled'),
                         helperToolSequences=[dict(taskId=phase['taskId'], tools=[event['data'].get('toolName') for event in events
                                                  if event['type'] == 'pi.tool_execution_end' and event.get('taskId') == phase['taskId']])
                                              for phase in phases if phase['phase'] == 'solve'],
                         passedAfterPhaseFailure=grade['passed'] and any(phase['status'] != 'success' for phase in phases)))
    groups = []
    for condition in plan['conditions']:
        members = [row for row in rows if row['condition'] == condition['id'] and row['artifactFrozen']]
        counts = Counter()
        for row in members:
            counts.update(row['decisionCounts'])
        diagnostics = [decision for row in members for decision in row['decisionDiagnostics']]
        feasible = [decision for decision in diagnostics if decision['afterDecision']['canScheduleHelp']]
        groups.append(dict(condition=condition['id'], planned=6, attempted=sum(row['condition'] == condition['id'] for row in rows),
                           frozen=len(members), passed=sum(row['passed'] for row in members),
                           perTask={task['id']: dict(passed=sum(row['passed'] for row in members if row['taskId'] == task['id']),
                                                    total=sum(row['taskId'] == task['id'] for row in members)) for task in plan['tasks']},
                           completed=sum(row['executionStatus'] == 'completed' for row in members),
                           episodeTimeouts=sum(row['executionStatus'] == 'timeout' for row in members),
                           elapsedMs=sum(row['elapsedMs'] for row in members), medianMs=median([row['elapsedMs'] for row in members]) if members else None,
                           logicalCalls=sum(row['logicalCalls'] for row in members) if all(row['logicalCalls'] is not None for row in members) else None,
                           phaseTimeouts=sum(row['phaseTimeouts'] for row in members),
                           phaseFailures=sum(row['phaseFailures'] for row in members),
                           passedAfterPhaseFailure=sum(row['passedAfterPhaseFailure'] for row in members),
                           rootErrors=dict(Counter(row['rootError'] for row in members if row['rootError'])),
                           offerCounts=dict(Counter(offer['action'] for row in members for offer in row['offers'])),
                           decisionAvailability=dict(total=len(diagnostics), feasible=len(feasible),
                                                     actionsWhenFeasible=dict(Counter(decision['action'] for decision in feasible)),
                                                     unavailableReasons=dict(Counter(reason for decision in diagnostics for reason in decision['afterDecision']['reasons']))),
                           stopReasons=dict(Counter(row['stopReason'] for row in members if row['stopReason'] is not None)), decisionCounts=dict(counts),
                           **{name: sum(row[name] for row in members) for name in ['posts', 'bids', 'claims', 'submissions', 'accepted', 'integrated', 'requestNotScheduled']}))
    pairs = []
    index = {(row['condition'], row['taskId'], row['repeat']): row for row in rows if row['artifactFrozen']}
    for first, second in [('A', 'B'), ('B', 'C'), ('S180', 'S600'), ('S600', 'C')]:
        matched = []
        for task in plan['tasks']:
            for repeat in [1, 2]:
                a, b = index.get((first, task['id'], repeat)), index.get((second, task['id'], repeat))
                if a and b:
                    matched.append(dict(taskId=task['id'], repeat=repeat, firstPassed=a['passed'], secondPassed=b['passed'],
                                        elapsedDeltaMs=b['elapsedMs']-a['elapsedMs'],
                                        callsDelta=b['logicalCalls']-a['logicalCalls'] if None not in [a['logicalCalls'], b['logicalCalls']] else None))
        pairs.append(dict(first=first, second=second, pairs=matched))
    return dict(schemaVersion=1, analysisSha256=sha(Path(__file__)), experimentId=plan['experimentId'], source=plan['source'], kind=plan['kind'],
                planned=30, actualAttempts=execution['actualAttempts'], frozenAttempts=execution['frozenAttempts'],
                unrun=execution['unrun'], blocked=execution['blocked'], planSha256=sha(directory / 'time-plan.json'),
                conditions=plan['conditions'], timing=plan['timing'], gradingPaths=grading_paths, groups=groups, pairedComparisons=pairs, attempts=rows,
                interpretation='Three independent dev tasks, two repeats, five fixed conditions. No inference of statistical equivalence or general superiority. Unknown token/fees are not zero.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--matrix', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    result = summarize(args.matrix)
    args.out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    args.out.with_suffix(args.out.suffix + '.sha256').write_text(sha(args.out) + '\n')
    for group in result['groups']:
        print(f"{group['condition']}: {group['passed']}/{group['frozen']}, {group['elapsedMs']/1000:.3f}s, "
              f"{group['logicalCalls']} calls, {group['phaseTimeouts']} phase timeouts, {group['posts']} posts")
