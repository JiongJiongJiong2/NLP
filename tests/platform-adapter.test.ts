import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseConfig, readJson } from '../src/config.js';
import { runScenario } from '../src/scenarios/runner.js';
import { createScenarioIntegration } from '../evaluation/platform/adapter.js';
import type { Scenario } from '../src/scenarios/contracts.js';

test('member architecture runs behind the public gateway with exact accounting and staged input visibility', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'soleil-public-adapter-'));
  try {
    const config = parseConfig(readJson('configs/mock.json'), {});
    config.maxTasks = 40; config.maxModelCalls = 100; config.runtime.maxTurns = 24; config.outputDir = directory;
    const scenario: Scenario = { id: 'adapter-check', title: 'Independent adapter check', agents: ['lead', 'maker', 'checker', 'writer'].map((id) => ({ id, systemPrompt: `Original role ${id}`, capabilities: ['text'] })), stages: [
      { id: 'task-1', title: 'First', prompt: 'FIRST_VISIBLE_MARKER: prepare a concise response.' },
      { id: 'task-2', title: 'Second', prompt: 'FUTURE_STAGE_MARKER: continue the earlier discussion.' },
    ] };
    const original = structuredClone(scenario), integration = createScenarioIntegration(config, scenario.stages.length);
    const prompts: { id: string; prompt: string }[] = [];
    const { report, directory: session } = await runScenario(config, scenario, integration.adapter, {
      systemId: 'soleil', packId: 'adapter-check', packVersion: '1', packSha256: 'a'.repeat(64), informationCutoff: '2026-11-21', protocol: 'mock-plumbing', human: async () => { throw new Error('Unexpected human request'); },
      runtimeFactory: (tools) => {
        const runtime = integration.runtimeFactory(tools);
        return { execute: (agent, task, context) => { prompts.push({ id: task.id, prompt: task.prompt }); return runtime.execute(agent, task, context); } };
      },
    });
    assert.equal(report.execution, 'completed'); assert.equal(report.usageComplete, true);
    assert.deepEqual(report.stages.map((stage) => stage.execution), ['completed', 'completed']);
    assert.equal(report.usage.modelCalls, 38); assert.equal(integration.accounting().calls, 38);
    assert.equal(integration.accounting().aliases.length, 10);
    assert.ok(prompts.filter(({ id }) => id.startsWith('task-1-')).every(({ prompt }) => !prompt.includes('FUTURE_STAGE_MARKER')));
    assert.ok(prompts.filter(({ id }) => id.startsWith('task-2-')).every(({ prompt }) => prompt.includes('FIRST_VISIBLE_MARKER')));
    assert.deepEqual(scenario, original);
    const transcript = JSON.parse(readFileSync(join(session, 'transcript.json'), 'utf8')) as { role: string; stageId: string }[];
    assert.ok(transcript.findIndex((message) => message.stageId === 'task-1' && message.role === 'submission') < transcript.findIndex((message) => message.stageId === 'task-2' && message.role === 'requester'));
    const events = readFileSync(join(session, 'events.jsonl'), 'utf8');
    assert.match(events, /"toolName":"board_claim"/); assert.match(events, /"memberTaskId"/); assert.match(events, /"args"/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
