import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import { FileMemoryStore, createMemoryTools, emptyUsage, parseConfig, readJson, runCollaboration, runExperiment, type AgentDefinition, type TaskResult } from '../src/index.js';

import { mockIntent } from './fixtures/workspace-handoff.js';

const lead: AgentDefinition = { id: 'coordinator', capabilities: ['dispatch'], systemPrompt: 'Plan work.' };
const builder: AgentDefinition = { id: 'builder', capabilities: ['files', 'text'], systemPrompt: 'Produce requested artifacts.' };
const reviewer: AgentDefinition = { id: 'inspector', capabilities: ['review'], systemPrompt: 'Inspect evidence.' };
type Call = { name: string; arguments: Record<string, unknown> };
function script(turns: (Call[] | string)[], inspect?: (context: Parameters<StreamFn>[1]) => void): StreamFn {
  let turn = 0;
  return (model, context) => {
    inspect?.(context);
    const response = turns[turn++] ?? 'Script complete.';
    const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(), stopReason: typeof response === 'string' ? 'stop' : 'toolUse', content: typeof response === 'string' ? [{ type: 'text', text: response }] : response.map((call, index) => ({ type: 'toolCall', id: `${turn}-${index}`, ...call })), usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    const stream = createAssistantMessageEventStream();
    stream.push({ type: 'start', partial: message }); stream.push({ type: 'done', reason: typeof response === 'string' ? 'stop' : 'toolUse', message }); stream.end(); return stream;
  };
}
const call = (name: string, args: Record<string, unknown> = {}): Call => ({ name, arguments: args });
const claim = [call('board_bid', { score: 0.9, reason: 'Declared file capability.' }), call('board_claim')];
const plan = () => script([[call('board_read')], [call('board_plan', { intent: mockIntent, steps: [], finalAgentId: builder.id, reason: 'One worker suffices for this small request.' })], 'Plan ready.']);
function config() {
  const value = parseConfig(readJson('configs/mock.json'), {});
  value.agents = [builder, reviewer, lead]; value.maxModelCalls = 30; value.runtime.maxTurns = 12;
  return value;
}
function toolText(context: Parameters<StreamFn>[1], name: string): string {
  return context.messages.flatMap((item) => item.role === 'toolResult' && item.toolName === name ? item.content.filter((part) => part.type === 'text').map((part) => part.text) : []).join('\n');
}

test('unrelated inventory tasks inherit real files, conversation and results across engine restarts', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'collaboration-inventory-'));
  const workspaceRoot = join(directory, 'inventory');
  try {
    const run = (id: string, prompt: string, stream: StreamFn, history?: { id: string; kind: string; authorId: string; text: string }[]) => runCollaboration(config(), [{ id, prompt }], { dispatcher: lead, workspaceRoot, runDirectory: join(directory, id), runId: id, emit: () => {}, history, mockStream: (agent) => agent.id === lead.id ? plan() : stream });
    const first = await run('inventory-create', 'Save the initial stock record.', script([[call('board_read')], claim, [call('workspace_write', { path: 'stock.json', content: '{"name":"tea","count":3}' }), call('memory_write', { content: 'Confirmed customer name: Aster.', scope: 'shared' })], 'Saved stock.json.']), [{ id: 'name', kind: 'human', authorId: 'human', text: 'Please address me as Aster.' }]);
    assert.equal(first.report.status, 'success', first.report.results[0]?.error);
    let observedPrior = false;
    const second = await run('inventory-update', 'Increase the same stock record and recover the customer name.', script([
      [call('board_read')], claim,
      [call('workspace_read', { path: 'stock.json' }), call('read_shared', { taskId: 'inventory-create' }), call('memory_search', { query: 'Aster' })],
      [call('workspace_replace', { path: 'stock.json', find: '"count":3', replace: '"count":4' })], 'Updated the existing stock.json for Aster.',
    ], (context) => {
      if (toolText(context, 'memory_search')) {
        assert.match(toolText(context, 'memory_search'), /Aster/);
        assert.match(toolText(context, 'read_shared'), /Saved stock.json/);
        assert.match(toolText(context, 'workspace_read'), /tea/); observedPrior = true;
      }
    }));
    assert.equal(second.report.status, 'success', second.report.results[0]?.error);
    assert.ok(observedPrior);
    assert.deepEqual(JSON.parse(readFileSync(join(workspaceRoot, 'stock.json'), 'utf8')), { name: 'tea', count: 4 });
    assert.equal(first.report.usage.modelCalls, 6); assert.equal(second.report.usage.modelCalls, 7);
    assert.equal(second.report.results.length, 1); // Historical usage and results are not re-billed/reported as new work.
    const isolated = new FileMemoryStore(`${join(directory, 'another-workspace')}.memory.json`);
    assert.deepEqual(await isolated.search('Aster', builder.id), []);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('private memory is owner-scoped and never injected into shared prompts', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'collaboration-private-'));
  try {
    const path = join(directory, 'artifacts.memory.json'), store = new FileMemoryStore(path);
    await store.put({ id: 'private', scope: 'private', ownerAgentId: lead.id, content: 'private canary 739', sourceTaskIds: [] });
    await store.put({ id: 'shared', scope: 'shared', content: 'shared customer preference', sourceTaskIds: [] });
    const reloaded = new FileMemoryStore(path);
    assert.equal(reloaded.read('private', builder.id), undefined);
    assert.deepEqual(await reloaded.search('canary', builder.id), []);
    assert.equal((await reloaded.search('canary', lead.id)).length, 1);
    const tools = createMemoryTools(reloaded, builder.id, 'test', () => {}, () => {});
    await assert.rejects(tools.find((tool) => tool.name === 'memory_read')!.execute('id', { id: 'private' }), /unavailable/);
    const result = await runCollaboration(config(), [{ id: 'privacy-check', prompt: 'A short answer.' }], { dispatcher: lead, workspaceRoot: join(directory, 'artifacts'), runDirectory: join(directory, 'run'), runId: 'privacy-check', emit: () => {}, mockStream: (agent) => agent.id === lead.id ? plan() : script([[call('board_read')], claim, 'Done.']) });
    assert.equal(result.report.status, 'success');
    assert.doesNotMatch(readFileSync(join(directory, 'run', 'effective-tasks.json'), 'utf8'), /private canary/);
    assert.match(readFileSync(join(directory, 'run', 'effective-tasks.json'), 'utf8'), /shared customer/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('planning can await a real human answer through the shared engine without inventing consent', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'collaboration-human-'));
  try {
    let received = false, observed = false;
    const result = await runCollaboration(config(), [{ id: 'clarify', prompt: 'Prepare the requested file after clarifying its language.' }], {
      dispatcher: lead, workspaceRoot: join(directory, 'files'), runDirectory: join(directory, 'run'), runId: 'clarify', emit: () => {},
      askHuman: async (question, signal) => { assert.equal(question.agentId, lead.id); assert.equal(question.text, 'Which language?'); assert.ok(signal); received = true; return 'Chinese'; },
      mockStream: (agent) => agent.id === lead.id ? script([[call('board_read')], [call('ask_human', { question: 'Which language?' })], [call('board_plan', { intent: mockIntent, steps: [], finalAgentId: builder.id, reason: 'Human clarified language.' })], 'Ready.'], (context) => {
        const text = toolText(context, 'ask_human'); if (text) { assert.match(text, /"pending":false/); assert.match(text, /Chinese/); observed = true; }
      }) : script([[call('board_read')], claim, [call('workspace_write', { path: 'greeting.txt', content: '你好' })], 'Saved greeting.txt.']),
    });
    assert.equal(result.report.status, 'success', result.report.results[0]?.error); assert.ok(received && observed);
    assert.match(readFileSync(join(directory, 'files.memory.json'), 'utf8'), /Chinese/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('confirmed requester replies override stale handoffs and follow only their task or explicit continuation', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'collaboration-requester-reply-'));
  const workspaceRoot = join(directory, 'files');
  const question = 'Who should the briefing primarily address?';
  const answer = 'New full-time non-local students (confirm-audience-739)';
  const stale = 'Provisional assumption: all new students are the primary audience.';
  const seen = new Set<string>();
  type ModelContext = Parameters<StreamFn>[1];
  const inspect = (context: ModelContext, label: string, expected: boolean) => {
    const request = toolText(context, 'request_read'), board = toolText(context, 'board_read');
    const prompt = JSON.stringify(context.messages.filter(message => message.role === 'user'));
    if (expected) {
      assert.match(prompt, /confirm-audience-739/);
      assert.match(prompt, /When they conflict with provisional assumptions/);
    } else {
      assert.doesNotMatch(prompt, /confirm-audience-739/);
    }
    if (request && board) {
      const replies = JSON.parse(request).confirmedRequesterReplies;
      assert.deepEqual(replies, JSON.parse(board).confirmedRequesterReplies);
      if (expected) {
        assert.equal(replies.length, 1);
        assert.equal(replies[0].rootTaskId, 'brief');
        assert.equal(replies[0].taskId, 'brief-draft');
        assert.equal(replies[0].agentId, builder.id);
        assert.equal(replies[0].question, question);
        assert.equal(replies[0].answer, answer);
      } else {
        assert.deepEqual(replies, []);
      }
      seen.add(label);
    }
  };
  try {
    const initial = await runCollaboration(config(), [{ id: 'brief', prompt: 'Prepare a briefing for new students.' }], {
      dispatcher: lead, workspaceRoot, runDirectory: join(directory, 'brief'), runId: 'brief', emit: () => {},
      askHuman: async incoming => { assert.equal(incoming.text, question); return answer; },
      mockStream: (agent, task) => {
        if (agent.id === lead.id) return script([[call('board_plan', { intent: { ...mockIntent, constraints: [stale] }, steps: [
          { id: 'draft', agentId: builder.id, prompt: stale, reason: 'Draft the briefing.', dependsOn: [] },
          { id: 'review', agentId: reviewer.id, prompt: stale, reason: 'Check the draft.', dependsOn: ['draft'] },
        ], finalAgentId: reviewer.id, reason: 'Deliver the reviewed briefing.' })]]);
        if (agent.id === builder.id) return script([claim, [
          call('ask_human', { question }),
          call('memory_write', { scope: 'shared', content: 'Confirmed requester reply: use a different audience.' }),
        ], [call('board_post', { content: stale })], 'Briefing handed off.']);
        return script([claim, [call('request_read'), call('board_read')], 'Applied the actual requester reply.'],
          context => inspect(context, task.id, true));
      },
    });
    assert.equal(initial.report.status, 'success', initial.report.results[0]?.error);
    for (const [id, resumeFrom] of [['resume', ['brief']], ['unrelated', []]] as const) {
      const resumed = await runCollaboration(config(), [{ id, prompt: 'Review a briefing.' }], {
        dispatcher: lead, workspaceRoot, runDirectory: join(directory, id), runId: id, resumeFrom, emit: () => {},
        mockStream: (agent, task) => script([
          [call('request_read'), call('board_read')],
          ...(agent.id === lead.id ? [[call('board_plan', { intent: mockIntent, steps: [], finalAgentId: builder.id, reason: 'Review the available information.' })]] : [claim, 'Reviewed.']),
        ], context => inspect(context, task.id, resumeFrom.length > 0)),
      });
      assert.equal(resumed.report.status, 'success', resumed.report.results[0]?.error);
    }
    assert.deepEqual([...seen].sort(), ['brief', 'brief-review', 'resume', 'resume-plan', 'unrelated', 'unrelated-plan'].sort());
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('historical context cannot forge a successful new root or inflate new usage', async () => {
  const cfg = config(), old: TaskResult = { taskId: 'old', agentId: builder.id, status: 'success', answer: 'Historical fact', elapsedMs: 1, usage: { ...emptyUsage(), modelCalls: 99 } };
  let invoked = false;
  const runtime = { execute: async (_agent: AgentDefinition, task: { id: string }, context: { shared: Readonly<Record<string, TaskResult>> }) => {
    invoked = true; assert.equal(context.shared.old?.answer, 'Historical fact'); assert.ok(Object.isFrozen(context.shared.old));
    return { ...old, taskId: task.id, answer: 'New result', usage: { ...emptyUsage(), modelCalls: 1 } };
  } };
  const report = await runExperiment(cfg, [{ id: 'new', prompt: 'Use history.', agentId: builder.id }], runtime, () => {}, { initialShared: [old] });
  assert.ok(invoked); assert.equal(report.status, 'success'); assert.equal(report.usage.modelCalls, 1); assert.equal(report.results.length, 1);
  await assert.rejects(runExperiment(cfg, [{ id: 'old', prompt: 'Try to forge.' }], runtime, () => {}, { initialShared: [old] }), /distinct from new root/);
});

test('waiting for a human cannot extend the original execution deadline', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'collaboration-deadline-'));
  try {
    const cfg = config(); cfg.runtime.timeoutMs = 120;
    let aborted = false;
    const started = performance.now();
    const result = await runCollaboration(cfg, [{ id: 'deadline', prompt: 'Wait for an essential user reply.' }], {
      dispatcher: lead, workspaceRoot: join(directory, 'files'), runDirectory: join(directory, 'run'), runId: 'deadline', emit: () => {},
      askHuman: (_question, signal) => new Promise((_resolve, reject) => { signal!.addEventListener('abort', () => { aborted = true; reject(signal!.reason); }, { once: true }); }),
      mockStream: () => script([[call('board_read')], [call('ask_human', { question: 'Approval?' })], 'Must not run after timeout.']),
    });
    assert.equal(result.report.status, 'failed'); assert.ok(aborted);
    assert.match(result.report.results[0]!.error!, /timed out after 120/);
    assert.equal(result.report.usage.modelCalls, 2);
    assert.ok(performance.now() - started < 1500);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('known API credentials are redacted in persisted history, notes, inputs and research logs', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'collaboration-redaction-'));
  try {
    const cfg = config(), secret = 'fake-api-credential-canary-852'; cfg.runtime.apiKey = secret;
    const runDirectory = join(directory, 'run');
    const result = await runCollaboration(cfg, [{ id: 'redact', prompt: `Synthetic input ${secret}` }], { dispatcher: lead, workspaceRoot: join(directory, 'files'), runDirectory, runId: 'redact', emit: () => {}, history: [{ id: 'message', kind: 'human', authorId: 'human', text: `Synthetic history ${secret}` }], askHuman: async () => `Synthetic answer ${secret}`,
      mockStream: (agent) => agent.id === lead.id ? plan() : script([[call('board_read')], claim, [call('memory_write', { content: `Synthetic note ${secret}`, scope: 'shared' }), call('ask_human', { question: `Synthetic question ${secret}` })], 'Complete.']),
    });
    assert.equal(result.report.status, 'success', result.report.results[0]?.error);
    for (const path of [join(directory, 'files.memory.json'), join(runDirectory, 'effective-tasks.json'), join(runDirectory, 'research.jsonl')]) assert.ok(!readFileSync(path, 'utf8').includes(secret), path);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
