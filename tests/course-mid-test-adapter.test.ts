import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyUsage } from '../src/core/contracts.js';
import { parseConfig, readJson } from '../src/config.js';
import { loadScenarioPack } from '../src/scenarios/pack.js';
import { runScenario } from '../src/scenarios/runner.js';
import { createAdapter } from '../src/strategies/bounty/course-natural/scenario.js';

test('course adapter sees four teacher roles, carries feedback forward and keeps each stage snapshot', async t => {
  const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json');
  const scenario = pack.scenarios[0]!;
  const outputDir = mkdtempSync(join(tmpdir(), 'course-mid-test-'));
  t.after(() => rmSync(outputDir, { recursive: true, force: true }));
  const config = { ...parseConfig(readJson('configs/mock.json')), outputDir, maxTasks: 32, maxModelCalls: 32 };
  const seen = new Map<string, Set<string>>();
  const assignments = JSON.stringify({ work: scenario.agents.slice(1).map(a => ({ actor: a.id, work: a.id })) });
  let revision = false;
  let timedOut = false;
  let reconsidered = false;
  const { report, directory } = await runScenario(config, scenario, createAdapter(), {
    systemId: 'course-test', packId: pack.id, packVersion: pack.version, packSha256: hash, informationCutoff: '2026-11-17',
    protocol: 'mock-plumbing', human: async () => { throw Error('Unexpected human request'); },
    runtimeFactory: tools => ({ async execute(agent, task) {
      const isFirst = task.id.startsWith('task-1-');
      const active = seen.get(isFirst ? 'task-1' : 'task-2') ?? new Set<string>();
      active.add(agent.id);
      seen.set(isFirst ? 'task-1' : 'task-2', active);
      assert.ok(isFirst ? !task.prompt.includes(scenario.stages[1]!.prompt) : task.prompt.includes(scenario.stages[0]!.prompt));
      let answer = 'Work complete.';
      if (task.prompt.startsWith('Propose concrete')) answer = assignments;
      if (isFirst && task.prompt.startsWith('Review the Owner proposal') && !reconsidered) {
        reconsidered = true;
        return { taskId: task.id, agentId: agent.id, status: 'failed', answer: '', error: 'Agent produced no text answer',
          elapsedMs: 0, usage: { ...emptyUsage(), modelCalls: 1 } };
      }
      if (task.prompt.startsWith('Set the actual assignments')) answer = JSON.stringify({
        choice: 'replace', work: [...JSON.parse(assignments).work, { actor: 'release', work: 'Separate publish responsibility' }],
      });
      if (task.prompt.startsWith('Execute your confirmed assignment')) {
        const write = tools.find(tool => tool.name === 'write_artifact')!;
        if (!isFirst) assert.match(task.prompt, /Private feedback.*previous work/);
        if (isFirst && !timedOut) {
          await write.execute('write', { path: 'app.txt', content: 'v1' });
          timedOut = true;
          return { taskId: task.id, agentId: agent.id, status: 'failed', answer: '', error: 'Task timed out', elapsedMs: 0,
            usage: { ...emptyUsage(), modelCalls: 1 } };
        }
        if (isFirst) {
          assert.match(task.prompt, /preserve any usable files/);
          const read = tools.find(tool => tool.name === 'read_artifact')!;
          assert.match(JSON.stringify(await read.execute('read', { path: 'app.txt' })), /v1/);
        } else await write.execute('write', { path: 'app.txt', content: 'v2' });
      }
      if (task.prompt.startsWith('Independently inspect')) answer = JSON.stringify({ issue: isFirst ? 'Clarify the write' : '', author: 'dev' }, null, 2) + '\nQA supplementary notes';
      if (task.prompt.startsWith('Revise your artifact')) revision = true;
      if (task.prompt.startsWith('Recheck the original finding')) assert.equal(revision, true);
      if (task.prompt.startsWith('Produce or integrate')) {
        assert.match(task.prompt, /Separate publish responsibility/);
        assert.match(task.prompt, /Independent review:/);
      }
      return { taskId: task.id, agentId: agent.id, status: 'success', answer, elapsedMs: 0, usage: { ...emptyUsage(), modelCalls: 1 } };
    } }),
  });
  assert.equal(report.execution, 'completed');
  assert.deepEqual([...seen.values()].map(value => [...value].sort()), [scenario.agents.map(a => a.id).sort(), scenario.agents.map(a => a.id).sort()]);
  assert.equal(readFileSync(join(directory, 'stages/task-1/artifacts/app.txt'), 'utf8'), 'v1');
  assert.equal(readFileSync(join(directory, 'stages/task-2/artifacts/app.txt'), 'utf8'), 'v2');
  assert.equal(report.usage.modelCalls, 18);
});

test('Task 2 can use retained software after a failed submission, with bounded public history', async t => {
  const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json');
  const scenario = pack.scenarios[0]!;
  const outputDir = mkdtempSync(join(tmpdir(), 'course-mid-recovery-'));
  t.after(() => rmSync(outputDir, { recursive: true, force: true }));
  const config = { ...parseConfig(readJson('configs/mock.json')), outputDir, maxTasks: 32, maxModelCalls: 32 };
  const assignments = JSON.stringify({ work: scenario.agents.slice(1).map(a => ({ actor: a.id, work: a.id })) });
  const { report } = await runScenario(config, scenario, createAdapter(), {
    systemId: 'course-recovery', packId: pack.id, packVersion: pack.version, packSha256: hash,
    informationCutoff: '2026-11-17', protocol: 'mock-plumbing', historyExcerptChars: 64,
    human: async () => { throw Error('Unexpected human request'); },
    runtimeFactory: tools => ({ async execute(agent, task) {
      const first = task.id.startsWith('task-1-');
      let answer = 'Work complete.';
      if (task.prompt.startsWith('Propose concrete')) {
        answer = assignments;
        if (!first) {
          assert.match(task.prompt, /existing application entry files are app.py/);
          assert.match(task.prompt, /more via read_team_history/);
          const history = tools.find(tool => tool.name === 'read_team_history')!;
          const original = await history.execute('history', { sequence: 1 });
          assert.ok(JSON.stringify(original).includes('double bookings'));
        }
      }
      if (task.prompt.startsWith('Set the actual assignments')) answer = '{"choice":"retain"}';
      if (task.prompt.startsWith('Independently inspect')) answer = '{"issue":"","author":"dev"}';
      if (first && task.prompt.startsWith('Execute your confirmed assignment')) {
        await tools.find(tool => tool.name === 'write_artifact')!.execute('write', { path: 'app.py', content: '# retained booking application fixture' });
        return { taskId: task.id, agentId: agent.id, status: 'failed', answer: '', error: 'Unrelated unit failure',
          elapsedMs: 0, usage: { ...emptyUsage(), modelCalls: 1 } };
      }
      return { taskId: task.id, agentId: agent.id, status: 'success', answer,
        elapsedMs: 0, usage: { ...emptyUsage(), modelCalls: 1 } };
    } }),
  });
  assert.deepEqual(report.stages.map(stage => stage.execution), ['failed', 'completed']);
  assert.ok(report.stages[1]!.artifacts.some(file => file.path === 'app.py'));
});

test('QA runs the saved version of an application module and sees its exact hash', async t => {
  const { scenarioTools } = await import('../src/scenarios/runner.js');
  const { ArtifactWorkspace } = await import('../src/scenarios/workspace.js');
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'course-artifact-module-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const workspace = new ArtifactWorkspace(root);
  const tool = scenarioTools(workspace, async () => '', 2400, true).find(t => t.name === 'run_artifact_js')!;
  for (const factor of [2, 3]) {
    workspace.write('rules.mjs', `export function solve(n) { return n * ${factor}; }`);
    const reply = await tool.execute('check', { path: 'rules.mjs', inputs: [4] });
    const payload = reply.content[0];
    assert.ok(payload?.type === 'text');
    const observed = JSON.parse(payload.text);
    assert.equal(observed.sha256, workspace.list()[0]!.sha256);
    assert.deepEqual(observed.cases, [{ ok: true, value: 4 * factor }]);
  }
});

test('scenario file excerpts retain the artifact version and reconstruct a long input', async t => {
  const { scenarioTools } = await import('../src/scenarios/runner.js');
  const { ArtifactWorkspace } = await import('../src/scenarios/workspace.js');
  const root = mkdtempSync(join(tmpdir(), 'course-mid-excerpts-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const workspace = new ArtifactWorkspace(root);
  const source = 'long HTML fixture\n'.repeat(2000) + 'final evidence';
  workspace.write('source.html', source);
  const tool = scenarioTools(workspace, async () => '', 6000).find(tool => tool.name === 'read_artifact')!;
  let offset: number | null = 0;
  let combined = '';
  while (offset !== null) {
    const reply = await tool.execute('read', { path: 'source.html', offset });
    const chunk = JSON.parse((reply.content[0] as { text: string }).text);
    assert.equal(chunk.sha256, workspace.list()[0]!.sha256);
    assert.equal(chunk.offset, offset);
    assert.ok(chunk.content.length <= 6000);
    combined += chunk.content;
    offset = chunk.nextOffset;
  }
  assert.equal(combined, source);
  const find = scenarioTools(workspace, async () => '', 6000).find(tool => tool.name === 'find_in_artifact')!;
  const match = await find.execute('find', { path: 'source.html', query: 'final evidence' });
  const found = JSON.parse((match.content[0] as { text: string }).text);
  assert.equal(found.sha256, workspace.list()[0]!.sha256);
  assert.equal(found.matches[0].offset, source.indexOf('final evidence'));
  assert.equal(found.nextOffset, null);
  workspace.write('notes.md', 'Independent notes');
  const batch = scenarioTools(workspace, async () => '', 6000).find(tool => tool.name === 'read_artifact_batch')!;
  const excerpts = [{ path: 'source.html', offset: 0 }, { path: 'source.html', offset: 6000 }, { path: 'notes.md' }];
  const answer = await batch.execute('batch', { excerpts });
  const parsed = JSON.parse((answer.content[0] as { text: string }).text);
  assert.deepEqual(parsed, await Promise.all(excerpts.map(async excerpt => {
    const single = await tool.execute('single', excerpt);
    return JSON.parse((single.content[0] as { text: string }).text);
  })));
  await assert.rejects(batch.execute('overflow', { excerpts: [...excerpts, ...excerpts] }), /one to four/);
});

test('blocking corrections and integration can use closeout resources without consuming the Owner reserve', async () => {
  const { stageWorkPhase, stageReserve } = await import('../src/strategies/bounty/course-natural/stage-budget.js');
  const limits = { closeReserveCalls: 22, closeReserveMs: 240_000, ownerReserveCalls: 6, ownerReserveMs: 90_000 };
  for (const prompt of ['Revise your artifact to resolve overlap', 'Recheck the original finding', 'Produce or integrate your own required deliverables']) {
    assert.deepEqual(stageReserve(stageWorkPhase(prompt), limits), { calls: 6, ms: 90_000 });
  }
  assert.deepEqual(stageReserve(stageWorkPhase('Inspect the actual workspace and submit'), limits), { calls: 0, ms: 0 });
  assert.deepEqual(stageReserve(stageWorkPhase('Execute your confirmed assignment'), limits), { calls: 22, ms: 240_000 });
});

test('shared stage calls advance through production, closure and owner reserves', async () => {
  const { stageCallsAvailable } = await import('../src/strategies/bounty/course-natural/stage-budget.js');
  assert.equal(stageCallsAvailable(56, 11, 22, 112, 11), 23);
  assert.equal(stageCallsAvailable(56, 34, 22, 112, 34), 0);
  assert.equal(stageCallsAvailable(56, 34, 6, 112, 34), 16);
  assert.equal(stageCallsAvailable(56, 50, 6, 112, 50), 0);
  assert.equal(stageCallsAvailable(56, 50, 0, 112, 50), 6);
  assert.equal(stageCallsAvailable(56, 56, 0, 112, 56), 0);
  assert.equal(stageCallsAvailable(56, 50, 0, 112, 111), 1);
});

test('final QA receives the integration file changes and Owner waits for its receipt', async t => {
  const { ArtifactWorkspace } = await import('../src/scenarios/workspace.js');
  const { pack } = loadScenarioPack('benchmarks/mid-test/pack.json');
  const scenario = pack.scenarios[0]!;
  const root = mkdtempSync(join(tmpdir(), 'course-final-review-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const workspace = new ArtifactWorkspace(root);
  workspace.write('app.py', '# booking application');
  workspace.write('usage.md', 'draft usage');
  const assignments = JSON.stringify({ work: scenario.agents.slice(1).map(a => ({ actor: a.id, work: a.id })) });
  let finalReview = false;
  let submitted = false;
  await createAdapter({ requireReceipts: true }).runStage({
    stage: scenario.stages[0]!, agents: scenario.agents, history: [], workspace,
    askHuman: async () => { throw Error('Unexpected question'); },
    execute: async (actor, prompt) => {
      let answer = 'Done';
      if (prompt.startsWith('Propose concrete')) answer = assignments;
      if (prompt.startsWith('Set the actual assignments')) answer = '{"choice":"retain"}';
      if (prompt.startsWith('Independently inspect')) answer = '{"issue":"","author":"dev","evidence":"Booking verified."}';
      if (prompt.startsWith('Produce or integrate')) {
        workspace.write('usage.md', 'reviewed instructions');
        workspace.write('release.md', 'release instructions');
      }
      if (prompt.startsWith('Independently check final integrated')) {
        assert.match(prompt, /Actual integration changes: .*release\.md.*usage\.md/);
        assert.doesNotMatch(prompt, /Actual integration changes: .*app\.py/);
        assert.match(prompt, /Booking verified/);
        finalReview = true;
        answer = '{"passed":true,"evidence":"Integration files checked."}';
      }
      if (prompt.startsWith('Inspect the actual workspace')) {
        assert.ok(finalReview);
        submitted = true;
      }
      return { taskId: 'fixture', agentId: actor, status: 'success', answer,
        completedBy: 'work_unit_service', elapsedMs: 0, usage: emptyUsage() };
    },
  });
  assert.ok(submitted);
});
