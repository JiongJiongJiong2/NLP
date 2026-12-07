import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createAssistantMessageEventStream, type AssistantMessage, type Context } from '@mariozechner/pi-ai';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import { Type } from '@sinclair/typebox';
import { FileMemoryStore, createMemoryTools, emptyUsage, parseConfig, readJson, runCollaboration, runExperiment, type AgentDefinition, type TaskResult } from '../src/index.js';
import { estimateContext, prepareContext, type ContextCompactionState } from '../src/runtime/context-window.js';

const lead: AgentDefinition = { id: 'coordinator', capabilities: ['dispatch'], systemPrompt: 'Plan work.' };
const builder: AgentDefinition = { id: 'builder', capabilities: ['files', 'text'], systemPrompt: 'Produce requested artifacts.' };
const reviewer: AgentDefinition = { id: 'inspector', capabilities: ['review'], systemPrompt: 'Inspect evidence.' };
type Call = { name: string; arguments: Record<string, unknown> };
function script(turns: (Call[] | string | { truncated: Call[] })[], inspect?: (context: Parameters<StreamFn>[1]) => void): StreamFn {
  let turn = 0;
  return (model, context) => {
    inspect?.(context);
    const next = turns[turn++] ?? 'Script complete.';
    const truncated = typeof next === 'object' && 'truncated' in next;
    const response = truncated ? next.truncated : next;
    const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(), stopReason: typeof response === 'string' ? 'stop' : 'toolUse', content: typeof response === 'string' ? [{ type: 'text', text: response }] : response.map((call, index) => ({ type: 'toolCall', id: `${turn}-${index}`, ...call })), usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    if (truncated) message.stopReason = 'length';
    const stream = createAssistantMessageEventStream();
    stream.push({ type: 'start', partial: message }); stream.push({ type: 'done', reason: truncated ? 'length' : typeof response === 'string' ? 'stop' : 'toolUse', message }); stream.end(); return stream;
  };
}
const call = (name: string, args: Record<string, unknown> = {}): Call => ({ name, arguments: args });
const claim = [call('board_bid', { score: 0.9, reason: 'Declared file capability.' }), call('board_claim')];
const plan = () => script([[call('board_read')], [call('board_plan', { steps: [], finalAgentId: builder.id, reason: 'One worker suffices for this small request.' })], 'Plan ready.']);
function config() {
  const value = parseConfig(readJson('configs/mock.json'), {});
  value.agents = [builder, reviewer, lead]; value.maxModelCalls = 30; value.runtime.maxTurns = 12;
  return value;
}
function toolText(context: Parameters<StreamFn>[1], name: string): string {
  return context.messages.flatMap((item) => item.role === 'toolResult' && item.toolName === name ? item.content.filter((part) => part.type === 'text').map((part) => part.text) : []).join('\n');
}

test('public records reach the reviewer and dependent planner, with saved versions, provenance and task isolation', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'context-pool-'));
  const cfg = config();
  cfg.runtime.apiKey = 'synthetic-test-secret';
  const roots = [{ id: 'edition', prompt: 'Prepare and review a layout.' },
    { id: 'second', prompt: 'Extend the layout.', dependsOn: ['edition'] }, { id: 'edition-other', prompt: 'Independent request.' }];
  const events: { type: string; data: Record<string, unknown> }[] = [];
  const seen = new Set<string>();
  const file = { id: 0 }, answer = { id: 0 };
  try {
    const { report } = await runCollaboration(cfg, roots, {
      workspaceRoot: join(directory, 'files'), runDirectory: directory, runId: 'scoped-records',
      dispatcher: lead, fusion: true, contextPool: true, askHuman: async () => 'Use A4. synthetic-test-secret',
      emit: (type, data) => events.push({ type, data }),
      mockStream: (_agent, task, base) => {
        if (task.id === 'edition-plan') return script([[call('board_plan', {
          steps: [{ id: 'draft', agentId: builder.id, prompt: 'Draft layout.', reason: 'Writer', dependsOn: [] }],
          finalAgentId: reviewer.id, reason: 'Review and deliver.',
        })], 'Planned.']);
        if (task.id === 'edition-draft') return script([claim,
          [call('memory_write', { scope: 'private', content: 'private canary' })],
          [call('workspace_write', { path: 'layout.txt', content: 'draft' })],
          [call('workspace_replace', { path: 'layout.txt', find: 'draft', replace: 'ready' })],
          [call('workspace_replace', { path: 'layout.txt', find: 'missing', replace: 'bad' })],
          [call('web_fetch', { url: 'https://example.com' })],
          [call('ask_human', { question: 'Paper size?' })],
          [call('board_post', { content: 'Margins still need checking.' })], 'Draft ready.']);
        if (task.id === 'edition') return script([[call('board_read')], claim, [call('context_lookup', file), call('context_lookup', answer)],
          [call('workspace_read', { path: 'layout.txt' })], 'Reviewed.'], context => {
          const board = toolText(context, 'board_read');
          if (!board) return;
          const refs = JSON.parse(board).sharedContext.entries as { id: number; kind: string; agentId: string }[];
          assert.deepEqual(refs.map(e => e.kind), ['handoff', 'human_answer', 'artifact']);
          assert.ok(refs.every(e => e.agentId === builder.id));
          file.id = refs[2]!.id; answer.id = refs[1]!.id;
          const lookup = toolText(context, 'context_lookup');
          if (lookup) {
            assert.ok(lookup.includes(createHash('sha256').update('ready').digest('hex')));
            assert.match(lookup, /Use A4\. \[REDACTED\]/);
            assert.doesNotMatch(lookup, /private canary|synthetic-test-secret/);
            seen.add('reviewer');
          }
        });
        if (task.id === 'second-plan' || task.id === 'edition-other-plan') return script([
          [call('context_lookup', file)], [call('board_plan', { steps: [], finalAgentId: builder.id, reason: 'Handle request.' })], 'Planned.',
        ], context => {
          const text = toolText(context, 'context_lookup');
          if (!text) return;
          if (task.id === 'second-plan') assert.match(text, /layout\.txt/);
          else assert.match(text, /unavailable/);
          seen.add(task.id);
        });
        return base;
      },
    });
    assert.equal(report.status, 'success', JSON.stringify(report.results.map(r => r.error)));
    assert.equal(seen.size, 3);
    const published = events.filter(e => e.type.endsWith('context.published') && e.data.rootId === 'edition');
    assert.deepEqual(published.map(e => e.data.kind), ['artifact', 'artifact', 'human_answer', 'handoff']);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('course workers continue beyond legacy quotas and resume only the interrupted module under context pressure', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'module-recovery-'));
  const workspaceRoot = join(directory, 'artifacts');
  try {
    const cfg = config();
    cfg.maxModelCalls = cfg.maxTasks = cfg.runtime.maxTurns = 1;
    cfg.runtime.maxOutputContinuations = 0;
    cfg.runtime.contextWindow = 4096;
    const contents = 'Saved independently.\n'.repeat(650);
    const hash = createHash('sha256').update(contents).digest('hex');
    const planner = script([...Array.from({ length: 7 }, () => [call('board_read')]),
      [call('board_plan', { steps: [], finalAgentId: builder.id, reason: 'Build both modules.' })], 'Plan published.']);
    const write = (path: string, content: string) => call('workspace_write', { path, content });
    let sawReceipt = false;
    let recoveries = 0;
    const worker = script([claim, [write('first.md', contents)], [call('workspace_read', { path: 'first.md' })],
      ...Array.from({ length: 24 }, () => [call('text_stats', { text: 'working' })]),
      ...Array.from({ length: 3 }, () => ({ truncated: [write('second.md', 'incomplete')] })),
      [write('second.md', 'complete')], 'Both modules saved.'], context => {
      if (toolText(context, 'workspace_read').includes('"compacted":true')) {
        sawReceipt ||= toolText(context, 'workspace_write').includes(hash) && !JSON.stringify(context.messages).includes(contents.slice(0, 400));
      }
      const last = context.messages.at(-1);
      if (last?.role === 'user' && JSON.stringify(last.content).includes('NO tools')) {
        recoveries++;
        assert.equal(readFileSync(join(workspaceRoot, 'first.md'), 'utf8'), contents);
        assert.equal(existsSync(join(workspaceRoot, 'second.md')), false);
      }
    });
    const events: { type: string; data: Record<string, unknown> }[] = [];
    const { report } = await runCollaboration(cfg, [{ id: 'modules', prompt: 'Build two modules.' }], {
      runId: 'modules', runDirectory: directory, dispatcher: lead, workspaceRoot, fusion: true, contextPool: true,
      emit: (type, data) => events.push({ type, data }), mockStream: agent => agent.id === lead.id ? planner : worker,
    });
    assert.equal(report.status, 'success', report.results[0]?.error);
    assert.equal(report.usage.modelCalls, 41);
    assert.equal(report.usage.toolCalls, 37);
    assert.equal(recoveries, 3);
    assert.equal(sawReceipt, true);
    assert.ok(events.some(e => e.type === 'runtime.context_compacted' && Number(e.data.estimatedTokensAfter) < Number(e.data.estimatedTokensBefore)));
    assert.deepEqual(events.filter(e => e.type.endsWith('.artifact_saved')).map(e => e.data.path), ['first.md', 'second.md']);
    assert.equal(readFileSync(join(workspaceRoot, 'second.md'), 'utf8'), 'complete');
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('alternating reads preserve evidence for each file and distinguish changed versions', () => {
  const context: Context = { messages: [], tools: [
    { name: 'context_lookup', description: 'Read captured evidence', parameters: Type.Object({}) },
  ] };
  for (const [id, path, version, observationId] of [['a1', 'proposal', 'old', 1], ['b1', 'risk', 'original', 2],
    ['a2', 'proposal', 'old', 1], ['b2', 'risk', 'original', 2], ['r1', 'proposal', 'exact middle', 3],
    ['a3', 'proposal', 'revised', 4]] as const) {
    const body = version + 'x'.repeat(3500) + ' end of ' + path;
    const sha256 = createHash('sha256').update(body).digest('hex');
    const range = id === 'r1' ? { startLine: 24, endLine: 24 } : {};
    context.messages.push({ role: 'assistant', api: 'openai-completions', provider: 'ust', model: 'offline', timestamp: 0,
      content: [{ type: 'toolCall', id, name: 'workspace_read', arguments: { path, ...range } }], stopReason: 'toolUse',
      usage: { input: 0, output: 0, totalTokens: 0, cacheRead: 0, cacheWrite: 0, cost: { input: 0, output: 0, total: 0, cacheRead: 0, cacheWrite: 0 } } },
    { role: 'toolResult', isError: false, timestamp: 0, toolCallId: id, toolName: 'workspace_read',
      details: { contextObservation: { observationId, field: 'content', chars: body.length, ...range } },
      content: [{ type: 'text', text: JSON.stringify({ path, sha256, content: body }) }] });
  }
  const state: ContextCompactionState = new WeakMap();
  const prepared = prepareContext(context, 4096, 2048, state);
  const results = prepared.context.messages.flatMap(m => m.role === 'toolResult' && m.content[0]?.type === 'text' ? [JSON.parse(m.content[0].text)] : []);
  assert.ok(prepared.after < prepared.before);
  assert.deepEqual(results.slice(0, 4).map(result => result.evidence.observationId), [1, 2, 1, 2]);
  assert.match(results[4].content, /^exact middlex{3500}/);
  assert.match(results[5].content, /^revisedx{3500}/);
  assert.equal(prepared.after, estimateContext(prepared.context));
  assert.equal(prepared.overTarget, true);

  const reused = prepareContext(context, 128 * 1024, 2048, state);
  assert.deepEqual(reused.context, prepared.context);
  assert.equal(reused.overTarget, false);
  const unreadable = prepareContext({ ...context, tools: [] }, 4096, 2048, state);
  assert.equal(unreadable.shortened, 0);
  assert.equal(unreadable.after, unreadable.before);
});

test('delivery rejects missing and stale files, accepts the inspected version and ends on the receipt', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'board-delivery-'));
  const workspaceRoot = join(directory, 'artifacts');
  const revised = 'first\nrevised\nthird';
  const digest = createHash('sha256').update(revised).digest('hex');
  const submit = (path: string) => call('board_deliver', { answer: 'Submitted after inspection.', files: [path] });
  let calls = 0;
  const worker = script([claim, [call('workspace_write', { path: 'result.md', content: 'first\noriginal\nthird' })],
    [submit('missing.md')], [submit('result.md')], [call('workspace_read', { path: 'result.md', startLine: 2, endLine: 2 })],
    [submit('result.md')]], context => {
    calls++;
    if (calls === 3) writeFileSync(join(workspaceRoot, 'result.md'), revised);
    if (calls === 6) assert.deepEqual(JSON.parse(toolText(context, 'workspace_read')), { path: 'result.md', sha256: digest, content: 'revised' });
  });
  try {
    const cfg = config();
    cfg.maxModelCalls = cfg.runtime.maxTurns = 1;
    cfg.callPolicy = 'record-only';
    const events: { type: string; data: Record<string, unknown> }[] = [];
    const { report } = await runCollaboration(cfg, [{ id: 'deliver', prompt: 'Submit the reviewed file.' }], {
      runId: 'deliver', runDirectory: directory, workspaceRoot, dispatcher: lead, fusion: true,
      mockStream: agent => agent.id === lead.id ? plan() : worker, emit: (type, data) => events.push({ type, data }),
    });
    assert.equal(calls, 6);
    assert.equal(report.status, 'success', report.results[0]?.error);
    assert.match(report.results[0]!.answer, /Submitted after inspection\.[\s\S]+result\.md/);
    assert.deepEqual(events.filter(e => e.type === 'pi.tool_execution_end' && e.data.toolName === 'board_deliver').map(e => e.data.isError), [true, true, false]);
    assert.deepEqual(events.filter(e => e.type.endsWith('.blackboard.delivered')).map(e => e.data.files),
      [[{ path: 'result.md', sha256: digest, bytes: Buffer.byteLength(revised) }]]);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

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
    assert.equal(first.report.usage.modelCalls, 7); assert.equal(second.report.usage.modelCalls, 8);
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
      mockStream: (agent) => agent.id === lead.id ? script([[call('board_read')], [call('ask_human', { question: 'Which language?' })], [call('board_plan', { steps: [], finalAgentId: builder.id, reason: 'Human clarified language.' })], 'Ready.'], (context) => {
        const text = toolText(context, 'ask_human'); if (text) { assert.match(text, /"pending":false/); assert.match(text, /Chinese/); observed = true; }
      }) : script([[call('board_read')], claim, [call('workspace_write', { path: 'greeting.txt', content: '你好' })], 'Saved greeting.txt.']),
    });
    assert.equal(result.report.status, 'success', result.report.results[0]?.error); assert.ok(received && observed);
    assert.match(readFileSync(join(directory, 'files.memory.json'), 'utf8'), /Chinese/);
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
