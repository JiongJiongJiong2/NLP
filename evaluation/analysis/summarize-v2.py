"""Summarize frozen v2 development attempts after independent grading.

No model calls or hidden test modules are loaded. Each --suite LABEL=PATH must
have exactly one grading summary. Run this only after freezing and scoring.
"""
import argparse
import hashlib
import json
from pathlib import Path


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read_json(path, sidecar=False):
    if sidecar and digest(path) != path.with_suffix(path.suffix + '.sha256').read_text().strip():
        raise ValueError(f'Checksum mismatch: {path}')
    return json.loads(path.read_text())


def summarize(label, suite):
    summaries = list(suite.glob('grading-*/summary.json'))
    if len(summaries) != 1:
        raise ValueError(f'Expected exactly one grading summary: {suite}')
    summary_path = summaries[0]
    summary = read_json(summary_path, True)
    rows = []
    for grade in summary['grades']:
        run = suite / grade['runId']
        seal = read_json(run / 'completion.json', True)
        # Verify all files bound by the completion seal, not just the summary.
        for name, expected in seal['files'].items():
            if digest(run / name) != expected:
                raise ValueError(f'Completion seal mismatch: {run / name}')
        manifest = read_json(run / 'manifest.json')
        report = read_json(run / 'report.json')
        cooperation = read_json(run / 'cooperation.json')
        phases = read_json(run / 'phases.json')
        events = [json.loads(line) for line in (run / 'events.jsonl').read_text().splitlines() if line.strip()]

        def count(kind, **fields):
            return sum(event['type'] == kind and all(event['data'].get(k) == v for k, v in fields.items()) for event in events)

        timings = {}
        for phase in phases:
            name = phase['phase']
            timing = timings.setdefault(name, dict(elapsedMs=0, modelWaitMs=0, toolMs=0, phases=0, timeouts=0))
            for field in ['elapsedMs', 'modelWaitMs', 'toolMs']:
                timing[field] += phase[field]
            timing['phases'] += 1
            timing['timeouts'] += int(phase['phaseTimedOut'])
        rows.append(dict(
            taskId=grade['taskId'], runId=grade['runId'], directory=str(run),
            source=manifest['source']['commit'], dirty=manifest['source']['dirty'],
            attemptKind=manifest['kind'], fixtureScenario=manifest.get('fixtureScenario'),
            provider=report['provider'], model=report['model'], startedAt=report['startedAt'],
            policy=manifest.get('cooperationPolicy'), limits=manifest['limits'], phaseTools=manifest.get('phaseTools'),
            scorerVersion=grade['scorerVersion'], passed=grade['passed'],
            executionStatus=grade['executionStatus'], elapsedMs=grade['elapsedMs'],
            logicalCalls=grade['logicalCalls'], toolCalls=grade['toolCalls'],
            reportedUsage=report['usage'], usageAvailability=manifest.get('tokenUsageAvailability'),
            stopReason=cooperation['stopReason'], decisions=cooperation['decisions'], offers=cooperation.get('offers', []),
            decisionEvidenceHashes=[item['artifactHash'] for item in cooperation.get('decisionEvidence', [])],
            posts=count('member.bounty.posted'),
            bids=count('member.bounty.v2.bid_decision', action='bid'),
            declines=count('member.bounty.v2.bid_decision', action='decline'),
            claims=count('member.bounty.claimed'), submissions=count('member.bounty.submitted'),
            accepted=count('member.bounty.verified', status='accepted'),
            rejected=count('member.bounty.verified', status='rejected'),
            integrated=count('member.bounty.v2.integrated'),
            requestNotScheduled=count('member.bounty.v2.request_not_scheduled'),
            serviceTimings=cooperation['serviceTimings'], phaseTimings=timings,
            completionSha256=digest(run / 'completion.json'),
        ))
    return dict(label=label, suite=str(suite), grading=str(summary_path), gradingSha256=digest(summary_path),
                passed=sum(row['passed'] for row in rows), total=len(rows),
                elapsedMs=sum(row['elapsedMs'] for row in rows),
                logicalCalls=sum(row['logicalCalls'] for row in rows),
                phaseTimeouts=sum(p['timeouts'] for row in rows for p in row['phaseTimings'].values()),
                posts=sum(row['posts'] for row in rows), rows=rows)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--suite', action='append', required=True, help='LABEL=FROZEN_SUITE_PATH; repeat to compare versions')
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    groups = [summarize(label, Path(path)) for label, path in (value.split('=', 1) for value in args.suite)]
    result = dict(sourceData='Sealed public execution records and post-freeze grading summaries only; no hidden tests or model calls.',
                  interpretation='Development versions are reported separately. Scripted fixtures are engineering checks, not model capability. No pooled policy accuracy.',
                  groups=groups)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    for group in groups:
        print(f"{group['label']}: {group['passed']}/{group['total']}, {group['elapsedMs']/1000:.3f}s, "
              f"{group['logicalCalls']} calls, {group['posts']} posts, {group['phaseTimeouts']} phase timeouts")
