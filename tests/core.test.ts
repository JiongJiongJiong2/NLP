import assert from 'node:assert/strict';
import test from 'node:test';
import {
  emptyUsage, type AgentDefinition, type AgentRuntime, type CollaborationStrategy,
  type RunConfig, type RuntimeContext, type Task, type TaskResult,
} from '../src/core/contracts.js';
import { AgentRegistry } from '../src/core/registry.js';
import { runExperiment } from '../src/core/runner.js';

const alpha: AgentDefinition = { id: 'alpha', systemPrompt: 'Analyze.', capabilities: ['text', 'analysis'] };
const beta: AgentDefinition = { id: 'beta', systemPrompt: 'Review.', capabilities: ['text', 'review'] };

function config(overrides: Partial<RunConfig> = {}): RunConfig {
  return {
    name: 'core-test', strategy: 'round-robin', agents: [alpha, beta],
    maxTasks: 20, maxModelCalls: 20, outputDir: 'unused',
    runtime: { provider: 'mock', model: 'mock', maxTurns: 4, maxOutputTokens: 128, timeoutMs: 1000, temperature: 0, contextWindow: 8192 },
    ...overrides,
  };
}

function task(id: string, rest: Partial<Task> = {}): Task {
  return { id, prompt: `Solve ${id}.`, ...rest };
}

function successful(agent: AgentDefinition, input: Task, calls = 1): TaskResult {
  return { taskId: input.id, agentId: agent.id, status: 'success', answer: `Answer ${input.id}`, elapsedMs: 1,
    usage: { ...emptyUsage(), modelCalls: calls, inputTokens: calls * 2, outputTokens: calls, totalTokens: calls * 3 } };
}

function fakeRuntime(
  handler?: (agent: AgentDefinition, input: Task, context: RuntimeContext) => TaskResult | Promise<TaskResult>,
): AgentRuntime & { calls: string[] } {
  const calls: string[] = [];
  return { calls, async execute(agent, input, context) {
    calls.push(`${agent.id}:${input.id}`);
    return handler ? handler(agent, input, context) : successful(agent, input);
  } };
}

const noTrace = () => {};

test('registry rejects duplicate identities and routes all required capabilities', () => {
  assert.throws(() => new AgentRegistry([alpha, alpha]), /Duplicate agent/);
  const registry = new AgentRegistry([alpha, beta]);
  assert.equal(registry.select(task('review', { requiredCapabilities: ['text', 'review'] })).id, 'beta');
  assert.throws(() => registry.select(task('none', { requiredCapabilities: ['missing'] })), /No capable agent/);
  assert.throws(() => registry.get('toString'), /Unknown agent/);
});

test('baseline honors dependencies, rotates agents and preserves input order', async () => {
  const runtime = fakeRuntime();
  const report = await runExperiment(config(), [task('c', { dependsOn: ['b'] }), task('a'), task('b', { dependsOn: ['a'] })], runtime, noTrace);
  assert.deepEqual(runtime.calls, ['alpha:a', 'beta:b', 'alpha:c']);
  assert.deepEqual(report.results.map((result) => result.taskId), ['c', 'a', 'b']);
  assert.equal(report.status, 'success');
  assert.equal(report.usage.modelCalls, 3);
  assert.equal(report.evaluation.successRate, null);
});

test('malformed task graphs fail before calling any model', async () => {
  const runtime = fakeRuntime();
  await assert.rejects(runExperiment(config(), [task('a'), task('a')], runtime, noTrace), /Duplicate task/);
  await assert.rejects(runExperiment(config(), [task('a', { dependsOn: ['missing'] })], runtime, noTrace), /unknown task/);
  await assert.rejects(runExperiment(config(), [task('a', { dependsOn: ['b'] }), task('b', { dependsOn: ['a'] })], runtime, noTrace), /cycle/);
  await assert.rejects(runExperiment(config({ maxTasks: 1 }), [task('a'), task('b')], runtime, noTrace), /maxTasks/);
  assert.equal(runtime.calls.length, 0);
});

test('failed prerequisite skips dependent but independent work continues', async () => {
  const runtime = fakeRuntime((agent, input) => input.id === 'a'
    ? { ...successful(agent, input), status: 'failed', error: 'Provider failed.' }
    : successful(agent, input));
  const report = await runExperiment(config(), [task('a'), task('b', { dependsOn: ['a'] }), task('c')], runtime, noTrace);
  assert.deepEqual(report.results.map((result) => result.status), ['failed', 'skipped', 'success']);
  assert.deepEqual(runtime.calls, ['alpha:a', 'beta:c']);
  assert.equal(report.status, 'failed');
});

test('explicit assignment and single-agent baseline do not silently reroute', async () => {
  const runtime = fakeRuntime();
  const report = await runExperiment(config(), [task('a', { agentId: 'beta', requiredCapabilities: ['review'] })], runtime, noTrace);
  assert.equal(report.results[0]?.agentId, 'beta');
  const single = await runExperiment(config({ strategy: 'single' }), [task('a', { agentId: 'beta' }), task('b')], runtime, noTrace);
  assert.deepEqual(single.results.map((result) => result.status), ['failed', 'success']);
  assert.deepEqual(runtime.calls, ['beta:a', 'alpha:b']);
});

test('shared outputs are immutable snapshots with safe arbitrary keys', async () => {
  let firstShared: RuntimeContext['shared'] | undefined;
  const runtime = fakeRuntime((agent, input, context) => {
    if (input.id === '__proto__') {
      firstShared = context.shared;
      assert.equal(context.shared.toString, undefined);
    } else {
      assert.equal(Object.getPrototypeOf(context.shared), null);
      assert.equal(context.shared.__proto__?.answer, 'Answer __proto__');
      assert.throws(() => { context.shared.__proto__!.answer = 'tampered'; }, TypeError);
      assert.throws(() => { context.shared.__proto__!.usage.modelCalls = 99; }, TypeError);
    }
    return successful(agent, input);
  });
  await runExperiment(config(), [task('__proto__'), task('second')], runtime, noTrace);
  assert.deepEqual(Object.keys(firstShared!), []);
});

test('remaining run budget is passed exactly and prevents further calls', async () => {
  const budgets: number[] = [];
  const runtime = fakeRuntime((agent, input, context) => {
    budgets.push(context.maxModelCalls!);
    return successful(agent, input, Math.min(2, context.maxModelCalls!));
  });
  const report = await runExperiment(config({ maxModelCalls: 3 }), [task('a'), task('b'), task('c')], runtime, noTrace);
  assert.deepEqual(budgets, [3, 1]);
  assert.equal(runtime.calls.length, 2);
  assert.equal(report.usage.modelCalls, 3);
  assert.match(report.results[2]!.error!, /budget exhausted/);
});

test('runtime overrun is visible as failure and actual usage is retained', async () => {
  const runtime = fakeRuntime((agent, input) => successful(agent, input, 2));
  const report = await runExperiment(config({ maxModelCalls: 1 }), [task('a'), task('b')], runtime, noTrace);
  assert.equal(report.usage.modelCalls, 2);
  assert.equal(report.status, 'failed');
  assert.match(report.results[0]!.error!, /exceeded/);
  assert.equal(runtime.calls.length, 1);
});

test('an unexpected runtime throw stops later calls with unknown usage', async () => {
  const runtime = fakeRuntime(() => { throw new Error('Unexpected failure'); });
  const report = await runExperiment(config(), [task('a'), task('b')], runtime, noTrace);
  assert.equal(runtime.calls.length, 1);
  assert.equal(report.status, 'failed');
  assert.match(report.results[1]!.error!, /usage is unknown/);
});

test('toy expectations do not convert runtime success into a claimed benchmark pass', async () => {
  const report = await runExperiment(config(), [task('a', { expectedContains: ['Answer'] }), task('b', { expectedContains: ['nonexistent'] })], fakeRuntime(), noTrace);
  assert.deepEqual(report.evaluation, { checked: 2, passed: 1, successRate: 0.5 });
  assert.equal(report.status, 'failed');
  assert.equal(report.results[1]!.status, 'success');
});

test('cancelled runs invoke no runtime', async () => {
  const controller = new AbortController();
  controller.abort();
  const runtime = fakeRuntime();
  const report = await runExperiment(config(), [task('a'), task('b')], runtime, noTrace, { signal: controller.signal });
  assert.equal(runtime.calls.length, 0);
  assert.deepEqual(report.results.map((result) => result.status), ['skipped', 'skipped']);
});

test('custom strategy subtasks are charged and final result must come from runtime', async () => {
  const strategy: CollaborationStrategy = { id: 'test-extension', async run(context) {
    await context.execute(task('subtask'), context.agents[0]!);
    return [await context.execute(context.tasks[0]!, context.agents[1]!)];
  } };
  const runtime = fakeRuntime();
  const report = await runExperiment(config(), [task('root')], runtime, noTrace, { strategy, runId: 'trace-id' });
  assert.equal(report.runId, 'trace-id');
  assert.equal(report.results.length, 1);
  assert.equal(report.usage.modelCalls, 2);
  assert.equal(report.strategy, 'test-extension');
  assert.equal(report.status, 'success');
  const forged: CollaborationStrategy = { id: 'forged', async run(context) { return [successful(context.agents[0]!, context.tasks[0]!)]; } };
  const invalid = await runExperiment(config(), [task('root')], fakeRuntime(), noTrace, { strategy: forged });
  assert.equal(invalid.status, 'failed');
  assert.match(invalid.results[0]!.error!, /unsupported success/);
});

test('concurrent strategy requests serialize the budget gateway', async () => {
  let active = 0;
  let peak = 0;
  const runtime = fakeRuntime(async (agent, input) => {
    active++;
    peak = Math.max(peak, active);
    await Promise.resolve();
    active--;
    return successful(agent, input);
  });
  const strategy: CollaborationStrategy = { id: 'concurrent-test', run: (context) =>
    Promise.all(context.tasks.map((input) => context.execute(input, context.agents[0]!))) };
  const report = await runExperiment(config({ maxModelCalls: 1 }), [task('a'), task('b')], runtime, noTrace, { strategy });
  assert.equal(peak, 1);
  assert.equal(runtime.calls.length, 1);
  assert.equal(report.status, 'failed');
});

test('subtasks consume maxTasks and duplicate executions are rejected', async () => {
  const strategy: CollaborationStrategy = { id: 'subtask-cap', async run(context) {
    await context.execute(task('sub'), context.agents[0]!);
    return [await context.execute(context.tasks[0]!, context.agents[0]!)];
  } };
  const runtime = fakeRuntime();
  const report = await runExperiment(config({ maxTasks: 1 }), [task('root')], runtime, noTrace, { strategy });
  assert.equal(report.status, 'failed');
  assert.match(report.results[0]!.error!, /maxTasks/);
  assert.equal(runtime.calls.length, 1);
  const duplicate: CollaborationStrategy = { id: 'duplicate', async run(context) {
    await context.execute(context.tasks[0]!, context.agents[0]!);
    return [await context.execute(context.tasks[0]!, context.agents[0]!)];
  } };
  const duplicateReport = await runExperiment(config(), [task('root')], fakeRuntime(), noTrace, { strategy: duplicate });
  assert.equal(duplicateReport.status, 'failed');
  assert.match(duplicateReport.results[0]!.error!, /already executed/);
});

test('opt-in concurrent gateway isolates usage and snapshots with actual root execution', async () => {
  let started = 0;
  let open!: () => void;
  const barrier = new Promise<void>(resolve => { open = resolve; });
  const snapshots: string[][] = [];
  const runtime = fakeRuntime(async (agent, input, context) => {
    context.budget!.consumeModelCall();
    context.budget!.recordTokens(2, 1, 3);
    snapshots.push(Object.keys(context.shared));
    if (input.id !== 'root') { if (++started === 2) open(); await barrier; }
    return successful(agent, input);
  });
  const strategy: CollaborationStrategy = { id: 'two-branches', async run(c) {
    await Promise.all([c.execute(task('a'), alpha), c.execute(task('b'), beta)]);
    return [await c.execute(c.tasks[0]!, alpha)];
  } };
  const report = await runExperiment(config({ maxModelCalls: 3 }), [task('root')], runtime, noTrace,
    { strategy, maxInFlight: 2, reserveModelCalls: 1, resources: { deadline: performance.now() + 10000, maxTools: 10 } });
  assert.equal(report.status, 'success');
  assert.equal(report.usage.modelCalls, 3);
  assert.equal(report.usage.totalTokens, 9);
  assert.deepEqual(snapshots.slice(0, 2), [[], []]);
  assert.deepEqual(snapshots[2]!.sort(), ['a', 'b']);
  assert.equal(report.results[0]!.answer, 'Answer root');
});

test('concurrent strategy early return aborts and drains unfinished calls', async () => {
  let stopped = false;
  const runtime = fakeRuntime(async (agent, input, context) => {
    context.budget!.consumeModelCall();
    await new Promise<void>(resolve => { context.signal!.addEventListener('abort', () => { stopped = true; resolve(); }, { once: true }); });
    return { ...successful(agent, input), status: 'failed', error: 'cancelled' };
  });
  const strategy: CollaborationStrategy = { id: 'early', async run(c) {
    void c.execute(task('branch'), beta);
    return [{ ...successful(alpha, c.tasks[0]!), status: 'failed', error: 'ended early' }];
  } };
  const report = await runExperiment(config(), [task('root')], runtime, noTrace,
    { strategy, maxInFlight: 2, resources: { deadline: performance.now() + 10000, maxTools: 10 } });
  assert.equal(stopped, true);
  assert.equal(report.usage.modelCalls, 1);
  assert.equal(report.status, 'failed');
});
