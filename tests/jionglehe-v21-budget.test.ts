import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import { LiveBudgetLedger, LIVE_BUDGET, FINAL_EXTENSION_AUTHORIZATION_REF, FINAL_CONTINUATION_AUTHORIZATION_REF, type FinalFreeze } from '../src/strategies/jionglehe/v21/budget.js';

function fixture(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'jionglehe-v21-budget-'));
  t.after(() => { assert.equal(dirname(directory), resolve(tmpdir())); rmSync(directory, { recursive: true, force: true }); });
  const file = join(directory, 'budget.json');
  return { file, ledger: new LiveBudgetLedger(file) };
}
function freeze(candidate = 'a'): FinalFreeze {
  return { candidateCommit: candidate.repeat(40), configurationSha256: 'b'.repeat(64), executionSha256: 'c'.repeat(64),
    scenarioSha256: 'd'.repeat(64), materialsSha256: 'e'.repeat(64), verifierSha256: 'f'.repeat(64) };
}

test('v2.1 budget reserves before usage and durable restarts retain the full pending charge', t => {
  const { file, ledger } = fixture(t);
  assert.equal(ledger.available('dev'), 124); assert.equal(ledger.available('final'), 128);
  ledger.reserve({ attemptId: 'dev-1', phase: 'dev', caseId: 'dev', maxCalls: 64 });
  const restored = new LiveBudgetLedger(file);
  assert.equal(restored.available('dev'), 60);
  assert.equal(restored.snapshot().attempts[0]?.status, 'reserved');
  assert.throws(() => restored.reserve({ attemptId: 'dev-2', phase: 'dev', caseId: 'dev', maxCalls: 64 }), /remaining/);
  assert.throws(() => restored.reserve({ attemptId: 'dev-1', phase: 'dev', caseId: 'dev', maxCalls: 1 }), /already exists/);
});

test('known complete usage releases only unused reservations and all failed attempts stay in history', t => {
  const { file, ledger } = fixture(t);
  ledger.reserve({ attemptId: 'dev-1', phase: 'dev', caseId: 'dev', maxCalls: 64 });
  ledger.settle('dev-1', { modelCalls: 23, usageComplete: true, passed: false, runDirectory: 'runs/retained-failure' });
  assert.equal(ledger.available('dev'), 101);
  const restored = new LiveBudgetLedger(file);
  restored.reserve({ attemptId: 'dev-2', phase: 'dev', caseId: 'dev', maxCalls: 64 });
  restored.settle('dev-2', { modelCalls: 30, usageComplete: true, passed: true });
  assert.equal(restored.available('dev'), 71);
  assert.equal(restored.snapshot().attempts.length, 2);
  assert.equal(restored.snapshot().attempts[0]?.passed, false);
  assert.throws(() => restored.reserve({ attemptId: 'dev-3', phase: 'dev', caseId: 'dev', maxCalls: 1 }), /Two real development/);
});

test('unknown usage remains fully charged and cannot be retroactively released by a second settlement', t => {
  const { ledger } = fixture(t);
  ledger.reserve({ attemptId: 'unknown', phase: 'dev', caseId: 'dev', maxCalls: 64 });
  const outcome = ledger.settle('unknown', { modelCalls: 0, usageComplete: false, passed: true });
  assert.equal(outcome.status, 'unknown'); assert.equal(outcome.passed, false);
  assert.equal(ledger.available('dev'), 60);
  assert.throws(() => ledger.settle('unknown', { modelCalls: 0, usageComplete: true }), /already settled/);
});

test('phase allocations preserve final128 and the aggregate cannot exceed256', t => {
  const { ledger } = fixture(t);
  ledger.reserve({ attemptId: 'probe', phase: 'probe', maxCalls: 4 });
  ledger.reserve({ attemptId: 'dev-one', phase: 'dev', caseId: 'dev', maxCalls: 64 });
  ledger.reserve({ attemptId: 'dev-two', phase: 'dev', caseId: 'dev', maxCalls: 60 });
  assert.equal(ledger.available('final'), 128);
  ledger.reserve({ attemptId: 'final-a', phase: 'final', caseId: 'final-a', maxCalls: 64, freeze: freeze() });
  ledger.reserve({ attemptId: 'final-b', phase: 'final', caseId: 'final-b', maxCalls: 64, freeze: freeze() });
  assert.equal(ledger.snapshot().attempts.reduce((sum, a) => sum + a.maxCalls, 0), 256);
  for (const phase of ['probe', 'dev', 'final'] as const) assert.equal(ledger.available(phase), 0);
  assert.throws(() => ledger.reserve({ attemptId: 'extra', phase: 'final', caseId: 'final-a', maxCalls: 1, freeze: freeze() }), /remaining/);
});

test('final runs freeze all execution inputs within a candidate while new candidate groups retain prior failures', t => {
  const { ledger } = fixture(t);
  ledger.reserve({ attemptId: 'candidate-a-failed', phase: 'final', caseId: 'final-a', maxCalls: 64, freeze: freeze() });
  ledger.settle('candidate-a-failed', { modelCalls: 12, usageComplete: true, passed: false });
  const altered = { ...freeze(), configurationSha256: '0'.repeat(64) };
  assert.throws(() => ledger.reserve({ attemptId: 'same-commit-altered', phase: 'final', caseId: 'final-b', maxCalls: 64, freeze: altered }), /inconsistent/);
  assert.equal(ledger.snapshot().attempts.length, 1);
  ledger.reserve({ attemptId: 'candidate-b-a', phase: 'final', caseId: 'final-a', maxCalls: 64, freeze: freeze('b') });
  ledger.settle('candidate-b-a', { modelCalls: 20, usageComplete: true, passed: true });
  ledger.reserve({ attemptId: 'candidate-b-b', phase: 'final', caseId: 'final-b', maxCalls: 64, freeze: freeze('b') });
  ledger.settle('candidate-b-b', { modelCalls: 21, usageComplete: true, passed: true });
  assert.equal(ledger.snapshot().attempts.length, 3);
  assert.equal(ledger.available('final'), 75);
});

test('same final case can retry with a unique attempt but never overwrite the failed record', t => {
  const { ledger } = fixture(t);
  ledger.reserve({ attemptId: 'attempt-a', phase: 'final', caseId: 'final-a', maxCalls: 64, freeze: freeze() });
  ledger.settle('attempt-a', { modelCalls: 10, usageComplete: true, passed: false });
  ledger.reserve({ attemptId: 'attempt-b', phase: 'final', caseId: 'final-a', maxCalls: 64, freeze: freeze() });
  assert.equal(ledger.snapshot().attempts.length, 2);
});

test('wrong identities, modified caps, or deleted ledgers fail closed instead of starting a new allowance', t => {
  const { file, ledger } = fixture(t);
  const state = ledger.snapshot();
  writeFileSync(file, JSON.stringify({ ...state, caps: { ...LIVE_BUDGET, total: 999 } }));
  assert.throws(() => new LiveBudgetLedger(file), /modified/);
  writeFileSync(file, JSON.stringify({ ...state, goalId: 'another-goal' }));
  assert.throws(() => new LiveBudgetLedger(file), /modified/);
  writeFileSync(file, JSON.stringify(state)); unlinkSync(file);
  assert.ok(existsSync(file + '.identity'));
  assert.throws(() => new LiveBudgetLedger(file), /automatic reset refused/);
});

test('invalid input, invalid usage and incomplete final freeze never change durable attempt counts', t => {
  const { ledger } = fixture(t);
  const invalid = [0, -1, 65, 1.5, Number.NaN];
  for (const maxCalls of invalid) assert.throws(() => ledger.reserve({ attemptId: 'invalid', phase: 'dev', caseId: 'dev', maxCalls }), /Invalid/);
  assert.throws(() => ledger.reserve({ attemptId: 'wrong-case', phase: 'dev', caseId: 'final-a', maxCalls: 1 }), /phase and case/);
  assert.throws(() => ledger.reserve({ attemptId: '../escape', phase: 'probe', maxCalls: 1 }), /attempt history/);
  assert.throws(() => ledger.reserve({ attemptId: 'missing-freeze', phase: 'final', caseId: 'final-a', maxCalls: 1 }), /candidate/);
  assert.equal(ledger.snapshot().attempts.length, 0);
  ledger.reserve({ attemptId: 'known', phase: 'dev', caseId: 'dev', maxCalls: 20 });
  assert.throws(() => ledger.settle('known', { modelCalls: 21, usageComplete: true }), /actual calls/);
  assert.throws(() => ledger.settle('known', { modelCalls: -1, usageComplete: true }), /actual calls/);
  assert.equal(ledger.snapshot().attempts[0]?.status, 'reserved');
});

test('snapshots and caller objects cannot mutate reservations or increase subsequent availability', t => {
  const { file, ledger } = fixture(t);
  const metadata = freeze();
  const reserved = ledger.reserve({ attemptId: 'frozen', phase: 'final', caseId: 'final-a', maxCalls: 64, freeze: metadata });
  metadata.executionSha256 = '0'.repeat(64); reserved.maxCalls = 1;
  const snapshot = ledger.snapshot(); snapshot.attempts.splice(0); (snapshot.caps as { total: number }).total = 999;
  const restored = new LiveBudgetLedger(file);
  assert.equal(restored.available('final'), 64);
  assert.equal(restored.snapshot().attempts[0]?.freeze?.executionSha256, 'c'.repeat(64));
  const persisted = JSON.parse(readFileSync(file, 'utf8')) as { caps: { total: number } };
  assert.equal(persisted.caps.total, 256);
});

test('a held filesystem lock refuses concurrent writers and is not automatically removed', t => {
  const { file } = fixture(t);
  writeFileSync(file + '.lock', 'simulated-live-writer');
  assert.throws(() => new LiveBudgetLedger(file), /EEXIST/);
  assert.equal(readFileSync(file + '.lock', 'utf8'), 'simulated-live-writer');
  unlinkSync(file + '.lock');
  assert.equal(new LiveBudgetLedger(file).available('dev'), 124);
});

function sixRetainedAttempts(ledger: LiveBudgetLedger): void {
  for (const [attemptId, calls] of [['dev-1', 20], ['dev-2', 30]] as const) {
    ledger.reserve({ attemptId, phase: 'dev', caseId: 'dev', maxCalls: 64 });
    ledger.settle(attemptId, { modelCalls: calls, usageComplete: true, passed: false });
  }
  ledger.reserve({ attemptId: 'probe-format-1', phase: 'probe', maxCalls: 1 });
  ledger.settle('probe-format-1', { modelCalls: 1, usageComplete: true, passed: true });
  for (const [attemptId, candidate, maxCalls, calls, passed] of [
    ['final-a-1', 'a', 64, 44, true], ['final-a-2', 'b', 42, 27, false], ['final-a-3', 'c', 28, 28, false],
  ] as const) {
    ledger.reserve({ attemptId, phase: 'final', caseId: 'final-a', maxCalls, freeze: freeze(candidate) });
    ledger.settle(attemptId, { modelCalls: calls, usageComplete: true, passed });
  }
}

test('final extension requires explicit exact authorization and ordinary construction preserves the legacy128 cap', t => {
  const { file, ledger } = fixture(t);
  sixRetainedAttempts(ledger);
  assert.equal(new LiveBudgetLedger(file).snapshot().caps.final, 128);
  assert.equal(new LiveBudgetLedger(file).available('final'), 29);
  const before = readFileSync(file, 'utf8');
  assert.throws(() => ledger.authorizeFinalExtension('user says more budget'), /matching user authorization/);
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.equal(ledger.snapshot().finalExtension, undefined);
  const pending = fixture(t);
  pending.ledger.reserve({ attemptId: 'pending', phase: 'final', caseId: 'final-a', maxCalls: 1, freeze: freeze() });
  assert.throws(() => pending.ledger.authorizeFinalExtension(FINAL_EXTENSION_AUTHORIZATION_REF), /pending attempts/);
  assert.equal(pending.ledger.snapshot().caps.final, 128);
});

test('authorized migration keeps all six old attempts and identity and records verifiable pre-migration evidence', t => {
  const { file, ledger } = fixture(t);
  sixRetainedAttempts(ledger);
  const before = readFileSync(file, 'utf8'); const stateBefore = JSON.parse(before);
  const identityBefore = JSON.parse(readFileSync(file + '.identity', 'utf8'));
  const migrated = ledger.authorizeFinalExtension(FINAL_EXTENSION_AUTHORIZATION_REF);
  assert.equal(LIVE_BUDGET.final, 128);
  assert.equal(migrated.caps.total, 256); assert.equal(migrated.caps.final, 164);
  assert.equal(migrated.instanceId, stateBefore.instanceId);
  assert.deepEqual(migrated.attempts, stateBefore.attempts);
  const audit = migrated.finalExtension!;
  assert.equal(audit.previousLedgerJson, before);
  assert.equal(audit.previousLedgerSha256, createHash('sha256').update(before).digest('hex'));
  assert.equal(audit.previousAttemptsSha256, createHash('sha256').update(JSON.stringify(stateBefore.attempts)).digest('hex'));
  assert.deepEqual(audit.previousCaps, stateBefore.caps); assert.deepEqual(audit.targetCaps, migrated.caps);
  assert.equal(audit.sourceAuthorization, FINAL_EXTENSION_AUTHORIZATION_REF); assert.equal(audit.previousAttemptCount, 6);
  const identityAfter = JSON.parse(readFileSync(file + '.identity', 'utf8'));
  assert.equal(identityAfter.goalId, identityBefore.goalId); assert.equal(identityAfter.instanceId, identityBefore.instanceId);
  assert.equal(identityAfter.finalExtensionSha256, createHash('sha256').update(JSON.stringify(audit)).digest('hex'));
  const restored = new LiveBudgetLedger(file);
  assert.equal(restored.available('final'), 65);
  assert.throws(() => restored.authorizeFinalExtension(FINAL_EXTENSION_AUTHORIZATION_REF), /already applied/);
  assert.equal(restored.snapshot().attempts.length, 6);
});

test('post-migration final reservations are at most two of32 even if failed or unknown and identifiers change', t => {
  const { ledger, file } = fixture(t);
  sixRetainedAttempts(ledger); ledger.authorizeFinalExtension(FINAL_EXTENSION_AUTHORIZATION_REF);
  assert.throws(() => ledger.reserve({ attemptId: 'too-large', phase: 'final', caseId: 'final-a', maxCalls: 33, freeze: freeze('d') }), /at most32/);
  ledger.reserve({ attemptId: 'extra-a', phase: 'final', caseId: 'final-a', maxCalls: 32, freeze: freeze('d') });
  ledger.settle('extra-a', { modelCalls: 1, usageComplete: true, passed: false });
  const restored = new LiveBudgetLedger(file);
  restored.reserve({ attemptId: 'extra-b', phase: 'final', caseId: 'final-b', maxCalls: 32, freeze: freeze('d') });
  restored.settle('extra-b', { modelCalls: 0, usageComplete: false, passed: true });
  assert.equal(restored.available('final'), 32);
  assert.throws(() => restored.reserve({ attemptId: 'extra-c', phase: 'final', caseId: 'final-a', maxCalls: 1, freeze: freeze('e') }), /two additional/);
  assert.throws(() => restored.authorizeFinalExtension(FINAL_EXTENSION_AUTHORIZATION_REF), /already applied/);
  assert.equal(restored.snapshot().attempts.length, 8);
  assert.equal(restored.snapshot().attempts[7]?.status, 'unknown');
  assert.equal(restored.snapshot().attempts[7]?.passed, false);
});

test('the total256 ceiling has priority over the newly authorized final164 ceiling', t => {
  const { ledger } = fixture(t);
  ledger.reserve({ attemptId: 'probe', phase: 'probe', maxCalls: 4 }); ledger.settle('probe', { modelCalls: 4, usageComplete: true });
  for (const [attemptId, maxCalls] of [['dev-1', 64], ['dev-2', 60]] as const) {
    ledger.reserve({ attemptId, phase: 'dev', caseId: 'dev', maxCalls }); ledger.settle(attemptId, { modelCalls: maxCalls, usageComplete: true });
  }
  for (const caseId of ['final-a', 'final-b'] as const) {
    ledger.reserve({ attemptId: caseId, phase: 'final', caseId, maxCalls: 64, freeze: freeze() });
    ledger.settle(caseId, { modelCalls: 64, usageComplete: true });
  }
  ledger.authorizeFinalExtension(FINAL_EXTENSION_AUTHORIZATION_REF);
  assert.equal(ledger.snapshot().caps.final, 164); assert.equal(ledger.available('final'), 0);
  assert.throws(() => ledger.reserve({ attemptId: 'extra', phase: 'final', caseId: 'final-a', maxCalls: 1, freeze: freeze('b') }), /remaining/);
});

test('authorization metadata, previous history and unknown quota fields cannot be edited to enlarge admissions', t => {
  const { ledger, file } = fixture(t);
  sixRetainedAttempts(ledger); const migrated = ledger.authorizeFinalExtension(FINAL_EXTENSION_AUTHORIZATION_REF);
  const invalid: typeof migrated[] = [];
  const change = (edit: (state: any) => void) => { const state = structuredClone(migrated); edit(state); invalid.push(state); };
  change(state => { state.finalExtension.limits.additionalFinalAttempts = 3; });
  change(state => { state.finalExtension.limits.perAttemptMaxCalls = 64; });
  change(state => { state.finalExtension.extraFinalAttempts = 100; });
  change(state => { state.finalExtension.sourceAuthorization = 'another authorization'; });
  change(state => { state.finalExtension.previousLedgerJson += '\n'; });
  change(state => { state.finalExtension.previousAttemptCount = 0; });
  change(state => { state.attempts[0].modelCalls = 0; });
  change(state => { state.caps.final = 200; });
  change(state => { state.attempts[0].quotaOverride = 500; });
  for (const state of invalid) {
    writeFileSync(file, JSON.stringify(state));
    assert.throws(() => new LiveBudgetLedger(file));
  }
  writeFileSync(file, JSON.stringify(migrated));
  assert.equal(new LiveBudgetLedger(file).snapshot().attempts.length, 6);
});

test('removing a migration or changing plausible authorization metadata cannot authorize a second extension', t => {
  const { ledger, file } = fixture(t);
  sixRetainedAttempts(ledger); const migrated = ledger.authorizeFinalExtension(FINAL_EXTENSION_AUTHORIZATION_REF);
  const removed = structuredClone(migrated); delete removed.finalExtension; removed.caps = LIVE_BUDGET;
  writeFileSync(file, JSON.stringify(removed));
  assert.throws(() => new LiveBudgetLedger(file), /identity anchor/);
  const altered = structuredClone(migrated); altered.finalExtension!.authorizedAt = '2026-11-17T00:00:00Z';
  writeFileSync(file, JSON.stringify(altered));
  assert.throws(() => new LiveBudgetLedger(file), /identity anchor/);
  writeFileSync(file, JSON.stringify(migrated));
  assert.equal(new LiveBudgetLedger(file).snapshot().finalExtension?.previousAttemptCount, 6);
});

function sevenRetainedAttempts(ledger: LiveBudgetLedger): void {
  sixRetainedAttempts(ledger); ledger.authorizeFinalExtension(FINAL_EXTENSION_AUTHORIZATION_REF);
  ledger.reserve({ attemptId: 'final-a-4', phase: 'final', caseId: 'final-a', maxCalls: 32, freeze: freeze('d') });
  ledger.settle('final-a-4', { modelCalls: 32, usageComplete: true, passed: false });
}

test('separate continuation preserves seven attempts and the original authorization and identity anchor', t => {
  const { ledger, file } = fixture(t); sevenRetainedAttempts(ledger);
  const before = readFileSync(file, 'utf8'); const stateBefore = JSON.parse(before);
  const identityBefore = JSON.parse(readFileSync(file + '.identity', 'utf8'));
  assert.equal(stateBefore.attempts.length, 7);
  assert.equal(stateBefore.attempts.reduce((sum: number, a: { modelCalls: number }) => sum + a.modelCalls, 0), 182);
  assert.equal(new LiveBudgetLedger(file).snapshot().caps.final, 164, 'Ordinary construction does not authorize continuation');
  const continued = ledger.authorizeFinalContinuation(FINAL_CONTINUATION_AUTHORIZATION_REF);
  assert.equal(continued.caps.total, 256); assert.equal(continued.caps.final, 196);
  assert.equal(continued.instanceId, stateBefore.instanceId); assert.deepEqual(continued.attempts, stateBefore.attempts);
  assert.equal(JSON.stringify(continued.finalExtension), JSON.stringify(stateBefore.finalExtension));
  const audit = continued.finalContinuation!;
  assert.equal(audit.previousLedgerJson, before);
  assert.equal(audit.previousLedgerSha256, createHash('sha256').update(before).digest('hex'));
  assert.equal(audit.previousAttemptsSha256, createHash('sha256').update(JSON.stringify(stateBefore.attempts)).digest('hex'));
  assert.deepEqual(audit.previousCaps, stateBefore.caps); assert.equal(audit.targetCaps.final, 196);
  assert.equal(audit.previousAttemptCount, 7); assert.equal(audit.sourceAuthorization, FINAL_CONTINUATION_AUTHORIZATION_REF);
  const identityAfter = JSON.parse(readFileSync(file + '.identity', 'utf8'));
  assert.equal(identityAfter.goalId, identityBefore.goalId); assert.equal(identityAfter.instanceId, identityBefore.instanceId);
  assert.equal(identityAfter.finalExtensionSha256, identityBefore.finalExtensionSha256);
  assert.equal(identityAfter.finalContinuationSha256, createHash('sha256').update(JSON.stringify(audit)).digest('hex'));
  assert.equal(new LiveBudgetLedger(file).available('final'), 65);
});

test('continuation requires its own exact authorization, a settled first extension attempt, and is one-time', t => {
  const first = fixture(t);
  assert.throws(() => first.ledger.authorizeFinalContinuation(FINAL_CONTINUATION_AUTHORIZATION_REF), /original explicit extension/);
  sixRetainedAttempts(first.ledger); first.ledger.authorizeFinalExtension(FINAL_EXTENSION_AUTHORIZATION_REF);
  assert.throws(() => first.ledger.authorizeFinalContinuation(FINAL_CONTINUATION_AUTHORIZATION_REF), /exactly one/);
  first.ledger.reserve({ attemptId: 'post-base', phase: 'final', caseId: 'final-a', maxCalls: 32, freeze: freeze('d') });
  assert.throws(() => first.ledger.authorizeFinalContinuation(FINAL_CONTINUATION_AUTHORIZATION_REF), /pending attempts/);
  first.ledger.settle('post-base', { modelCalls: 32, usageComplete: true });
  const before = readFileSync(first.file, 'utf8');
  assert.throws(() => first.ledger.authorizeFinalContinuation(FINAL_EXTENSION_AUTHORIZATION_REF), /continuation authorization/);
  assert.equal(readFileSync(first.file, 'utf8'), before);
  first.ledger.authorizeFinalContinuation(FINAL_CONTINUATION_AUTHORIZATION_REF);
  assert.throws(() => first.ledger.authorizeFinalContinuation(FINAL_CONTINUATION_AUTHORIZATION_REF), /already applied/);
  assert.throws(() => first.ledger.authorizeFinalExtension(FINAL_EXTENSION_AUTHORIZATION_REF), /already applied/);
  const twice = fixture(t); sevenRetainedAttempts(twice.ledger);
  twice.ledger.reserve({ attemptId: 'post-base-second', phase: 'final', caseId: 'final-b', maxCalls: 1, freeze: freeze('d') });
  twice.ledger.settle('post-base-second', { modelCalls: 0, usageComplete: true });
  assert.throws(() => twice.ledger.authorizeFinalContinuation(FINAL_CONTINUATION_AUTHORIZATION_REF), /exactly one/);
});

test('continuation admits only two further32-call finals, counting pending, failed and unknown attempts', t => {
  const { ledger, file } = fixture(t); sevenRetainedAttempts(ledger);
  const continued = ledger.authorizeFinalContinuation(FINAL_CONTINUATION_AUTHORIZATION_REF);
  assert.throws(() => ledger.reserve({ attemptId: 'oversize', phase: 'final', caseId: 'final-a', maxCalls: 33, freeze: freeze('e') }), /at most32/);
  ledger.reserve({ attemptId: 'continuation-a', phase: 'final', caseId: 'final-a', maxCalls: 32, freeze: freeze('e') });
  ledger.settle('continuation-a', { modelCalls: 0, usageComplete: false, passed: true });
  const restored = new LiveBudgetLedger(file);
  restored.reserve({ attemptId: 'continuation-b', phase: 'final', caseId: 'final-b', maxCalls: 32, freeze: freeze('e') });
  assert.throws(() => restored.reserve({ attemptId: 'continuation-c', phase: 'final', caseId: 'final-a', maxCalls: 1, freeze: freeze('f') }), /two new final attempts/);
  restored.settle('continuation-b', { modelCalls: 1, usageComplete: true, passed: false });
  assert.equal(restored.available('final'), 32, 'Unused calls do not grant a third new attempt');
  assert.throws(() => restored.reserve({ attemptId: 'new-id-cannot-reset', phase: 'final', caseId: 'final-a', maxCalls: 1, freeze: freeze('f') }), /two new final attempts/);
  const result = restored.snapshot();
  assert.equal(result.attempts.length, 9);
  assert.equal(result.attempts.slice(result.finalExtension!.previousAttemptCount).filter(a => a.phase === 'final').length, 3);
  assert.deepEqual(result.finalExtension, continued.finalExtension, 'The original two-attempt authorization is retained unchanged');
  assert.equal(result.attempts[7]?.status, 'unknown'); assert.equal(result.attempts[7]?.passed, false);
});

test('total256 remains the hard ceiling when final196 is explicitly authorized', t => {
  const { ledger } = fixture(t);
  for (const [attemptId, maxCalls] of [['dev-1', 64], ['dev-2', 60]] as const) {
    ledger.reserve({ attemptId, phase: 'dev', caseId: 'dev', maxCalls }); ledger.settle(attemptId, { modelCalls: maxCalls, usageComplete: true });
  }
  ledger.reserve({ attemptId: 'probe', phase: 'probe', maxCalls: 4 }); ledger.settle('probe', { modelCalls: 4, usageComplete: true });
  for (const [attemptId, candidate] of [['base-a', 'a'], ['base-b', 'b'], ['base-c', 'c']] as const) {
    ledger.reserve({ attemptId, phase: 'final', caseId: 'final-a', maxCalls: 64, freeze: freeze(candidate) });
    ledger.settle(attemptId, { modelCalls: 32, usageComplete: true });
  }
  ledger.authorizeFinalExtension(FINAL_EXTENSION_AUTHORIZATION_REF);
  ledger.reserve({ attemptId: 'post-base', phase: 'final', caseId: 'final-a', maxCalls: 32, freeze: freeze('d') });
  ledger.settle('post-base', { modelCalls: 32, usageComplete: true });
  ledger.authorizeFinalContinuation(FINAL_CONTINUATION_AUTHORIZATION_REF);
  assert.equal(ledger.snapshot().caps.final, 196); assert.equal(ledger.available('final'), 0);
  assert.throws(() => ledger.reserve({ attemptId: 'cannot-spend', phase: 'final', caseId: 'final-a', maxCalls: 1, freeze: freeze('e') }), /remaining/);
});

test('continuation audit, old authorization, history prefixes and independent anchor reject tampering or replay', t => {
  const { ledger, file } = fixture(t); sevenRetainedAttempts(ledger);
  const before = readFileSync(file, 'utf8');
  const continued = ledger.authorizeFinalContinuation(FINAL_CONTINUATION_AUTHORIZATION_REF);
  const invalid: typeof continued[] = [];
  const change = (edit: (state: any) => void) => { const state = structuredClone(continued); edit(state); invalid.push(state); };
  change(state => { state.finalContinuation.limits.additionalFinalAttempts = 3; });
  change(state => { state.finalContinuation.limits.perAttemptMaxCalls = 64; });
  change(state => { state.finalContinuation.previousAttemptCount = 6; });
  change(state => { state.finalContinuation.previousLedgerJson += '\n'; });
  change(state => { state.finalContinuation.extraQuota = 100; });
  change(state => { state.finalContinuation.sourceAuthorization = FINAL_EXTENSION_AUTHORIZATION_REF; });
  change(state => { state.finalContinuation.authorizedAt = '2026-11-17T00:00:00Z'; });
  change(state => { state.finalExtension.authorizedAt = '2026-11-17T00:00:00Z'; });
  change(state => { state.attempts[6].modelCalls = 0; });
  change(state => { state.caps.final = 200; });
  for (const state of invalid) {
    writeFileSync(file, JSON.stringify(state)); assert.throws(() => new LiveBudgetLedger(file));
  }
  writeFileSync(file, before);
  assert.throws(() => new LiveBudgetLedger(file), /continuation.*identity anchor/);
  const removed = structuredClone(continued); delete removed.finalContinuation; removed.caps = continued.finalContinuation!.previousCaps;
  writeFileSync(file, JSON.stringify(removed)); assert.throws(() => new LiveBudgetLedger(file), /continuation.*identity anchor/);
  writeFileSync(file, JSON.stringify(continued));
  const identity = JSON.parse(readFileSync(file + '.identity', 'utf8'));
  assert.ok(identity.finalExtensionSha256); assert.ok(identity.finalContinuationSha256);
  assert.equal(new LiveBudgetLedger(file).snapshot().attempts.length, 7);
});
