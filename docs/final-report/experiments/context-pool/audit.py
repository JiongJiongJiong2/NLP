"""Independently recompute the five-pair results from the raw school-model traces."""

import argparse
import hashlib
import json
import statistics
from collections import Counter
from pathlib import Path
from zipfile import ZipFile


def audit(read):
    def load(name):
        return json.loads(read(name))

    design = load('design.json')
    assert design['frozenDigest'] == '1e605707f3ed2f3efc29fafd6195f447e6be8fcc6860c5f0eec13ec7204647f7'
    assert len(set(item['code'] for item in design['expected'])) == design['pairs']
    cases, rows = {}, []
    for item in design['schedule']:
        pair, arm = item['pair'], item['arm']
        expected = design['expected'][pair - 1]
        prefix = item['id'] + '/execution/'
        recorded = load(item['id'] + '/outcome.json')
        config, tasks, report = (load(prefix + name + '.json') for name in ('config','tasks','report'))
        assert tasks == cases.setdefault(pair, tasks), 'Input differs within pair'
        assert config['runtime']['apiKey'] == '[REDACTED]'
        assert config['runtime']['model'] == design['model'] and config['callPolicy'] == 'bounded'
        assert config['contextPool'] == (arm == 'on') and config['maxModelCalls'] == design['armCap']
        events = [json.loads(line) for line in read(prefix + 'events.jsonl').splitlines()]
        assert [e['sequence'] for e in events] == list(range(1,len(events)+1))
        assert events[-1]['type'] == 'run.completed'
        calls = sum(e['type'] == 'runtime.model_call_started' for e in events)
        tools = sum(e['type'] == 'pi.tool_execution_start' for e in events)
        assert calls == report['usage']['modelCalls'] == recorded['logicalCalls'] <= design['armCap']
        assert tools == report['usage']['toolCalls']
        assert len(recorded['http']['statuses']) == recorded['http']['started'] <= design['armCap']
        requests = [e['sequence'] for e in events if e.get('agentId') == 'intake' and
                    e['type'] == 'pi.tool_execution_start' and e['data']['toolName'] == 'ask_human']
        deliveries = [e for e in events if e.get('agentId') == 'reviewer' and e.get('taskId') == 'ticket'
                      and e['type'] == 'member.soleil.blackboard.delivered']
        file_ok = receipt_ok = False
        if deliveries:
            files = deliveries[-1]['data']['files']
            for record in files:
                if record['path'] == 'ticket.json':
                    artifact = read(prefix + 'artifacts/ticket.json')
                    receipt_ok = len(artifact) == record['bytes'] and hashlib.sha256(artifact).hexdigest() == record['sha256']
                    document = json.loads(artifact)
                    file_ok = all(document.get(k) == v for k,v in expected.items())
        result = next((r for r in report['results'] if r['taskId'] == 'ticket'), {})
        answer_ok = all(v in result.get('answer','') for v in expected.values())
        reviewer_ok = result.get('agentId') == 'reviewer' and result.get('status') == 'success'
        passed = bool(requests and file_ok and receipt_ok and answer_ok and reviewer_ok and
                      report['status'] == 'success' and not recorded['stopReason'])
        assert passed == recorded['accepted']
        retrievals = [e['sequence'] for e in events if e.get('agentId') == 'reviewer' and
                      e['type'] == 'member.soleil.context.lookup' and e['data'].get('entryIds')]
        reviewer_tools = Counter(e['data']['toolName'] for e in events if e.get('agentId') == 'reviewer' and
                                 e['type'] == 'pi.tool_execution_start')
        rows.append(dict(pair=pair, arm=arm, accepted=passed, seconds=report['elapsedMs']/1000,
                         calls=calls, http=recorded['http']['started'], tools=tools,
                         requester_events=requests, reviewer_delivery_event=deliveries[-1]['sequence'] if deliveries else None,
                         reviewer_lookup_events=retrievals, reviewer_tools=dict(reviewer_tools)))
    return rows


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive',type=Path)
    parser.add_argument('--directory',type=Path,default=Path('runs/final-report-context-pool/hkgai-20261207'))
    args = parser.parse_args()
    if args.archive:
        with ZipFile(args.archive) as archive:
            assert archive.testzip() is None
            rows = audit(archive.read)
    else:
        rows = audit(lambda name:(args.directory/name).read_bytes())
    for row in rows:
        print(json.dumps(row, ensure_ascii=False))
    for group in ('off','on'):
        subset = [r for r in rows if r['arm']==group]
        print(group, 'passed',sum(r['accepted'] for r in subset),'of',len(subset),
              'logical',sum(r['calls'] for r in subset),'http',sum(r['http'] for r in subset),
              'mean seconds',round(statistics.mean(r['seconds'] for r in subset),3))
