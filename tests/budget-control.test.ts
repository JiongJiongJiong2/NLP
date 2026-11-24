import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAssistantMessageEventStream } from '@mariozechner/pi-ai';
import { emptyUsage, parseConfig, readJson, PiRuntime, runExperiment, type AgentRuntime, type CollaborationStrategy, type RunConfig } from '../src/index.js';
import { createPlannedBlackboardSystem } from '../src/strategies/soleil/blackboard/planned.js';
import { createBlackboardSystem, dispatcherAgent } from '../src/strategies/soleil/blackboard/system.js';
import { createBoardMockStream } from '../src/strategies/soleil/blackboard/mock.js';

const root = { id: 'root', prompt: 'Complete the task.' };
const config = (): RunConfig => parseConfig(readJson('configs/mock.json'), {});
const noOp = () => {};
const consumeGrant: AgentRuntime = { async execute(agent, task, context) {
  return { taskId: task.id, agentId: agent.id, status: 'success', answer: 'Completed.', elapsedMs: 0,
    usage: { ...emptyUsage(), modelCalls: context.maxModelCalls ?? 1 } };
} };

test('run gateway enforces stage reservations, retains snapshots and releases unused budget', async () => {
  const cfg = config(); cfg.maxModelCalls = 6;
  const grants: number[] = [];
  const runtime: AgentRuntime = { async execute(agent, task, context) {
    grants.push(context.maxModelCalls!); return consumeGrant.execute(agent, task, context);
  } };
  const strategy: CollaborationStrategy = { id: 'reservation-test', async run(context) {
    const before = context.getBudget!();
    assert.ok(Object.isFrozen(before));
    const limits = { maxModelCalls: 2, reserveModelCalls: 4, phase: 'work' };
    const work = context.execute({ id: 'work', prompt: 'Build.' }, context.agents[0]!, limits);
    limits.reserveModelCalls = 0; // A queued grant must not be mutable by its caller.
    await work;
    assert.equal(before.remainingModelCalls, 6);
    assert.equal(context.getBudget!().remainingModelCalls, 4);
    await context.execute({ id: 'review', prompt: 'Review.' }, context.agents[1]!, { maxModelCalls: 2, reserveModelCalls: 2, phase: 'review' });
    return [await context.execute(root, context.agents[2]!, { maxModelCalls: 2, phase: 'delivery' })];
  } };
  const report = await runExperiment(cfg, [root], runtime, noOp, { strategy });
  assert.equal(report.status, 'success'); assert.deepEqual(grants, [2, 2, 2]); assert.equal(report.usage.modelCalls, 6);
});

test('reserved calls cannot be consumed and larger stage requests cannot raise original limits', async () => {
  const cfg = config(); cfg.maxModelCalls = 10;
  let calls = 0;
  const runtime: AgentRuntime = { async execute(agent, task, context) { calls++; return consumeGrant.execute(agent, task, context); } };
  const strategy: CollaborationStrategy = { id: 'reserved-test', async run(context) {
    const blocked = await context.execute({ id: 'blocked', prompt: 'Optional work.' }, context.agents[0]!, { reserveModelCalls: 10 });
    assert.equal(blocked.status, 'failed'); assert.match(blocked.error!, /reserved/);
    return [await context.execute(root, context.agents[0]!, { maxModelCalls: 1000 })];
  } };
  const report = await runExperiment(cfg, [root], runtime, noOp, { strategy });
  assert.equal(report.status, 'success'); assert.equal(calls, 1); assert.equal(report.usage.modelCalls, cfg.runtime.maxTurns);
});

test('concurrent stage requests serialize reservations at the gateway', async () => {
  const cfg = config(); cfg.maxModelCalls = 8;
  const strategy: CollaborationStrategy = { id: 'concurrent-reservations', async run(context) {
    await Promise.all(['a', 'b'].map((id) => context.execute({ id, prompt: id }, context.agents[0]!, { maxModelCalls: 3, reserveModelCalls: 2 })));
    assert.equal(context.getBudget!().remainingModelCalls, 2);
    return [await context.execute(root, context.agents[0]!)];
  } };
  const report = await runExperiment(cfg, [root], consumeGrant, noOp, { strategy });
  assert.equal(report.status, 'success'); assert.equal(report.usage.modelCalls, 8);
});

test('a runtime that consumes reserved calls fails and retains its actual usage', async () => {
  const cfg = config(); cfg.maxModelCalls = 6;
  const runtime: AgentRuntime = { async execute(agent, task, context) {
    const result = await consumeGrant.execute(agent, task, context);
    result.usage.modelCalls++; return result;
  } };
  const strategy: CollaborationStrategy = { id: 'overrun-reservation', async run(context) {
    return [await context.execute(root, context.agents[0]!, { reserveModelCalls: 4 })];
  } };
  const report = await runExperiment(cfg, [root], runtime, noOp, { strategy });
  assert.equal(report.status, 'failed'); assert.match(report.results[0]!.error!, /exceeded/); assert.equal(report.usage.modelCalls, 3);
});

test('invalid per-execution limits fail before any model call', async () => {
  const strategy: CollaborationStrategy = { id: 'invalid-limits', async run(context) {
    assert.throws(() => context.execute(root, context.agents[0]!, { maxModelCalls: 0 }), /positive integer/);
    assert.throws(() => context.execute(root, context.agents[0]!, { reserveModelCalls: -1 }), /non-negative/);
    return [await context.execute(root, context.agents[0]!, { maxModelCalls: 1 })];
  } };
  const report = await runExperiment(config(), [root], consumeGrant, noOp, { strategy });
  assert.equal(report.status, 'success'); assert.equal(report.usage.modelCalls, 1);
});

async function plannedRun(greedy = false) {
  const directory = mkdtempSync(join(tmpdir(), 'planned-budget-'));
  try {
    const cfg = config(); cfg.agents.push(structuredClone(dispatcherAgent));
    cfg.maxModelCalls = 100; cfg.maxTasks = 40; cfg.runtime.maxTurns = 24; cfg.runtime.timeoutMs = 180000;
    const roots = [{ id: 'first', prompt: 'First task.' }, { id: 'second', prompt: 'Extend it.', dependsOn: ['first'] }];
    const events: { type: string; data: Record<string, unknown>; taskId?: string }[] = [];
    const emit = (type: string, data: Record<string, unknown>, scope?: { taskId?: string }) => events.push({ type, data, ...scope });
    const system = createPlannedBlackboardSystem(roots, emit, dispatcherAgent, directory);
    let greedyCalls = 0;
    const runtime = new PiRuntime(cfg.runtime, { createTools: system.createTools, completeAfterTool: system.completeAfterTool, createMockStream: (agent, task) => {
      const base = system.createMockStream(agent, task); let turn = 0;
      return async (...args) => {
        turn++; const response = await base(...args);
        if (!greedy || task.id !== 'first-step-0' || turn < 4 || turn >= greedyCalls) return response;
        const previous = await response.result();
        const message = { ...previous, stopReason: 'toolUse' as const,
          content: [{ type: 'toolCall' as const, id: `extra-${turn}`, name: 'text_stats', arguments: { text: 'optional repeated work' } }] };
        const stream = createAssistantMessageEventStream(); stream.push({ type: 'start', partial: message });
        stream.push({ type: 'done', reason: 'toolUse', message }); stream.end(); return stream;
      };
    } });
    const observed: AgentRuntime = { async execute(agent, task, context) {
      if (task.id === 'first-step-0') greedyCalls = Math.min(cfg.runtime.maxTurns, context.maxModelCalls!);
      return runtime.execute(agent, task, context);
    } };
    const report = await runExperiment(cfg, roots, observed, emit, { strategy: system.strategy });
    assert.equal(cfg.maxModelCalls, 100); assert.equal(cfg.runtime.maxTurns, 24); assert.equal(cfg.runtime.timeoutMs, 180000);
    return { report, events, boards: system.boards };
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

test('validated plans reuse assignments while every worker still bids, claims and posts', async () => {
  const { report, events, boards } = await plannedRun();
  assert.equal(report.status, 'success', report.results[0]?.error);
  assert.equal(report.usage.modelCalls, 36); // Two roots no longer spend a planning response on an acknowledgment.
  assert.equal(boards.length, 2);
  for (const group of boards) for (const entry of group.board.tasks) {
    assert.equal(entry.bids.length, 1); assert.ok(entry.bids[0]!.score > 0);
    assert.equal(entry.ownerAgentId, entry.assignedAgentId); assert.equal(entry.status, 'success');
  }
  assert.equal(events.filter((event) => event.type.endsWith('.plan_assignments_reused')).length, 2);
  const partitions = events.filter((event) => event.type.endsWith('.budget_partitioned'));
  assert.equal(partitions[0]!.data.rootModelCalls, 50);
  assert.equal(partitions[1]!.data.rootModelCalls, 82); // Unspent first-task budget is available to the second task.
});

test('a greedy first worker cannot take the later delivery and next-root reserves', async () => {
  const { report, events } = await plannedRun(true);
  assert.equal(report.status, 'success', report.results[0]?.error);
  assert.equal(report.usage.modelCalls, 56);
  for (const id of ['first', 'second']) {
    const delivery = events.find((event) => event.type === 'task.started' && event.taskId === id)!;
    assert.ok(Number(delivery.data.remainingModelCalls) >= 6);
  }
  assert.ok(report.usage.modelCalls <= 100);
});

test('combined worker execution still rejects abstention and invalid dispatcher assignments', async () => {
  for (const invalidAssignment of [false, true]) {
    const cfg = config(); cfg.agents.push(structuredClone(dispatcherAgent));
    const system = createBlackboardSystem([root], noOp, dispatcherAgent.id, { combinedAssessment: true,
      plannedAssignments: [{ taskId: root.id, agentId: invalidAssignment ? 'unknown' : 'worker-a', reason: 'Validated role decision.' }] });
    const runtime = new PiRuntime(cfg.runtime, { createTools: system.createTools,
      createMockStream: (agent, task) => createBoardMockStream(system.board, task, agent.id, () => 0, true) });
    const report = await runExperiment(cfg, [root], runtime, noOp, { strategy: system.strategy });
    assert.equal(report.status, 'failed'); assert.equal(system.board.entry(root.id).ownerAgentId, undefined);
    if (invalidAssignment) assert.equal(report.usage.modelCalls, 0);
  }
});
