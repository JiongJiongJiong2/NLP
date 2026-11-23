import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareRuns, measureStages } from './measure.mjs';

test('times all invocations, excludes overlap, and keeps skipped and unstarted roles visible', () => {
  const events = [];
  const event = (ms, type, taskId, agentId, data = {}) => events.push({ sequence: events.length + 1, type, taskId, agentId, data,
    timestamp: new Date(ms).toISOString() });
  event(0, 'member.soleil.blackboard.budget_partitioned', 'task-1');
  event(5, 'task.started', 'task-1-plan', 'lead', { budgetPhase: 'planning' });
  event(8, 'runtime.model_call_started', 'task-1-plan', 'lead', { modelCall: 1 });
  event(12, 'runtime.model_call_interrupted', 'task-1-plan', 'lead', { modelCall: 1, firstProgressMs: 0 });
  event(13, 'runtime.model_call_finished', 'task-1-plan', 'lead', { modelCall: 1 });
  event(14, 'runtime.model_call_retry', 'task-1-plan', 'lead');
  event(15, 'runtime.model_call_started', 'task-1-plan', 'lead', { modelCall: 2 });
  event(20, 'runtime.model_call_finished', 'task-1-plan', 'lead', { modelCall: 2, firstProgressMs: 3 });
  event(25, 'task.started', 'task-1-s1', 'peer');
  event(30, 'task.completed', 'task-1-plan', 'lead');
  event(31, 'member.soleil.fusion.browser', 'task-1-s1', 'peer',
    { toolCallId: 'a', receipt: { status: 'failed', observations: [{ matched: false }] } });
  event(31, 'pi.tool_execution_end', 'task-1-s1', 'peer', { toolName: 'browser_check', isError: false });
  event(32, 'task.completed', 'task-1-s1', 'peer');
  event(36, 'task.started', 'task-1', 'lead', { budgetPhase: 'delivery' });
  event(40, 'task.failed', 'task-1', 'lead', { error: 'Task timed out after 500 ms' });
  event(41, 'task.skipped', 'task-1-s2', 'peer', { error: 'dependency' });
  event(45, 'run.completed');
  const [first, second] = measureStages(events, [{ id: 'task-1' }, { id: 'task-2' }], ['lead', 'peer', 'unused'],
    [{ taskId: 'task-1', status: 'failed' }, { taskId: 'task-2', status: 'skipped' }]);
  assert.equal(first.status, 'failed');
  assert.equal(first.wallMs, 45);
  assert.equal(first.activeMs, 31);
  assert.equal(first.outsideInvocationsMs, 14);
  assert.deepEqual(first.phaseActiveMs, { planning: 25, delivery: 4, unspecified: 7 });
  const [lead, peer, unused] = first.rows;
  assert.equal(lead.activeMs, 29);
  assert.equal(lead.timeoutFailures, 1);
  assert.equal(lead.modelStarts, 2);
  assert.equal(lead.modelRetries, 1);
  assert.equal(lead.modelClosedMs, 9);
  assert.equal(lead.firstProgressSamples, 2);
  assert.equal(lead.firstProgressMs, 3);
  assert.equal(peer.skipped, 1);
  assert.equal(unused.invocations.length, 0);
  assert.equal(first.receipts[0].assertionsFailed, 1);
  assert.equal(first.receipts[0].observed, false);
  assert.equal(second.wallMs, null);
  assert.equal(second.status, 'skipped');
  assert(second.rows.every(r => !r.activeMs));
});

test('unfinished traces retain lower bounds and open request coverage', () => {
  const types = ['member.soleil.blackboard.budget_partitioned', 'task.started', 'runtime.model_call_started', 'pi.turn_start'];
  const events = types.map((type, i) => ({ sequence: i + 1, type, taskId: 'task-1', agentId: i ? 'peer' : undefined,
    data: { modelCall: 1 }, timestamp: new Date(i * 10).toISOString() }));
  const [first] = measureStages(events, [{ id: 'task-1' }], ['peer'], []);
  assert.equal(first.wallMs, null);
  assert.equal(first.rows[0].activeMs, 20);
  assert.equal(first.rows[0].openInvocations, 1);
  assert.equal(first.rows[0].openModels, 1);
  assert.equal(first.rows[0].modelClosedMs, 0);
});

test('rejects duplicate trials and withholds contrasts for unmatched settings or incomplete samples', () => {
  const run = { scenario: 's', controls: { provider: 'ust', timeoutMs: 10, sourceHashes: { role: 'sha' } }, expected: 2,
    submitted: 2, modelCalls: 20, toolCalls: 10, tokens: 200, elapsedMs: 200, hasTerminalReport: true };
  const a = { ...run, arm: 'baseline', fusionEnabled: false, runId: 'a' };
  const b = { ...run, arm: 'fusion', fusionEnabled: true, runId: 'b', elapsedMs: 230 };
  assert.equal(compareRuns([a, b])[0].medianDeltas.elapsedMs, 30);
  assert.throws(() => compareRuns([a, { ...b, runId: 'a' }]), /Duplicate/);
  const [mismatched] = compareRuns([a, { ...b, controls: { ...b.controls, timeoutMs: 9 } }]);
  assert(mismatched.comparisonIssues.includes('different timeoutMs'));
  assert.deepEqual(mismatched.medianDeltas, {});
  assert(compareRuns([a, { ...b, hasTerminalReport: false }])[0].comparisonIssues.length);
  assert(compareRuns([a, b, { ...b, runId: 'b2' }])[0].comparisonIssues.includes('different attempt counts'));
});
