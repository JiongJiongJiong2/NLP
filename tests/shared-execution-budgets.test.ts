import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { readCollaborationConfig, readJson, type RunConfig } from '../src/index.js';
import { createWorkspaceService } from '../src/strategies/soleil/raft-workspace/server.js';
import { call, claim, script } from './fixtures/workspace-handoff.js';

test('the web entry completes work beyond the old call and turn limits using the shared execution deadline', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'shared-web-budget-'));
  let taskId: string | undefined, deadlineSeen: number | undefined;
  const steps = [
    { id: 'build', agentId: 'worker-a', prompt: 'Save build.md.', reason: 'Build the fixture.', dependsOn: [], goalIds: ['files'] },
    { id: 'check', agentId: 'worker-b', prompt: 'Save check.md.', reason: 'Check the fixture.', dependsOn: ['build'], goalIds: ['files'] },
    { id: 'notes', agentId: 'worker-c', prompt: 'Save notes.md.', reason: 'Write the fixture notes.', dependsOn: ['check'], goalIds: ['files'] },
  ];
  try {
    const service = createWorkspaceService(join(directory, 'state.json'), { mockStream: (agent, task) => {
      if (agent.id === 'board-dispatcher') return script([[call('board_plan', {
        intent: { objective: 'Save the offline fixture files.', constraints: [], goals: [{ id: 'files', description: 'Deliver all fixture files.', requirements: [] }] },
        steps, finalAgentId: 'worker-c', reason: 'Deliver the fixture files.',
      })]]);
      const step = steps.find(step => task.id.endsWith(`-${step.id}`));
      if (!step) return script([claim, [call('workspace_read', { path: 'notes.md' })], 'MOCK fixture files delivered; quality not evaluated.']);
      const turns = step.id === 'notes' ? 15 : 25;
      const base = script([claim, ...Array.from({ length: turns - 3 }, () => [call('board_read')]),
        [call('workspace_write', { path: `${step.id}.md`, content: `Offline ${step.id} fixture.` })], 'MOCK saved.']);
      return (...args) => {
        if (deadlineSeen === undefined) deadlineSeen = Number(args[1].systemPrompt?.match(/(\d+(?:\.\d+)?) ms remain before its original deadline/)?.[1]);
        return base(...args);
      };
    } });
    taskId = service.postMessage('Offline engineering fixture: save three files through the shared engine.').tasks[0]!.id;
    await service.waitForIdle();
    const task = service.snapshot().tasks[0]!;
    assert.equal(task.status, 'completed', task.error);
    for (const step of steps) assert.equal(readFileSync(join(directory, 'artifacts', `${step.id}.md`), 'utf8'), `Offline ${step.id} fixture.`);
    assert.ok(deadlineSeen! > 590000 && deadlineSeen! <= 600000, `actual runtime deadline: ${deadlineSeen}`);
    const run = readdirSync('runs').find(name => name.startsWith(`workspace-${taskId}-`)); assert.ok(run);
    const config = JSON.parse(readFileSync(join('runs', run, 'config.json'), 'utf8')) as RunConfig;
    const report = JSON.parse(readFileSync(join('runs', run, 'report.json'), 'utf8'));
    assert.equal(report.usage.modelCalls, 69);
    assert.equal(config.maxModelCalls, 120); assert.equal(config.runtime.maxTurns, 30); assert.equal(config.runtime.timeoutMs, 600000);
  } finally {
    if (taskId) for (const name of readdirSync('runs')) if (name.startsWith(`workspace-${taskId}-`)) rmSync(join('runs', name), { recursive: true, force: true });
    rmSync(directory, { recursive: true, force: true });
  }
});

for (const budget of [undefined, 200]) {
  test(`the actual Mid-Test CLI inherits common limits and accepts explicit budget ${budget ?? 'default'}`, () => {
    const directory = mkdtempSync(join(tmpdir(), 'shared-mid-test-budget-'));
    try {
      const child = spawnSync(process.execPath, ['--import', 'tsx', 'evaluation/mid-test/run.ts',
        '--provider', 'mock', '--test-dir', resolve('benchmarks/mid-test/source'), '--scenario', '1', '--output', directory,
        ...(budget === undefined ? [] : ['--max-model-calls', String(budget)]),
      ], { encoding: 'utf8', timeout: 30000, env: { ...process.env, TMPDIR: tmpdir() } });
      assert.equal(child.status, 0, child.stderr || child.stdout);
      const run = readdirSync(directory).find(name => name.startsWith('mid-test-scenario_1')); assert.ok(run);
      const config = JSON.parse(readFileSync(join(directory, run, 'config.json'), 'utf8')) as RunConfig;
      const report = JSON.parse(readFileSync(join(directory, run, 'report.json'), 'utf8'));
      assert.equal(config.maxModelCalls, budget ?? 120);
      assert.equal(config.runtime.maxTurns, 30); assert.equal(config.runtime.timeoutMs, 600000);
      assert.equal(report.status, 'success'); assert.equal(report.results.length, 2);
      assert.ok(report.usage.modelCalls > 0 && report.usage.modelCalls <= config.maxModelCalls);
      assert.equal(config.runtime.provider, 'mock');
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });
}

test('switching an explicit configuration to UST preserves its execution and model capacity limits', () => {
  const directory = mkdtempSync(join(tmpdir(), 'explicit-shared-budget-'));
  try {
    const configPath = join(directory, 'custom.json');
    const raw = readJson('configs/collaboration.mock.json') as { maxModelCalls: number; runtime: Record<string, unknown> };
    raw.maxModelCalls = 7;
    Object.assign(raw.runtime, { maxTurns: 3, timeoutMs: 1500, maxOutputTokens: 700, contextWindow: 2048 });
    writeFileSync(configPath, JSON.stringify(raw));
    const env = { UST_MODEL: 'fixture-model', UST_API_KEY: 'fixture-key', UST_BASE_URL: 'https://example.invalid/v1' };
    const live = readCollaborationConfig({ configPath, provider: 'ust', env });
    assert.equal(live.runtime.maxOutputTokens, 700); assert.equal(live.runtime.contextWindow, 2048);
    assert.equal(live.maxModelCalls, 7); assert.equal(live.runtime.maxTurns, 3); assert.equal(live.runtime.timeoutMs, 1500);
    assert.equal(live.runtime.model, 'fixture-model');
    assert.equal((JSON.parse(readFileSync(configPath, 'utf8')) as typeof raw).runtime.provider, 'mock');
    assert.throws(() => readCollaborationConfig({ configPath, provider: 'ust', env: {} }), /UST_MODEL/);
    const defaults = readCollaborationConfig({ provider: 'ust', env });
    assert.equal(defaults.runtime.maxOutputTokens, 16384); assert.equal(defaults.runtime.contextWindow, 32768);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
