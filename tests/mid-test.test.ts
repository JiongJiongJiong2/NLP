import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseConfig, readJson, PiRuntime, runExperiment, type AgentDefinition, type Task } from '../src/index.js';
import { compilePlan, createPlannedBlackboardSystem, type WorkPlan } from '../src/strategies/soleil/blackboard/planned.js';
import { readScenario, runScenario, scenarioTeam } from '../evaluation/mid-test/run.js';
import { createResearchTools } from '../evaluation/mid-test/tools.js';

const workers: AgentDefinition[] = ['dev', 'qa', 'release'].map((id) => ({ id, capabilities: ['text', 'analysis'], systemPrompt: `Role: ${id}` }));
const dispatcher: AgentDefinition = { id: 'lead', capabilities: ['dispatch'], systemPrompt: 'Publish plans and explicit assignments.' };
const proposal: WorkPlan = { steps: [
  { id: 'build', agentId: 'dev', prompt: 'Build artifact.', reason: 'Developer owns implementation.', dependsOn: [] },
  { id: 'review', agentId: 'qa', prompt: 'Inspect artifact.', reason: 'QA reviews independently.', dependsOn: ['build'] },
], finalAgentId: 'release', reason: 'Release delivers the final output.' };

test('model plans reject invented workers, cycles and missing dependencies before execution', () => {
  const root = { id: 'task-1', prompt: 'Build a booking tool.' };
  const valid = compilePlan(root, proposal, workers);
  assert.equal(valid.at(-1)!.id, root.id);
  assert.equal(valid.at(-1)!.agentId, 'release');
  assert.deepEqual(valid.at(-1)!.dependsOn, ['task-1-build', 'task-1-review']);
  assert.throws(() => compilePlan({ ...root, requiredCapabilities: ['unregistered-capability'] }, proposal, workers), /lacks required capabilities/);
  assert.throws(() => compilePlan({ ...root, agentId: 'qa' }, proposal, workers), /explicitly requested/);
  assert.throws(() => compilePlan(root, { ...proposal, finalAgentId: 'invented' }, workers), /Final worker/);
  assert.throws(() => compilePlan(root, { ...proposal, steps: [{ ...proposal.steps[0]!, dependsOn: ['missing'] }] }, workers), /Unknown plan dependency/);
  assert.throws(() => compilePlan(root, { ...proposal, steps: [{ ...proposal.steps[0]!, dependsOn: ['review'] }, proposal.steps[1]!] }, workers), /cycle/i);
});

test('planned board charges planning and routes two consecutive tasks through shared results', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'mid-test-plan-'));
  try {
    const roots: Task[] = [{ id: 'task-1', prompt: 'MOCK first task' }, { id: 'task-2', prompt: 'MOCK extend previous work', dependsOn: ['task-1'] }];
    const config = parseConfig(readJson('configs/mock.json'), {}); config.agents = [...workers, dispatcher]; config.maxTasks = 40; config.maxModelCalls = 100;
    const events: string[] = [];
    const emit = (type: string) => events.push(type);
    const system = createPlannedBlackboardSystem(roots, emit, dispatcher, directory);
    const runtime = new PiRuntime(config.runtime, { createTools: system.createTools, createMockStream: system.createMockStream });
    const report = await runExperiment(config, roots, runtime, emit, { strategy: system.strategy });
    assert.equal(report.status, 'success', report.results[0]?.error);
    assert.equal(report.results.length, 2);
    assert.equal(system.boards.length, 2);
    assert.deepEqual(system.boards[0]!.board.tasks.map((entry) => entry.assignedAgentId), ['dev', 'qa', 'release', 'release']);
    assert.ok(events.includes('member.soleil.blackboard.plan_published'));
    assert.ok(report.usage.modelCalls > report.results.reduce((sum, item) => sum + item.usage.modelCalls, 0));
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('dataset reader preserves original role prompts and both task requests', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mid-test-dataset-'));
  try {
    writeFileSync(join(directory, '01_role_initialization.md'), ['lead', 'dev', 'qa', 'release'].map((id) => `## ${id} (${id})\n\n\`\`\`text\nOriginal ${id} prompt.\n\`\`\`\n`).join('\n'));
    writeFileSync(join(directory, '02_task_1.md'), '```text\nFirst request.\n```');
    writeFileSync(join(directory, '03_task_2.md'), '```text\nSecond request.\n```');
    const scenario = readScenario(directory);
    assert.deepEqual(scenario.requests, ['First request.', 'Second request.']);
    assert.equal(scenario.roles.length, 4);
    assert.equal(scenarioTeam(scenario).dispatcher.id, 'lead');
    assert.match(scenarioTeam(scenario).agents[0]!.systemPrompt, /Original dev prompt/);
    assert.equal(Object.keys(scenario.sourceHashes).length, 3);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('only the software dashboard requires a successful first task', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'mid-test-continuation-'));
  try {
    for (const scenarioId of ['scenario_1_software', 'scenario_2_newsroom', 'scenario_3_securities_fund']) {
      const parent = join(directory, scenarioId);
      mkdirSync(join(parent, 'artifacts'), { recursive: true });
      const scenario = {
        id: scenarioId, directory: parent, requests: ['First request.', 'Second request.'], sourceHashes: {},
        roles: ['lead', 'dev', 'qa', 'release'].map(id => ({ id, title: id, prompt: `Role: ${id}` })),
      };
      const first = await runScenario(scenario, 'mock', directory);
      const roots = readJson(join(first.artifacts, 'tasks.json')) as Task[];
      const software = scenarioId.startsWith('scenario_1_');
      assert.deepEqual(roots[1]?.dependsOn, software ? ['task-1'] : undefined);

      const results = [{ taskId: 'task-1', status: 'failed' }];
      writeFileSync(join(parent, 'summary.json'), JSON.stringify({ scenario: scenarioId, results }));
      writeFileSync(join(parent, 'report.json'), JSON.stringify({ results }));
      writeFileSync(join(parent, 'artifacts', 'notes.md'), 'Prior workspace material');
      const entry = { id: 'test-note', scope: 'shared', content: 'Prior team note', sourceTaskIds: ['task-1'] };
      writeFileSync(join(parent, 'artifacts.memory.json'), JSON.stringify({ version: 1, entries: [entry], results: [] }));
      const continued = runScenario(scenario, 'mock', directory, undefined, parent, 2);
      if (software) {
        await assert.rejects(continued, /requires a successful Task 1/);
      } else {
        const second = await continued;
        assert.deepEqual(second.results.map(result => [result.taskId, result.status]), [['task-2', 'success']]);
        assert.equal(readFileSync(join(second.artifacts, 'artifacts', 'notes.md'), 'utf8'), 'Prior workspace material');
        assert.match(readFileSync(join(second.artifacts, 'effective-tasks.json'), 'utf8'), /Prior team note/);
      }
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('artifact validation detects JavaScript syntax errors without executing scripts', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'mid-test-artifact-'));
  try {
    mkdirSync(join(directory, 'files'));
    writeFileSync(join(directory, 'files', 'index.html'), '<script>throw new Error("must never execute");</script><script>const x = ;</script>');
    const tools = createResearchTools(join(directory, 'files'), join(directory, 'research.jsonl'), false, () => {});
    const result = await tools.find((tool) => tool.name === 'artifact_check')!.execute('check', { path: 'index.html' });
    const content = result.content[0]; assert.ok(content?.type === 'text');
    const parsed = JSON.parse(content.text);
    assert.equal(parsed.inlineScriptsChecked, 2); assert.equal(parsed.syntaxErrors.length, 1); assert.equal(parsed.browserBehaviorTested, false);
    await assert.rejects(tools.find((tool) => tool.name === 'artifact_check')!.execute('bad', { path: '../research.jsonl' }), /inside workspace/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
