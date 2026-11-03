import test from 'node:test';
import assert from 'node:assert/strict';
import { BountyLedger } from '../src/strategies/bounty/ledger.js';

import type { BountyKind, Receipt, Submission } from '../src/strategies/bounty/contracts.js';
const target = { id: 'dedup-key', revision: 1, artifactHash: 'a'.repeat(64) };
const spec = (id = 'b1', kind: BountyKind = 'CHALLENGE') => ({
  id, kind, description: 'Check whether deduplication loses a valid row',
  acceptanceSpec: 'Reproduce on original input rules and frozen candidate', target,
});
function submitted(ledger: BountyLedger, id = 'b1', actor = 'B', evidenceHash = 'b'.repeat(64), kind: BountyKind = 'CHALLENGE') {
  const opened = ledger.post('A', spec(id, kind));
  const claimed = ledger.claim(actor, id, opened.version);
  return ledger.submit(actor, id, claimed.version, claimed.lease!.token, {
    evidenceRef: 'artifact://counterexample', evidenceHash, target,
    reproduction: 'Run public fixture against frozen candidate',
  });
}
const receipt = (id = 'check1', verdict: Receipt['verdict'] = 'valid') => ({
  id, verdict, verifierVersion: 'fixture-checker-v1', currentTarget: target,
  evidenceHash: 'b'.repeat(64), reproduced: true, withinOriginalSpec: true,
});

test('one of two simultaneous claims wins; the other sees stale state', async () => {
  const ledger = new BountyLedger(['A', 'B', 'C']);
  ledger.post('A', spec());
  const attempts = await Promise.allSettled(['B', 'C'].map(actor =>
    Promise.resolve().then(() => ledger.claim(actor, 'b1', 1))));
  assert.equal(attempts.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(attempts.filter(x => x.status === 'rejected').length, 1);
});

test('expired lease cannot submit after another agent takes over', () => {
  let now = 0;
  const ledger = new BountyLedger(['A', 'B', 'C'], { clock: () => now });
  ledger.post('A', spec());
  const old = ledger.claim('B', 'b1', 1, 10);
  now = 11;
  assert.deepEqual(ledger.expireLeases(), ['b1']);
  const replacement = ledger.claim('C', 'b1', ledger.get('b1').version, 10);
  assert.throws(() => ledger.submit('B', 'b1', replacement.version, old.lease!.token, {} as Submission), /claimant/);
});

test('verified settlement is idempotent and immutable to callers', () => {
  const ledger = new BountyLedger(['A', 'B', 'C']);
  const row = submitted(ledger);
  const result = ledger.settle('b1', row.version, receipt());
  result.status = 'open';
  assert.equal(ledger.settle('b1', row.version, receipt()).status, 'accepted');
  assert.deepEqual(ledger.credits(), { B: 1 });
  assert.equal(ledger.get('b1').status, 'accepted');
});

test('a changed artifact version blocks settlement without rewarding', () => {
  const ledger = new BountyLedger(['A', 'B', 'C']);
  const row = submitted(ledger);
  assert.throws(() => ledger.settle('b1', row.version, {
    ...receipt(), currentTarget: { ...target, revision: 2 },
  }), /target changed/);
  assert.deepEqual(ledger.credits(), {});
});

test('an alleged valid counterexample must reproduce under original requirements', () => {
  const ledger = new BountyLedger(['A', 'B', 'C']);
  const row = submitted(ledger);
  assert.throws(() => ledger.settle('b1', row.version, {
    ...receipt(), withinOriginalSpec: false,
  }), /original specification/);
  assert.equal(ledger.get('b1').status, 'submitted');
});

test('inconclusive and invalid evidence earn no credit', () => {
  for (const verdict of ['indeterminate', 'invalid'] as const) {
    const ledger = new BountyLedger(['A', 'B', 'C']);
    const row = submitted(ledger);
    ledger.settle('b1', row.version, receipt('check1', verdict));
    assert.deepEqual(ledger.credits(), {});
    assert.equal(ledger.get('b1').status, verdict === 'invalid' ? 'rejected' : 'inconclusive');
  }
});

test('duplicate evidence cannot collect another reward', () => {
  const ledger = new BountyLedger(['A', 'B', 'C']);
  let row = submitted(ledger);
  ledger.settle('b1', row.version, receipt());
  row = submitted(ledger, 'b2', 'C', 'b'.repeat(64), 'SOLVE');
  assert.throws(() => ledger.settle('b2', row.version, receipt('check2')), /already rewarded/);
  assert.deepEqual(ledger.credits(), { B: 1 });
});

test('an accepted challenge cannot be rewarded again for the same target revision', () => {
  const ledger = new BountyLedger(['A', 'B', 'C']);
  const row = submitted(ledger);
  ledger.settle('b1', row.version, receipt());
  assert.throws(() => ledger.post('A', spec('b2')), /target already rewarded/);
  assert.throws(() => ledger.post('A', { ...spec('b3'), target: {
    artifactHash: target.artifactHash, revision: target.revision, id: target.id,
  } }), /target already rewarded/);
});

test('receipt must refer to the submitted evidence', () => {
  const ledger = new BountyLedger(['A', 'B', 'C']);
  const row = submitted(ledger);
  assert.throws(() => ledger.settle('b1', row.version, {
    ...receipt(), evidenceHash: 'c'.repeat(64),
  }), /evidence mismatch/);
});

test('identity, self-claim and active-work cap are enforced', () => {
  const ledger = new BountyLedger(['A', 'B', 'C']);
  assert.throws(() => ledger.post('D', spec()), /unknown agent/);
  ledger.post('A', spec());
  assert.throws(() => ledger.claim('A', 'b1', 1), /self-claim/);
  ledger.claim('B', 'b1', 1);
  ledger.post('A', spec('b2', 'SOLVE'));
  assert.throws(() => ledger.claim('B', 'b2', 1), /active work/);
  assert.throws(() => ledger.post('A', spec('b3')), /two active/);
});

test('verification outlives worker lease; public board hides token and evidence', () => {
  let now = 0;
  const ledger = new BountyLedger(['A', 'B', 'C'], { clock: () => now });
  const row = submitted(ledger);
  now = 100_000;
  assert.deepEqual(ledger.expireLeases(), []);
  assert.equal(ledger.get('b1').status, 'submitted');
  assert.equal('lease' in ledger.board()[0]!, false);
  assert.equal('submission' in ledger.board()[0]!, false);
  ledger.cancel('b1', row.version, 'verifier deadline reached');
  assert.throws(() => ledger.settle('b1', ledger.get('b1').version, receipt()), /nothing submitted/);
});
