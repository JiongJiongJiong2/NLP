import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAssistantMessageEventStream } from '@mariozechner/pi-ai';
import { Type } from '@sinclair/typebox';
import { parseConfig, readJson, runCollaboration, type AgentRuntime, type EmitEvent } from '../src/index.js';
import { dispatcherAgent } from '../src/strategies/soleil/blackboard/system.js';
import { call, claim, script } from './fixtures/workspace-handoff.js';

const intent = { objective: 'Save the requested file.', constraints: [], goals: [{ id: 'file', description: 'Deliver the file.', requirements: [] }] };
const plan = { intent, steps: [{ id: 'write', agentId: 'worker-a', prompt: 'Save the requested file.', reason: 'Owns the file.', dependsOn: [], goalIds: ['file'] }], finalAgentId: 'worker-c', reason: 'Deliver the saved file.' };
type Event = { type: string; taskId?: string; data: Record<string, unknown> };

function fixtureConfig() {
  const config = parseConfig(readJson('configs/collaboration.mock.json'), {});
  // Preserve the explicit old limits so completion/regression boundaries stay covered.
  config.maxModelCalls = 60; config.runtime.maxTurns = 24; config.runtime.timeoutMs = 180000;
  return config;
}

for (const publicationCall of [1, 6]) {
  test(`a valid plan published on call ${publicationCall} starts workers without another planning response`, async () => {
    const directory = mkdtempSync(join(tmpdir(), 'plan-completion-'));
    try {
      const config = fixtureConfig();
      config.agents.push(structuredClone(dispatcherAgent));
      const events: Event[] = [];
      const emit: EmitEvent = (type, data, scope) => events.push({ type, data, taskId: scope?.taskId });
      const result = await runCollaboration(config, [{ id: 'request', prompt: 'Offline protocol fixture: save the file.' }], {
        dispatcher: dispatcherAgent, workspaceRoot: join(directory, 'files'), runDirectory: join(directory, 'run'), runId: 'offline-plan-completion', emit, captureMessages: true,
        mockStream: (agent, task) => {
          if (agent.id === dispatcherAgent.id) return script([
            ...Array.from({ length: publicationCall - 1 }, () => [call('board_read')]),
            [call('board_plan', plan)],
            () => { throw new Error('The host must not request a planning acknowledgment.'); },
          ]);
          if (task.id === 'request-write') return script([claim, [call('workspace_write', { path: 'result.md', content: 'Offline fixture file.' }), call('board_post', { content: 'result.md is ready for the next worker.' })], 'MOCK file saved.']);
          return script([claim, [call('workspace_read', { path: 'result.md' })], 'MOCK file delivered.']);
        },
      });
      assert.equal(result.report.status, 'success', result.report.results[0]?.error);
      assert.equal(readFileSync(join(directory, 'files/result.md'), 'utf8'), 'Offline fixture file.');
      const planning = events.find(event => event.type === 'task.completed' && event.taskId === 'request-plan');
      assert.equal((planning?.data.usage as { modelCalls: number } | undefined)?.modelCalls, publicationCall);
      assert.equal(events.filter(event => event.type === 'runtime.model_call_started' && event.taskId === 'request-plan').length, publicationCall);
      assert.equal(result.report.usage.modelCalls, publicationCall + 6);
      assert.equal(events.filter(event => event.type.endsWith('.plan_published')).length, 1);
      const completion = events.filter(event => event.type === 'runtime.completed_by_tool');
      assert.deepEqual(completion.map(event => ({ taskId: event.taskId, toolName: event.data.toolName })), [{ taskId: 'request-plan', toolName: 'board_plan' }]);
      const modelMessages = events.filter(event => event.type === 'pi.message_end' && event.taskId === 'request-plan' && event.data.role === 'assistant');
      assert.equal(modelMessages.length, publicationCall, 'The host acknowledgment is not a fabricated model response');
      assert.ok(modelMessages.every(event => event.data.stopReason === 'toolUse'));
      assert.equal(result.boards[0]!.board.tasks[0]!.ownerAgentId, 'worker-a');
      assert.equal(config.maxModelCalls, 60); assert.equal(config.runtime.maxTurns, 24); assert.equal(config.runtime.timeoutMs, 180000);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });
}

test('a truncated plan never commits; a complete retry ends planning without another response', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'truncated-plan-completion-'));
  try {
    const config = fixtureConfig();
    config.agents.push(structuredClone(dispatcherAgent));
    const events: Event[] = [];
    const result = await runCollaboration(config, [{ id: 'request', prompt: 'Offline truncated-plan fixture.' }], {
      dispatcher: dispatcherAgent, workspaceRoot: join(directory, 'files'), runDirectory: join(directory, 'run'), runId: 'offline-truncated-plan',
      emit: (type, data, scope) => events.push({ type, data, taskId: scope?.taskId }),
      mockStream: agent => {
        if (agent.id !== dispatcherAgent.id) return script([claim, 'MOCK worker completed.']);
        const base = script([[call('board_plan', plan)], [call('board_plan', plan)], () => { throw new Error('No acknowledgment call is allowed.'); }]);
        let turn = 0;
        return async (...args) => {
          const response = await (await base(...args)).result();
          const message = { ...response, ...(turn++ === 0 ? { stopReason: 'length' as const } : {}), usage: { ...response.usage, input: 7, output: 3, totalTokens: 10 } };
          const stream = createAssistantMessageEventStream();
          stream.push({ type: 'start', partial: message }); stream.push({ type: 'done', reason: message.stopReason === 'length' ? 'length' : 'toolUse', message }); stream.end(); return stream;
        };
      },
    });
    assert.equal(result.report.status, 'success', result.report.results[0]?.error);
    assert.equal(events.filter(event => event.type.endsWith('.plan_published')).length, 1);
    const truncated = events.find(event => event.type === 'runtime.output_truncated');
    assert.equal(truncated?.data.discardedToolCalls, true);
    assert.equal(events.filter(event => event.type === 'pi.tool_execution_end' && event.data.toolName === 'board_plan').length, 1);
    assert.equal(result.report.usage.modelCalls, 6); // Two planner responses and two real worker responses each.
    assert.equal(result.report.usage.inputTokens, 14); assert.equal(result.report.usage.outputTokens, 6); assert.equal(result.report.usage.totalTokens, 20);
    const completed = events.find(event => event.type === 'task.completed' && event.taskId === 'request-plan');
    assert.equal((completed?.data.usage as { modelCalls: number }).modelCalls, 2);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('an oversized unpublished planning draft is recovered before workers execute the original requirements', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'long-plan-context-'));
  try {
    const config = fixtureConfig();
    config.agents.push(structuredClone(dispatcherAgent));
    const events: Event[] = [];
    const result = await runCollaboration(config, [{ id: 'request', prompt: 'Offline context fixture: save result.md containing the required text.' }], {
      dispatcher: dispatcherAgent, workspaceRoot: join(directory, 'files'), runDirectory: join(directory, 'run'), runId: 'offline-long-plan-context',
      emit: (type, data, scope) => events.push({ type, data, taskId: scope?.taskId }),
      mockStream: (agent, task) => {
        if (agent.id !== dispatcherAgent.id) return task.id === 'request-write'
          ? script([claim, [call('workspace_write', { path: 'result.md', content: 'Required text preserved.' })], 'MOCK saved.'])
          : script([claim, [call('workspace_read', { path: 'result.md' })], 'MOCK delivered.']);
        const base = script(['Unpublished draft. '.repeat(4000), [call('board_plan', plan)]]);
        let turn = 0;
        return async (...args) => {
          const response = await (await base(...args)).result();
          const first = turn++ === 0;
          const message = { ...response, ...(first ? { stopReason: 'length' as const } : {}),
            usage: { ...response.usage, input: 4000, output: first ? 32000 : 30, totalTokens: first ? 36000 : 4030 } };
          const stream = createAssistantMessageEventStream();
          stream.push({ type: 'start', partial: message }); stream.push({ type: 'done', reason: first ? 'length' : 'toolUse', message }); stream.end(); return stream;
        };
      },
    });
    assert.equal(result.report.status, 'success', result.report.results[0]?.error);
    assert.equal(readFileSync(join(directory, 'files/result.md'), 'utf8'), 'Required text preserved.');
    assert.equal(events.filter(event => event.type === 'runtime.context_recovered').length, 1);
    assert.equal(events.filter(event => event.type === 'runtime.model_call_started' && event.taskId === 'request-plan').length, 2);
    assert.equal(events.filter(event => event.type.endsWith('.plan_published')).length, 1);
    assert.equal(result.report.usage.modelCalls, 8);
    assert.equal(result.report.usage.outputTokens, 32030);
    assert.equal(config.maxModelCalls, 60); assert.equal(config.runtime.maxTurns, 24); assert.equal(config.runtime.timeoutMs, 180000);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('successful terminal publication closes the grant before later tools in the same response can run', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'closed-plan-grant-'));
  try {
    const config = fixtureConfig();
    config.agents.push(structuredClone(dispatcherAgent));
    let laterSideEffects = 0;
    const result = await runCollaboration(config, [{ id: 'request', prompt: 'Offline terminal-grant fixture.' }], {
      dispatcher: dispatcherAgent, workspaceRoot: join(directory, 'files'), runDirectory: join(directory, 'run'), runId: 'offline-closed-plan', emit: () => {},
      additionalTools: () => [{ name: 'later_action', label: 'Later action', description: 'Offline side-effect sentinel.', parameters: Type.Object({}), execute: async () => { laterSideEffects++; return { content: [], details: {} }; } }],
      mockStream: agent => agent.id === dispatcherAgent.id ? script([[call('board_plan', plan), call('later_action')]]) : script([claim, 'MOCK worker completed.']),
    });
    assert.equal(result.report.status, 'success', result.report.results[0]?.error);
    assert.equal(laterSideEffects, 0);
    assert.equal(result.report.usage.modelCalls, 5);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('a repair plan published on its sixth call resumes actual saved work without an acknowledgment', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'repair-completion-'));
  try {
    const config = fixtureConfig();
    config.agents.push(structuredClone(dispatcherAgent));
    const events: Event[] = [];
    const result = await runCollaboration(config, [{ id: 'request', prompt: 'Offline recovery fixture: complete the file.' }], {
      dispatcher: dispatcherAgent, workspaceRoot: join(directory, 'files'), runDirectory: join(directory, 'run'), runId: 'offline-repair-completion',
      emit: (type, data, scope) => events.push({ type, data, taskId: scope?.taskId }),
      wrapRuntime: (runtime): AgentRuntime => ({ execute: async (agent, task, context) => {
        const actual = await runtime.execute(agent, task, context);
        return task.id === 'request-write' ? { ...actual, status: 'failed', answer: '', error: 'Task timed out after 180000 ms (offline fault injection)' } : actual;
      } }),
      mockStream: (agent, task) => {
        if (agent.id === dispatcherAgent.id) return task.id === 'request-plan' ? script([[call('board_plan', plan)]]) : script([
          ...Array.from({ length: 5 }, () => [call('progress_read')]),
          [call('board_plan', { steps: [{ id: 'finish', agentId: 'worker-b', prompt: 'Read and finish the saved draft.', reason: 'Resume saved work.', dependsOn: [], goalIds: ['file'], replaces: ['request-write'] }], finalAgentId: 'worker-c', reason: 'Deliver repaired work.' })],
          () => { throw new Error('Recovery must not request another planning response.'); },
        ]);
        if (task.id === 'request-write') return script([claim, [call('workspace_write', { path: 'result.md', content: 'Saved draft.' })], 'MOCK draft saved.']);
        if (task.id === 'request-repair-finish') return script([claim, [call('workspace_read', { path: 'result.md' }), call('workspace_replace', { path: 'result.md', find: 'Saved draft.', replace: 'Completed offline fixture.' })], 'MOCK repaired file.']);
        return script([claim, [call('workspace_read', { path: 'result.md' })], 'MOCK recovered delivery.']);
      },
    });
    assert.equal(result.report.status, 'success', result.report.results[0]?.error);
    assert.equal(readFileSync(join(directory, 'files/result.md'), 'utf8'), 'Completed offline fixture.');
    assert.equal(result.boards[0]!.recoveryPlans?.length, 1);
    assert.equal(result.boards[0]!.board.tasks.find(entry => entry.task.id === 'request-write')!.status, 'failed');
    assert.equal(result.boards[0]!.board.tasks.find(entry => entry.task.id === 'request-repair-finish')!.status, 'success');
    assert.equal(events.filter(event => event.type === 'runtime.model_call_started' && event.taskId === 'request-repair-plan').length, 6);
    assert.equal(events.filter(event => event.type.endsWith('.recovery_started')).length, 1);
    assert.equal(result.report.usage.modelCalls, 16);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('rejected plans at the sixth call do not complete planning or start workers', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'rejected-completion-'));
  try {
    const config = fixtureConfig();
    config.agents.push(structuredClone(dispatcherAgent));
    const events: Event[] = [];
    const result = await runCollaboration(config, [{ id: 'request', prompt: 'Offline invalid-plan fixture.' }], {
      dispatcher: dispatcherAgent, workspaceRoot: join(directory, 'files'), runDirectory: join(directory, 'run'), runId: 'offline-rejected-plan',
      emit: (type, data, scope) => events.push({ type, data, taskId: scope?.taskId }),
      mockStream: () => script([
        ...Array.from({ length: 5 }, () => [call('board_plan', { ...plan, reason: 'x'.repeat(4001) })]),
        [call('board_plan', { ...plan, finalAgentId: 'unregistered-worker' })],
      ]),
    });
    assert.equal(result.report.status, 'failed');
    assert.match(result.report.results[0]!.error!, /Model call limit reached \(6\)/);
    assert.equal(result.report.usage.modelCalls, 6);
    assert.equal(events.filter(event => event.type === 'pi.tool_execution_end' && event.data.isError).length, 6);
    assert.equal(events.filter(event => event.type.endsWith('.plan_published')).length, 0);
    assert.deepEqual(events.filter(event => event.type === 'task.started').map(event => event.taskId), ['request-plan']);
    assert.equal(result.boards.length, 0);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('cancellation during plan publication wins over tool completion and does not start workers', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'cancelled-completion-'));
  try {
    const config = fixtureConfig();
    config.agents.push(structuredClone(dispatcherAgent));
    const controller = new AbortController(), started: string[] = [];
    const result = await runCollaboration(config, [{ id: 'request', prompt: 'Offline cancellation fixture.' }], {
      dispatcher: dispatcherAgent, workspaceRoot: join(directory, 'files'), runDirectory: join(directory, 'run'), runId: 'offline-cancelled-plan', signal: controller.signal,
      emit: (type, _data, scope) => { if (type === 'task.started') started.push(scope!.taskId!); if (type.endsWith('.plan_published')) controller.abort(); },
      mockStream: () => script([[call('board_plan', plan)]]),
    });
    assert.equal(result.report.status, 'failed'); assert.match(result.report.results[0]!.error!, /cancel/i);
    assert.deepEqual(started, ['request-plan']); assert.equal(result.boards.length, 0);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
