import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import { LiveBudgetLedger, LIVE_BUDGET, type FinalFreeze } from '../src/strategies/jionglehe/v21/budget.js';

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
