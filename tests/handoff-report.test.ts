import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeHandoff, type ComparisonRow } from '../evaluation/handoff/report.js';
import type { createHandoffPlan } from '../evaluation/handoff/plan.js';
test('comparison retains not_run, ungraded, noncompliance and unknown tokens without imputation', () => {
 const plan = { planHash: 'test', inputs: [{ id: 'task', methods: ['S', 'B', 'R'] }] } as ReturnType<typeof createHandoffPlan>;
 const row: ComparisonRow = { taskId: 'task', method: 'B', execution: 'submitted', semanticPassed: true, methodCompliant: false,
  elapsedMs: 120, logical: 3, http: 3, knownTokens: 20, usageComplete: false };
 const report = summarizeHandoff(plan, [row]);
 assert.equal(report.rows.filter(r => r.execution === 'not_run').length, 2);
 assert.equal(report.methods.find(m => m.method === 'B')!.compliantPassed, 0);
 assert.equal(report.totals.knownTokens, 20);
 assert.equal(report.totals.unknownTokenRows, 1);
 assert.throws(() => summarizeHandoff(plan, [row, row]));
 assert.throws(() => summarizeHandoff(plan, [{ ...row, taskId: 'other' }]));
});
