import assert from 'node:assert/strict';
import test from 'node:test';
import { main } from '../examples/jionglehe-handoff-run.js';
import { handoffScenario, HANDOFF_PACK_ID } from '../src/strategies/jionglehe/teacher-full/handoff-fixture.js';
import { runTeacherFullSession, type TeacherFullSessionOptions } from '../src/strategies/jionglehe/teacher-full/session.js';

test('bounded handoff help is offline and requires explicit bounded call cap', async () => {
  await main(['--help']);
  await main([]);
  await assert.rejects(main(['--resume-delivery', 'old']), /explicit --live/);
  await assert.rejects(main(['--show-budget', '--resume-delivery', 'old']), /Budget operations cannot/);
  await assert.rejects(main(['--resume-delivery', 'old', '--live', '--attempt', 'new']), /Explicit --max-calls/);
  await assert.rejects(main(['--authorize-additional-48', '--live']), /Budget operations cannot/);
  await assert.rejects(main(['--authorize-additional-48', '--max-calls', '48']), /Budget operations cannot/);
  await assert.rejects(main(['--initialize-budget', '--live']), /Budget operations cannot/);
  await assert.rejects(main(['--show-budget', '--max-calls', '1']), /Budget operations cannot/);
  await assert.rejects(main(['--live', '--attempt', 'offline-smoke']), /Explicit --max-calls/);
  await assert.rejects(main(['--live', '--attempt', 'offline-smoke', '--max-calls', '65']), /Explicit --max-calls/);
});
test('development profile cannot enter a final suite or use original pack before touching ledger', async () => {
  let admissions = 0;
  const options = { developmentProfile: 'bounded-handoff-v1', scenario: handoffScenario(), phase: 'final',
    config: { runtime: { provider: 'mock' } }, pack: { id: HANDOFF_PACK_ID, version: '1', hash: 'a'.repeat(64) },
    ledger: { reserve: () => { admissions++; throw new Error('must not admit'); } } } as unknown as TeacherFullSessionOptions;
  await assert.rejects(runTeacherFullSession(options), /Bounded development/);
  await assert.rejects(runTeacherFullSession({ ...options, phase: 'dev', pack: { ...options.pack, id: 'mid-test' } }), /Bounded development/);
  assert.equal(admissions, 0);
});
