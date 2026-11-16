import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { V22LiveBudgetLedger, V22_AUTHORIZATION_REF, V22_BUDGET, type V22Freeze } from '../src/strategies/jionglehe/v22/budget.js';

const freeze: V22Freeze = { candidateCommit: 'a'.repeat(40), configurationSha256: 'b'.repeat(64), executionSha256: 'c'.repeat(64),
  scenarioSha256: 'd'.repeat(64), materialsSha256: 'e'.repeat(64), verifierSha256: 'f'.repeat(64),
  modelConfigurationSha256: '1'.repeat(64), comparisonSha256: '2'.repeat(64) };
function fixture(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'jionglehe-v22-budget-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, 'ledger.json');
  return { file, ledger: V22LiveBudgetLedger.initialize(file, V22_AUTHORIZATION_REF) };
}
function developed(ledger: V22LiveBudgetLedger) {
  ledger.reserve({ attemptId: 'dev-1', phase: 'dev', caseId: 'dev', maxCalls: 40 });
  ledger.settle('dev-1', { modelCalls: 40, usageComplete: true, passed: true });
}
function paired(ledger: V22LiveBudgetLedger, witness = true) {
  for (const checkpointId of ['a5-stalled', 'b1-first-rejection'] as const) for (const arm of ['auto-peer', 'owner-only'] as const) {
    const id = `${checkpointId}-${arm}`;
    ledger.reserve({ attemptId: id, phase: 'paired', checkpointId, arm, caseId: checkpointId === 'a5-stalled' ? 'final-a' : 'final-b',
      maxCalls: 6, checkpointSha256: '3'.repeat(64), freeze });
    ledger.settle(id, { modelCalls: 6, usageComplete: true, passed: true, ...(arm === 'auto-peer' ? { recoveryWitness: witness } : {}) });
  }
}

test('v2.2 requires explicit separate authorization; defaults and repeated initialization never reset history', t => {
  const { file, ledger } = fixture(t); const original = readFileSync(file, 'utf8');
  assert.deepEqual(ledger.snapshot().caps, V22_BUDGET);
  assert.throws(() => V22LiveBudgetLedger.initialize(file, V22_AUTHORIZATION_REF), /already exists/);
  assert.throws(() => V22LiveBudgetLedger.initialize(file + '.other', 'inferred approval'), /authorization/);
  assert.equal(readFileSync(file, 'utf8'), original);
  assert.throws(() => new V22LiveBudgetLedger(file + '.missing'), /explicit initialization/);
  assert.equal(existsSync(file + '.missing'), false);
  assert.throws(() => V22LiveBudgetLedger.initialize(join(file, 'jionglehe-v21', 'live-budget.json'), V22_AUTHORIZATION_REF), /read-only/);
});

test('all authorized slots can consume exactly184 with no borrowing, duplicate or free failed attempt', t => {
  const { ledger } = fixture(t);
  ledger.reserve({ attemptId: 'dev-1', phase: 'dev', caseId: 'dev', maxCalls: 40 });
  ledger.settle('dev-1', { modelCalls: 40, usageComplete: true, passed: false });
  ledger.reserve({ attemptId: 'dev-2', phase: 'dev', caseId: 'dev', maxCalls: 40 });
  ledger.settle('dev-2', { modelCalls: 40, usageComplete: true, passed: true });
  assert.throws(() => ledger.reserve({ attemptId: 'dev-3', phase: 'dev', caseId: 'dev', maxCalls: 40 }), /budget|limit|closed/);
  paired(ledger);
  const finalFreeze = { ...freeze, configurationSha256: '4'.repeat(64) };
  for (const caseId of ['final-c', 'final-d'] as const) {
    ledger.reserve({ attemptId: caseId, phase: 'final', caseId, maxCalls: 40, freeze: finalFreeze });
    ledger.settle(caseId, { modelCalls: 40, usageComplete: true, passed: caseId === 'final-c' });
  }
  assert.equal(ledger.snapshot().attempts.reduce((n, a) => n + a.modelCalls!, 0), 184);
  assert.deepEqual(['dev', 'paired', 'final'].map(p => ledger.available(p as 'dev')), [0, 0, 0]);
});

test('pending and unknown reservations retain their whole charge and stop subsequent calls', t => {
  const { ledger } = fixture(t);
  ledger.reserve({ attemptId: 'dev-1', phase: 'dev', caseId: 'dev', maxCalls: 40 });
  assert.equal(ledger.available('dev'), 40);
  assert.throws(() => ledger.reserve({ attemptId: 'dev-2', phase: 'dev', caseId: 'dev', maxCalls: 40 }), /Unsettled/);
  ledger.settle('dev-1', { modelCalls: 2, usageComplete: false, passed: true });
  assert.equal(ledger.available('dev'), 40);
  assert.equal(ledger.snapshot().attempts[0]!.passed, false);
  assert.throws(() => ledger.reserve({ attemptId: 'dev-2', phase: 'dev', caseId: 'dev', maxCalls: 40 }), /unknown/);
  assert.throws(() => ledger.settle('dev-1', { modelCalls: 2, usageComplete: true }), /already settled/);
});

test('a separate manual rejection may use the second dev slot, but no third slot or development after paired freeze', t => {
  const first=fixture(t);
  first.ledger.reserve({attemptId:'dev-1',phase:'dev',caseId:'dev',maxCalls:40});
  first.ledger.settle('dev-1',{modelCalls:1,usageComplete:true,passed:true});
  // Raw automatic result stays true; an external operator audit can reject that delivery.
  first.ledger.reserve({attemptId:'dev-2',phase:'dev',caseId:'dev',maxCalls:40});
  first.ledger.settle('dev-2',{modelCalls:1,usageComplete:true,passed:false});
  assert.equal(first.ledger.snapshot().attempts[0]!.passed,true);
  assert.equal(first.ledger.available('dev'),78);
  assert.throws(()=>first.ledger.reserve({attemptId:'dev-3',phase:'dev',caseId:'dev',maxCalls:40}),/budget|limit/);
  assert.throws(()=>first.ledger.reserve({attemptId:'a-on',phase:'paired',caseId:'final-a',checkpointId:'a5-stalled',arm:'auto-peer',maxCalls:6,checkpointSha256:'3'.repeat(64),freeze}),/Latest successful real development/);
  const frozen=fixture(t);developed(frozen.ledger);
  frozen.ledger.reserve({attemptId:'a-on',phase:'paired',caseId:'final-a',checkpointId:'a5-stalled',arm:'auto-peer',maxCalls:6,checkpointSha256:'3'.repeat(64),freeze});
  frozen.ledger.settle('a-on',{modelCalls:1,usageComplete:true,passed:false});
  assert.throws(()=>frozen.ledger.reserve({attemptId:'dev-2',phase:'dev',caseId:'dev',maxCalls:40}),/Development closed/);
});

test('attempt caps, paired slots and final C/D are exact even when failed attempts used fewer calls', t => {
  const { ledger, file } = fixture(t); developed(ledger);
  for (const maxCalls of [1, 5, 7, 40]) assert.throws(() => ledger.reserve({ attemptId: 'bad', phase: 'paired', caseId: 'final-a', checkpointId: 'a5-stalled', arm: 'auto-peer', maxCalls, checkpointSha256: '3'.repeat(64), freeze }), /call count/);
  const before = readFileSync(file, 'utf8');
  ledger.reserve({ attemptId: 'a-on', phase: 'paired', caseId: 'final-a', checkpointId: 'a5-stalled', arm: 'auto-peer', maxCalls: 6, checkpointSha256: '3'.repeat(64), freeze });
  ledger.settle('a-on', { modelCalls: 1, usageComplete: true, passed: false });
  assert.throws(() => ledger.reserve({ attemptId: 'new-id-same-slot', phase: 'paired', caseId: 'final-a', checkpointId: 'a5-stalled', arm: 'auto-peer', maxCalls: 6, checkpointSha256: '3'.repeat(64), freeze }), /slot already consumed/);
  assert.throws(() => ledger.reserve({ attemptId: 'a-on', phase: 'paired', caseId: 'final-a', checkpointId: 'a5-stalled', arm: 'owner-only', maxCalls: 6, checkpointSha256: '3'.repeat(64), freeze }), /duplicate/);
  assert.notEqual(readFileSync(file, 'utf8'), before);
});

test('frozen paired arms cannot change checkpoint, source, model or within-phase configuration', t => {
  const { ledger } = fixture(t); developed(ledger);
  const input = { attemptId: 'a-on', phase: 'paired' as const, caseId: 'final-a' as const, checkpointId: 'a5-stalled' as const, arm: 'auto-peer' as const, maxCalls: 6, checkpointSha256: '3'.repeat(64), freeze };
  ledger.reserve(input); ledger.settle(input.attemptId, { modelCalls: 3, usageComplete: true, passed: false });
  for (const field of Object.keys(freeze) as (keyof V22Freeze)[]) {
    const changed = { ...freeze, [field]: field === 'candidateCommit' ? 'b'.repeat(40) : '9'.repeat(64) };
    assert.throws(() => ledger.reserve({ ...input, attemptId: 'a-off', arm: 'owner-only', freeze: changed }), /changed/);
  }
  assert.throws(() => ledger.reserve({ ...input, attemptId: 'a-off', arm: 'owner-only', checkpointSha256: '9'.repeat(64) }), /checkpoint/);
});

test('final admission requires a real dev pass, all four paired slots and successful auto-peer recovery evidence', t => {
  const { ledger } = fixture(t);
  const final = { attemptId: 'final-c', phase: 'final' as const, caseId: 'final-c' as const, maxCalls: 40, freeze };
  assert.throws(() => ledger.reserve(final), /development/);
  developed(ledger); assert.throws(() => ledger.reserve(final), /paired matrix/);
  paired(ledger, false); assert.throws(() => ledger.reserve(final), /recovery witness/);
});

test('usage settlement is bounded and recovery cannot be claimed by a failed or owner-only arm', t => {
  const { ledger } = fixture(t); developed(ledger);
  const input = { attemptId: 'a-off', phase: 'paired' as const, caseId: 'final-a' as const, checkpointId: 'a5-stalled' as const, arm: 'owner-only' as const, maxCalls: 6, checkpointSha256: '3'.repeat(64), freeze };
  ledger.reserve(input);
  assert.throws(() => ledger.settle(input.attemptId, { modelCalls: 7, usageComplete: true }), /call count/);
  assert.throws(() => ledger.settle(input.attemptId, { modelCalls: 2, usageComplete: true, passed: true, recoveryWitness: true }), /settlement/);
  assert.equal(ledger.snapshot().attempts.at(-1)!.status, 'reserved');
  ledger.settle(input.attemptId, { modelCalls: 2, usageComplete: true, passed: false });
});

test('identity detects removed or altered attempt history, caps, unknown metadata and missing files', t => {
  const { file, ledger } = fixture(t); developed(ledger);
  const text = readFileSync(file, 'utf8');
  for (const mutate of [(s: any) => {s.attempts=[];}, (s: any) => {s.caps.final=120;}, (s: any) => {s.extraAuthorization=true;}, (s: any) => {s.attempts[0].modelCalls=0;}]) {
    const s=JSON.parse(text); mutate(s); writeFileSync(file, JSON.stringify(s));
    assert.throws(() => new V22LiveBudgetLedger(file), /durable identity/);
  }
  writeFileSync(file, text); assert.equal(new V22LiveBudgetLedger(file).snapshot().attempts.length, 1);
  unlinkSync(file); assert.throws(() => new V22LiveBudgetLedger(file), /automatic reset refused/);
  assert.throws(() => V22LiveBudgetLedger.initialize(file, V22_AUTHORIZATION_REF), /already exists/);
});

test('exclusive reservation lock and identity/ledger crash mismatch fail closed without refund', t => {
  const { file, ledger } = fixture(t); developed(ledger); const text=readFileSync(file,'utf8');
  writeFileSync(file+'.lock','interrupted writer');
  assert.throws(() => ledger.snapshot(), /EEXIST/);
  unlinkSync(file+'.lock');
  writeFileSync(file, text+' ');
  assert.throws(() => ledger.snapshot(), /durable identity/);
});
