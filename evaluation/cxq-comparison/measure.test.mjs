import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareRuns, effectiveIdleTimeout, measureStages, tokenUsage } from './measure.mjs';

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

test('isolates idle-timeout cohorts even when both versions have matching groups of retries', () => {
  assert.equal(effectiveIdleTimeout({ runtime: { timeoutMs: 600000 } }), 30000);
  assert.equal(effectiveIdleTimeout({ runtime: { timeoutMs: 4000 } }), 1333);
  assert.equal(effectiveIdleTimeout({ runtime: { timeoutMs: 2999 } }), null);
  assert.equal(effectiveIdleTimeout({ runtime: { timeoutMs: 600000 }, streamIdleTimeoutMs: 120000 }), 120000);
  assert.equal(effectiveIdleTimeout({ runtime: { timeoutMs: 600000 }, streamIdleTimeoutMs: 0 }), 0);
  const trial = (arm, idle, elapsedMs) => ({
    arm, runId: arm + idle, fusionEnabled: arm === 'fusion', scenario: 'software', elapsedMs, submitted: 2, expected: 2,
    hasTerminalReport: true, controls: { provider: 'ust', sourceHashes: { role: 'sha' }, streamIdleTimeoutMs: idle }
  });
  const trials = [trial('baseline', 30000, 60), trial('fusion', 30000, 62), trial('baseline', 120000, 500), trial('fusion', 120000, 400)];
  const groups = compareRuns(trials);
  assert.deepEqual(groups.map(g => [g.streamIdleTimeoutMs, g.attempts, g.medianDeltas.elapsedMs]), [[30000, [1, 1], 2], [120000, [1, 1], -100]]);
  assert(compareRuns([trials[0], trials[3]]).every(g => g.comparisonIssues.includes('missing arm')));
});

test('keeps model, reasoning effort and thinking mode separate within one idle setting', () => {
  const settings = [['model-a', false, null], ['model-b', false, null], ['model-b', true, 'low'], ['model-b', true, 'high']];
  const runs = settings.flatMap(([model, deepseekThinking, reasoningEffort], i) =>
    ['baseline', 'fusion'].map(arm => ({ arm, runId: arm + i, scenario: 's', expected: 2, submitted: 2,
      hasTerminalReport: true, fusionEnabled: arm === 'fusion', elapsedMs: i + Number(arm === 'fusion'),
      controls: { provider: 'ust', model, deepseekThinking, reasoningEffort, streamIdleTimeoutMs: 0, sourceHashes: { s: 'sha' } } })));
  const comparisons = compareRuns(runs);
  assert.equal(comparisons.length, 4);
  assert(comparisons.every(c => c.medianDeltas.elapsedMs === 1 && c.attempts.join() === '1,1'));
  assert.equal(compareRuns([{ ...runs[0], reasoningMismatch: true }, runs[1]])[0].medianDeltas.elapsedMs, undefined);
});

test('records numeric first deltas including interrupted calls without retaining reasoning text', () => {
  const types = [
    ['member.soleil.blackboard.budget_partitioned', {}],
    ['task.started', {}],
    ['runtime.model_call_started', { modelCall: 1, thinkingRequested: true, requestedReasoningEffort: 'low' }],
    ['runtime.model_call_finished', { modelCall: 1, thinkingCharacters: 7, firstThinkingMs: 0, firstToolMs: 9,
      firstTextMs: 15, firstVisibleOrToolMs: 9, reasoning_content: 'private-marker' }],
    ['runtime.model_call_started', { modelCall: 2, thinkingRequested: true, requestedReasoningEffort: 'low' }],
    ['runtime.model_call_interrupted', { modelCall: 2, thinkingCharacters: 15, firstThinkingMs: 20 }],
    ['runtime.model_call_finished', { modelCall: 2, firstToolMs: 100, firstThinkingMs: 20 }],
    ['task.failed', {}], ['run.completed', {}]
  ];
  const events = types.map(([type, data], i) => ({ type, data, sequence: i + 1, taskId: 'task-1', agentId: 'actor', timestamp: new Date(i * 10).toISOString() }));
  const [stage] = measureStages(events, [{ id: 'task-1' }], ['actor'], []);
  const [row] = stage.rows;
  assert.equal(row.calls.length, 2);
  assert.deepEqual(row.latency.firstThinkingMs, { count: 2, medianMs: 10 });
  assert.deepEqual(row.latency.firstVisibleOrToolMs, { count: 1, medianMs: 9 });
  assert.equal(row.calls[1].firstToolMs, null);
  assert.equal(row.calls[0].requestedReasoningEffort, 'low');
  assert(!JSON.stringify(stage).includes('private-marker'));
});

test('unreturned usage remains unknown, partial usage is visible and excluded from token deltas', () => {
  assert.deepEqual(tokenUsage('ust', { modelCalls: 2, totalTokens: 0 }, []), { tokens: null, tokenStatus: 'unreported', nativeTotalTokens: 0 });
  assert.equal(tokenUsage('ust', { modelCalls: 0, totalTokens: 0 }, []).tokens, 0);
  assert.equal(tokenUsage('mock', { modelCalls: 2, totalTokens: 0 }, []).tokens, null);
  const usage = tokenUsage('ust', { modelCalls: 4, totalTokens: 800 }, [{ type: 'runtime.model_call_finished', data: { idleInterrupted: true } }]);
  assert.equal(usage.tokenStatus, 'possibly_incomplete');
  assert.equal(usage.tokens, 800);
  const r = { scenario: 's', controls: { provider: 'ust', sourceHashes: { role: 'sha' } }, hasTerminalReport: true, expected: 2, submitted: 0, ...usage };
  const [pair] = compareRuns([{ ...r, arm: 'baseline', fusionEnabled: false, runId: 'a' },
    { ...r, arm: 'fusion', fusionEnabled: true, runId: 'b' }]);
  assert.deepEqual(pair.comparisonIssues, []);
  assert(!('tokens' in pair.medianDeltas));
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

test('charges repair, recheck, tool results and nested model calls to their active root', () => {
  const sequence = [
    ['member.soleil.blackboard.budget_partitioned', 'task-1'],
    ['task.started', 'task-1:repair', 'author', { budgetPhase: 'repair' }],
    ['runtime.model_call_started', 'task-1:repair', 'author', { modelCall: 1 }],
    ['runtime.model_call_finished', 'task-1:repair', 'author', { modelCall: 1 }],
    ['member.soleil.fusion.review', 'task-1:repair', 'author', { toolCallId: 'write', receipt: { kind: 'fixed', status: 'fixed' } }],
    ['task.completed', 'task-1:repair', 'author'],
    ['task.started', 'task-1:recheck', 'reviewer', { budgetPhase: 'recheck' }],
    ['member.soleil.fusion.review', 'task-1:recheck', 'reviewer', { toolCallId: 'read', receipt: { kind: 'recheck', status: 'verified' } }],
    ['pi.tool_execution_end', 'task-1:recheck', 'reviewer', { toolName: 'review_recheck', isError: false }],
    ['task.completed', 'task-1:recheck', 'reviewer'],
    ['member.soleil.blackboard.budget_partitioned', 'task-2'],
    ['task.started', 'alternate-name', 'reviewer'],
    ['task.completed', 'alternate-name', 'reviewer'],
    ['run.completed']
  ];
  const events = sequence.map(([type, taskId, agentId, data], i) => ({ sequence: i + 1, type, taskId, agentId,
    data: data ?? {}, timestamp: new Date(i * 10).toISOString() }));
  const roots = [{ id: 'task-1' }, { id: 'task-2' }];
  const roles = ['author', 'reviewer'];
  const [one, two] = measureStages(events, roots, roles, []);
  assert.deepEqual(one.phaseActiveMs, { repair: 40, recheck: 30 });
  assert.equal(one.rows[0].modelStarts, 1);
  assert.equal(one.rows[1].tools.review_recheck, 1);
  assert.deepEqual(one.receipts.map(r => [r.actor, r.findingStatus]), [['author', 'fixed'], ['reviewer', 'verified']]);
  assert.equal(two.rows[1].activeMs, 10);
  assert.equal(two.receipts.length, 0);
  const [fallback] = measureStages(events.filter(e => !e.type.endsWith('.budget_partitioned')), roots, roles, []);
  assert.deepEqual(fallback.phaseActiveMs, one.phaseActiveMs);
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
