import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import { emptyUsage, type RunConfig, type TraceEvent } from '../src/core/contracts.js';
import { PiRuntime } from '../src/runtime/pi-runtime.js';
import type { ExecutionView, Scenario, ScenarioAdapter, SessionOptions } from '../src/scenarios/contracts.js';
import { runScenario, scenarioTools } from '../src/scenarios/runner.js';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import { readTrace } from '../src/trace.js';

// Offline transport and tool checks only: these fixtures do not validate task correctness.
const scenario: Scenario = {
  id: 'view-fixture', title: 'Execution visibility fixture',
  agents: [{ id: 'worker', systemPrompt: 'Offline fixture worker.', capabilities: [] }],
  stages: [{ id: 'stage-1', title: 'Fixture stage', prompt: 'CURRENT_ORIGINAL_REQUEST' }],
};
function config(outputDir: string): RunConfig {
  return {
    name: 'view-test', outputDir, strategy: 'single', agents: [], maxTasks: 20, maxModelCalls: 100,
    runtime: { provider: 'mock', model: 'view-fixture', maxTurns: 8, maxOutputTokens: 1000,
      timeoutMs: 3000, temperature: 0, contextWindow: 32768 },
  };
}
function options(overrides: Partial<SessionOptions> = {}): SessionOptions {
  return {
    systemId: 'view-fixture', packId: 'fixture', packVersion: '1.0.0', packSha256: '0'.repeat(64),
    protocol: 'mock-plumbing', informationCutoff: '2026-11-15', human: async () => 'HIDDEN_HUMAN_REPLY',
    ...overrides,
  };
}
async function temporary(body: (root: string) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'nlp-execution-view-'));
  try { await body(root); }
  finally { rmSync(root, { force: true, recursive: true }); }
}
type ToolCall = { id: string; name: string; arguments: Record<string, unknown> };
function tool(id: string, name: string, args: Record<string, unknown> = {}): ToolCall {
  return { id, name, arguments: args };
}
function fixtureStream(rounds: ToolCall[][], answer: string): StreamFn {
  let call = 0;
  return (model, context) => {
    const tools = rounds[call++];
    const output: AssistantMessage = {
      role: 'assistant', api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(),
      stopReason: tools ? 'toolUse' : 'stop',
      content: tools ? tools.map(item => ({ type: 'toolCall' as const, ...item })) : [{ type: 'text', text: answer }],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    };
    const stream = createAssistantMessageEventStream();
    stream.push({ type: 'start', partial: output });
    stream.push({ type: 'done', reason: tools ? 'toolUse' : 'stop', message: output });
    stream.end();
    return stream;
  };
}
function toolResult(events: TraceEvent[], id: string): { isError: boolean; text: string } {
  const event = events.find(item => item.type === 'pi.tool_execution_end' && item.data.toolCallId === id);
  assert.ok(event, `Missing actual Pi tool result: ${id}`);
  const result = event.data.result as { content: { type: string; text?: string }[] };
  return { isError: event.data.isError as boolean, text: result.content.map(item => item.text ?? '').join('') };
}

test('selected executions filter actual Pi history/shared/artifact tools, cap reads and retain new writes only in that invocation', async () => {
  await temporary(async root => {
    const runConfig = config(root);
    const prompts: string[] = [];
    let invocation = 0;
    const adapter: ScenarioAdapter = {
      id: 'selected-view-fixture',
      async runStage(context) {
        context.workspace.write('visible/input.txt', 'abcd🙂fghi');
        context.workspace.write('hidden.txt', 'HIDDEN_ARTIFACT_BYTES');
        await context.askHuman('HIDDEN_HUMAN_QUESTION');
        const hidden = await context.execute('worker', 'Hidden seed fixture.');
        const visible = await context.execute('worker', 'Visible seed fixture.');
        const view = {
          historySequences: [context.history.find(message => message.text === visible.answer)!.sequence],
          sharedTaskIds: [visible.taskId], artifactPaths: ['visible/input.txt'], maxReadChars: 4,
        };
        const selected = context.execute('worker', 'Selected fixture.', view);
        // Mutation happens before the queued execution starts and must not expand its visibility or cap.
        view.historySequences.push(context.history.find(message => message.text === hidden.answer)!.sequence);
        view.sharedTaskIds.push(hidden.taskId);
        view.artifactPaths.push('hidden.txt');
        view.maxReadChars = 100000;
        assert.equal((await selected).status, 'success');
        assert.equal((await context.execute('worker', 'Empty view fixture.', {
          historySequences: [], sharedTaskIds: [], artifactPaths: [],
        })).status, 'success');
        const full = await context.execute('worker', 'Default view fixture.');
        return { answer: full.answer };
      },
    };
    const streams = [
      fixtureStream([], 'HIDDEN_AGENT_ANSWER'),
      fixtureStream([], 'VISIBLE_AGENT_ANSWER'),
      fixtureStream([
        [tool('selected-list', 'list_artifacts'), tool('read-page-1', 'read_artifact', { path: 'visible/input.txt' }),
          tool('hidden-read', 'read_artifact', { path: 'hidden.txt' }),
          tool('visible-shared', 'read_shared', { taskId: 'stage-1-2' }),
          tool('hidden-shared', 'read_shared', { taskId: 'stage-1-1' }),
          tool('hidden-overwrite', 'write_artifact', { path: 'hidden.txt', content: 'tampered' }),
          tool('hidden-case-overwrite', 'write_artifact', { path: 'HIDDEN.txt', content: 'tampered' }),
          tool('parent-read', 'read_artifact', { path: '../outside.txt' }),
          tool('absolute-write', 'write_artifact', { path: join(root, 'outside.txt'), content: 'tampered' })],
        [tool('new-write', 'write_artifact', { path: 'created/output.txt', content: 'new🙂file' }),
          tool('read-page-2', 'read_artifact', { path: 'visible/input.txt', offset: 4 })],
        [tool('new-read', 'read_artifact', { path: 'created/output.txt' }), tool('after-write-list', 'list_artifacts'),
          tool('read-last-page', 'read_artifact', { path: 'visible/input.txt', offset: 8 })],
      ], 'Selected fixture done.'),
      fixtureStream([[tool('empty-list', 'list_artifacts'),
        tool('later-new-read', 'read_artifact', { path: 'created/output.txt' })]], 'Empty fixture done.'),
      fixtureStream([[tool('full-list', 'list_artifacts'), tool('full-read', 'read_artifact', { path: 'hidden.txt' }),
        tool('full-shared', 'read_shared', { taskId: 'stage-1-1' })]], 'Full fixture done.'),
    ];
    const result = await runScenario(runConfig, scenario, adapter, options({
      runtimeFactory: tools => {
        const index = invocation++;
        const stream = streams[index]!;
        return new PiRuntime(runConfig.runtime, {
          captureMessages: true, createTools: () => tools,
          stream: (model, context, opts) => {
            if (!prompts[index]) prompts[index] = context.messages.filter(message => message.role === 'user').map(message => JSON.stringify(message.content)).join('\n');
            return stream(model, context, opts);
          },
        });
      },
    }));
    assert.equal(result.report.execution, 'completed', result.report.stages[0]?.error);
    const selectedPrompt = prompts[2]!;
    assert.match(selectedPrompt, /CURRENT_ORIGINAL_REQUEST/);
    assert.match(selectedPrompt, /2026-11-15/);
    assert.match(selectedPrompt, /VISIBLE_AGENT_ANSWER/);
    assert.match(selectedPrompt, /stage-1-2/);
    for (const hidden of ['HIDDEN_AGENT_ANSWER', 'HIDDEN_HUMAN_REPLY', 'HIDDEN_HUMAN_QUESTION', 'stage-1-1', 'hidden.txt']) assert.ok(!selectedPrompt.includes(hidden), `Hidden context in model prompt: ${hidden}`);
    assert.match(prompts[4]!, /HIDDEN_AGENT_ANSWER/);
    assert.match(prompts[4]!, /HIDDEN_HUMAN_REPLY/);
    const events = readTrace(join(result.directory, 'events.jsonl'));
    assert.ok(events.every(event => event.schemaVersion === 1));
    const list = (id: string) => (JSON.parse(toolResult(events, id).text) as { path: string }[]).map(item => item.path);
    assert.deepEqual(list('selected-list'), ['visible/input.txt']);
    assert.deepEqual(JSON.parse(toolResult(events, 'read-page-1').text), { content: 'abcd', truncated: true, totalCharacters: 9, nextOffset: 4 });
    assert.deepEqual(JSON.parse(toolResult(events, 'read-page-2').text), { content: '🙂fgh', truncated: true, totalCharacters: 9, nextOffset: 8 });
    assert.deepEqual(JSON.parse(toolResult(events, 'read-last-page').text), { content: 'i', truncated: false, totalCharacters: 9, nextOffset: null });
    assert.match(toolResult(events, 'visible-shared').text, /VISIBLE_AGENT_ANSWER/);
    for (const id of ['hidden-read', 'hidden-shared', 'hidden-overwrite', 'parent-read', 'absolute-write', 'later-new-read']) assert.equal(toolResult(events, id).isError, true, id);
    if (process.platform === 'win32') assert.equal(toolResult(events, 'hidden-case-overwrite').isError, true);
    assert.equal(toolResult(events, 'new-write').isError, false);
    assert.deepEqual(JSON.parse(toolResult(events, 'new-read').text), { content: 'new🙂', truncated: true, totalCharacters: 8, nextOffset: 4 });
    assert.ok(list('after-write-list').includes('created/output.txt'));
    assert.ok(!list('after-write-list').includes('hidden.txt'));
    assert.deepEqual(list('empty-list'), []);
    assert.ok(list('full-list').includes('hidden.txt'));
    assert.deepEqual(JSON.parse(toolResult(events, 'full-read').text), { content: 'HIDDEN_ARTIFACT_BYTES' });
    assert.match(toolResult(events, 'full-shared').text, /HIDDEN_AGENT_ANSWER/);
    assert.equal(readFileSync(join(result.directory, 'workspace/hidden.txt'), 'utf8'), 'HIDDEN_ARTIFACT_BYTES');
    const metadata = events.filter(event => event.type === 'session.execution.view');
    assert.equal(metadata.length, 5);
    assert.deepEqual(metadata[2]!.data, {
      mode: 'selected', historyCount: 1, historySequences: [5], sharedTaskCount: 1,
      sharedTaskIds: ['stage-1-2'], artifactCount: 1, artifactPaths: ['visible/input.txt'], maxReadChars: 4,
    });
    assert.equal(metadata[4]!.data.mode, 'full');
    assert.equal(metadata[4]!.data.historyCount, 7);
    assert.deepEqual(metadata[4]!.data.sharedTaskIds, ['stage-1-1', 'stage-1-2', 'stage-1-3', 'stage-1-4']);
  });
});

test('invalid or future allowlist entries reject at enqueue before any runtime is constructed', async () => {
  await temporary(async root => {
    let calls = 0;
    const adapter: ScenarioAdapter = {
      id: 'invalid-view-fixture',
      async runStage(context) {
        context.workspace.write('visible/input.txt', 'fixture');
        const empty = { historySequences: [], sharedTaskIds: [], artifactPaths: [] };
        const invalid: unknown[] = [
          null, {}, { ...empty, historySequences: 'all' }, { ...empty, sharedTaskIds: {} },
          { ...empty, artifactPaths: 'visible/input.txt' },
          ...[[0], [-1], [1.5], [Number.NaN], [2], [1, 1], Array(1)].map(historySequences => ({ ...empty, historySequences })),
          { ...empty, sharedTaskIds: ['stage-1-1'] }, { ...empty, sharedTaskIds: ['__proto__'] },
          ...['missing.txt', '../outside.txt', '/outside.txt', 'visible\\input.txt', 'visible/./input.txt', join(root, 'visible/input.txt')].map(path => ({ ...empty, artifactPaths: [path] })),
          { ...empty, artifactPaths: ['visible/input.txt', 'visible/input.txt'] },
          ...[0, -1, 1.5, 100001, Number.NaN, '4'].map(maxReadChars => ({ ...empty, maxReadChars })),
        ];
        for (const view of invalid) {
          await assert.rejects(context.execute('worker', 'Must reject before model calls.', view as ExecutionView));
          assert.equal(calls, 0);
        }
        // A task enqueued first is still unknown until completion, even if it is next in the queue.
        const first = context.execute('worker', 'First allowed fixture.');
        await assert.rejects(context.execute('worker', 'Future result fixture.', { ...empty, sharedTaskIds: ['stage-1-1'] }), /completed task IDs/);
        const completed = await first;
        await assert.rejects(context.execute('worker', 'Duplicate shared fixture.', { ...empty, sharedTaskIds: [completed.taskId, completed.taskId] }), /unique completed/);
        const next = await context.execute('worker', 'Valid selected fixture.', { ...empty, sharedTaskIds: [completed.taskId], maxReadChars: 1 });
        return { answer: next.answer };
      },
    };
    const result = await runScenario(config(root), scenario, adapter, options({
      runtimeFactory: () => {
        calls += 1;
        return { execute: async (agent, task) => ({ taskId: task.id, agentId: agent.id,
          status: 'success', answer: 'Offline valid fixture.', elapsedMs: 0, usage: emptyUsage() }) };
      },
    }));
    assert.equal(result.report.execution, 'completed', result.report.stages[0]?.error);
    assert.equal(calls, 2);
    assert.equal(result.report.usageComplete, true);
  });
});

test('the exported two-argument artifact tools retain unrestricted default behavior', async () => {
  await temporary(async root => {
    const workspace = new ArtifactWorkspace(join(root, 'workspace'));
    workspace.write('original.txt', 'original fixture');
    const tools = scenarioTools(workspace, async () => 'reply fixture');
    const write = tools.find(item => item.name === 'write_artifact')!;
    const read = tools.find(item => item.name === 'read_artifact')!;
    await write.execute('overwrite', { path: 'original.txt', content: 'updated fixture' });
    const result = await read.execute('read', { path: 'original.txt' });
    assert.deepEqual(JSON.parse((result.content[0] as { text: string }).text), { content: 'updated fixture' });
    assert.throws(() => scenarioTools(workspace, async () => 'reply', ['../outside']), /canonical existing/);
  });
});
