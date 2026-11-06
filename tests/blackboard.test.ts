import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { emptyUsage, parseConfig, readJson, PiRuntime, runExperiment,
  type AgentRuntime, type Task, type RunConfig } from '../src/index.js';
import { TaskBoard } from '../src/strategies/soleil/blackboard/board.js';
import { createBlackboardSystem, dispatcherAgent } from '../src/strategies/soleil/blackboard/system.js';
import { createBoardMockStream } from '../src/strategies/soleil/blackboard/mock.js';

const tasks: Task[] = [
  { id: 'inspect', prompt: 'Inspect this text: hello world.', requiredCapabilities: ['text'], expectedContains: ['MOCK'] },
  { id: 'review', prompt: 'Review inspect and its shared messages.', requiredCapabilities: ['analysis'], dependsOn: ['inspect'], expectedContains: ['MOCK'] },
];
function config(): RunConfig {
  const result = parseConfig(readJson('configs/mock.json'), {});
  result.agents.push(structuredClone(dispatcherAgent));
  return result;
}
async function run(input = tasks, overrides: Partial<RunConfig> = {}, scoreFor?: (taskId: string, agentId: string) => number,
  decorate?: (runtime: PiRuntime, system: ReturnType<typeof createBlackboardSystem>) => AgentRuntime) {
  const cfg = { ...config(), ...overrides };
  const events: { type: string; taskId?: string; agentId?: string; data: Record<string, unknown> }[] = [];
  const emit = (type: string, data: Record<string, unknown>, scope = {}) => events.push({ type, data, ...scope });
  const system = createBlackboardSystem(input, emit);
  const runtime = new PiRuntime(cfg.runtime, { createTools: system.createTools,
    createMockStream: (agent, task) => createBoardMockStream(system.board, task, agent.id, scoreFor) });
  const report = await runExperiment(cfg, input, decorate?.(runtime, system) ?? runtime, emit, { strategy: system.strategy });
  return { report, system, events };
}

test('dispatcher publishes, workers self-bid and claim through actual Pi tools; later worker reads earlier messages', async () => {
  const { report, system, events } = await run();
  assert.equal(report.status, 'success');
  assert.deepEqual(report.results.map((r) => r.agentId), ['worker-a', 'worker-b']);
  assert.equal(report.usage.modelCalls, 23); // 3 dispatch + 4 assessments * 3 + 2 executions * 4
  assert.equal(report.results.length, 2); // Administrative tasks still consume budget, not root results.
  assert.equal(system.board.snapshot().messages.length, 2);
  assert.match(report.results[1]!.answer, /MOCK handoff from worker-a for inspect/);
  for (const action of ['published', 'bid', 'claimed', 'message', 'finished']) {
    assert.ok(events.some((event) => event.type === `member.soleil.blackboard.${action}`), action);
  }
  for (const name of ['board_publish', 'board_bid', 'board_claim', 'board_post']) {
    assert.ok(events.some((event) => event.type === 'pi.tool_execution_start' && event.data.toolName === name), name);
  }
  const snapshot = system.board.snapshot();
  snapshot.tasks[0]!.status = 'failed';
  assert.equal(system.board.entry('inspect').status, 'success');
});

test('changing self-assessment scores changes ownership, not fixed round-robin assignment', async () => {
  const { report } = await run(tasks, {}, (_target, agent) => agent === 'worker-b' ? 0.95 : 0.2);
  assert.equal(report.status, 'success');
  assert.deepEqual(report.results.map((r) => r.agentId), ['worker-b', 'worker-b']);
});

test('equal bids balance completed work and break remaining ties by ID', async () => {
  const { report } = await run(tasks, {}, () => 0.5);
  assert.deepEqual(report.results.map((r) => r.agentId), ['worker-a', 'worker-b']);
});

test('required capabilities and explicit assignment filter who may bid', async () => {
  const cfg = config();
  cfg.agents[0]!.capabilities = ['text'];
  cfg.agents[1]!.capabilities = ['analysis'];
  const { report, system } = await run(tasks, { agents: cfg.agents });
  assert.equal(report.status, 'success');
  assert.deepEqual(system.board.entry('inspect').bids.map((b) => b.agentId), ['worker-a']);
  assert.deepEqual(system.board.entry('review').bids.map((b) => b.agentId), ['worker-b']);
  const assigned = await run([{ id: 'only', prompt: 'Work', agentId: 'worker-b' }]);
  assert.equal(assigned.report.results[0]!.agentId, 'worker-b');
});

test('all abstain or no compatible worker fails task and skips its dependent', async () => {
  for (const input of [tasks, [{ ...tasks[0]!, requiredCapabilities: ['missing'] }, tasks[1]!]]) {
    const { report } = await run(input, {}, () => 0);
    assert.deepEqual(report.results.map((r) => r.status), ['failed', 'skipped']);
    assert.match(report.results[0]!.error!, /No eligible worker/);
  }
});

test('dispatcher that answers without publishing cannot silently dispatch', async () => {
  const { report, events } = await run(tasks, {}, undefined, (runtime, system) => ({
    async execute(agent, task, context) {
      if (system.board.phase(task.id, agent.id).kind === 'dispatch') return {
        taskId: task.id, agentId: agent.id, status: 'success', answer: 'Published (untrue)', elapsedMs: 0, usage: emptyUsage(),
      };
      return runtime.execute(agent, task, context);
    },
  }));
  assert.equal(report.status, 'failed');
  assert.match(report.results[0]!.error!, /did not publish/);
  assert.ok(!events.some((e) => e.type.endsWith('.claimed')));
});

test('unclaimed success is rejected; failed prerequisite never becomes eligible', async () => {
  const { report } = await run(tasks, {}, undefined, (runtime, system) => ({
    async execute(agent, task, context) {
      if (system.board.phase(task.id, agent.id).kind === 'work') return {
        taskId: task.id, agentId: agent.id, status: 'success', answer: 'MOCK no claim', elapsedMs: 0,
        usage: { ...emptyUsage(), modelCalls: 1 },
      };
      return runtime.execute(agent, task, context);
    },
  }));
  assert.deepEqual(report.results.map((r) => r.status), ['failed', 'skipped']);
  assert.match(report.results[0]!.error!, /without claiming/);
  assert.equal(report.usage.modelCalls, 10);
});

test('budget exhaustion and failed assessments terminate without uncounted calls', async () => {
  const oneCall = await run(tasks, { maxModelCalls: 1 });
  assert.equal(oneCall.report.status, 'failed');
  assert.equal(oneCall.report.usage.modelCalls, 1);
  const oneTask = await run(tasks, { maxTasks: 2 });
  assert.equal(oneTask.report.status, 'failed');
  assert.equal(oneTask.report.usage.modelCalls, 6); // dispatch and first bid only
  const cfg = config();
  const short = await run(tasks, { runtime: { ...cfg.runtime, maxTurns: 2 } });
  assert.equal(short.report.status, 'failed'); // Publishing alone cannot override failed dispatcher execution.
  assert.ok(short.system.board.snapshot().tasks.every((entry) => entry.status === 'failed'));
});

test('board grants are scoped to phase, identity and lifetime; duplicate claims and forged posts fail', async () => {
  const cfg = config();
  const a = cfg.agents[0]!, b = cfg.agents[1]!;
  const system = createBlackboardSystem(tasks, () => {});
  system.board.begin('dispatch', { kind: 'dispatch', agentId: dispatcherAgent.id });
  const dispatchTools = system.createTools(dispatcherAgent, { id: 'dispatch', prompt: '' });
  assert.deepEqual(dispatchTools.map((tool) => tool.name), ['board_read', 'board_publish']);
  await dispatchTools[1]!.execute('publish', { taskIds: tasks.map((t) => t.id) });
  system.board.end();
  await assert.rejects(dispatchTools[1]!.execute('stale', { taskIds: ['inspect'] }), /outside/);
  system.board.begin('bid', { kind: 'bid', agentId: a.id, targetId: 'inspect' });
  assert.throws(() => system.createTools(b, { id: 'bid', prompt: '' }), /outside/);
  const bidTools = system.createTools(a, { id: 'bid', prompt: '' });
  assert.deepEqual(bidTools.map((tool) => tool.name), ['board_read', 'board_bid']);
  await assert.rejects(bidTools[1]!.execute('bad', { score: NaN, reason: 'bad' }), /Invalid/);
  await bidTools[1]!.execute('bid', { score: 0.9, reason: 'suitable' });
  system.board.end();
  system.board.begin('inspect', { kind: 'work', agentId: a.id, targetId: 'inspect' });
  const tools = system.createTools(a, tasks[0]!);
  await assert.rejects(tools.find((t) => t.name === 'board_post')!.execute('early', { content: 'not claimed' }), /owner/);
  await tools.find((t) => t.name === 'board_claim')!.execute('claim', {});
  await assert.rejects(tools.find((t) => t.name === 'board_claim')!.execute('duplicate', {}), /unavailable/);
  assert.throws(() => system.board.post('inspect', b.id, 'forged'), /owner/);
  assert.throws(() => system.board.claim('review', b), /unavailable/);
  system.board.end();
});

test('cancelled experiments make no calls; each run uses an isolated board', async () => {
  const cfg = config();
  const system = createBlackboardSystem(tasks, () => {});
  const report = await runExperiment(cfg, tasks, { execute: async () => { throw new Error('Unexpected model request'); } }, () => {},
    { strategy: system.strategy, signal: AbortSignal.abort() });
  assert.deepEqual(report.results.map((r) => r.status), ['skipped', 'skipped']);
  assert.equal(report.usage.modelCalls, 0);
  const fresh = new TaskBoard(tasks, () => {});
  assert.equal(fresh.snapshot().messages.length, 0);
  assert.ok(fresh.snapshot().tasks.every((entry) => entry.status === 'unpublished'));
});

test('live adapter runs the same board protocol against a local streaming server, ignoring mock factory', async () => {
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => {
      const input = JSON.parse(body);
      const names = input.tools.map((tool: { function: { name: string } }) => tool.function.name) as string[];
      const results = input.messages.filter((m: { role: string }) => m.role === 'tool');
      let name: string | undefined, args: Record<string, unknown> = {};
      if (!results.length) name = 'board_read';
      else if (results.length === 1) {
        if (names.includes('board_publish')) { name = 'board_publish'; args = { taskIds: ['live'] }; }
        else if (names.includes('board_bid')) { name = 'board_bid'; args = { score: 0.8, reason: 'Local protocol test' }; }
        else name = 'board_claim';
      } else if (results.length === 2 && names.includes('board_post')) { name = 'board_post'; args = { content: 'local live handoff' }; }
      const delta = name ? { role: 'assistant', tool_calls: [{ index: 0, id: `call-${results.length}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }
        : { role: 'assistant', content: 'local streaming final answer' };
      response.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const chunk = { id: 'local-board', object: 'chat.completion.chunk', created: 1, model: 'local', choices: [{ index: 0, delta, finish_reason: null }] };
      response.write(`data: ${JSON.stringify(chunk)}\n\n`);
      response.write(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: name ? 'tool_calls' : 'stop' }] })}\n\n`);
      response.end('data: [DONE]\n\n');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const cfg = config();
    cfg.runtime = { ...cfg.runtime, provider: 'ust', baseUrl: `http://127.0.0.1:${address.port}/v1`, apiKey: 'local-test-key' };
    const input = [{ id: 'live', prompt: 'Use the task board.' }];
    const system = createBlackboardSystem(input, () => {});
    const runtime = new PiRuntime(cfg.runtime, { createTools: system.createTools,
      createMockStream: () => { throw new Error('UST must not use offline transport'); } });
    const report = await runExperiment(cfg, input, runtime, () => {}, { strategy: system.strategy });
    assert.equal(report.status, 'success', report.results[0]?.error);
    assert.equal(report.results[0]!.answer, 'local streaming final answer');
    assert.equal(system.board.snapshot().messages[0]!.content, 'local live handoff');
    assert.equal(report.usage.modelCalls, 13);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
