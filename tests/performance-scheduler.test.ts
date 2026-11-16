import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduleGraph } from '../src/strategies/bounty/performance-pipeline/scheduler.js';
import type { Plan } from '../src/strategies/bounty/performance-pipeline/contracts.js';
test('DAG starts an available dependent before an unrelated long branch ends', { timeout: 2000 }, async () => {
  let release!: () => void;
  const barrier = new Promise<void>(resolve => { release = resolve; });
  const events: string[] = [];
  const plan: Plan = { nodes: [
    { id: 'long', actor: 'owner', targetIds: ['t1'], instruction: 'x', estimate: 3, dependsOn: [] },
    { id: 'short', actor: 'researcher', targetIds: ['t1'], instruction: 'x', estimate: 1, dependsOn: [] },
    { id: 'dependent', actor: 'verifier', targetIds: ['t1'], instruction: 'x', estimate: 1, dependsOn: ['short'] },
  ] };
  const statuses = await scheduleGraph(plan, async n => {
    events.push(`start:${n.id}`);
    if (n.id === 'long') await barrier;
    if (n.id === 'dependent') release();
    events.push(`end:${n.id}`); return true;
  });
  assert.equal(statuses.dependent, 'passed');
  assert.ok(events.indexOf('start:dependent') < events.indexOf('end:long'));
});
test('failed prerequisites skip descendants without suppressing independent work', async () => {
  const plan: Plan = { nodes: [
    { id: 'a', actor: 'owner', targetIds: ['t1'], instruction: 'x', estimate: 1, dependsOn: [] },
    { id: 'b', actor: 'researcher', targetIds: ['t1'], instruction: 'x', estimate: 1, dependsOn: ['a'] },
    { id: 'c', actor: 'verifier', targetIds: ['t1'], instruction: 'x', estimate: 1, dependsOn: [] },
  ] };
  const calls: string[] = [];
  const result = await scheduleGraph(plan, async n => { calls.push(n.id); return n.id !== 'a'; });
  assert.equal(result.b, 'skipped'); assert.equal(result.c, 'passed'); assert.deepEqual(calls.sort(), ['a', 'c']);
});
