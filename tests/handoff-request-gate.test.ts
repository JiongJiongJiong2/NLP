import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { HandoffRequestGate, auditHandoffLedger, forkHandoffRevision } from '../evaluation/handoff/request-gate.js';
test('new scope gate persists charges, rejects duplicate HTTP and refuses ledger reset', () => {
 const dir = mkdtempSync(join(tmpdir(), 'handoff-gate-'));
 try {
  const auth = { scope: 'document-handoff-v1' as const, planHash: 'test-plan', logicalLimit: 1, httpLimit: 1, userAuthorizationRecord: 'SYNTHETIC TEST AUTHORIZATION ONLY', authorizedAt: new Date().toISOString() };
  const path = join(dir, 'requests.jsonl'); const gate = new HandoffRequestGate(path, auth, 'test-plan');
  const request = { unitId: 'unit', actor: 'owner' as const, provider: 'mock' as const, model: 'mock' };
  const reservationId = gate.reserveLogical(request);
  const http = { ...request, reservationId, logicalCall: 1, bodySha256: 'test', bodyModel: 'mock', maxTokens: 100, temperature: 0 };
  gate.reserveHttp(http);
  assert.throws(() => gate.reserveHttp(http));
  assert.throws(() => gate.reserveLogical(request));
  assert.deepEqual({ logical: gate.snapshot().logical, http: gate.snapshot().http, refunds: gate.snapshot().refunds }, { logical: 1, http: 1, refunds: 0 });
  assert.equal(auditHandoffLedger(path).http, 1);
  const original = readFileSync(path, 'utf8');
  writeFileSync(path, original.replace('SYNTHETIC TEST AUTHORIZATION ONLY', 'tampered'));
  assert.throws(() => auditHandoffLedger(path));
  writeFileSync(path, original);
  assert.throws(() => new HandoffRequestGate(path, auth, 'test-plan'));
  assert.throws(() => new HandoffRequestGate(join(dir, 'other'), auth, 'wrong-plan'));
 } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('sealed resume preserves spent calls, rejects reused seal and prevents old gate charging', () => {
 const dir = mkdtempSync(join(tmpdir(), 'handoff-resume-'));
 try {
  const auth = { scope: 'document-handoff-v1' as const, planHash: 'plan', logicalLimit: 2, httpLimit: 2, userAuthorizationRecord: 'SYNTHETIC ONLY', authorizedAt: new Date().toISOString() };
  const path = join(dir, 'ledger'), seal = join(dir, 'seal.json');
  const request = { unitId: 'u', actor: 'owner' as const, provider: 'mock' as const, model: 'mock' };
  const original = new HandoffRequestGate(path, auth, 'plan'); original.reserveLogical(request); original.seal(seal);
  assert.throws(() => original.reserveLogical(request));
  const resumed = new HandoffRequestGate(path, auth, 'plan', seal);
  assert.equal(resumed.snapshot().logical, 1);
  resumed.reserveLogical({ ...request, unitId: 'u2' });
  assert.equal(resumed.snapshot().logical, 2);
  assert.throws(() => resumed.reserveLogical(request));
  assert.throws(() => new HandoffRequestGate(path, auth, 'plan', seal));
 } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('one revision carries spent quota and cannot extend authorization or fork again', () => {
 const dir = mkdtempSync(join(tmpdir(), 'handoff-revision-'));
 try {
  const auth = { scope: 'document-handoff-v1' as const, planHash: 'old', logicalLimit: 3, httpLimit: 3, userAuthorizationRecord: 'SYNTHETIC ONLY', authorizedAt: new Date().toISOString() };
  const parentLedger = join(dir, 'old'), parentSeal = join(dir, 'old.seal');
  const request = { unitId: 'u', actor: 'owner' as const, provider: 'mock' as const, model: 'mock' };
  const old = new HandoffRequestGate(parentLedger, auth, 'old'); old.reserveLogical(request); old.seal(parentSeal);
  const options = { parentLedger, parentSeal, outputLedger: join(dir, 'new'), authorization: { ...auth, planHash: 'new' }, newPlanHash: 'new', reason: 'Generic development fix' };
  assert.throws(() => forkHandoffRevision({ ...options, authorization: { ...options.authorization, logicalLimit: 4 } }));
  const revised = forkHandoffRevision(options);
  assert.equal(revised.snapshot().logical, 1);
  revised.reserveLogical(request); revised.reserveLogical({ ...request, unitId: 'u2' });
  assert.throws(() => revised.reserveLogical(request));
  assert.equal(auditHandoffLedger(options.outputLedger).logical, 3);
  const nextSeal = join(dir, 'new.seal'); revised.seal(nextSeal);
  assert.throws(() => forkHandoffRevision({ ...options, parentLedger: options.outputLedger, parentSeal: nextSeal, outputLedger: join(dir, 'third'), authorization: { ...auth, planHash: 'third' }, newPlanHash: 'third' }));
 } finally { rmSync(dir, { recursive: true, force: true }); }
});
