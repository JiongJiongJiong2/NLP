import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  emptyUsage, parseConfig, readJson, runExperiment,
  type AgentRuntime, type Task, type TaskResult,
} from '../src/index.js';
import { createFixedStrategy } from '../src/strategies/bounty/fixed.js';

const config = () => parseConfig(readJson(fileURLToPath(new URL('../configs/bounty/mock.json', import.meta.url))), {});
const noTrace = () => {};
function fixtureRuntime(handler?: (task: Task, result: TaskResult) => TaskResult): AgentRuntime & { calls: { task: Task; agentId: string }[] } {
  const calls: { task: Task; agentId: string }[] = [];
  return { calls, async execute(agent, task) {
    calls.push({ task, agentId: agent.id });
    const result: TaskResult = { taskId: task.id, agentId: agent.id, status: 'success', answer: `handoff-${calls.length}`,
      elapsedMs: 1, usage: { ...emptyUsage(), modelCalls: 1 } };
    return handler ? handler(task, result) : result;
  } };
}
const policy = { totalModelCalls: 24, maxCallsPerStage: 3 };

test('fixed hands off within one root, uses all three identities and returns the real final result', async () => {
  const runtime = fixtureRuntime();
  const root = { id: 'root', prompt: 'ORIGINAL marker', agentId: 'B', requiredCapabilities: ['text'] };
  const report = await runExperiment(config(), [root], runtime, noTrace, { strategy: createFixedStrategy(policy) });
  assert.equal(report.status, 'success');
  assert.deepEqual(runtime.calls.map((row) => row.agentId), ['B', 'C', 'A', 'B']);
  assert.equal(new Set(runtime.calls.map((row) => row.task.id)).size, 4);
  assert.match(runtime.calls[1]!.task.prompt, /handoff-1/);
  assert.match(runtime.calls[2]!.task.prompt, /handoff-2/);
  assert.match(runtime.calls[3]!.task.prompt, /handoff-3/);
  assert.ok(runtime.calls.every((row) => row.task.prompt.includes(root.prompt)));
  assert.equal(report.results[0]!.taskId, 'root');
  assert.equal(report.results[0]!.answer, 'handoff-4');
  assert.equal(report.results[0]!.usage.modelCalls, 1);
  assert.equal(report.usage.modelCalls, 4);
});

test('fixed preserves failed exploration and allows owner finalization to recover', async () => {
  const runtime = fixtureRuntime((task, result) => task.id.includes('-implement-')
    ? { ...result, status: 'failed', answer: '', error: 'Implementation failed' } : result);
  const report = await runExperiment(config(), [{ id: 'root', prompt: 'Solve.' }], runtime, noTrace, { strategy: createFixedStrategy(policy) });
  assert.equal(report.status, 'success');
  assert.equal(report.usage.modelCalls, 4);
  assert.match(runtime.calls.at(-1)!.task.prompt, /Implementation failed/);
  assert.equal(runtime.calls.at(-1)!.task.dependsOn, undefined);
});

test('fixed reserves final calls under a small budget rather than spending everything on review', async () => {
  const runtime = fixtureRuntime();
  const settings = { ...config(), maxModelCalls: 3 };
  const report = await runExperiment(settings, [{ id: 'root', prompt: 'Solve.' }], runtime, noTrace, {
    strategy: createFixedStrategy({ totalModelCalls: 3, maxCallsPerStage: 1 }),
  });
  assert.equal(report.status, 'success');
  assert.equal(runtime.calls.length, 3);
  assert.equal(runtime.calls.at(-1)!.task.id, 'root');
  assert.equal(report.usage.modelCalls, 3);
});

test('fixed stops stage work on cancellation and retains consumed usage', async () => {
  const controller = new AbortController();
  const runtime = fixtureRuntime((_task, result) => { controller.abort(); return result; });
  const report = await runExperiment(config(), [{ id: 'root', prompt: 'Solve.' }], runtime, noTrace, {
    strategy: createFixedStrategy(policy), signal: controller.signal,
  });
  assert.equal(runtime.calls.length, 1);
  assert.equal(report.results[0]!.status, 'skipped');
  assert.equal(report.usage.modelCalls, 1);
});

test('fixed respects root dependencies and skips dependents when their root fails', async () => {
  const runtime = fixtureRuntime((task, result) => task.id === 'root'
    ? { ...result, status: 'failed', error: 'Final failure' } : result);
  const report = await runExperiment({ ...config(), maxTasks: 8 }, [
    { id: 'child', prompt: 'Next.', dependsOn: ['root'] }, { id: 'root', prompt: 'First.' },
  ], runtime, noTrace, { strategy: createFixedStrategy(policy) });
  assert.deepEqual(report.results.map((row) => row.status), ['skipped', 'failed']);
  assert.equal(runtime.calls.length, 4);
});

test('fixed rejects missing stage capabilities before dispatch', async () => {
  const settings = config();
  settings.agents[1]!.capabilities = [];
  const runtime = fixtureRuntime();
  const report = await runExperiment(settings, [{ id: 'root', prompt: 'Solve.', agentId: 'A', requiredCapabilities: ['text'] }], runtime, noTrace, {
    strategy: createFixedStrategy(policy),
  });
  assert.equal(runtime.calls.length, 0);
  assert.equal(report.status, 'failed');
  assert.match(report.results[0]!.error!, /capabilities/);
});
