import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHandoffPlan, verifyHandoffPlan } from '../evaluation/handoff/plan.js';
test('plan binds actual task, source and version bytes and keeps budget separate from authorization', () => {
 const dir = mkdtempSync(join(tmpdir(), 'handoff-plan-'));
 try {
  writeFileSync(join(dir, 'source.md'), 'Public source');
  writeFileSync(join(dir, 'version.ts'), 'version one');
  writeFileSync(join(dir, 'input.json'), JSON.stringify({ id: 'test', request: 'Compare evidence', sources: [{ path: 'source.md' }] }));
  const plan = createHandoffPlan([{ inputPath: join(dir, 'input.json'), split: 'development' }], [join(dir, 'version.ts')], { model: 'explicit-model', baseUrl: 'https://example.invalid', maxOutputTokens: 8192, temperature: 0 });
  assert.equal(plan.budget.mainline, 84);
  assert.equal(plan.suiteComplete, false);
  assert.equal(verifyHandoffPlan(plan).authorization, 'not_bound');
  assert.throws(() => verifyHandoffPlan({ ...plan, planHash: 'forged' }));
  writeFileSync(join(dir, 'source.md'), 'Changed source');
  assert.throws(() => verifyHandoffPlan(plan), /SOURCE_CHANGED/);
 } finally { rmSync(dir, { recursive: true, force: true }); }
});
