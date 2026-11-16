import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHandoffPlan, type PlanTask } from '../evaluation/handoff/plan.js';
import { freezeCandidate, verifyCandidateFreeze } from '../evaluation/handoff/freeze.js';
test('candidate freeze binds complete suite bytes and cannot be overwritten or transferred', () => {
 const dir = mkdtempSync(join(tmpdir(), 'handoff-freeze-'));
 try {
  writeFileSync(join(dir, 'source.md'), 'Synthetic source');
  const tasks: PlanTask[] = [];
  for (let index = 0; index < 20; index++) {
   const inputPath = join(dir, `${index}.json`);
   writeFileSync(inputPath, JSON.stringify({ id: `task-${index}`, request: 'Explain source', sources: [{ path: 'source.md' }] }));
   tasks.push({ inputPath, split: index < 2 ? 'smoke' : index < 8 ? 'development' : 'confirmation' });
  }
  const plan = createHandoffPlan(tasks, [], { model: 'mock', baseUrl: 'https://example.invalid', maxOutputTokens: 8192, temperature: 0 });
  assert.equal(plan.budget.mainline, 1356);
  const record = freezeCandidate(plan, join(dir, 'freeze.json'));
  verifyCandidateFreeze(plan, record);
  assert.throws(() => freezeCandidate(plan, join(dir, 'freeze.json')));
  assert.throws(() => verifyCandidateFreeze(plan, { ...record, planHash: 'other' }));
  writeFileSync(join(dir, 'source.md'), 'Changed after freeze');
  assert.throws(() => verifyCandidateFreeze(plan, record));
 } finally { rmSync(dir, { recursive: true, force: true }); }
});
