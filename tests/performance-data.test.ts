import { prepareMemo } from '../src/strategies/bounty/performance-pipeline/memo.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadPublic } from '../evaluation/performance-pipeline/data.js';
import { gradeFinal, type Gold } from '../evaluation/performance-pipeline/score.js';

for (const [indexName, count, expected] of [['dev-index.json', 6, 2], ['confirmation-index.json', 12, 4], ['memory-index.json', 10, -1]] as const) test(`${indexName}: full-source integrity and executable private rubrics`, () => {
  const root = 'evaluation/data/performance-pipeline-v1';
  const index = JSON.parse(readFileSync(join(root, indexName), 'utf8'));
  assert.equal(index.entries.length, count);
  const structures: Record<string, number> = {};
  for (const entry of index.entries) {
    const { task, corpus } = loadPublic(join(root, entry.task), join(root, entry.corpus));
    structures[task.structure] = (structures[task.structure] ?? 0) + 1;
    const gold: Gold = JSON.parse(readFileSync(join(root, entry.gold), 'utf8'));
    const answer = { taskId: task.id, markdown: 'Synthetic gold roundtrip: not a model result.', claims: gold.targets.map(t => ({ targetId: t.targetId, verdict: t.verdict,
      findings: Object.fromEntries(Object.entries(t.findings).map(([key, values]) => [key, values[0]])), explanation: 'Synthetic data-preparation check only.',
      citations: t.evidencePackages[0]!.map(ref => { const [docId, passageId] = ref.split('/'); return corpus.read({ docId: docId!, passageId: passageId! }).reference; }),
    })) };
    const deliverable = () => prepareMemo(task,{ taskId:answer.taskId,claims:answer.claims.map(({explanation:_explanation,...claim})=>claim) });
    assert.equal(gradeFinal(deliverable(), task, corpus, gold).structuredPass, true, task.id);
    answer.claims[0]!.findings = {};
    assert.throws(deliverable,/FINDING_KEYS/);
  }
  if (expected >= 0) assert.deepEqual(structures, { easy: expected, wide: expected, dependent: expected });
  else { assert.equal(index.entries.filter((e: any) => e.split === 'history').length, 4); assert.equal(index.entries.filter((e: any) => e.split === 'transfer').length, 6); }
});

 test('confirmation RFC source families do not overlap development', () => {
  const root = 'evaluation/data/performance-pipeline-v1';
  const sources = (name: string) => {
    const index = JSON.parse(readFileSync(join(root, name), 'utf8'));
    return new Set<string>(index.entries.flatMap((e: any) => JSON.parse(readFileSync(join(root, e.corpus), 'utf8')).documents.map((d: any) => d.sourceId)));
  };
  const dev = sources('dev-index.json');
  assert.deepEqual([...sources('confirmation-index.json')].filter(x => dev.has(x)), []);
});

test('memory history/transfer RFCs are mutually disjoint and excluded from main development/confirmation', () => {
  const root = 'evaluation/data/performance-pipeline-v1';
  const index = JSON.parse(readFileSync(join(root, 'memory-index.json'), 'utf8'));
  const refs = (entries: any[]) => new Set<string>(entries.flatMap(e => JSON.parse(readFileSync(join(root, e.corpus), 'utf8')).documents.map((d: any) => d.sourceId)));
  const history = refs(index.entries.filter((e: any) => e.split === 'history')), transfer = refs(index.entries.filter((e: any) => e.split === 'transfer'));
  assert.deepEqual([...history].filter(s => transfer.has(s)), []);
  const main = refs(['dev-index.json', 'confirmation-index.json'].flatMap(name => JSON.parse(readFileSync(join(root, name), 'utf8')).entries));
  assert.deepEqual([...history, ...transfer].filter(s => main.has(s)), []);
});
