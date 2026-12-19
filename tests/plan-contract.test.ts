import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseConfig, readJson, runCollaboration, type EmitEvent } from '../src/index.js';
import { compilePlan, type WorkPlanInput } from '../src/strategies/soleil/blackboard/planned.js';
import { normalizePlan, validateIntentRoles } from '../src/strategies/soleil/blackboard/plan-contract.js';
import { dispatcherAgent } from '../src/strategies/soleil/blackboard/system.js';
import { call, script } from './fixtures/workspace-handoff.js';

function configuration() {
  const config = parseConfig(readJson('configs/collaboration.mock.json'), {});
  // Keep this boundary fixture at its original explicit budget.
  config.maxModelCalls = 60; config.runtime.maxTurns = 24; config.runtime.timeoutMs = 180000;
  config.agents.push(structuredClone(dispatcherAgent)); return config;
}
function simplePlan(): WorkPlanInput {
  return { intent: { objective: 'Produce the requested file.', goals: [{ id: 'Goal_1', description: 'Complete the requested file.' }] }, steps: [{ id: 'S1_Write', agentId: 'worker-a', prompt: 'Produce the requested file.', reason: 'The implementation worker owns this work.', dependsOn: [], goalIds: 'Goal_1' }], finalAgentId: 'worker-c', reason: 'Deliver the completed work.' };
}

test('goal labels accept uppercase, numeric and Unicode names; shorthand retains requirements and matching references', () => {
  const input = simplePlan();
  input.intent = { objective: ' Deliver all requested outcomes. ', constraints: ' Keep the original requirement. ', goals: [
    { id: ' Goal_1 ', description: ' First requested output. ', requirements: ' One exact requirement; do not split or discard it. ' },
    { id: '1', description: 'Second requested output.' },
    { id: '校园 报道', description: '第三项交付。', requirements: ['保留这条具体要求。'] },
  ] };
  input.steps[0]!.goalIds = [' Goal_1 ', '1', '校园 报道'];
  const original = structuredClone(input), result = normalizePlan(input);
  assert.deepEqual(input, original, 'Normalization must not mutate the source proposal');
  assert.deepEqual(result.intent!.goals.map(goal => goal.id), ['Goal_1', '1', '校园 报道']);
  assert.deepEqual(result.intent!.goals[0]!.requirements, ['One exact requirement; do not split or discard it.']);
  assert.deepEqual(result.intent!.goals[1]!.requirements, []);
  assert.deepEqual(result.intent!.constraints, ['Keep the original requirement.']);
  assert.deepEqual(result.steps[0]!.goalIds, ['Goal_1', '1', '校园 报道']);
  const compiled = compilePlan({ id: 'request', prompt: 'Original user source.' }, input, configuration().agents);
  assert.equal(compiled[0]!.id, 'request-S1_Write');
  assert.match(compiled[0]!.prompt, /保留这条具体要求/);
});

test('invalid content identifies its field while repeated labels and resource-exhausting metadata remain rejected', () => {
  const blank = simplePlan(); blank.intent!.goals[0]!.description = '  ';
  assert.throws(() => normalizePlan(blank), /intent\.goals\[0\]\.description must contain/);
  const duplicate = simplePlan(); duplicate.intent!.goals.push({ id: ' Goal_1 ', description: 'Another output.' });
  assert.throws(() => normalizePlan(duplicate), /intent\.goals\[1\]\.id duplicates/);
  const long = simplePlan(); long.intent!.goals[0]!.requirements = ['x'.repeat(1201)];
  assert.throws(() => normalizePlan(long), /intent\.goals\[0\]\.requirements\[0\] exceeds 1200/);
  const oversized = simplePlan(); oversized.intent!.goals = Array.from({ length: 16 }, (_, index) => ({ id: String(index), description: 'x'.repeat(1600) }));
  assert.throws(() => normalizePlan(oversized), /intent exceeds 24000/);
  const badStep = simplePlan(); badStep.steps[0]!.id = '../write';
  assert.throws(() => normalizePlan(badStep), /steps\[0\]\.id/);
  const badRole = normalizePlan(simplePlan()).intent!; badRole.roles = [{ agentId: 'invented', responsibility: 'Write.' }];
  assert.throws(() => validateIntentRoles(badRole, configuration().agents), /intent\.roles\[0\]\.agentId.*unregistered/);
});

test('flexible labels do not bypass known workers, explicit assignments, dependencies, cycles or goal coverage', () => {
  const root = { id: 'request', prompt: 'Produce all requested outputs.' }, workers = configuration().agents;
  const invented = simplePlan(); invented.steps[0]!.agentId = 'invented';
  assert.throws(() => compilePlan(root, invented, workers), /Unknown plan worker/);
  assert.throws(() => compilePlan({ ...root, agentId: 'worker-b' }, simplePlan(), workers), /explicitly requested/);
  const missing = simplePlan(); missing.steps[0]!.dependsOn = ['Missing'];
  assert.throws(() => compilePlan(root, missing, workers), /Unknown plan dependency/);
  const cycle = simplePlan(); cycle.steps[0]!.dependsOn = ['2_Check']; cycle.steps.push({ id: '2_Check', agentId: 'worker-b', prompt: 'Review.', reason: 'Review evidence.', dependsOn: ['S1_Write'], goalIds: 'Goal_1' });
  assert.throws(() => compilePlan(root, cycle, workers), /cycle/i);
  const omitted = simplePlan(); omitted.intent!.goals.push({ id: '遗漏目标', description: 'Another required output.' });
  assert.throws(() => compilePlan(root, omitted, workers), /omits a requested goal/);
  const wrongReference = simplePlan(); wrongReference.steps[0]!.goalIds = 'wrong';
  assert.throws(() => compilePlan(root, wrongReference, workers), /user goals/);
});

test('real offline Pi planning accepts long metadata and general goal IDs through publication, bids and execution', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'flexible-plan-'));
  try {
    const config = configuration(), input = simplePlan(), longReason = 'Routing evidence: ' + 'r'.repeat(3300);
    input.reason = longReason; input.steps[0]!.reason = longReason; input.steps[0]!.prompt = 'Assigned task detail: ' + 'p'.repeat(1800);
    input.intent!.objective = 'Requested objective: ' + 'o'.repeat(800);
    input.intent!.constraints = 'Preserve this constraint: ' + 'c'.repeat(500);
    input.intent!.goals = [
      { id: 'Goal_1', description: 'Requested detail: ' + 'd'.repeat(900), requirements: 'Preserve the complete requirement: ' + 'q'.repeat(500) },
      { id: '1', description: 'Second output.' }, { id: '校园 报道', description: '第三项输出。', requirements: ['原要求不能省略。'] },
    ];
    input.steps[0]!.goalIds = [' Goal_1 ', '校园 报道'];
    input.steps.push({ id: '2_Check', agentId: 'worker-b', prompt: 'Complete and check the second output.', reason: longReason, dependsOn: ['S1_Write'], goalIds: '1' });
    let published: unknown;
    const events: { type: string; data: Record<string, unknown> }[] = [];
    const emit: EmitEvent = (type, data) => { events.push({ type, data }); if (type.endsWith('.plan_published')) published = data.plan; };
    const result = await runCollaboration(config, [{ id: 'flexible', prompt: 'MOCK fixture for expanded plan fields; no task-quality score.' }], {
      dispatcher: dispatcherAgent, workspaceRoot: join(directory, 'artifacts'), runDirectory: join(directory, 'run'), runId: 'offline-flexible', emit,
      mockStream: agent => agent.id === dispatcherAgent.id ? script([[call('board_plan', input as unknown as Record<string, unknown>)], 'MOCK plan ready.']) : script([[call('board_read')], [call('board_bid', { score: 0.9, reason: 'Suitability evidence: ' + 'b'.repeat(2300) }), call('board_claim')], [call('board_post', { content: 'MOCK handoff; no semantic validation.' })], 'MOCK protocol complete.']),
    });
    assert.equal(result.report.status, 'success', result.report.results[0]?.error);
    assert.deepEqual(published, normalizePlan(input));
    assert.ok(!events.some(event => event.type === 'pi.tool_execution_end' && event.data.isError));
    assert.equal(result.boards[0]!.board.tasks.length, 3);
    assert.ok(result.boards[0]!.board.tasks.every(entry => entry.dispatchReason === longReason && entry.bids[0]!.reason.length > 2000));
    assert.equal(config.maxModelCalls, 60); assert.equal(config.runtime.maxTurns, 24); assert.equal(config.runtime.timeoutMs, 180000);
    assert.equal(result.report.usage.modelCalls, 13);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('real Pi schema still rejects excessive reasons with a precise field error and lets the model repair the plan', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'plan-ceiling-'));
  try {
    const input = simplePlan(), errors: string[] = [];
    const result = await runCollaboration(configuration(), [{ id: 'ceiling', prompt: 'MOCK plan repair fixture.' }], {
      dispatcher: dispatcherAgent, workspaceRoot: join(directory, 'artifacts'), runDirectory: join(directory, 'run'), runId: 'offline-ceiling',
      emit: (type, data) => { if (type === 'pi.tool_execution_end' && data.isError) errors.push(String(data.errorDetail)); },
      mockStream: agent => agent.id === dispatcherAgent.id ? script([[call('board_plan', { ...input, reason: 'x'.repeat(4001) })], [call('board_plan', input as unknown as Record<string, unknown>)], 'MOCK repaired.']) : script([[call('board_bid', { score: 0.9, reason: 'Offline fixture.' }), call('board_claim')], 'MOCK done.']),
    });
    assert.equal(result.report.status, 'success', result.report.results[0]?.error);
    assert.equal(errors.length, 1); assert.match(errors[0]!, /reason.*4000/);
    assert.ok(!errors[0]!.includes('300 characters'));
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
