import test from 'node:test';
import assert from 'node:assert/strict';
import { EvidenceStore, type EvidencePacket } from '../src/strategies/bounty/handoff/evidence-store.js';
test('projection changes only body visibility; exact version reads preserve conflict and unresolved data', () => {
  const store = new EvidenceStore('root', new Set(['source-1']));
  const packet: EvidencePacket = { rootTaskId: 'root', workUnitId: 'researcher.1', actor: 'researcher', revision: 1,
    unresolved: ['whole packet limitation'], claims: [{ id: 'c1', questionId: 'q1', status: 'conflict', summary: 'Conflicting dates',
      body: 'BODY_SENTINEL: the sources disagree on the effective date.', sourceIds: ['source-1'], unresolved: ['effective date uncertain'] }] };
  const published = store.publish(packet);
  packet.claims[0]!.body = 'external mutation';
  const full = store.project('full'), reference = store.project('reference');
  assert.match(JSON.stringify(full), /BODY_SENTINEL/);
  assert.doesNotMatch(JSON.stringify(reference), /BODY_SENTINEL/);
  assert.deepEqual(full.map(p => ({ ...p, claims: p.claims.map(({ body, ...c }) => c) })), reference);
  const ref = { ...published, rootTaskId: 'root', claimId: 'c1' };
  assert.equal(store.hasSeen('owner', ref), false);
  store.importFull('full-owner');
  assert.equal(store.hasSeen('full-owner', ref), true);
  const read = store.read('owner', ref);
  assert.equal(store.hasSeen('owner', ref), true);
  assert.match(read.body, /BODY_SENTINEL/);
  read.body = 'mutation';
  assert.match(store.read('owner', ref).body, /BODY_SENTINEL/);
  assert.equal(store.reads.length, 2);
  for (const bad of [{ ...ref, rootTaskId: 'other' }, { ...ref, hash: 'wrong' }, { ...ref, revision: 2 }, { ...ref, claimId: 'absent' }]) assert.throws(() => store.read('owner', bad));
  assert.throws(() => store.publish(packet));
});
