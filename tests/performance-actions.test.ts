import test from 'node:test';
import assert from 'node:assert/strict';
import { Conversation } from '../src/strategies/bounty/performance-pipeline/communication.js';
import { isolatedCodeTool } from '../src/strategies/bounty/performance-pipeline/code-tool.js';
import { PipelineRuntime, roleDefinitions } from '../src/strategies/bounty/performance-pipeline/pipeline.js';
import { PipelineSession } from '../src/strategies/bounty/performance-pipeline/session.js';
import { ResourceLedger } from '../src/core/resources.js';
import { fixtureCorpus, fixtureTask } from '../evaluation/performance-pipeline/fixture.js';
test('local private and human group messages preserve audience; HITL answers are scoped', () => {
  const bus = new Conversation(() => {});
  bus.send('human', 'private', 'researcher-only instruction', 'researcher');
  bus.send('owner', 'group', 'public assignment');
  assert.equal(bus.inbox('verifier').length, 1); assert.equal(bus.inbox('researcher').length, 2);
  const pending = bus.ask('owner', 'Which of the conflicting requirements takes priority?');
  assert.equal(bus.pending().length, 1); assert.equal(bus.inbox('verifier').length, 1);
  bus.answer(pending.questionId, 'Use the stated version B rule.');
  assert.equal(bus.pending().length, 0); assert.throws(() => bus.answer(pending.questionId, 'again'));
  assert.equal(bus.inbox('owner').at(-1)!.sender, 'human');
});
test('new roles execute real pure JS in existing isolated guest, with no process/files bridge', async () => {
  const tool = isolatedCodeTool();
  const run = await tool.execute('compute', { code: 'export function solve(x) { return x + 1; }', inputs: [3, 5] });
  const text = run.content[0]; assert.equal(text?.type, 'text');
  if (text?.type !== 'text') throw Error('missing result');
  assert.deepEqual(JSON.parse(text.text).cases.map((c: any) => c.value), [4, 6]);
  const denied = await tool.execute('escape', { code: 'export function solve() { return process.env; }', inputs: [null] });
  const result = denied.content[0]; assert.equal(result?.type, 'text');
  if (result?.type !== 'text') throw Error('missing result');
  assert.equal(JSON.parse(result.text).cases[0].ok, false);
});
test('pending human input or finalization time reserve blocks requests before billing', async () => {
  const session = new PipelineSession(fixtureTask('easy'), fixtureCorpus(), () => {}), bus = new Conversation(() => {});
  let modelCalls = 0;
  const runtime = new PipelineRuntime({ provider: 'mock', model: 'mock', maxTurns: 2, maxOutputTokens: 128, timeoutMs: 1000, contextWindow: 8192, temperature: 0 }, session,
    { beforeModelCall: () => { modelCalls++; } }, undefined, bus);
  const task = { id: 'unit', prompt: '{}' }; runtime.phases.set('unit', { kind: 'plan', calls: 2, targets: ['t1'], imports: [] });
  const budget = new ResourceLedger({ calls: 24, tools: 120, dispatches: 12, deadline: performance.now() + 100000 });
  const context = { budget, shared: {}, emit: () => {} };
  const reserved = await runtime.execute(roleDefinitions[0]!, task, context);
  assert.equal(reserved.error, 'FINALIZATION_TIME_RESERVED');
  bus.ask('owner', 'Which version?');
  const pending = await runtime.execute(roleDefinitions[0]!, task, context);
  assert.equal(pending.error, 'HUMAN_INPUT_REQUIRED'); assert.equal(modelCalls, 0); assert.equal(budget.usage.modelCalls, 0);
});

test('actual Pi ask_human blocks later same-response writes and a subsequent model request', async () => {
  const { createAssistantMessageEventStream } = await import('@mariozechner/pi-ai');
  const { runPipeline } = await import('../src/strategies/bounty/performance-pipeline/pipeline.js');
  const { existsSync } = await import('node:fs'); const { join } = await import('node:path');
  let requests = 0;
  const result = await runPipeline({ config: { name: 'hitl-plumbing', strategy: 'single', agents: roleDefinitions, maxTasks: 12, maxModelCalls: 24, outputDir: 'unused',
    runtime: { provider: 'mock', model: 'mock', maxTurns: 24, maxOutputTokens: 4096, timeoutMs: 5000, contextWindow: 16384, temperature: 0 } },
    task: fixtureTask('easy'), corpus: fixtureCorpus(), method: 'S', width: 1, emit: () => {},
    runtimeOptions: { createMockStream: () => model => {
      requests++;
      const message: import('@mariozechner/pi-ai').AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(), stopReason: 'toolUse',
        content: [{ type: 'toolCall', id: 'ask', name: 'ask_human', arguments: { question: 'Two requirements conflict. Which should govern?' } },
          { type: 'toolCall', id: 'write', name: 'private_write', arguments: { filename: 'unauthorized.txt', content: 'must not execute while waiting' } }],
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
      const stream = createAssistantMessageEventStream(); stream.push({ type: 'start', partial: message }); stream.push({ type: 'done', reason: 'toolUse', message }); stream.end(); return stream;
    } } });
  assert.equal(requests, 1); assert.equal(result.report.usage.modelCalls, 1);
  assert.equal(result.pendingHumanQuestions.length, 1); assert.equal(result.final, null);
  assert.equal(existsSync(join(result.stateDirectory, 'workspace', fixtureTask('easy').id, 'owner', 'unauthorized.txt')), false);
});

test('conversation persists audience and statuses; cancellation cannot manufacture a human answer', async () => {
  const { mkdtempSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const file = join(mkdtempSync(join(tmpdir(), 'conversation-')), 'conversation.json');
  const bus = new Conversation(() => {}, { file });
  bus.send('human', 'private', 'researcher-only', 'researcher'); bus.send('owner', 'group', 'public coordination');
  bus.setStatus('task-one', 'researcher', 'running');
  const loaded = new Conversation(() => {}, { file });
  assert.equal(loaded.inbox('verifier').length, 1); assert.equal(loaded.statuses()[0]!.status, 'running');
  let entered!: () => void; const barrier = new Promise<void>(resolve => { entered = resolve; });
  const controller = new AbortController();
  const waiting = new Conversation(() => {}, { file, onQuestion: async (_q, signal) => { entered(); await new Promise<void>(resolve => signal!.addEventListener('abort', () => resolve(), { once: true })); return 'late answer must not apply'; } });
  const request = waiting.request('owner', 'Clarify a real ambiguity', controller.signal);
  await barrier; controller.abort(); await assert.rejects(request, /CANCELLED|abort/i);
  assert.equal(waiting.pending().length, 1); assert.equal(new Conversation(() => {}, { file }).pending().length, 1);
});

test('HITL callback answers within the same Pi root and all calls remain in the root ledger', async () => {
  const { createAssistantMessageEventStream } = await import('@mariozechner/pi-ai');
  const { runPipeline } = await import('../src/strategies/bounty/performance-pipeline/pipeline.js');
  const { scriptedPipelineStream } = await import('../evaluation/performance-pipeline/fixture.js');
  let calls = 0, startedRoots = 0, humanQuestions = 0;
  const task = fixtureTask('easy');
  const result = await runPipeline({ config: { name: 'same-root-hitl', strategy: 'single', agents: roleDefinitions, maxTasks: 12, maxModelCalls: 24, outputDir: 'unused',
    runtime: { provider: 'mock', model: 'mock', maxTurns: 24, maxOutputTokens: 4096, timeoutMs: 5000, contextWindow: 16384, temperature: 0 } },
    task, corpus: fixtureCorpus(), method: 'S', width: 1, emit: (type, _data, scope) => { if (type === 'task.started' && scope?.taskId === task.id) startedRoots++; },
    humanReply: async question => { humanQuestions++; assert.equal(question.actor, 'owner'); return 'Use version B.'; }, runtimeOptions: { createMockStream: (actor, unit) => {
      const normal = scriptedPipelineStream!(actor, unit);
      return (model, context, options) => {
        if (++calls !== 1) return normal(model, context, options);
        const message: import('@mariozechner/pi-ai').AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(), stopReason: 'toolUse',
          content: [{ type: 'toolCall', id: 'clarify', name: 'ask_human', arguments: { question: 'A or B?' } }],
          usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
        const stream = createAssistantMessageEventStream(); stream.push({ type: 'start', partial: message }); stream.push({ type: 'done', reason: 'toolUse', message }); stream.end(); return stream;
      };
    } } });
  assert.equal(result.report.status, 'success'); assert.equal(startedRoots, 1); assert.equal(humanQuestions, 1);
  assert.equal(result.report.usage.modelCalls, 3); assert.equal(result.pendingHumanQuestions.length, 0);
  assert.equal(result.report.results[0]!.taskId, task.id); assert.ok(result.telemetry.humanWaitMs >= 0);
});
