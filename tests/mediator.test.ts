import assert from 'node:assert/strict';
import test from 'node:test';
import { parseConfig, readJson, runExperiment, emptyUsage, type AgentRuntime, type Task, type TaskResult } from '../src/index.js';
import { createCommitteeStrategy, parsePosition, parseIntervention } from '../src/strategies/mediator/strategy.js';
import { committeeMockRuntime } from '../src/strategies/mediator/mock-runtime.js';

const options = { mediatorId: 'mediator', participantIds: ['performance', 'security', 'cost'], maxRounds: 3 };
const task: Task = { id: 'architecture', prompt: 'Negotiate within hard constraints.' };
const config = () => parseConfig(readJson('configs/mediator/mock.json'), {});
const strategy = () => createCommitteeStrategy(options);

test('committee shares direct discussion, mediates, then requires every participant to accept', async () => {
  const calls: string[] = [];
  const events: { type: string; data: Record<string, unknown> }[] = [];
  let root: TaskResult | undefined;
  const runtime: AgentRuntime = { async execute(agent, input, context) {
    calls.push(agent.id);
    if (calls.length === 2) assert.doesNotMatch(input.prompt, /MOCK performance position/); // Independent opening is transcript-blinded.
    if (calls.length === 6) assert.match(input.prompt, /MOCK performance position/); // Discussion visible from round two.
    const result = await committeeMockRuntime.execute(agent, input, context);
    if (input.id === task.id) {
      root = result;
      assert.equal(input.dependsOn?.length, 7);
      assert.match(input.prompt, /protocol outcome is consensus/);
    }
    return result;
  } };
  const report = await runExperiment(config(), [task], runtime, (type, data) => events.push({ type, data }), { strategy: strategy() });
  assert.equal(report.status, 'success');
  assert.deepEqual(report.results[0], root);
  assert.deepEqual(calls, ['performance', 'security', 'cost', 'mediator', 'performance', 'security', 'cost', 'mediator']);
  assert.equal(report.usage.modelCalls, 8);
  assert.equal(report.evaluation.successRate, null);
  assert.equal(events.filter((e) => e.type === 'member.mediator.observation').length, 1);
  assert.equal(events.find((e) => e.type === 'member.mediator.outcome')?.data.outcome, 'consensus');
});

test('one rejection prevents consensus and discussion terminates at its round cap', async () => {
  const events: string[] = [];
  const runtime: AgentRuntime = { async execute(agent, input, context) {
    const result = await committeeMockRuntime.execute(agent, input, context);
    return agent.id === 'security' ? { ...result, answer: JSON.stringify({ proposal: 'Need access control.', accepts: null, objections: ['Unresolved safeguard.'] }) } : result;
  } };
  const report = await runExperiment(config(), [task], runtime, (type, data) => {
    if (type === 'member.mediator.outcome') events.push(String(data.outcome));
  }, { strategy: strategy() });
  assert.equal(report.status, 'success'); // Execution success is separate from agreement.
  assert.equal(report.usage.modelCalls, 12);
  assert.deepEqual(events, ['no-consensus']);
});

test('passive observation does not insert an intervention into the public conversation', async () => {
  const runtime: AgentRuntime = { async execute(agent, input, context) {
    const result = await committeeMockRuntime.execute(agent, input, context);
    if (input.id === task.id) {
      assert.doesNotMatch(input.prompt, /"kind":"intervention"/);
      assert.match(input.prompt, /no-consensus/);
    }
    return agent.id === 'mediator' && input.id !== task.id ? { ...result, answer: JSON.stringify({ intervene: false, strategy: 'clarification', message: 'Continue direct discussion.', proposal: null }) } : result;
  } };
  const report = await runExperiment(config(), [task], runtime, () => {}, { strategy: strategy() });
  assert.equal(report.usage.modelCalls, 12);
});

test('malformed position fails closed and failed dependency is skipped', async () => {
  const runtime: AgentRuntime = { async execute(agent, input) {
    return { taskId: input.id, agentId: agent.id, status: 'success', answer: 'not JSON', elapsedMs: 0, usage: { ...emptyUsage(), modelCalls: 1 } };
  } };
  const report = await runExperiment(config(), [task, { id: 'dependent', prompt: 'Continue', dependsOn: [task.id] }], runtime, () => {}, { strategy: strategy() });
  assert.deepEqual(report.results.map((r) => r.status), ['failed', 'skipped']);
  assert.equal(report.usage.modelCalls, 1);
});

test('budget exhaustion never produces a fabricated final agreement', async () => {
  for (const overrides of [{ maxTasks: 2 }, { maxModelCalls: 2 }]) {
    const report = await runExperiment({ ...config(), ...overrides }, [task], committeeMockRuntime, () => {}, { strategy: strategy() });
    assert.equal(report.status, 'failed');
    assert.equal(report.results[0]?.answer, '');
    assert.equal(report.usage.modelCalls, 2);
  }
});

test('routing errors are detected before dispatch and IDs cannot collide with root tasks', async () => {
  let calls = 0;
  const runtime: AgentRuntime = { async execute(agent, input, context) {
    calls++;
    return committeeMockRuntime.execute(agent, input, context);
  } };
  const invalid = await runExperiment(config(), [{ ...task, agentId: 'performance' }], runtime, () => {}, { strategy: strategy() });
  assert.equal(invalid.status, 'failed');
  assert.equal(calls, 0);
  const valid = await runExperiment(config(), [{ ...task, id: 'committee-step-1' }], runtime, () => {}, { strategy: strategy() });
  assert.equal(valid.status, 'success');
});

test('cancellation between participants stops further runtime dispatch', async () => {
  const controller = new AbortController();
  let calls = 0;
  const runtime: AgentRuntime = { async execute(agent, input, context) {
    calls++;
    controller.abort();
    return committeeMockRuntime.execute(agent, input, context);
  } };
  const report = await runExperiment(config(), [task], runtime, () => {}, { strategy: strategy(), signal: controller.signal });
  assert.equal(calls, 1);
  assert.equal(report.results[0]?.status, 'skipped');
});

test('protocol validates votes, strategy names and bounded distinct role definitions', () => {
  assert.throws(() => parsePosition('{"proposal":"x","accepts":true,"objections":[]}'));
  assert.throws(() => parseIntervention('{"intervene":false,"strategy":"compromise","message":"x","proposal":"x"}'));
  assert.throws(() => createCommitteeStrategy({ ...options, participantIds: ['security', 'security'] }));
  assert.throws(() => createCommitteeStrategy({ ...options, maxRounds: 0 }));
  assert.throws(() => createCommitteeStrategy({ ...options, participantIds: ['mediator', 'cost'] }));
});

test('last observation opportunity encourages a candidate without forcing it', async () => {
  let observations = 0;
  const runtime: AgentRuntime = { async execute(agent, input, context) {
    const result = await committeeMockRuntime.execute(agent, input, context);
    if (agent.id === 'mediator' && input.id !== task.id) {
      observations++;
      if (observations === 1) {
        return { ...result, answer: JSON.stringify({
          intervene: true, strategy: 'clarification', message: 'Clarify a specific tradeoff.', proposal: null,
        }) };
      }
      assert.match(input.prompt, /FINAL opportunity to intervene/);
    }
    return result;
  } };
  const report = await runExperiment(config(), [task], runtime, () => {}, { strategy: strategy() });
  assert.equal(report.status, 'success');
  assert.equal(observations, 2);
  assert.equal(report.usage.modelCalls, 12);
});

test('no candidate records no-consensus and preserves the option not to propose', async () => {
  const events: { type: string; data: Record<string, unknown> }[] = [];
  const runtime: AgentRuntime = { async execute(agent, input, context) {
    const result = await committeeMockRuntime.execute(agent, input, context);
    if (agent.id === 'mediator' && input.id !== task.id) {
      return { ...result, answer: JSON.stringify({
        intervene: true, strategy: 'clarification', message: 'Constraints remain unresolved.', proposal: null,
      }) };
    }
    return result;
  } };
  const report = await runExperiment(config(), [task], runtime, (type, data) => events.push({ type, data }), { strategy: strategy() });
  assert.equal(report.status, 'success'); // A completed discussion need not reach consensus.
  assert.equal(events.find((e) => e.type === 'member.mediator.outcome')?.data.outcome, 'no-consensus');
  assert.equal(events.filter((e) => e.type === 'member.mediator.no-candidate').length, 1);
  assert.match(report.results[0]?.answer ?? '', /^Protocol outcome: no-consensus/);
});

test('object-valued mediator proposal fails without hiding model usage', async () => {
  const runtime: AgentRuntime = { async execute(agent, input, context) {
    const result = await committeeMockRuntime.execute(agent, input, context);
    return agent.id === 'mediator' && input.id !== task.id
      ? { ...result, answer: JSON.stringify({
          intervene: true, strategy: 'clarification', message: 'Split proposal.',
          proposal: { performance: 'measure throughput', cost: 'simplify deployment' },
        }) }
      : result;
  } };
  const report = await runExperiment(config(), [task], runtime, () => {}, { strategy: strategy() });
  assert.equal(report.status, 'failed');
  assert.match(report.results[0]?.error ?? '', /Invalid mediator observation/);
  assert.equal(report.usage.modelCalls, 4);
});

test('a contradictory model-written committee record is marked failed without rewriting its answer', async () => {
  const runtime: AgentRuntime = { async execute(agent, input, context) {
    const result = await committeeMockRuntime.execute(agent, input, context);
    if (agent.id === 'security') {
      return { ...result, answer: JSON.stringify({
        proposal: 'Needs audit controls.', accepts: null, objections: ['Unresolved course isolation.'],
      }) };
    }
    if (input.id === task.id) {
      return { ...result, answer: 'Protocol outcome: no-consensus\nThe committee reached a general consensus.' };
    }
    return result;
  } };
  const report = await runExperiment(config(), [task], runtime, () => {}, { strategy: strategy() });
  assert.equal(report.status, 'failed');
  assert.match(report.results[0]?.error ?? '', /contradicted the protocol outcome/);
  assert.equal(report.results[0]?.answer.includes('The committee reached a general consensus.'), true);
  assert.equal(report.usage.modelCalls, 12);
});

test('final committee record requires an explicit matching protocol outcome', async () => {
  const runtime: AgentRuntime = { async execute(agent, input, context) {
    const result = await committeeMockRuntime.execute(agent, input, context);
    return input.id === task.id ? { ...result, answer: 'The committee discussed several options.' } : result;
  } };
  const report = await runExperiment(config(), [task], runtime, () => {}, { strategy: strategy() });
  assert.equal(report.status, 'failed');
  assert.match(report.results[0]?.error ?? '', /omitted or contradicted/);
});
