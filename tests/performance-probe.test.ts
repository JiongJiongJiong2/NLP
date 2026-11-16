import test from 'node:test';
import assert from 'node:assert/strict';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import { probeTasks, runProbe, selectProbeWidth, probeOrder } from '../evaluation/performance-pipeline/probe.js';
import { roleDefinitions } from '../src/strategies/bounty/performance-pipeline/pipeline.js';
import type { RunConfig } from '../src/core/contracts.js';
const config: RunConfig = { name: 'probe-mock', strategy: 'single', agents: roleDefinitions, maxTasks: 3, maxModelCalls: 3, outputDir: 'unused',
  runtime: { provider: 'mock', model: 'mock', maxTurns: 1, maxOutputTokens: 512, timeoutMs: 10000, contextWindow: 8192, temperature: 0 } };
test('all36 probe tasks use one Pi call and fixed equal task inputs across balanced widths', async () => {
  let calls = 0;
  for (const [i, widths] of probeOrder.entries()) for (const width of widths) {
    const block = i+1;
    const result = await runProbe({ config, block, width, emit: () => {}, runtimeOptions: { createMockStream: (_actor, task) => model => {
      calls++; const expected = probeTasks(block).find(t => t.id === task.id)!.payload;
      const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(), stopReason: 'stop', content: [{ type: 'text', text: JSON.stringify(expected) }],
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
      const stream = createAssistantMessageEventStream(); stream.push({ type: 'start', partial: message }); stream.push({ type: 'done', reason: 'stop', message }); stream.end(); return stream;
    } } });
    assert.equal(result.complete, true); assert.equal(result.report.usage.modelCalls, 3); assert.equal(result.httpAttempts, 0);
  }
  assert.equal(calls, 36);
  await assert.rejects(runProbe({ config: { ...config, runtime: { ...config.runtime, provider: 'ust' } }, block: 1, width: 1, emit: () => {} }), /AUTHORIZED_GATE/);
});
test('probe decisions require full configurations and do not mistake fast invalid outputs for acceleration', () => {
  const results = [1,2,3,4].flatMap(block => ([1,2,3] as const).map(width => ({ block, width, makespanMs: [0,300,180,120][width]!, complete: true, rateLimited: false, usageComplete: true, stopReason: null })));
  assert.equal(selectProbeWidth(results).width, 3);
  assert.equal(selectProbeWidth(results.slice(1)).reason, 'incomplete_probe');
  const broken = results.map(x => x.block === 1 && x.width === 3 ? { ...x, complete: false, makespanMs: 1 } : x);
  assert.equal(selectProbeWidth(broken).width, 2);
  const badTwo = results.map(x => x.width === 2 ? { ...x, usageComplete: false } : x); assert.equal(selectProbeWidth(badTwo).width, 1);
  const serial = results.map(x => ({ ...x, makespanMs: 300 })); assert.equal(selectProbeWidth(serial).reason, 'no_usable_parallel_gain');
});

test('token coverage distinguishes reported zeros from missing or invalid provider counts',async()=>{
 const {completeWireUsage}=await import('../src/strategies/bounty/performance-pipeline/usage.js');
 assert.equal(completeWireUsage({usageAvailability:'available',providerUsage:{prompt_tokens:0,completion_tokens:0,total_tokens:0}}),true);
 assert.equal(completeWireUsage({usageAvailability:'available',providerUsage:{prompt_tokens:2,completion_tokens:3}}),false);
 assert.equal(completeWireUsage({usageAvailability:'available',providerUsage:{prompt_tokens:-1,completion_tokens:3,total_tokens:2}}),false);
 assert.equal(completeWireUsage({usageAvailability:'unavailable'}),false);
});
