import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createWorkspaceServer, createWorkspaceService } from '../src/strategies/soleil/raft-workspace/server.js';
import { WorkspaceService } from '../src/strategies/soleil/raft-workspace/workspace.js';

function setup(path: string) {
  return new WorkspaceService({
    path,
    agents: [
      { id: 'board-dispatcher', capabilities: ['dispatch'] },
      { id: 'worker-a', capabilities: ['text', 'analysis'] },
      { id: 'worker-b', capabilities: ['review', 'analysis'] },
      { id: 'worker-c', capabilities: ['writing', 'synthesis'] },
    ],
    provider: 'mock', model: 'mock-tool-agent',
    executeTask: async (task, emit) => {
      const assignedAgentId = task.assignedAgentId ?? 'worker-c';
      const dispatchReason = 'The dispatcher matched the request to the writing and synthesis role.';
      emit('member.soleil.blackboard.published', { assignedAgentId, reason: dispatchReason });
      emit('board.selected', { agentId: assignedAgentId });
      return { answer: `Finished: ${task.prompt}`, elapsedMs: 12, assignedAgentId, dispatchReason };
    },
    reviewTask: async (task) => ({ answer: `Reviewed: ${task.answer}`, elapsedMs: 8 }),
  });
}

test('mentions create persistent tasks and the review/approval lifecycle is explicit', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'raft-workspace-'));
  const path = join(directory, 'state.json');
  try {
    const service = setup(path);
    const queued = service.postMessage('@worker-a summarize the project goals');
    assert.equal(queued.tasks[0]?.status, 'queued');
    await service.waitForIdle();
    let state = service.snapshot();
    const task = state.tasks[0]!;
    assert.equal(task.status, 'awaiting_review');
    assert.equal(task.assignedAgentId, 'worker-a');
    assert.equal(task.prompt, 'summarize the project goals');
    service.requestReview(task.id);
    await service.waitForIdle();
    assert.equal(service.snapshot().tasks[0]?.status, 'awaiting_approval');
    service.decide(task.id, 'changes');
    assert.equal(service.snapshot().tasks[0]?.status, 'needs_changes');
    service.requestReview(task.id);
    await service.waitForIdle();
    service.decide(task.id, 'approve');
    service.close(task.id);
    const routed = service.postMessage('@board-dispatcher prepare a short project summary');
    await service.waitForIdle();
    const dispatched = routed.tasks[0]!;
    state = setup(path).snapshot();
    assert.equal(state.tasks.find((item) => item.id === task.id)?.status, 'closed');
    assert.equal(state.tasks.find((item) => item.id === dispatched.id)?.assignedAgentId, 'worker-c');
    assert.ok(state.messages.some((message) => message.authorId === 'board-dispatcher' && message.text.includes('@worker-c')));
    assert.ok(state.messages.some((message) => message.authorId === 'worker-b'));
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('ordinary messages trigger the dispatcher and invalid transitions are rejected', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'raft-workspace-'));
  try {
    const service = setup(join(directory, 'state.json'));
    assert.equal(service.postMessage('hello agents').tasks.length, 1);
    await service.waitForIdle();
    assert.equal(service.snapshot().tasks[0]?.status, 'awaiting_review');
    assert.equal(service.snapshot().tasks[0]?.answer, 'Finished: hello agents');
    assert.throws(() => service.requestReview('missing'), /Unknown task/);
    assert.throws(() => service.postMessage('   '), /1 to 10000/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('human answers resume the active execution and interrupted questions create a separate attempt', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'raft-human-'));
  let service: WorkspaceService, controller = new AbortController(), attempt = 0;
  try {
    service = new WorkspaceService({ path: join(directory, 'state.json'), agents: [{ id: 'worker-a', capabilities: ['text'] }], provider: 'mock', model: 'fixture',
      executeTask: async (task) => {
        attempt++;
        if (task.parentTaskId) return { answer: 'Follow-up with supplied answer.', elapsedMs: 1 };
        const answer = await service.askHuman(task.id, 'worker-a', 'Which timezone?', controller.signal);
        return { answer: `Actual answer: ${answer}`, elapsedMs: 1 };
      }, reviewTask: async () => ({ answer: 'review', elapsedMs: 1 }),
    });
    const waitForQuestion = () => new Promise<void>((resolve) => {
      const unsubscribe = service.subscribe((event) => { if (event.type === 'question.created') { unsubscribe(); resolve(); } });
    });
    let asked = waitForQuestion(); service.postMessage('Schedule the report.'); await asked;
    let snapshot = service.snapshot(); assert.equal(snapshot.tasks[0]?.status, 'waiting_for_input');
    service.postMessage('Asia/Hong_Kong'); await service.waitForIdle();
    assert.equal(attempt, 1); assert.equal(service.snapshot().tasks[0]?.answer, 'Actual answer: Asia/Hong_Kong');
    assert.throws(() => service.answerQuestion(snapshot.questions[0]!.id, 'duplicate'), /not pending/);
    controller = new AbortController(); asked = waitForQuestion(); service.postMessage('Schedule a different report.'); await asked;
    snapshot = service.snapshot(); const failedId = snapshot.tasks[0]!.id, question = snapshot.questions.at(-1)!;
    controller.abort(new Error('Original deadline reached')); await service.waitForIdle();
    assert.equal(service.snapshot().tasks[0]?.status, 'failed');
    service.answerQuestion(question.id, 'UTC'); await service.waitForIdle();
    snapshot = service.snapshot();
    assert.equal(snapshot.tasks.find((task) => task.id === failedId)?.status, 'failed');
    assert.equal(snapshot.tasks[0]?.parentTaskId, failedId); assert.equal(attempt, 3);
    assert.match(snapshot.tasks[0]!.prompt, /Actual human answer: UTC/);
  } finally { controller.abort(); rmSync(directory, { recursive: true, force: true }); }
});

test('restart preserves questions/files and marks unfinished executions as interrupted', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'raft-restart-'));
  try {
    const path = join(directory, 'state.json');
    writeFileSync(path, JSON.stringify({ version: 1, messages: [], tasks: [{ id: 'task-old', title: 'Pending work', prompt: 'Work', status: 'waiting_for_input', createdAt: new Date().toISOString() }], questions: [{ id: 'question-old', taskId: 'task-old', agentId: 'worker-a', text: 'Which format?', status: 'pending' }] }));
    const service = setup(path);
    assert.equal(service.snapshot().tasks[0]?.status, 'interrupted');
    service.answerQuestion('question-old', 'JSON'); await service.waitForIdle();
    assert.equal(service.snapshot().tasks[0]?.parentTaskId, 'task-old');
    assert.equal(service.snapshot().tasks.find((task) => task.id === 'task-old')?.status, 'interrupted');
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('workspace HTTP exposes only confined downloadable artifacts and rejects cross-origin writes', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'raft-http-'));
  mkdirSync(join(directory, 'artifacts')); writeFileSync(join(directory, 'artifacts', 'stock.json'), '{"count":4}');
  writeFileSync(join(directory, 'secret.txt'), 'private'); symlinkSync(join(directory, 'secret.txt'), join(directory, 'artifacts', 'escape.txt'));
  let service: WorkspaceService;
  const controller = new AbortController();
  service = new WorkspaceService({ path: join(directory, 'state.json'), artifactRoot: join(directory, 'artifacts'), agents: [{ id: 'worker-a', capabilities: ['files'] }], provider: 'mock', model: 'fixture', executeTask: async (task) => ({ answer: task.prompt === 'clarify' ? await service.askHuman(task.id, 'worker-a', 'Which format?', controller.signal) : 'Hello.', elapsedMs: 1 }), reviewTask: async () => ({ answer: 'review', elapsedMs: 1 }) });
  const server = createWorkspaceServer(service); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try {
    const address = server.address(); assert.ok(address && typeof address === 'object'); const base = `http://127.0.0.1:${address.port}`;
    const response = await fetch(`${base}/api/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'hello' }) });
    assert.equal(response.status, 202); await service.waitForIdle(); assert.equal(service.snapshot().tasks.length, 1);
    const list = await (await fetch(`${base}/api/artifacts`)).json() as { path: string }[]; assert.deepEqual(list.map((file) => file.path), ['stock.json']);
    const download = await fetch(`${base}/api/artifact?path=stock.json`); assert.equal(await download.text(), '{"count":4}'); assert.match(download.headers.get('content-disposition')!, /attachment/);
    assert.equal((await fetch(`${base}/api/artifact?path=..%2Fsecret.txt`)).status, 400);
    assert.equal((await fetch(`${base}/api/artifact?path=escape.txt`)).status, 400);
    assert.equal((await fetch(`${base}/api/messages`, { method: 'POST', headers: { origin: 'https://example.com' }, body: JSON.stringify({ text: 'external' }) })).status, 403);
    const asked = new Promise<void>((resolve) => { const stop = service.subscribe((event) => { if (event.type === 'question.created') { stop(); resolve(); } }); });
    await fetch(`${base}/api/messages`, { method: 'POST', body: JSON.stringify({ text: 'clarify' }) }); await asked;
    const question = service.snapshot().questions[0]!;
    assert.equal(service.snapshot().tasks[0]?.status, 'waiting_for_input');
    assert.equal((await fetch(`${base}/api/questions/${question.id}/answer`, { method: 'POST', body: JSON.stringify({ answer: 'CSV' }) })).status, 200);
    await service.waitForIdle(); assert.equal(service.snapshot().tasks[0]?.answer, 'CSV');

  } finally { controller.abort(); await new Promise<void>((resolve) => server.close(() => resolve())); rmSync(directory, { recursive: true, force: true }); }
});

test('web entry uses the shared plan engine for plain messages and retains memory after reload', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'raft-engine-'));
  try {
    const path = join(directory, 'state.json'), service = createWorkspaceService(path);
    service.postMessage('hello agent'); await service.waitForIdle();
    const task = service.snapshot().tasks[0]!;
    assert.equal(task.status, 'awaiting_review', task.error); assert.ok(task.steps?.length);
    const reloaded = createWorkspaceService(path);
    reloaded.postMessage('Continue our earlier discussion.'); await reloaded.waitForIdle();
    assert.equal(reloaded.snapshot().tasks[0]?.status, 'awaiting_review', reloaded.snapshot().tasks[0]?.error);
    assert.equal(reloaded.snapshot().messages.filter((message) => message.kind === 'human').length, 2);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
