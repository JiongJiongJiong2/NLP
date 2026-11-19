import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import { bookingCase, readQaFinding, softwareEvidence } from '../src/strategies/mediator/software-review.js';
import { parsePosition } from '../src/strategies/mediator/strategy.js';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAdapter } from '../examples/scenario-mediator-v3.js';
import { emptyUsage, type AgentRuntime } from '../src/core/contracts.js';
import { parseConfig, readJson } from '../src/config.js';
import { loadScenarioPack } from '../src/scenarios/pack.js';
import { runScenario } from '../src/scenarios/runner.js';

test('mediator uses the teacher roles and resets the vote between stages', async () => {
  const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json');
  const config = parseConfig(readJson('configs/mock.json'));
  config.outputDir = mkdtempSync(join(tmpdir(), 'mediator-mid-test-'));
  for (const scenario of pack.scenarios) {
    const executed: string[] = [];
    const allowances: number[] = [];
    const runtime: AgentRuntime = {
      async execute(agent, task, context) {
        if (context.textOnlyFinalCall) allowances.push(context.maxModelCalls!);
        executed.push(agent.id);
        const stageTwo = task.id.startsWith('task-2-');
        let reply: unknown;
        if (task.prompt.startsWith('Opening round')) reply = { proposal: 'fixture opening', accepts: null, objections: [] };
        else if (task.prompt.startsWith('Review the three')) reply = { intervene: true, strategy: 'compromise', message: 'Test candidate', proposal: 'Plan A' };
        else if (task.prompt.startsWith('Review round')) reply = { proposal: 'fixture review', accepts: 'Plan A', objections: stageTwo && agent.id === scenario.agents[1]!.id ? ['Still unresolved'] : [] };
        else if (task.prompt.startsWith('Deliver the current stage')) reply = 'Fixture delivery';
        else throw new Error('Unexpected call');
        return { taskId: task.id, agentId: agent.id, status: 'success', answer: typeof reply === 'string' ? reply : JSON.stringify(reply), usage: { ...emptyUsage(), modelCalls: 1 }, elapsedMs: 0 };
      },
    };
    const { report } = await runScenario(config, scenario, createAdapter(), {
      packId: pack.id, packVersion: pack.version, packSha256: hash, systemId: 'mediator-offline',
      informationCutoff: '2026-11-15', protocol: 'mock-plumbing', human: async () => 'fixture', runtimeFactory: () => runtime,
    });
    assert.equal(report.execution, 'completed', JSON.stringify(report.stages));
    if (scenario.id === 'software') assert.deepEqual(allowances, [4,1,1,2,3,2,1,1, 4,1,1,2,3,2,1,1]);
    else assert.deepEqual(allowances, []);
    assert.equal(report.usage.modelCalls, 16);
    const [leader, ...participants] = scenario.agents.map(agent => agent.id);
    const round = [...participants, leader];
    assert.deepEqual(executed, [...round, ...round, ...round, ...round]);
    assert.match(report.stages[0]!.answer, /^Protocol outcome: consensus\n/);
    assert.match(report.stages[1]!.answer, /^Protocol outcome: no-consensus\n/);
  }
});

test('accepts one redundant closing brace while preserving vote validation', () => {
  const vote = { proposal: 'Keep {all} objections', accepts: null, objections: ['Still unresolved'] };
  const json = JSON.stringify(vote);
  assert.deepEqual(parsePosition(json + '}'), vote);
  assert.throws(() => parsePosition(json + json));
  assert.throws(() => parsePosition(json + '}}'));
  assert.throws(() => parsePosition('{"proposal":"incomplete"}}'));
});


test('handoff derives storage and fields from files and checks the cited revision', () => {
  const ws = new ArtifactWorkspace(mkdtempSync(join(tmpdir(), 'mediator-handoff-')));
  ws.write('ui/main.html', '<script src="data.js"></script>');
  const persistence = "localStorage.setItem('room-pilot-v3', JSON.stringify(records));";
  const record = 'records.push({roomId, startsAt, endsAt, cancelledAt});';
  ws.write('ui/data.js', record + '\n' + persistence);
  const evidence = softwareEvidence(ws);
  for (const value of ['ui/main.html', 'ui/data.js', 'room-pilot-v3', 'cancelledAt']) assert.ok(evidence.includes(value));
  assert.ok(!evidence.includes('bookings.json'));
  const answer = JSON.stringify({ check: { status: 'issue', file: 'ui/data.js', excerpt: record, observed: 'Availability ignores cancellation.' } });
  assert.equal(readQaFinding(answer, ws).sha256, ws.list().find(f => f.path === 'ui/data.js')!.sha256);
  ws.write('ui/data.js', persistence);
  assert.equal(readQaFinding(answer, ws).status, 'unverified');
  assert.ok(bookingCase.includes('same room and slot'));
});

test('software stage two receives files and open QA issues after stage one fails', async () => {
  const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json');
  const config = parseConfig(readJson('configs/mock.json'));
  config.outputDir = mkdtempSync(join(tmpdir(), 'mediator-partial-'));
  const materials = mkdtempSync(join(tmpdir(), 'mediator-existing-'));
  const source = "localStorage.getItem('rooms-live')";
  new ArtifactWorkspace(materials).write('client/data.js', source);
  let received = '';
  const runtime: AgentRuntime = {
    async execute(agent, task) {
      const stageOne = task.id.startsWith('task-1');
      const review = task.prompt.startsWith('Review round');
      let answer = JSON.stringify({ proposal: 'Use client/data.js and its rooms-live records', accepts: review ? 'plan' : null, objections: [],
        check: { status: 'issue', file: 'client/data.js', excerpt: source, observed: 'Cancellation case still blocked' } });
      if (agent.id === 'lead') answer = task.prompt.startsWith('Deliver') ? 'submitted' :
        JSON.stringify({ intervene: true, strategy: 'compromise', message: 'Repair and recheck', proposal: 'plan' });
      if (!stageOne && agent.id === 'dev' && !review) received = task.prompt.split('Information cutoff:')[0]!;
      return { taskId: task.id, agentId: agent.id, status: stageOne && review && agent.id === 'dev' ? 'failed' : 'success',
        answer, error: 'fixture interrupted', usage: { ...emptyUsage(), modelCalls: 1 }, elapsedMs: 0 };
    },
  };
  const { report } = await runScenario(config, pack.scenarios.find(s => s.id === 'software')!, createAdapter(), {
    packId: pack.id, packVersion: pack.version, packSha256: hash, systemId: 'offline', protocol: 'mock-plumbing', materials,
    informationCutoff: '2026-11-15', human: async () => 'fixture', runtimeFactory: () => runtime,
  });
  assert.equal(report.stages[0]!.execution, 'failed');
  assert.match(received, /Previous stage submission: \[failed\]/);
  assert.match(received, /Cancellation case still blocked/);
  assert.match(received, /rooms-live/);
  assert.equal(report.stages[1]!.execution, 'completed');
  assert.match(report.stages[1]!.answer, /^Protocol outcome: no-consensus/);
  assert.match(report.stages[1]!.answer, /"status":"issue"/);
});

test('software opening QA can be rechecked after malformed or truncated output', async () => {
  const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json');
  const scenario = pack.scenarios.find(s => s.id === 'software')!;
  const config = parseConfig(readJson('configs/mock.json'));
  config.outputDir = mkdtempSync(join(tmpdir(), 'mediator-opening-qa-'));
  const runtime: AgentRuntime = {
    async execute(agent, task) {
      const opening = task.prompt.startsWith('Opening round');
      const truncated = agent.id === 'qa' && opening && task.id.startsWith('task-2');
      let answer = JSON.stringify({ proposal: 'proposal', accepts: null, objections: ['Needs verification'] });
      if (agent.id === 'qa' && opening) answer = 'To validate the system I would write a script.';
      if (agent.id === 'lead') answer = task.prompt.startsWith('Deliver') ? 'Review is still pending.' :
        JSON.stringify({ intervene: false, strategy: 'summarization', message: 'Recheck the case', proposal: null });
      return { taskId: task.id, agentId: agent.id, status: truncated ? 'failed' : 'success', answer,
        error: truncated ? 'Model output token limit reached before completion' : undefined,
        usage: { ...emptyUsage(), modelCalls: 1 }, elapsedMs: 0 };
    },
  };
  const { report } = await runScenario(config, scenario, createAdapter(), {
    packId: pack.id, packVersion: pack.version, packSha256: hash, systemId: 'qa-recovery', protocol: 'mock-plumbing',
    informationCutoff: '2026-11-15', human: async () => 'fixture', runtimeFactory: () => runtime,
  });
  assert.equal(report.execution, 'completed');
  assert.equal(report.usage.modelCalls, 16);
  assert.match(report.stages[0]!.answer, /Opening QA did not return a valid position/);
  assert.match(report.stages[1]!.answer, /Opening QA exceeded its output limit/);
  for (const stage of report.stages) {
    assert.match(stage.answer, /^Protocol outcome: no-consensus/);
    assert.match(stage.answer, /"initial":\{"status":"unverified"/);
    assert.equal(stage.quality, 'pending');
  }
});
