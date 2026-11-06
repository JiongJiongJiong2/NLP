"""Read-only analysis of the closed nine-request HKGAI calibration; no model/scorer calls."""
import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read(path):
    assert digest(path) == Path(str(path) + '.sha256').read_text().strip(), path
    return json.loads(path.read_text())


def verify_unit(directory):
    seal = read(directory / 'completion.json')
    for name, expected in seal['files'].items():
        path = (directory / name).resolve()
        assert path.is_relative_to(directory.resolve()), name
        assert digest(path) == expected, path
    return len(seal['files'])


def summarize(root):
    names = ['hkgai-execution-live-2026-11-06',
             'hkgai-execution-backend-validation-2026-11-06',
             'hkgai-tool-parameters-2026-11-06']
    rows, plans, sealed = [], [], 0
    for name in names:
        directory = root / name
        plan, execution = read(directory / 'plan.json'), read(directory / 'execution.json')
        assert execution['planSha256'] == digest(directory / 'plan.json')
        units = execution.get('units', [execution.get('unit')])
        unit_requests = 0
        for unit in units:
            assert unit and unit['frozen'], unit
            base = Path(unit['directory'])
            sealed += verify_unit(base)
            events = [json.loads(line) for line in (base / 'events.jsonl').read_text().splitlines()]
            requests, current = {}, None
            for event in events:
                kind, data = event['type'], event['data']
                if kind == 'pi.model_request.started':
                    current = data['logicalCall']
                    requests[current] = {'logicalCall': current, 'startedAt': event['timestamp'],
                                         'configuredOutputCeiling': data['maxOutputTokens'], 'tools': []}
                index = data.get('logicalCall', current)
                if index not in requests:
                    continue
                row = requests[index]
                if kind == 'pi.request_parameters':
                    row['parameters'] = data
                elif kind == 'pi.http_request.started':
                    row['httpAttempts'] = row.get('httpAttempts', 0) + 1
                elif kind == 'pi.http_response':
                    row['httpStatus'] = data['status']
                elif kind == 'pi.wire_response':
                    row['wire'] = data
                elif kind in ['pi.model_request.completed', 'pi.model_request.interrupted']:
                    row.update(elapsedMs=data['elapsedMs'], endedAt=event['timestamp'], endEvent=kind)
                elif kind == 'pi.tool_arguments':
                    row['tools'].append(data)
            for row in requests.values():
                row.update(order=len(rows) + 1, plan=name, planSha256=digest(directory / 'plan.json'),
                           sourceCommit=plan['source']['commit'], unitId=unit['id'], directory=str(base),
                           eventsSha256=digest(base / 'events.jsonl'), completionSha256=digest(base / 'completion.json'))
                wire = row.get('wire', {})
                usage = wire.get('providerUsage') if wire.get('usageAvailability') == 'available' else None
                row['providerUsage'] = usage
                row['usageAvailability'] = 'available' if usage else 'unavailable'
                unit_requests += row.get('httpAttempts', 0)
                rows.append(row)
        assert unit_requests == execution['httpAttempts'] == execution['reservedCalls'], name
        plans.append({'directory': str(directory), 'planSha256': digest(directory / 'plan.json'),
                      'executionSha256': digest(directory / 'execution.json'), 'actualCalls': execution['reservedCalls'],
                      'passed': execution['passed'], 'reason': execution['reason'], 'unrunInThisPlan': execution.get('unrun')})
    assert len(rows) == sum(r['httpAttempts'] for r in rows) == sum(p['actualCalls'] for p in plans) == 9
    known = [r for r in rows if r['providerUsage'] is not None]
    tokens = {key: sum(r['providerUsage'][key] for r in known)
              for key in ['prompt_tokens', 'completion_tokens', 'total_tokens']}
    reasoning_available = all('reasoning_tokens' in r['providerUsage'].get('completion_tokens_details', {}) for r in known)
    tokens['reasoning_tokens'] = sum(r['providerUsage']['completion_tokens_details']['reasoning_tokens'] for r in known) if reasoning_available else None
    assert len(known) == 6 and tokens == {'prompt_tokens': 14122, 'completion_tokens': 6638,
                                        'total_tokens': 20760, 'reasoning_tokens': 6084}
    tool_execution = read(root / names[-1] / 'execution.json')
    receipt = tool_execution['unit']['result']['artifact']
    assert receipt['scope'] == 'root' and receipt['syntax'] == 'valid' and receipt['publicPassed']
    assert len(tool_execution['toolArguments']) == 3
    assert all(t['jsonComplete'] and t['parsedArgumentsMatch'] and t['integrityValid'] and t['allowed']
               for t in tool_execution['toolArguments'])
    diagnosis = {}
    backend = read(root / names[1] / 'execution.json')
    for unit in backend['units']:
        if unit['id'] not in ['A2-bound', 'A3-bound']:
            continue
        directory = Path(unit['directory'])
        integration = read(directory / 'integration-input.json')
        prompt = read(directory / 'prompt.json')['prompt']
        row = next(r for r in rows if r['unitId'] == unit['id'])
        diagnosis[unit['id']] = {'directory': str(directory), 'outputSha256': digest(directory / 'output.json'),
            'promptSha256': digest(directory / 'prompt.json'), 'promptBytes': len(prompt.encode()),
            'ownerSourceBytes': len(integration['currentOwner']['source'].encode()),
            'candidateSourceBytes': len(integration['proposedCandidate']['source'].encode()),
            'candidateLines': len(integration['proposedCandidate']['source'].splitlines()),
            'ownerHash': integration['currentOwner']['hash'], 'candidateHash': integration['proposedCandidate']['hash'],
            'ownerSyntax': integration['currentOwner']['syntax'], 'candidateSyntax': integration['proposedCandidate']['syntax'],
            'decision': unit.get('decision'), 'execution': unit['execution'], 'wire': row['wire']}
    assert diagnosis['A2-bound']['decision'] and diagnosis['A3-bound']['decision'] is None
    assert diagnosis['A3-bound']['wire']['channels']['reasoning']['utf8Bytes'] == 300686
    assert diagnosis['A3-bound']['wire']['channels']['content']['utf8Bytes'] == 0
    return {'version': 1, 'scope': 'Closed nine-request configuration/transport calibration only',
        'analysisSha256': digest(Path(__file__)), 'actualLogicalCalls': 9, 'actualHttpAttempts': 9,
        'wholeAttemptRetries': 0, 'readOnlyMetadataRequestsSeparate': 4, 'earlierG1CallsSeparate': 2,
        'requestsWithUsage': len(known), 'requestsWithoutUsage': len(rows) - len(known),
        'knownTokenSubtotalOnly': tokens, 'exactCost': 'unavailable',
        'httpStatusCounts': dict(Counter(str(r.get('httpStatus')) for r in rows)),
        'plans': plans, 'requests': rows, 'sealedFilesVerified': sealed,
        'decisionCompleteness': {'complete': 1, 'attempts': 2, 'generalReliabilityValidated': False},
        'toyToolDelivery': {'completeParameters': 3, 'requests': 3, 'rootReceipt': receipt,
                            'independentBenchmarkGrade': 'not_applicable'},
        'capacityEvidence': read(root / names[1] / 'derived-capabilities.json'),
        'defaultObservation': read(root / names[1] / 'default-observation.json'),
        'a3Diagnosis': diagnosis, 'liveRoundClosed': True, 'G1G2Ready': False}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    result = summarize(args.root)
    with args.out.open('x', encoding='utf8') as stream:
        stream.write(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    with Path(str(args.out) + '.sha256').open('x') as stream:
        stream.write(digest(args.out) + '\n')
    print(json.dumps({k: result[k] for k in ['actualLogicalCalls', 'actualHttpAttempts', 'requestsWithUsage',
                                           'requestsWithoutUsage', 'knownTokenSubtotalOnly', 'sealedFilesVerified', 'G1G2Ready']}, ensure_ascii=False))
