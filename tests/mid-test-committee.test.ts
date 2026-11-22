import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createCommitteeAdapter as createAdapter } from '../examples/scenario-mediator.js';
import { parseConfig, readJson } from '../src/config.js';
import { emptyUsage } from '../src/core/contracts.js';
import { loadScenarioPack } from '../src/scenarios/pack.js';
import { runScenario } from '../src/scenarios/runner.js';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import { findSubmittedRecord } from '../src/strategies/mediator/submission.js';
import { isCommitteeRecord, parsePosition } from '../src/strategies/mediator/strategy.js';
import { readTrace } from '../src/trace.js';

test('mid-test runs the original committee with independent openings and exact unanimous votes', async () => {
  const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json');
  const config = parseConfig(readJson('configs/mock.json'));
  const live = readJson('configs/mediator-mid-test-live.json') as { maxTasks: number; maxModelCalls: number };
  config.outputDir = mkdtempSync(join(tmpdir(), 'mid-test-committee-'));
  config.maxTasks = live.maxTasks;
  config.maxModelCalls = live.maxModelCalls;
  for (const scenario of pack.scenarios) {
    const { report, directory } = await runScenario(config, scenario, createAdapter(), {
      systemId: 'committee-test', packId: pack.id, packVersion: pack.version, packSha256: hash,
      protocol: 'mock-plumbing', informationCutoff: '2026-11-15', human: async () => 'fixture',
      runtimeFactory: tools => ({ async execute(agent, task, runtime) {
        const second = task.id.startsWith('task-2-');
        const marker = second ? 'stage-two-independent' : 'stage-one-independent';
        let answer: string;
        if (task.prompt.includes('The work turn has ended')) {
          answer = 'Protocol outcome: consensus\nApproved.';
        } else if (task.prompt.includes('Write a faithful committee record')) {
          const outcome = second ? 'no-consensus' : 'consensus';
          assert.ok(task.prompt.includes('The protocol outcome is ' + outcome + '.'));
          await tools.find(tool => tool.name === 'write_artifact')!.execute('fixture-write', {path:'fixture.html', content:outcome});
          if (second) {
            await tools.find(tool => tool.name === 'write_artifact')!.execute('write-minutes', {path:'committee.md', content:'**Protocol outcome: no-consensus**\nNo formal committee consensus was reached.'});
            answer = 'Files saved: `fixture.html` and `committee.md`.';
          } else answer = 'Saved `fixture.html`.';
        } else if (agent.id === scenario.agents[0]!.id) {
          const intervene = task.prompt.includes('Round 2 of 3:');
          assert.equal(task.prompt.includes('This is the last opportunity'), intervene);
          answer = JSON.stringify({intervene, strategy:'compromise', message:'fixture', proposal:intervene ? 'Plan A' : null});
        } else {
          const clarify = task.prompt.includes('Your own last reply:');
          if (task.prompt.includes('Round 1 of 3.')) {
            assert.ok(!task.prompt.includes(marker));
            assert.deepEqual(Object.keys(runtime.shared), []);
          }
          const vote = task.prompt.includes('Round 3 of 3.');
          assert.equal(task.prompt.includes('Trace the mediator’s latest example'), vote);
          const audit = vote && agent.id === 'fact_checker';
          assert.equal(task.prompt.includes('Before voting, check the candidate'), audit);
          if (vote && agent.id === 'reporter') assert.ok(task.prompt.includes('Scope checked in this round'));
          const omitted = !second && agent.id === scenario.agents[1]!.id && task.prompt.includes('Round 1 of 3.') && !clarify;
          answer = JSON.stringify({proposal:omitted ? null : audit ? 'Scope checked in this round' : marker, accepts:vote ? 'Plan A' : null,
            objections:vote && second && agent.id === scenario.agents[1]!.id ? ['Still unresolved'] : []});
        }
        return {taskId:task.id, agentId:agent.id, status:'success', answer, elapsedMs:0,
          usage:{...emptyUsage(), modelCalls:runtime.maxModelCalls!}};
      }}),
    });
    assert.equal(report.execution, 'completed', JSON.stringify(report.stages));
    assert.equal(report.adapterId, 'mid-test-mediation-committee-v1-1-r6');
    assert.equal(report.usage.modelCalls, 29);
    assert.match(report.stages[0]!.answer, /^Protocol outcome: consensus/);
    assert.match(report.stages[1]!.answer, /^\*\*Protocol outcome: no-consensus\*\*/);
    assert.ok(report.stages.every(stage => stage.answer.endsWith('proposed check, not verification):\nfixture')));
    assert.ok(report.stages[1]!.answer.includes('no candidate was ratified'));
    assert.ok(report.stages[1]!.answer.includes(JSON.stringify(['Still unresolved'])));
    for (const [index, outcome] of ['consensus', 'no-consensus'].entries()) {
      assert.ok(report.stages[index]!.answer.includes('Candidate put to the final vote (' + outcome + ', quoted verbatim):\nPlan A'));
    }
    for (const stage of report.stages) {
      assert.equal(stage.answer.includes('Fact-checker source notes'), scenario.id === 'newsroom');
      if (scenario.id === 'newsroom') assert.ok(stage.answer.includes('publication):\nScope checked in this round'));
    }
    const events = readTrace(join(directory,'events.jsonl'));
    for (const type of ['position-clarification','record-clarification','record-file']) {
      assert.equal(events.filter(event => event.type === 'member.mediator.' + type).length, 1);
    }
    assert.equal(events.filter(event => event.type === 'member.mediator.position').length, 18);
    assert.deepEqual(events.filter(event => event.type === 'member.mediator.observation').map(event => event.data.intervene),
      [false,true,false,true]);
    assert.deepEqual(events.filter(event => event.type === 'member.mediator.outcome').map(event => event.data.rounds), [3,3]);
    assert.ok(report.stages.every(stage => stage.artifacts.some(file => file.path === 'fixture.html')));
  }
});

test('a committee file must be current, cited, unique and consistent with the vote', () => {
  const ws = new ArtifactWorkspace(mkdtempSync(join(tmpdir(), 'minutes-')));
  const outcome = 'no-consensus';
  const note = 'Protocol outcome: no-consensus\nStill disputed.';
  ws.write('minutes.md', note);
  assert.equal(findSubmittedRecord(ws, [], 'Saved `minutes.md`', outcome), undefined);
  assert.equal(findSubmittedRecord(ws, ['minutes.md'], 'Saved some minutes.', outcome), undefined);
  ws.write('alternate.md', note);
  assert.equal(findSubmittedRecord(ws, ['minutes.md','alternate.md'], '`minutes.md` and `alternate.md`', outcome), undefined);
  ws.write('minutes.md', 'Protocol outcome: consensus\nRatified.');
  assert.throws(() => findSubmittedRecord(ws, ['minutes.md'], 'Saved `minutes.md`', outcome), /contradicts/);
});

test('archived newsroom minutes retain their vote with or without bold styling', () => {
  const note = readFileSync('docs/members/mediator/newsroom-factcheck-2026-11-19/handoff.txt', 'utf8');
  assert.ok(isCommitteeRecord(note, 'no-consensus'));
  assert.ok(!isCommitteeRecord(note, 'consensus'));
  assert.ok(!isCommitteeRecord(note + '\n__Protocol outcome: consensus__', 'no-consensus'));
  assert.ok(!isCommitteeRecord(note + '\nThe committee reached consensus.', 'no-consensus'));
  assert.ok(!isCommitteeRecord('**Protocol outcome: no-consensus', 'no-consensus'));
});

test('a single trailing period preserves the newsroom vote and does not admit extra payloads', () => {
  const raw = readFileSync('docs/members/mediator/newsroom-factcheck-2026-11-19/r6/failed-position.txt', 'utf8');
  const position = parsePosition(raw);
  assert.deepEqual(position, parsePosition(raw.replace('}.', '}')));
  assert.equal(position.accepts, null);
  assert.equal(position.objections.length, 1);
  assert.throws(() => parsePosition(raw.replace('}.', '}. more')));
  assert.throws(() => parsePosition(raw.replace('}.', '}{}')));
});
