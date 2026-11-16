/** Offline qualification of the evidence-debate adapter through the shared Pi SDK. */
import assert from 'node:assert/strict';
import { createAssistantMessageEventStream } from '@mariozechner/pi-ai';
import { parseConfig, PiRuntime, readJson, runExperiment } from '../src/index.js';
import { createEvidenceDebateStrategy, type DebateRule } from '../src/strategies/bounty/evidence-debate/strategy.js';

const base = parseConfig(readJson('configs/mock.json'), {});
const config = {
  ...base,
  agents: ['member-a', 'member-b', 'member-c'].map(id => ({
    id, systemPrompt: 'Provide a short answer based on the original task.', capabilities: ['text'],
  })),
  runtime: { ...base.runtime, maxTurns: 1 },
  maxModelCalls: 7,
};
const root = { id: 'evidence-debate-demo', prompt: 'Which supplied rule applies? Rule A applies on weekdays. Today is Tuesday.' };
const rules: DebateRule[] = ['control', 'evidence-revision', 'dispute-verification'];
for (const { rule, missingPeer } of [
  ...rules.map(rule => ({ rule, missingPeer: false })),
  { rule: 'control' as const, missingPeer: true },
]) {
  const prompts: string[] = [];
  const runtime = new PiRuntime(config.runtime, {
    includeBuiltInTools: false,
    createMockStream: (member, task) => model => {
      const stream = createAssistantMessageEventStream();
      const output = {
        role: 'assistant' as const, content: [{ type: 'text' as const, text: `Fixture claim from ${member.id}` }],
        api: model.api, provider: model.provider, model: model.id, stopReason: 'stop' as const, timestamp: Date.now(),
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
      };
      if (missingPeer && member.id === 'member-b' && task.id.endsWith('-0-1')) {
        stream.push({ type: 'error', reason: 'error',
          error: { ...output, stopReason: 'error', errorMessage: 'Injected missing peer' } });
        stream.end();
        return stream;
      }
      stream.push({ type: 'start', partial: output });
      stream.push({ type: 'done', reason: 'stop', message: output });
      stream.end();
      return stream;
    },
  });
  const report = await runExperiment(config, [root], {
    execute(member, task, context) {
      prompts.push(task.prompt);
      return runtime.execute(member, task, context);
    },
  }, () => {}, { strategy: createEvidenceDebateStrategy(rule), maxInFlight: 1 });
  if (missingPeer) {
    assert.equal(report.results[0]?.status, 'failed');
    assert.equal(report.usage.modelCalls, 6);
    assert.equal(prompts.length, 6);
    assert.ok(prompts[3]!.includes('"agentId":"member-a","round":0'));
    assert.ok(prompts[3]!.includes('"agentId":"member-c","round":0'));
    assert.ok(!prompts[3]!.includes('"agentId":"member-b","round":0'));
    console.log(JSON.stringify({ mode: 'mock', scenario: 'missing-peer', status: report.results[0]?.status,
      logicalCalls: report.usage.modelCalls, judgeCalls: 0, realCalls: 0 }));
    continue;
  }
  assert.equal(report.results[0]?.status, 'success', JSON.stringify(report.results[0]));
  assert.equal(report.usage.modelCalls, 7);
  assert.equal(prompts.length, 7);
  for (const prompt of prompts.slice(0, 3)) assert.ok(prompt.endsWith('[]'));
  for (const prompt of prompts.slice(3, 6)) {
    assert.ok(prompt.includes('"agentId":"member-c","round":0'));
    assert.ok(!prompt.includes('"round":1'));
  }
  assert.ok(prompts[6]!.includes('"agentId":"member-c","round":1'));
  assert.equal(prompts.slice(3, 6).every(prompt => prompt.includes('unsupported_change')), rule === 'evidence-revision');
  assert.equal(prompts[6]!.includes('three decisive disagreements'), rule === 'dispute-verification');
  console.log(JSON.stringify({ mode: 'mock', rule, status: report.status, logicalCalls: report.usage.modelCalls, realCalls: 0 }));
}
