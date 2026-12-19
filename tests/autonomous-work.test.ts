import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import { Type } from '@sinclair/typebox';
import { parseConfig, readJson, runCollaboration, emptyUsage, type AgentRuntime, type TaskResult } from '../src/index.js';
import { PiRuntime } from '../src/runtime/pi-runtime.js';
import { compilePlan, type WorkPlan } from '../src/strategies/soleil/blackboard/planned.js';
import { dispatcherAgent } from '../src/strategies/soleil/blackboard/system.js';
import { CheckpointStore } from '../src/strategies/soleil/blackboard/checkpoints.js';
import { WorkspaceService } from '../src/strategies/soleil/raft-workspace/workspace.js';
import { call, claim, script } from './fixtures/workspace-handoff.js';

function config() {
  const cfg = parseConfig(readJson('configs/collaboration.mock.json'), {});
  // Recovery tests deliberately exercise the smaller, explicit execution budget.
  cfg.maxModelCalls = 60; cfg.runtime.maxTurns = 24; cfg.runtime.timeoutMs = 180000;
  cfg.agents.push(structuredClone(dispatcherAgent));
  return cfg;
}
const intent = { objective: 'Prepare both requested files.', constraints: ['Use original task requirements; do not add approval gates.'], goals: [
  { id: 'article', description: 'Produce an article.', requirements: ['Keep uncertainty visible.'] },
  { id: 'notice', description: 'Produce the independent notice.', requirements: ['Keep it concise.'] },
], roles: [{ agentId: 'worker-a', responsibility: 'Write the article with source uncertainty.' }] };
const plan: WorkPlan = { intent, steps: [
  { id: 'write', agentId: 'worker-a', prompt: 'Write the article and save a checkpoint.', goalIds: ['article'], reason: 'Article work.', dependsOn: [] },
  { id: 'follow', agentId: 'worker-b', prompt: 'Continue the article using its saved draft.', goalIds: ['article'], reason: 'Requires the draft.', dependsOn: ['write'] },
  { id: 'notice', agentId: 'worker-c', prompt: 'Write the independent notice.', goalIds: ['notice'], reason: 'Independent work.', dependsOn: [] },
], finalAgentId: 'worker-c', reason: 'Deliver both goals with evidence.' };
const toolData = (context: Parameters<StreamFn>[1], name: string) => context.messages.flatMap(message => message.role === 'toolResult' && message.toolName === name ? message.content.flatMap(part => part.type === 'text' ? [JSON.parse(part.text) as unknown] : []) : []);

async function exercise(options: { repair?: boolean; repairFails?: boolean; unknownUsage?: boolean; calls?: number } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'autonomous-work-'));
  const cfg = config(); cfg.maxModelCalls = options.calls ?? 60;
  const events: { type: string; data: Record<string, unknown>; taskId?: string }[] = [];
  let rootReadFailure = false, repairReadDraft = false, repairRejectedSuccess = false, repairRejectedDroppedGoal = false;
  const source = 'USER-SOURCE-EXACT ' + 'Long original source requirements. '.repeat(100);
  try {
    const output = await runCollaboration(cfg, [{ id: 'request', prompt: source, expectedContains: ['delivered'] }], {
      dispatcher: dispatcherAgent, workspaceRoot: join(directory, 'files'), runDirectory: join(directory, 'run'), runId: 'offline-fault-injection',
      emit: (type, data, scope) => events.push({ type, data, taskId: scope?.taskId }),
      wrapRuntime: (runtime): AgentRuntime => ({ execute: async (agent, task, context) => {
        if (options.unknownUsage && task.id === 'request-write') throw new Error('Task timed out; injected unknown runtime usage');
        const result = await runtime.execute(agent, task, context);
        if (task.id === 'request-write' || (options.repairFails && task.id.startsWith('request-repair-') && agent.id !== dispatcherAgent.id)) return { ...result, status: 'failed', answer: '', error: 'Task timed out after 180000 ms (offline injected fault)' };
        return result;
      } }),
      mockStream: (agent, task) => {
        if (agent.id === dispatcherAgent.id) {
          if (task.id === 'request-repair-plan') {
            if (!options.repair) return script([[call('board_read')], [call('board_plan', { steps: [], finalAgentId: 'worker-c', reason: 'No safe repair in this fixture.' })], 'MOCK no safe repair.']);
            const repair = { steps: [{ id: 'remaining', agentId: 'worker-b', prompt: 'Read the saved draft and complete only remaining article work.', goalIds: ['article'], replaces: ['request-write', 'request-follow'], reason: 'Resume actual saved draft.', dependsOn: [] }], finalAgentId: 'worker-c', reason: 'Bounded repair.' };
            return script([[call('progress_read')], [call('board_plan', { ...repair, steps: [{ ...repair.steps[0], replaces: ['request-notice'] }] })], context => {
              repairRejectedSuccess = context.messages.some(message => message.role === 'toolResult' && message.toolName === 'board_plan' && message.isError);
              return [call('board_plan', { ...repair, steps: [{ ...repair.steps[0], goalIds: ['notice'] }] })];
            }, context => {
              repairRejectedDroppedGoal = context.messages.filter(message => message.role === 'toolResult' && message.toolName === 'board_plan' && message.isError).length === 2;
              return [call('board_plan', repair)];
            }, 'MOCK repair published.']);
          }
          return script([[call('request_read')], context => {
            assert.equal((toolData(context, 'request_read')[0] as { request: string }).request, source);
            return [call('board_plan', plan as unknown as Record<string, unknown>)];
          }, 'MOCK plan published.']);
        }
        assert.ok(!task.prompt.includes('USER-SOURCE-EXACT'), 'Worker gets a scoped plan, not a raw source dump');
        if (task.id === 'request-write') return script([[call('board_read')], claim, [call('workspace_write', { path: 'article.md', content: '# Saved draft\nEvidence still incomplete.' }), call('work_checkpoint', { summary: 'Draft saved.', nextAction: 'Check remaining evidence and complete article.' })], 'MOCK saved draft.']);
        if (task.id === 'request-notice') return script([[call('board_read')], claim, [call('workspace_write', { path: 'notice.md', content: 'Independent notice saved.' })], 'MOCK notice delivered.']);
        if (task.id === 'request-repair-remaining') return script([[call('board_read')], claim, [call('progress_read'), call('workspace_read', { path: 'article.md' })], context => {
          assert.match(JSON.stringify(toolData(context, 'workspace_read')), /Saved draft/);
          assert.match(JSON.stringify(toolData(context, 'progress_read')), /Check remaining evidence/);
          repairReadDraft = true;
          return [call('workspace_replace', { path: 'article.md', find: 'Evidence still incomplete.', replace: 'Remaining work completed in an offline fixture; no factual validation.' })];
        }, context => { assert.ok(!context.messages.some(message => message.role === 'toolResult' && message.toolName === 'workspace_replace' && message.isError)); return [call('board_post', { content: 'Read the saved draft and completed only remaining work.' })]; }, 'MOCK article repair delivered.']);
        assert.equal(task.id, 'request', 'Blocked original follow-up must not execute');
        return script([[call('board_read')], claim, [call('read_shared', { taskId: 'request-write' }), call('progress_read')], context => {
          const failed = toolData(context, 'read_shared')[0] as TaskResult;
          assert.equal(failed.status, 'failed'); assert.match(failed.error!, /timed out/);
          rootReadFailure = true;
          return 'MOCK available files delivered; see failed-attempt evidence and unresolved requirements.';
        }]);
      },
    });
    return { ...output, events, rootReadFailure, repairReadDraft, repairRejectedSuccess, repairRejectedDroppedGoal,
      draft: options.unknownUsage ? '' : readFileSync(join(directory, 'files/article.md'), 'utf8'), cfg };
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

test('scoped work covers requested goals and preserves source constraints and roles without copying the request', () => {
  const root = { id: 'root', prompt: 'PRIVATE-SOURCE '.repeat(1000) };
  const compiled = compilePlan(root, plan, config().agents);
  assert.ok(compiled.every(task => !task.prompt.includes('PRIVATE-SOURCE')));
  assert.match(compiled[0]!.prompt, /Write the article with source uncertainty/);
  assert.match(compiled[0]!.prompt, /Keep uncertainty visible/);
  assert.ok(!compiled[0]!.prompt.includes('Keep it concise'));
  assert.equal(compiled.at(-1)!.dependsOnMode, 'settled');
  assert.throws(() => compilePlan(root, { ...plan, steps: plan.steps.slice(0, 2) }, config().agents), /omits a requested goal/);
});

test('a failed unit leaves independent work and truthful partial delivery runnable, while the report and assertion fail', async () => {
  // This offline fixture leaves fewer than 18 calls for repair; planning now saves one acknowledgment call.
  const result = await exercise({ calls: 27 });
  assert.equal(result.report.status, 'failed'); assert.equal(result.report.results[0]!.completion, 'partial');
  assert.equal(result.report.evaluation.passed, 0); assert.ok(result.rootReadFailure);
  assert.match(result.report.results[0]!.failureCauses![0]!.error, /timed out after 180000/);
  const board = result.boards[0]!.board;
  assert.equal(board.tasks.find(entry => entry.task.id === 'request-follow')!.status, 'skipped');
  assert.equal(board.tasks.find(entry => entry.task.id === 'request-notice')!.status, 'success');
  assert.equal(board.tasks.find(entry => entry.task.id === 'request-notice')!.bids.length, 1);
  assert.equal(result.events.filter(event => event.type.endsWith('recovery_started')).length, 0);
  assert.ok(result.checkpoints.some(checkpoint => checkpoint.status === 'failed' && checkpoint.artifacts[0]?.unchanged));
  assert.ok(result.report.usage.modelCalls <= result.cfg.maxModelCalls);
});

test('one bounded recovery resumes actual files, rejects changed goals and successful replacements, and retains failed attempts', async () => {
  const result = await exercise({ repair: true });
  assert.equal(result.report.status, 'success', result.report.results[0]?.error);
  assert.equal(result.report.results[0]!.completion, undefined);
  assert.ok(result.repairReadDraft && result.repairRejectedSuccess && result.repairRejectedDroppedGoal && result.rootReadFailure);
  assert.match(result.draft, /Remaining work completed/);
  assert.equal(result.boards[0]!.board.tasks.find(entry => entry.task.id === 'request-write')!.status, 'failed');
  assert.equal(result.boards[0]!.recoveryPlans?.length, 1);
  assert.equal(result.events.filter(event => event.type.endsWith('recovery_started')).length, 1);
  assert.equal(result.cfg.maxModelCalls, 60); assert.equal(result.cfg.runtime.maxTurns, 24); assert.equal(result.cfg.runtime.timeoutMs, 180000);
  assert.ok(result.report.usage.modelCalls <= 60);
});

test('failed recovery does not trigger another pass or turn saved files into a successful report', async () => {
  const result = await exercise({ repair: true, repairFails: true });
  assert.equal(result.report.status, 'failed'); assert.equal(result.report.results[0]!.completion, 'partial');
  assert.equal(result.events.filter(event => event.type.endsWith('recovery_started')).length, 1);
  assert.ok(result.report.usage.modelCalls <= 60);
});

test('checkpoints persist across restarts, detect changed files, and cannot mark a runtime result successful', () => {
  const directory = mkdtempSync(join(tmpdir(), 'checkpoint-'));
  try {
    const file = join(directory, 'draft.md'), store = new CheckpointStore(join(directory, 'progress.json'), directory, () => {});
    writeFileSync(file, 'draft'); store.artifact('old-root', 'old-work', 'worker-a', 'draft.md');
    store.note('old-root', 'old-work', 'worker-a', 'Saved draft only.', 'Check remaining evidence.');
    store.finish('old-root', { taskId: 'old-work', agentId: 'worker-a', status: 'failed', answer: '', error: 'deadline', elapsedMs: 1, usage: emptyUsage() });
    const resumed = new CheckpointStore(join(directory, 'progress.json'), directory, () => {});
    assert.equal(resumed.read('old-root')[0]!.artifacts[0]!.unchanged, true);
    writeFileSync(file, 'changed'); assert.equal(resumed.read('old-root')[0]!.artifacts[0]!.unchanged, false);
    assert.equal(resumed.read('old-root')[0]!.status, 'failed');
    assert.throws(() => resumed.artifact('old-root', 'other', 'worker-a', '../outside'), /path/i);
    assert.throws(() => resumed.note('another-root', 'old-work', 'worker-b', 'takeover', ''), /owner/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('web projects interpretation, concrete failure, skipped steps, saved files and continuation as a new attempt', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'partial-web-'));
  try {
    const service = new WorkspaceService({ path: join(directory, 'state.json'), agents: config().agents, provider: 'mock', model: 'offline', executeTask: async (task, emit) => {
      emit('member.soleil.blackboard.plan_published', { plan });
      emit('member.soleil.blackboard.file_written', { taskId: `${task.id}-write`, agentId: 'worker-a', path: 'article.md' });
      emit('task.failed', { taskId: `${task.id}-write`, agentId: 'worker-a', error: 'Task timed out after 180000 ms' });
      emit('member.soleil.blackboard.finished', { taskId: `${task.id}-follow`, agentId: 'worker-b', status: 'skipped', error: 'Dependency failed' });
      return { answer: 'Available draft.', elapsedMs: 12345, partial: true, error: 'Task timed out after 180000 ms' };
    }, reviewTask: async () => { throw new Error('No automatic review'); } });
    const id = service.postMessage('Prepare both files').tasks[0]!.id; await service.waitForIdle();
    const task = service.snapshot().tasks[0]!;
    assert.equal(task.status, 'partial'); assert.deepEqual(task.intent, intent);
    assert.match(task.steps![0]!.error!, /180000/); assert.equal(task.steps![1]!.status, 'skipped');
    assert.equal(task.elapsedMs, 12345); assert.deepEqual(task.artifacts, ['article.md']);
    const next = service.continueTask(id).tasks[0]!; assert.equal(next.parentTaskId, id); assert.notEqual(next.id, id);
    await service.waitForIdle(); assert.equal(service.snapshot().tasks.find(task => task.id === id)!.status, 'partial');
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('closing-time research is deferred while file/checkpoint tools and the original deadline remain usable', async () => {
  let network = 0, saved = false;
  const cfg = config();
  const runtime = new PiRuntime({ ...cfg.runtime, timeoutMs: 1000, maxTurns: 4 }, { deferToolsNearDeadline: ['web_search'],
    stream: (() => { const next = script([[call('web_search')], [call('save')], 'Saved unfinished work.']); let first = true; return async (...args) => { if (first) { first = false; await new Promise(resolve => setTimeout(resolve, 730)); } return next(...args); }; })(),
    createTools: () => [{ name: 'web_search', label: 'search', description: 'Offline sentinel; must not run late.', parameters: Type.Object({}), execute: async () => { network++; return { content: [], details: {} }; } },
      { name: 'save', label: 'save', description: 'Save remaining work.', parameters: Type.Object({}), execute: async () => { saved = true; return { content: [], details: {} }; } }],
  });
  const result = await runtime.execute(cfg.agents[0]!, { id: 'closing', prompt: 'Use tools.' }, { shared: {}, emit: () => {} });
  assert.equal(result.status, 'success', result.error); assert.equal(network, 0); assert.ok(saved); assert.ok(result.elapsedMs < 1000);
});

test('unknown runtime usage stops further calls and cannot start automatic recovery', async () => {
  const result = await exercise({ unknownUsage: true, repair: true });
  assert.equal(result.report.status, 'failed');
  assert.equal(result.events.filter(event => event.type.endsWith('recovery_started')).length, 0);
  assert.ok(result.report.usage.modelCalls <= 60);
});

test('a resumed attempt reads persisted prior checkpoints and files through real tools', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'resume-work-'));
  try {
    const root = join(directory, 'files');
    const { mkdirSync } = await import('node:fs'); mkdirSync(root);
    writeFileSync(join(root, 'draft.md'), 'Previous saved draft.');
    const previous = new CheckpointStore(`${root}.progress.json`, root, () => {});
    previous.artifact('old-request', 'old-request-write', 'worker-a', 'draft.md');
    previous.note('old-request', 'old-request-write', 'worker-a', 'Draft only.', 'Complete the remaining paragraph.');
    let read = false;
    const result = await runCollaboration(config(), [{ id: 'resumed', prompt: 'Continue the existing draft.' }], { dispatcher: dispatcherAgent, workspaceRoot: root, runDirectory: join(directory, 'run'), runId: 'offline-resume', emit: () => {}, resumeFrom: ['old-request'],
      mockStream: agent => agent.id === dispatcherAgent.id ? script([[call('board_plan', { intent, steps: [], finalAgentId: 'worker-a', reason: 'Resume saved work.' })], 'MOCK planned.']) : script([[call('board_read')], claim, [call('progress_read'), call('workspace_read', { path: 'draft.md' })], context => {
        assert.match(JSON.stringify(toolData(context, 'progress_read')), /Complete the remaining paragraph/);
        assert.match(JSON.stringify(toolData(context, 'workspace_read')), /Previous saved draft/);
        read = true; return 'MOCK prior work inspected; no correctness verdict.';
      }]),
    });
    assert.equal(result.report.status, 'success', result.report.results[0]?.error); assert.ok(read);
    assert.equal(readFileSync(join(root, 'draft.md'), 'utf8'), 'Previous saved draft.');
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('a worker that omits claiming cannot inject a successful root into shared results or memory', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'no-claim-'));
  try {
    const result = await runCollaboration(config(), [{ id: 'no-claim', prompt: 'Answer briefly.' }], { dispatcher: dispatcherAgent, workspaceRoot: join(directory, 'files'), runDirectory: join(directory, 'run'), runId: 'offline-no-claim', emit: () => {},
      mockStream: agent => agent.id === dispatcherAgent.id ? script([[call('board_plan', { intent, steps: [], finalAgentId: 'worker-a', reason: 'Short answer.' })], 'MOCK planned.']) : script(['An unsupported completion.']),
    });
    assert.equal(result.report.status, 'failed'); assert.equal(result.report.results[0]!.status, 'failed');
    assert.match(result.report.results[0]!.error!, /without claiming/);
    assert.equal(result.memory.completedResults().find(result => result.taskId === 'no-claim')!.status, 'failed');
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
