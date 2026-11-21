import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { TeacherFullBudgetLedger, ORDER_HANDOFF_SUITE_AUTHORIZATION_REF, TEACHER_FULL_AUTHORIZATION_REF } from '../src/strategies/jionglehe/teacher-full/budget.js';
const freeze = { candidateCommit: 'a'.repeat(40), executionSha256: 'a'.repeat(64), configurationSha256: 'a'.repeat(64), taskPackSha256: 'a'.repeat(64), modelConfigurationSha256: 'a'.repeat(64), acceptanceSha256: 'a'.repeat(64) };
test('OFFLINE order-handoff namespace is one suite and one 128-call final attempt per scenario, without changing original ledger', t => {
  const dir = mkdtempSync(join(tmpdir(), 'teacher-order-handoff-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const oldFile = join(dir, 'original.json');
  const old = TeacherFullBudgetLedger.initialize(oldFile, TEACHER_FULL_AUTHORIZATION_REF);
  const before = readFileSync(oldFile, 'utf8'); const identity = readFileSync(oldFile + '.identity', 'utf8');
  const file = join(dir, 'order-handoff.json');
  assert.throws(() => TeacherFullBudgetLedger.initialize(file, TEACHER_FULL_AUTHORIZATION_REF, 'order-handoff'));
  const ledger = TeacherFullBudgetLedger.initialize(file, ORDER_HANDOFF_SUITE_AUTHORIZATION_REF, 'order-handoff');
  assert.equal(ledger.snapshot().totalLimit, 384); assert.equal(ledger.available('dev'), 0);
  assert.throws(() => new TeacherFullBudgetLedger(file));
  assert.throws(() => new TeacherFullBudgetLedger(oldFile, 'order-handoff'));
  assert.throws(() => TeacherFullBudgetLedger.initialize(file, ORDER_HANDOFF_SUITE_AUTHORIZATION_REF, 'order-handoff'));
  ledger.beginFinalSuite({ suiteId: 'one', freeze });
  assert.throws(() => ledger.beginFinalSuite({ suiteId: 'two', freeze }));
  assert.throws(() => ledger.configureFinalReservation({ software: 128, newsroom: 128, fund: 128 }, 'no reset'));
  assert.throws(() => ledger.reserve({ attemptId: 'dev', phase: 'dev', maxCalls: 1 }));
  assert.throws(() => ledger.reserve({ attemptId: 'short', phase: 'final', scenarioId: 'software', maxCalls: 127, suiteId: 'one', freeze }));
  for (const scenarioId of ['software', 'newsroom', 'fund'] as const) {
    ledger.reserve({ attemptId: scenarioId, phase: 'final', scenarioId, maxCalls: 128, suiteId: 'one', freeze });
    ledger.settle(scenarioId, { modelCalls: 1, usageComplete: true, passed: false });
    assert.throws(() => ledger.reserve({ attemptId: scenarioId + '-retry', phase: 'final', scenarioId, maxCalls: 128, suiteId: 'one', freeze }));
  }
  assert.equal(ledger.snapshot().attempts.length, 3);
  assert.equal(old.snapshot().totalLimit, 1024);
  assert.equal(readFileSync(oldFile, 'utf8'), before); assert.equal(readFileSync(oldFile + '.identity', 'utf8'), identity);
});

test('OFFLINE order-handoff CLI displays scoped help and rejects unusable suite caps before initialization', async () => {
  const { main } = await import('../examples/jionglehe-teacher-full-run.js');
  const output: string[] = []; const original = console.log;
  console.log = (...args: unknown[]) => { output.push(args.join(' ')); };
  try { await main(['--order-handoff-suite-budget', '--help']); }
  finally { console.log = original; }
  assert.ok(output.some(line => line.includes('one-shot 384-call')));
  await assert.rejects(main(['--order-handoff-suite-budget', '--begin-suite', 'one', '--max-calls', '127']), /fixed 128-call cap/);
  await assert.rejects(main(['--order-handoff-suite-budget', '--live', '--phase', 'dev']), /final runs/);
});
