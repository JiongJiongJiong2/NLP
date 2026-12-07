import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { emptyUsage, type AgentDefinition, type StrategyContext } from '../src/core/contracts.js';
import { FusionReviewLedger } from '../src/collaboration/fusion-review.js';
import { createPlannedBlackboardSystem } from '../src/strategies/soleil/blackboard/planned.js';
import { dispatcherAgent } from '../src/strategies/soleil/blackboard/system.js';

type Case = { issue: boolean; enoughBudget: boolean; fix: boolean; recordOnly?: boolean; failFirstCheck?: boolean };

// Offline scheduler fixture. Runs real board grants and file tools with deterministic worker responses.
async function exercise(options: Case) {
  const workspace = mkdtempSync(join(tmpdir(), 'fusion-schedule-'));
  const root = { id: 'fixture', prompt: 'Revise a synthetic label.' };
  const writer: AgentDefinition = { id: 'fixture-writer', systemPrompt: '', capabilities: [] };
  const reviewer: AgentDefinition = { id: 'fixture-reviewer', systemPrompt: '', capabilities: [] };
  const ledger = new FusionReviewLedger(path => readFileSync(join(workspace, path)), () => {});
  const system = createPlannedBlackboardSystem([root], () => {}, dispatcherAgent, workspace, ledger);
  const calls: { taskId: string; agentId: string }[] = [];
  const limit = options.enoughBudget ? 96 : 24;
  let used = 0;
  const artifact = 'labels.txt';
  const context: StrategyContext = {
    tasks: [root], agents: [dispatcherAgent, writer, reviewer], emit: () => {},
    ...(options.recordOnly ? {} : { getBudget: () => ({ maxModelCalls: limit, usedModelCalls: used, remainingModelCalls: limit - used, remainingTasks: 30 - calls.length }) }),
    execute: async (task, agent, limits) => {
      calls.push({ taskId: task.id, agentId: agent.id });
      const boardTools = system.createTools(agent, task);
      const reviewTools = ledger.toolsFor(agent.id, task.id, () => system.guardWork(agent, task));
      const call = (tools: AgentTool[], name: string, params: Record<string, unknown>) => {
        const tool = tools.find(t => t.name === name);
        assert.ok(tool, `Missing ${name} during ${task.id}`);
        return tool.execute(`${task.id}/${name}`, params);
      };
      const recordWrite = async (content: string) => {
        await call(boardTools, 'workspace_write', { path: artifact, content });
        assert.ok(ledger.recordWrite({ agentId: agent.id, taskId: task.id, toolCallId: `${task.id}/workspace_write`, tool: 'workspace_write', artifact }, content));
      };
      const recordRead = async () => {
        const result = await call(boardTools, 'workspace_read', { path: artifact });
        const block = result.content[0];
        assert.ok(block?.type === 'text');
        const { content } = JSON.parse(block.text) as { content: string };
        assert.ok(ledger.recordObservation({ agentId: agent.id, taskId: task.id, toolCallId: `${task.id}/workspace_read`,
          tool: 'workspace_read', artifact, sha256: createHash('sha256').update(content).digest('hex'), observed: content }));
      };
      let modelCalls = 3;
      if (agent.id === dispatcherAgent.id) {
        await call(boardTools, 'board_plan', { steps: [
          { id: 'draft', agentId: writer.id, prompt: 'Write a synthetic label.', reason: 'Author fixture.', dependsOn: [] },
          { id: 'inspect', agentId: reviewer.id, prompt: 'Inspect the synthetic label.', reason: 'Independent fixture reviewer.', dependsOn: ['draft'] },
        ], finalAgentId: writer.id, reason: 'Summarize the fixture.' });
      } else {
        await call(boardTools, 'board_bid', { score: 1, reason: 'Assigned fixture role.' });
        await call(boardTools, 'board_claim', {});
        if (task.id === 'fixture-draft') {
          modelCalls = 8;
          await recordWrite('old label');
        }
        if (task.id === 'fixture-inspect') {
          modelCalls = 6;
          if (options.issue) {
            await recordRead();
            await call(reviewTools, 'review_issue', { artifact, finding: 'The fixture label is outdated.' });
          }
        }
        if (task.id.startsWith('fixture:repair') && options.fix) {
          await recordWrite('updated label ' + task.id);
          await call(reviewTools, 'review_fixed', { findingId: 'review-1', change: 'Updated the fixture label.' });
        }
        if (task.id.startsWith('fixture:recheck')) {
          await recordRead();
          const passed = !options.failFirstCheck || task.id !== 'fixture:recheck';
          await call(reviewTools, 'review_recheck', { findingId: 'review-1', finding: 'Observed updated label.', passed });
        }
      }
      assert.ok(modelCalls <= (limits?.maxModelCalls ?? Infinity));
      if (!options.recordOnly) assert.ok(used + modelCalls <= limit - (limits?.reserveModelCalls ?? 0), 'Fixture call exceeded the assigned partition');
      used += modelCalls;
      return { taskId: task.id, agentId: agent.id, status: 'success', answer: 'Fixture complete.', usage: { ...emptyUsage(), modelCalls }, elapsedMs: 0 };
    },
  };
  try {
    const [result] = await system.strategy.run(context);
    assert.equal(result?.status, 'success');
    return { calls, findings: ledger.list() };
  } finally { rmSync(workspace, { recursive: true, force: true }); }
}

test('scheduler returns a finding to its writer then its original reviewer before delivery', async () => {
  const { calls, findings } = await exercise({ issue: true, enoughBudget: true, fix: true });
  assert.deepEqual(calls.map(c => [c.taskId, c.agentId]), [
    ['fixture-plan', dispatcherAgent.id], ['fixture-draft', 'fixture-writer'], ['fixture-inspect', 'fixture-reviewer'],
    ['fixture:repair', 'fixture-writer'], ['fixture:recheck', 'fixture-reviewer'], ['fixture', 'fixture-writer'],
  ]);
  assert.equal(findings[0]?.status, 'verified');
});

test('empty findings and insufficient budget keep the original four executions', async () => {
  for (const [issue, enoughBudget] of [[false, true], [true, false]] as const) {
    const { calls, findings } = await exercise({ issue, enoughBudget, fix: true });
    assert.deepEqual(calls.map(c => c.taskId), ['fixture-plan', 'fixture-draft', 'fixture-inspect', 'fixture']);
    assert.deepEqual(findings.map(f => f.status), issue ? ['open'] : []);
  }
});

test('without a recorded repair the original reviewer never receives a recheck call', async () => {
  const { calls, findings } = await exercise({ issue: true, enoughBudget: true, fix: false });
  assert.deepEqual(calls.map(c => c.taskId), ['fixture-plan', 'fixture-draft', 'fixture-inspect', 'fixture:repair', 'fixture']);
  assert.equal(findings[0]?.status, 'open');
});

test('record-only review schedules new failure evidence and stops when the author reports no change', async () => {
  for (const fix of [true, false]) {
    const { calls, findings } = await exercise({ issue: true, enoughBudget: false, recordOnly: true, failFirstCheck: true, fix });
    assert.equal(findings[0]?.status, fix ? 'verified' : 'open');
    assert.deepEqual(calls.filter(c => c.taskId.includes(':')).map(c => c.taskId), fix
      ? ['fixture:repair', 'fixture:recheck', 'fixture:repair-2', 'fixture:recheck-2'] : ['fixture:repair']);
  }
});
