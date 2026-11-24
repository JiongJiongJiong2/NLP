import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

test('dispatcher publishes named workers, each dispatched worker confirms and claims through Pi tools', async () => {
  const { report, system, events } = await run();
  assert.equal(report.status, 'success');
  assert.deepEqual(report.results.map((r) => r.agentId), ['worker-a', 'worker-b']);
  assert.equal(report.usage.modelCalls, 17); // 3 dispatch + 2 assigned-worker assessments * 3 + 2 executions * 4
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
  assert.equal(snapshot.tasks[0]!.assignedAgentId, 'worker-a');
  assert.equal(snapshot.tasks[0]!.dispatchReason?.startsWith('MOCK dispatcher'), true);
  assert.equal(snapshot.tasks[1]!.assignedAgentId, 'worker-b');
  assert.deepEqual(snapshot.tasks[0]!.bids.map((bid) => bid.agentId), ['worker-a']);
  snapshot.tasks[0]!.status = 'failed';
  assert.equal(system.board.entry('inspect').status, 'success');
});

test('dispatcher reasons determine routing and are recorded on the board', async () => {
  const { report, system, events } = await run(tasks);
  assert.equal(report.status, 'success');
  assert.deepEqual(report.results.map((r) => r.agentId), ['worker-a', 'worker-b']);
  assert.ok(events.some((event) => event.type.endsWith('.published') && event.data.assignedAgentId === 'worker-a' && typeof event.data.reason === 'string'));
  assert.equal(system.board.entry('review').dispatchReason?.includes('worker-b'), true);
});

test('dispatcher routes writing tasks to worker-c', async () => {
  const { report, system } = await run([{ id: 'draft', prompt: 'Write a concise project summary.' }]);
  assert.equal(report.status, 'success');
  assert.equal(report.results[0]!.agentId, 'worker-c');
  assert.deepEqual(system.board.entry('draft').bids.map((bid) => bid.agentId), ['worker-c']);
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

test('dispatched worker can abstain; the dependent is skipped', async () => {
  const { report } = await run(tasks, {}, () => 0);
  assert.deepEqual(report.results.map((r) => r.status), ['failed', 'skipped']);
  assert.match(report.results[0]!.error!, /Dispatched worker did not submit/);
});

test('tasks with no compatible worker fail closed during dispatch', async () => {
  const { report } = await run([{ ...tasks[0]!, requiredCapabilities: ['missing'] }]);
  assert.equal(report.results[0]!.status, 'failed');
  assert.match(report.results[0]!.error!, /Dispatch failed/);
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
  assert.equal(report.usage.modelCalls, 7);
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
  system.board.setWorkers(cfg.agents.filter((agent) => agent.id !== dispatcherAgent.id));
  system.board.begin('dispatch', { kind: 'dispatch', agentId: dispatcherAgent.id });
  const dispatchTools = system.createTools(dispatcherAgent, { id: 'dispatch', prompt: '' });
  assert.deepEqual(dispatchTools.map((tool) => tool.name), ['board_read', 'board_publish']);
  await dispatchTools[1]!.execute('publish', { assignments: [
    { taskId: 'inspect', agentId: 'worker-a', reason: 'Text analysis role matches.' },
    { taskId: 'review', agentId: 'worker-b', reason: 'Review role matches.' },
  ] });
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

test('workspace file tools share files but reject paths outside the configured root', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'blackboard-workspace-'));
  const workspaceRoot = join(directory, 'artifacts');
  const outsidePath = join(directory, 'outside.txt');
  try {
    const task = { id: 'file-task', prompt: 'Create a file.' };
    const fileEvents: { type: string; data: Record<string, unknown>; taskId?: string; agentId?: string }[] = [];
    const system = createBlackboardSystem([task], (type, data, scope) => {
      if (type.includes('.file_')) fileEvents.push({ type, data, ...scope });
    }, dispatcherAgent.id, { workspaceRoot });
    const worker = { id: 'worker-a', capabilities: ['writing'], systemPrompt: 'Write files.' };
    system.board.setWorkers([worker]);
    system.board.begin('dispatch', { kind: 'dispatch', agentId: dispatcherAgent.id });
    system.board.publish([{ taskId: task.id, agentId: worker.id, reason: 'Can write the deliverable.' }]);
    system.board.end();
    system.board.begin('bid', { kind: 'bid', agentId: worker.id, targetId: task.id });
    system.board.bid(task.id, worker, 0.9, 'Suitable.');
    system.board.end();
    system.board.begin(task.id, { kind: 'work', agentId: worker.id, targetId: task.id });
    const tools = system.createTools(worker, task);
    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    assert.ok(byName.has('workspace_list'));
    assert.ok(byName.has('workspace_read'));
    assert.ok(byName.has('workspace_write'));
    await byName.get('board_claim')!.execute('claim', {});
    await byName.get('workspace_write')!.execute('write', { path: 'nested/result.md', content: 'Shared handoff.' });
    const list = await byName.get('workspace_list')!.execute('list-root', { path: '.' });
    const listText = list.content[0]; assert.ok(listText?.type === 'text'); assert.match(listText.text, /nested/);
    await byName.get('workspace_replace')!.execute('replace', { path: 'nested/result.md', find: 'handoff', replace: 'handoff updated' });
    await assert.rejects(byName.get('workspace_replace')!.execute('ambiguous', { path: 'nested/result.md', find: 'missing', replace: 'no' }), /exactly once/);
    const read = await byName.get('workspace_read')!.execute('read', { path: 'nested/result.md' });
    const readContent = read.content[0];
    assert.ok(readContent?.type === 'text');
    assert.match(readContent.text, /Shared handoff/);
    await assert.rejects(byName.get('workspace_write')!.execute('escape', { path: '../outside.txt', content: 'no' }), /invalid segment/);
    await assert.rejects(byName.get('workspace_read')!.execute('missing', { path: 'missing.md' }), /ENOENT/);
    assert.deepEqual(fileEvents.map(event => event.type), ['member.soleil.blackboard.file_written', 'member.soleil.blackboard.file_written', 'member.soleil.blackboard.file_read']);
    assert.ok(fileEvents.every(event => event.taskId === task.id && event.agentId === worker.id));
    assert.deepEqual(fileEvents.at(-1)?.data, { path: 'nested/result.md' });
    assert.throws(() => readFileSync(outsidePath), /ENOENT/);
    system.board.end();
  } finally { rmSync(directory, { recursive: true, force: true }); }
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
        if (names.includes('board_publish')) { name = 'board_publish'; args = { assignments: [{ taskId: 'live', agentId: 'worker-a', reason: 'Local protocol test' }] }; }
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
    assert.equal(report.usage.modelCalls, 10);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
