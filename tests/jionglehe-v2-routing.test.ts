import assert from 'node:assert/strict';
import test from 'node:test';
import type { ArtifactFile } from '../src/scenarios/workspace.js';
import { CooperationRouter, type CooperationObservation } from '../src/strategies/jionglehe/v2/routing.js';

const agents = ['owner', 'first', 'second', 'third'];
const evidence = (): ArtifactFile[] => [{ path: 'checks/report.md', bytes: 12, sha256: 'a'.repeat(64) }];
function observation(overrides: Partial<CooperationObservation> = {}): CooperationObservation {
  return {
    stageId: 'stage-1', orderId: 'order-1', owner: 'owner', helper: 'second',
    topic: 'Booking boundary cases', outcome: 'useful', evidence: evidence(),
    assessment: 'peer-assessed', independentQuality: 'pending', ...overrides,
  };
}
const current = (files: readonly ArtifactFile[]): boolean => files.every(file => file.sha256 === 'a'.repeat(64));

test('routing starts at equal Beta priors in registration order and excludes the owner', () => {
  const router = new CooperationRouter(agents);
  const recommendations = router.recommend('owner', 'booking cases', current);
  assert.deepEqual(recommendations.map(({ agentId, samples, score }) => ({ agentId, samples, score })), [
    { agentId: 'first', samples: 0, score: 0.5 },
    { agentId: 'second', samples: 0, score: 0.5 },
    { agentId: 'third', samples: 0, score: 0.5 },
  ]);
  assert.throws(() => router.recommend('unknown', 'topic', current), /known agent/);
  assert.throws(() => router.recommend('owner', ' ', current), /Topic/);
  assert.throws(() => router.recommend('owner', 'x'.repeat(501), current), /500/);
});

test('only relevant current observations for the requesting owner affect routing', () => {
  const router = new CooperationRouter(agents);
  router.record(observation());
  router.record(observation({ orderId: 'order-2', helper: 'first', topic: 'Release version changelog' }));
  router.record(observation({ orderId: 'order-3', owner: 'third', helper: 'first' }));
  router.record(observation({ orderId: 'order-4', helper: 'third', evidence: [
    { ...evidence()[0]!, sha256: 'b'.repeat(64) },
  ] }));
  const recommendations = router.recommend('owner', 'BOOKING boundary', current);
  assert.equal(recommendations[0]!.agentId, 'second');
  assert.equal(recommendations[0]!.samples, 1);
  assert.equal(recommendations[0]!.score, 2 / 3);
  assert.match(recommendations[0]!.reason, /peer assessments.*independent quality pending/);
  assert.deepEqual(recommendations.slice(1).map(entry => [entry.agentId, entry.samples, entry.score]), [
    ['first', 0, 0.5], ['third', 0, 0.5],
  ]);
  assert.deepEqual(router.recommend('owner', 'Unrelated cooking recipe', current).map(entry => entry.agentId),
    ['first', 'second', 'third']);
});

test('unhelpful experience changes routing through the Beta prior and repeated retries do not count twice', () => {
  const router = new CooperationRouter(agents);
  router.record(observation({ helper: 'first', outcome: 'unhelpful' }));
  router.record(observation());
  const ranked = router.recommend('owner', 'booking', current);
  assert.deepEqual(ranked.map(entry => [entry.agentId, entry.score]), [
    ['second', 2 / 3], ['third', 1 / 2], ['first', 1 / 3],
  ]);
  assert.throws(() => router.record(observation({ outcome: 'unhelpful', topic: 'Changed topic' })), /Duplicate/);
  assert.equal(router.snapshot().length, 2);
  router.record(observation({ stageId: 'stage-2', outcome: 'unhelpful' }));
  assert.equal(router.recommend('owner', 'booking', current).find(entry => entry.agentId === 'second')!.score, 0.5);
});

test('all evidence must be current and freshness is checked anew for every recommendation', () => {
  const router = new CooperationRouter(agents);
  router.record(observation({ evidence: [...evidence(), { path: 'checks/other.md', bytes: 3, sha256: 'b'.repeat(64) }] }));
  assert.equal(router.recommend('owner', 'booking', current).find(entry => entry.agentId === 'second')!.samples, 0);
  assert.equal(router.recommend('owner', 'booking', () => true)[0]!.agentId, 'second');
  assert.equal(router.recommend('owner', 'booking', () => false)[0]!.agentId, 'first');
});

test('topic matching supports Chinese text and cannot be biased by long repeated tokens', () => {
  const router = new CooperationRouter(agents);
  router.record(observation({ topic: '预约边界检查' }));
  assert.equal(router.recommend('owner', '检查预约', current)[0]!.agentId, 'second');
  const repeated = new CooperationRouter(agents);
  repeated.record(observation({ topic: 'booking '.repeat(60) }));
  assert.equal(repeated.recommend('owner', 'booking', current)[0]!.score, 2 / 3);
});

test('invalid observations and noncanonical evidence are rejected without entering the audit history', () => {
  const router = new CooperationRouter(agents);
  const invalid: unknown[] = [
    null, { ...observation(), stageId: '' }, { ...observation(), orderId: ' ' },
    { ...observation(), owner: 'unknown' }, { ...observation(), helper: 'unknown' },
    { ...observation(), helper: 'owner' }, { ...observation(), topic: ' ' },
    { ...observation(), topic: 'x'.repeat(501) }, { ...observation(), outcome: 'correct' },
    { ...observation(), assessment: 'independent' }, { ...observation(), independentQuality: 'passed' },
    { ...observation(), evidence: [] }, { ...observation(), evidence: null },
    { ...observation(), evidence: [...evidence(), ...evidence()] },
  ];
  for (const path of ['/absolute.md', '../escape.md', 'checks/../escape.md', 'a//b.md', 'a\\b.md',
    'C:/file.md', '.env', 'folder/.git/config', 'con.md', 'checks/trailing.']) {
    invalid.push({ ...observation(), evidence: [{ ...evidence()[0]!, path }] });
  }
  for (const sha256 of ['a'.repeat(63), 'G'.repeat(64), 'A'.repeat(64), 42]) {
    invalid.push({ ...observation(), evidence: [{ ...evidence()[0]!, sha256 }] });
  }
  for (const bytes of [-1, 1.5, NaN, Number.MAX_SAFE_INTEGER + 1, '12']) {
    invalid.push({ ...observation(), evidence: [{ ...evidence()[0]!, bytes }] });
  }
  invalid.push({ ...observation(), evidence: [{ ...evidence()[0]!, content: 'unrecorded' }] });
  for (const value of invalid) assert.throws(() => router.record(value as CooperationObservation));
  assert.deepEqual(router.snapshot(), []);
  router.record(observation());
  assert.equal(router.snapshot().length, 1);
  assert.throws(() => new CooperationRouter(['owner', 'owner']), /unique/);
});

test('record, snapshot and freshness callbacks cannot mutate stored observations', () => {
  const router = new CooperationRouter(agents);
  const entry = observation();
  router.record(entry);
  entry.topic = 'unrelated';
  entry.evidence[0]!.sha256 = 'b'.repeat(64);
  entry.evidence.push({ path: 'new.md', bytes: 0, sha256: 'b'.repeat(64) });
  const snapshot = router.snapshot();
  snapshot[0]!.topic = 'also unrelated';
  snapshot[0]!.evidence[0]!.path = 'changed.md';
  snapshot[0]!.evidence.length = 0;
  router.recommend('owner', 'booking', files => {
    files[0]!.sha256 = 'c'.repeat(64);
    return true;
  });
  assert.deepEqual(router.snapshot(), [observation()]);
  assert.equal(router.recommend('owner', 'booking', current)[0]!.agentId, 'second');
});

test('disabled routing records audit observations but consistently uses the baseline prior order', () => {
  const router = new CooperationRouter(agents, false);
  router.record(observation());
  router.record(observation({ orderId: 'order-2', helper: 'first', outcome: 'unhelpful' }));
  const ranked = router.recommend('owner', 'booking', () => { throw new Error('Should not inspect ignored memory'); });
  assert.deepEqual(ranked.map(entry => [entry.agentId, entry.samples, entry.score]), [
    ['first', 0, 0.5], ['second', 0, 0.5], ['third', 0, 0.5],
  ]);
  assert.ok(ranked.every(entry => entry.reason.includes('disabled')));
  assert.equal(router.snapshot().length, 2);
  assert.throws(() => router.record(observation()), /Duplicate/);
});
