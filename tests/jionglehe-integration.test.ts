import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import { parseConfig, readJson, loadScenarioPack, runScenario, scenarioTools, ArtifactWorkspace } from '../src/index.js';
import { createJiongleHeAdapter } from '../src/strategies/jionglehe/adapter.js';
import { createJiongleHeDemoStream } from '../src/strategies/jionglehe/demo-stream.js';
import { createJiongleHeRuntime } from '../src/strategies/jionglehe/runtime.js';

test('member Pi demo meters every turn, retains two-stage evidence, and cannot acquire a task-quality pass', async t => {
  const root = mkdtempSync(join(tmpdir(), 'jionglehe-pi-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = parseConfig(readJson('configs/mock.json'), {});
  config.outputDir = root; config.maxTasks = 64; config.maxModelCalls = 96;
  const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json');
  const { report, directory } = await runScenario(config, pack.scenarios.find(s => s.id === 'software')!, createJiongleHeAdapter(), {
    systemId: 'jionglehe-pi-test', packId: pack.id, packVersion: pack.version, packSha256: hash,
    protocol: 'mock-plumbing', informationCutoff: '2026-11-16', human: async () => 'Offline fixture reply.',
    runtimeFactory: tools => createJiongleHeRuntime(config.runtime, tools, createJiongleHeDemoStream()),
  });
  assert.equal(report.execution, 'completed');
  assert.equal(report.usage.modelCalls, 41);
  assert.equal(report.usage.toolCalls, 18);
  assert.deepEqual(report.stages.map(s => s.quality), ['pending', 'pending']);
  const board = (stage: string) => JSON.parse(readFileSync(join(directory, 'jionglehe', stage, 'board.json'), 'utf8'));
  const first = board('task-1'); const second = board('task-2');
  for (const b of [first, second]) {
    assert.equal(b.state, 'peer-accepted'); assert.equal(b.independentQuality, 'pending');
    assert.equal(b.accepted.length, 4);
  }
  assert.equal(first.decisions.filter((d: { type: string }) => d.type === 'help.replied').length, 1);
  assert.equal(first.decisions.filter((d: { type: string }) => d.type === 'human.replied').length, 1);
  assert.equal(first.decisions.filter((d: { type: string }) => d.type === 'review.revise').length, 1);
  assert.ok(second.decisions.filter((d: { type: string }) => d.type === 'work.started').every((d: { detail: { memoryReferences: unknown[] } }) => d.detail.memoryReferences.length === 1));
  assert.ok(report.stages.every(s => s.answer.includes('Independent task quality: pending')));
  assert.equal(report.stages[0]!.artifacts.length, 4);
  assert.equal(report.stages[1]!.artifacts.length, 8);
});

test('member runtime does not expose direct human tools even when the model requests them', async t => {
  const root = mkdtempSync(join(tmpdir(), 'jionglehe-human-policy-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = parseConfig(readJson('configs/mock.json'), {});
  let calls = 0; let asked = false;
  const stream: StreamFn = (model, context) => {
    assert.ok(!context.tools?.some(tool => tool.name === 'ask_human'));
    const output: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id,
      timestamp: Date.now(), stopReason: calls++ === 0 ? 'toolUse' : 'stop',
      content: calls === 1 ? [{ type: 'toolCall', id: 'unavailable-human', name: 'ask_human', arguments: { question: 'Bypass fixture' } }]
        : [{ type: 'text', text: 'Direct tool was unavailable.' }],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    };
    const result = createAssistantMessageEventStream();
    result.push({ type: 'start', partial: output });
    result.push({ type: 'done', reason: output.stopReason === 'toolUse' ? 'toolUse' : 'stop', message: output }); result.end();
    return result;
  };
  const tools = scenarioTools(new ArtifactWorkspace(root), async () => { asked = true; return 'Unexpected'; });
  const result = await createJiongleHeRuntime(config.runtime, tools, stream).execute(
    { id: 'lead', systemPrompt: 'Offline fixture', capabilities: [] }, { id: 'human-policy', prompt: 'Test unavailable tool.' },
    { shared: {}, emit: () => {}, maxModelCalls: 3 },
  );
  assert.equal(asked, false); assert.equal(result.status, 'success');
  assert.equal(result.usage.modelCalls, 2);
});

test('the public session budget stops member work without a fallback handoff or success memory', async t => {
  const root = mkdtempSync(join(tmpdir(), 'jionglehe-budget-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = parseConfig(readJson('configs/mock.json'), {});
  config.outputDir = root; config.maxModelCalls = 1;
  const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json');
  const { report, directory } = await runScenario(config, pack.scenarios.find(s => s.id === 'software')!, createJiongleHeAdapter(), {
    systemId: 'jionglehe-budget-test', packId: pack.id, packVersion: pack.version, packSha256: hash,
    protocol: 'mock-plumbing', informationCutoff: '2026-11-16', human: async () => { throw new Error('No budget for requester'); },
    runtimeFactory: tools => createJiongleHeRuntime(config.runtime, tools, createJiongleHeDemoStream()),
  });
  assert.equal(report.execution, 'failed'); assert.equal(report.usage.modelCalls, 1);
  assert.ok(report.stages.every(s => s.execution === 'failed' && s.answer === '' && s.quality === 'pending'));
  for (const stage of ['task-1', 'task-2']) {
    const b = JSON.parse(readFileSync(join(directory, 'jionglehe', stage, 'board.json'), 'utf8'));
    assert.equal(b.state, 'failed'); assert.equal(b.accepted.length, 0);
  }
});
