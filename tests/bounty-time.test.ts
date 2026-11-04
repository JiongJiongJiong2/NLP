import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseConfig, readJson, emptyUsage, type AgentRuntime } from '../src/index.js';
import { phaseLimits, PhaseRuntime } from '../src/strategies/bounty/v2-phases.js';
import { timingPolicy, helpFeasibility } from '../src/strategies/bounty/v2-timing.js';
import { parseTaskPackages } from '../evaluation/contracts.js';
import { runTaskPackage } from '../evaluation/run-suite.js';
import { conditions, plannedOrder, prepareTimeExperiment, executeTimeExperiment } from '../evaluation/time-ablation.js';
import { scoreFrozenCodeAttempt, scoreSuite } from '../evaluation/score.js';
import { readFrozenJson } from '../evaluation/io.js';

const tasks = () => parseTaskPackages(readJson('evaluation/fixtures/cooperation-dev-v2/tasks.json'));
const config = () => parseConfig(readJson('configs/bounty/code-mock.json'), {});
function temp(t: { after(fn: () => void): void }) {
  const path = mkdtempSync(join(tmpdir(), 'bounty-time-')); t.after(() => rmSync(path, { recursive: true, force: true })); return path;
}
test('default timing is identical to v2; A/B differ only in episode time; policies cannot share mutable state', () => {
  const a = timingPolicy(), b = timingPolicy('current'), c = timingPolicy('relaxed');
  assert.deepEqual(a.phases, phaseLimits); assert.deepEqual(a, b); assert.notEqual(a.phases, b.phases);
  assert.throws(() => { c.phases.owner_work.wallMs = 1; }, TypeError);
  assert.equal(a.phases.owner_work.wallMs, 35000);
  assert.equal(a.helpMinRemainingMs, 100000); assert.equal(a.offerMinRemainingMs, 110000);
  assert.deepEqual({ ...conditions[0], id: 'B', wallTimeMs: 600000 }, conditions[1]);
  for (const phase of Object.keys(phaseLimits) as (keyof typeof phaseLimits)[]) assert.equal(c.phases[phase].calls, a.phases[phase].calls);
  assert.equal(c.helpMinRemainingMs, 300000); assert.equal(c.offerMinRemainingMs, 390000);
  assert.equal(c.phases.final.wallMs, 25000);
});

test('C time reserve covers the serial path, while call/request/dispatch guards keep original semantics', () => {
  const c = timingPolicy('relaxed');
  const resources = { remainingCalls: 32, remainingMs: 300000, requests: 0, dispatches: 2, maxTasks: 12, aborted: false };
  assert.equal(helpFeasibility(c, resources).canScheduleHelp, true);
  assert.deepEqual(helpFeasibility(c, { ...resources, remainingMs: 299999 }).reasons, ['time_reserve']);
  assert.deepEqual(helpFeasibility(c, { ...resources, remainingCalls: 10, requests: 2, dispatches: 8, aborted: true }).reasons,
    ['episode_cancelled', 'request_limit', 'call_reserve', 'dispatch_capacity']);
  assert.equal(helpFeasibility(timingPolicy(), { ...resources, remainingMs: 100000 }).canScheduleHelp, true);
});

test('C phase caps reach execution, final reserve and manifest; help and invalid delivery semantics remain intact', async (t) => {
  for (const scenario of ['help', 'invalid-help']) {
    const task = tasks()[1]!; task.limits.wallTimeMs = 600000;
    const run = await runTaskPackage({ task, config: config(), method: 'bounty-v2', timingProfile: 'relaxed', fixture: true,
      fixtureScenario: scenario, outputDir: temp(t) });
    const manifest = readFrozenJson(join(run.directory, 'manifest.json')) as any;
    const cooperation = readFrozenJson(join(run.directory, 'cooperation.json')) as any;
    assert.deepEqual(manifest.cooperationPolicy.timing, timingPolicy('relaxed'));
    assert.ok(cooperation.phases.some((p: any) => p.phase === 'solve' && p.wallCapMs === 120000 && p.callsCap === 6));
    assert.equal(cooperation.phases.at(-1).wallCapMs, 25000);
    assert.equal(cooperation.decisionDiagnostics[0].afterDecision.canScheduleHelp, true);
    assert.ok(run.report!.usage.modelCalls <= 32);
    const events = readFileSync(join(run.directory, 'events.jsonl'), 'utf8');
    assert.equal(events.includes('member.bounty.v2.integrated'), scenario === 'help');
    assert.equal((await scoreFrozenCodeAttempt(run.directory)).passed, scenario === 'help');
  }
});

test('owner prompt reports the selected time cap; diagnostics do not enter the prompt or change choices', async (t) => {
  for (const profile of ['current', 'relaxed'] as const) {
    const task = tasks()[1]!; task.limits.wallTimeMs = 600000;
    const seen: string[] = [];
    const runtime: AgentRuntime = { async execute(agent, task) {
      seen.push(task.prompt);
      const action = seen.filter((p) => p.includes('V2 PHASE: decision')).length === 1 ? 'continue' : 'stop';
      return { taskId: task.id, agentId: agent.id, status: 'success', answer: task.id.startsWith('bounty2-decision')
        ? JSON.stringify({ action, reason: 'test', helpAssessment: 'No useful contribution identified' }) : '{"action":"decline","reason":"test"}', elapsedMs: 0,
        usage: { ...emptyUsage(), modelCalls: 1 } };
    } };
    await runTaskPackage({ task, config: config(), method: 'bounty-v2', timingProfile: profile, runtime, outputDir: temp(t) });
    assert.ok(seen.find((p) => p.includes('V2 PHASE: owner_work'))!.includes(`4 calls and ${profile === 'current' ? 35 : 120} seconds`));
    assert.ok(seen.every((p) => !p.includes('canScheduleHelp')));
  }
});

test('episode deadline overrides longer phase and single limits, preserving known calls and candidate', async (t) => {
  for (const method of ['bounty-v2', 'single'] as const) {
    const task = tasks()[1]!; task.limits.wallTimeMs = 500;
    const runtime: AgentRuntime = { async execute(agent, task, context) {
      await new Promise<void>((resolve) => {
        if (context.signal?.aborted) resolve(); else context.signal?.addEventListener('abort', () => resolve(), { once: true });
      });
      return { taskId: task.id, agentId: agent.id, status: 'failed', answer: '', error: 'Cancelled', elapsedMs: 60,
        usage: { ...emptyUsage(), modelCalls: 1 } };
    } };
    const run = await runTaskPackage({ task, config: config(), method, timingProfile: 'relaxed', runtime, outputDir: temp(t) });
    assert.equal(run.output.executionStatus, 'timeout'); assert.equal(run.report!.usage.modelCalls, 1);
    assert.ok(readFileSync(join(run.directory, 'final-artifact.json'), 'utf8').includes('export function solve'));
  }
});

test('phase runtime passes bounded caps to its factory and remains cancellable by the episode', async () => {
  const parent = new AbortController();
  const phase = new PhaseRuntime((_phase, calls, wallMs) => {
    assert.equal(calls, 4); assert.equal(wallMs, 120000);
    return { async execute(agent, task, context) {
      assert.equal(context.maxModelCalls, 3);
      parent.abort(); assert.equal(context.signal?.aborted, true);
      return { taskId: task.id, agentId: agent.id, status: 'failed', answer: '', elapsedMs: 0, usage: { ...emptyUsage(), modelCalls: 1 } };
    } };
  });
  phase.planned.set('test', { phase: 'owner_work', calls: 4, wallMs: 120000 });
  await phase.execute({ id: 'A', systemPrompt: 'test', capabilities: [] }, { id: 'test', prompt: 'test' }, { shared: {}, emit: () => {}, signal: parent.signal, maxModelCalls: 3 });
  assert.equal(phase.records[0]!.phaseTimedOut, false);
});

test('single S600 uses the episode timeout internally and has no bounty phase slicing', async (t) => {
  const task = tasks()[1]!; task.limits.wallTimeMs = 600000;
  const run = await runTaskPackage({ task, config: config(), method: 'single', fixture: true, outputDir: temp(t) });
  const effective = JSON.parse(readFileSync(join(run.directory, 'config.json'), 'utf8'));
  const manifest = readFrozenJson(join(run.directory, 'manifest.json')) as any;
  assert.equal(effective.runtime.timeoutMs, 600000); assert.equal(effective.runtime.maxTurns, 32);
  assert.equal(manifest.effectiveTimeouts.singleRuntimeMs, 600000);
  assert.equal(manifest.cooperationPolicy, undefined);
});

test('predeclared matrix has exactly 30 interleaved attempts and cannot be executed twice', async (t) => {
  const order = plannedOrder(); assert.equal(order.length, 30);
  for (const condition of conditions) assert.equal(order.filter((r) => r.condition === condition.id).length, 6);
  assert.deepEqual(order.slice(0, 5).map((r) => r.condition), ['A', 'B', 'C', 'S180', 'S600']);
  const dir = prepareTimeExperiment(config(), temp(t), true);
  const result = await executeTimeExperiment(dir, config()); assert.equal(result.attempted, 30); assert.equal(result.blocked, null);
  const matrix = readFrozenJson(join(dir, 'matrix.json')) as any;
  let passed = 0;
  for (const suite of matrix.suites) passed += (await scoreSuite(join(dir, suite.suiteId))).passed;
  assert.equal(passed, 30);
  await assert.rejects(executeTimeExperiment(dir, config()), /EEXIST/);
});
