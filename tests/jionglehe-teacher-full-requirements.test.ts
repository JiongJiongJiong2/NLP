import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { loadScenarioPack } from '../src/scenarios/pack.js';
import { AgentToolEvidence, type AgentToolReceipt } from '../src/strategies/jionglehe/teacher-full/runtime.js';
import { currentRequirements, missingAgentTestActions, type TeacherScenarioId } from '../src/strategies/jionglehe/teacher-full/requirements.js';

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'teacher-action-requirements-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const evidence = new AgentToolEvidence(root);
  const receipt = (agentId: string, toolName: string, details: Record<string, unknown>, stageId = 'task-1') => evidence.add({
    agentId, taskId: stageId + '-1', stageId, orderId: 'actual-agent-order', mode: 'work', toolName,
    arguments: { fixture: 'MOCK tool-receipt plumbing; not a teacher result' }, result: { details },
  });
  const execution = (agentId: string, stageId = 'task-1') => receipt(agentId, 'sandbox_exec', { exitCode: 0, timedOut: false, stdout: 'MOCK observed calculation' }, stageId);
  const browser = (agentId: string, stageId = 'task-1') => receipt(agentId, 'browser_run', { agentId, execution: 'completed', assertions: 2, passed: true }, stageId);
  return { receipt, execution, browser };
}

test('the six original teacher stages expose independent requirement copies for their exact domains', () => {
  const pack = loadScenarioPack('benchmarks/mid-test/pack.json').pack;
  assert.deepEqual(pack.scenarios.map(scenario => scenario.id), ['software', 'newsroom', 'fund']);
  const counts: number[] = [];
  for (const scenario of pack.scenarios) {
    assert.equal(scenario.agents.length, 4); assert.equal(scenario.stages.length, 2);
    for (const stage of scenario.stages) {
      const requirements = currentRequirements(scenario.id as TeacherScenarioId, stage.id);
      assert.equal(new Set(requirements.map(requirement => requirement.id)).size, requirements.length);
      counts.push(requirements.length);
      requirements[0]!.description = 'mutated fixture copy';
      assert.notEqual(currentRequirements(scenario.id as TeacherScenarioId, stage.id)[0]!.description, 'mutated fixture copy');
    }
  }
  assert.deepEqual(counts, [6, 8, 5, 5, 6, 5]);
  assert.throws(() => currentRequirements('unknown' as TeacherScenarioId, 'task-1'), /Unknown/);
  assert.throws(() => missingAgentTestActions('software', 'task-3', []), /Unknown/);
});

test('software requires actual QA execution and passing browser assertions with complete Agent scope', t => {
  const f = fixture(t); const execute = f.execution('qa'); const browser = f.browser('qa');
  assert.deepEqual(missingAgentTestActions('software', 'task-1', [execute, browser]), []);
  for (const altered of [
    { ...browser, id: '' }, { ...browser, taskId: '' }, { ...browser, orderId: undefined },
    { ...browser, agentId: 'host' }, { ...browser, agentId: 'not-an-original-role' },
    { ...browser, mode: 'plan' as const }, { ...browser, stageId: 'task-2' },
    { ...browser, result: { details: { agentId: 'host', execution: 'completed', assertions: 1, passed: true } } },
    f.receipt('qa', 'browser_run', { agentId: 'qa', execution: 'completed', assertions: 0, passed: null }),
    f.receipt('qa', 'browser_run', { agentId: 'qa', execution: 'failed', assertions: 1, passed: false }),
    f.receipt('qa', 'browser_run', { agentId: 'qa', execution: 'failed', assertions: 1, passed: true }),
  ]) {
    assert.ok(missingAgentTestActions('software', 'task-1', [execute, altered]).length > 0);
  }
  for (const altered of [
    f.receipt('qa', 'sandbox_exec', { exitCode: 1, timedOut: false }),
    f.receipt('qa', 'sandbox_exec', { exitCode: 0, timedOut: true }),
    { ...execute, error: 'tool did not actually finish' },
  ]) assert.ok(missingAgentTestActions('software', 'task-1', [altered, browser]).length > 0);
  assert.ok(missingAgentTestActions('software', 'task-2', [execute, browser]).length > 0);
  assert.deepEqual(missingAgentTestActions('software', 'task-1', [{ ...execute, mode: 'review' }, browser]), []);
});

test('news requires the original fact-checker to fetch actual source text for the current stage', t => {
  const f = fixture(t);
  const actual = f.receipt('fact_checker', 'fetch_source', { ok: true, text: 'MOCK source fixture content' });
  assert.deepEqual(missingAgentTestActions('newsroom', 'task-1', [actual]), []);
  for (const altered of [
    { ...actual, agentId: 'host' }, { ...actual, agentId: 'reporter' }, { ...actual, taskId: '' },
    f.receipt('fact_checker', 'fetch_source', { ok: false, text: 'MOCK failed source' }),
    f.receipt('fact_checker', 'fetch_source', { ok: true, text: '' }),
  ]) assert.ok(missingAgentTestActions('newsroom', 'task-1', [altered]).length > 0);
  assert.ok(missingAgentTestActions('newsroom', 'task-2', [actual]).length > 0);
});

test('fund uses risk execution for allocation and only original fund Agents for slide-browser evidence', t => {
  const f = fixture(t);
  assert.deepEqual(missingAgentTestActions('fund', 'task-1', [f.execution('risk')]), []);
  assert.ok(missingAgentTestActions('fund', 'task-1', [f.execution('research')]).length > 0);
  for (const actor of ['fund_manager', 'research', 'risk', 'marketing']) {
    assert.deepEqual(missingAgentTestActions('fund', 'task-2', [f.browser(actor, 'task-2')]), []);
  }
  for (const actor of ['host', 'qa', 'fact_checker', 'fake-reviewer']) {
    assert.ok(missingAgentTestActions('fund', 'task-2', [f.browser(actor, 'task-2')]).length > 0);
  }
  const missingScope = { ...f.browser('risk', 'task-2'), taskId: '', orderId: undefined } as AgentToolReceipt;
  assert.ok(missingAgentTestActions('fund', 'task-2', [missingScope]).length > 0);
});
