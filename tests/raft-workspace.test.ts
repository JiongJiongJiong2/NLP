import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, symlinkSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createWorkspaceServer, createWorkspaceService } from '../src/strategies/soleil/raft-workspace/server.js';
import { WorkspaceService } from '../src/strategies/soleil/raft-workspace/workspace.js';
import { createHandoffWorkspace } from './fixtures/workspace-handoff.js';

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

test('successful tasks finish without a review or approval gate; extra review stays optional', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'raft-workspace-'));
  const path = join(directory, 'state.json');
  try {
    const service = setup(path);
    const queued = service.postMessage('@worker-a summarize the project goals');
    assert.equal(queued.tasks[0]?.status, 'queued');
    await service.waitForIdle();
    let state = service.snapshot();
    const task = state.tasks[0]!;
    assert.equal(task.status, 'completed');
    assert.equal(task.assignedAgentId, 'worker-a');
    assert.equal(task.prompt, 'summarize the project goals');
    service.requestReview(task.id);
    await service.waitForIdle();
    assert.equal(service.snapshot().tasks[0]?.status, 'completed');
    assert.match(service.snapshot().tasks[0]!.review!, /Reviewed/);
    assert.throws(() => service.decide(task.id, 'approve'), /waiting for a peer review/);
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
    assert.equal(service.snapshot().tasks[0]?.status, 'completed');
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
    assert.equal(task.status, 'completed', task.error); assert.ok(task.steps?.length);
    const reloaded = createWorkspaceService(path);
    reloaded.postMessage('Continue our earlier discussion.'); await reloaded.waitForIdle();
    assert.equal(reloaded.snapshot().tasks[0]?.status, 'completed', reloaded.snapshot().tasks[0]?.error);
    assert.equal(reloaded.snapshot().messages.filter((message) => message.kind === 'human').length, 2);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('legacy review gates become completed executions without inventing a review result', () => {
  const directory = mkdtempSync(join(tmpdir(), 'raft-legacy-'));
  try {
    const path = join(directory, 'state.json');
    writeFileSync(path, JSON.stringify({ version: 1, messages: [], tasks: ['awaiting_review', 'awaiting_approval', 'failed'].map((status, i) => ({ id: `task-${i}`, title: 'Old work', prompt: 'Work', status, answer: 'Saved answer', ...(i === 1 ? { review: 'Existing review' } : {}), createdAt: new Date().toISOString() })) }));
    const state = setup(path).snapshot();
    assert.deepEqual(state.tasks.map(t => t.status), ['completed', 'completed', 'failed']);
    assert.equal(state.tasks[0]?.review, undefined); assert.equal(state.tasks[1]?.review, 'Existing review');
    assert.equal(state.tasks[0]?.answer, 'Saved answer');
    assert.deepEqual(setup(path).snapshot().tasks.map(t => t.status), ['completed', 'completed', 'failed']);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('worker handoffs show confirmed dependencies and file reads, persist after reload, and isolate task products', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'raft-handoff-')), root = join(directory, 'artifacts');
  mkdirSync(root);
  writeFileSync(join(root, 'old.txt'), 'Existing unrelated product');
  let service: WorkspaceService;
  try {
    service = new WorkspaceService({ path: join(directory, 'state.json'), artifactRoot: root, agents: [{ id: 'worker-a', capabilities: ['files'] }, { id: 'worker-b', capabilities: ['review'] }], provider: 'mock', model: 'fixture',
      executeTask: async (task, emit) => {
        const build = `${task.id}-build`, check = `${task.id}-check`;
        const event = (type: string, taskId: string, agentId: string, data = {}) => emit(type, { taskId, agentId, ...data });
        emit('member.soleil.blackboard.plan_published', { plan: { steps: [{ id: 'build', agentId: 'worker-a', prompt: '编写预约程序', dependsOn: [] }, { id: 'check', agentId: 'worker-b', prompt: '检查预约冲突', dependsOn: ['build'] }] } });
        event('member.soleil.blackboard.claimed', build, 'worker-a');
        writeFileSync(join(root, 'app.py'), 'print("offline fixture")');
        event('member.soleil.blackboard.file_written', build, 'worker-a', { path: 'app.py' });
        event('task.completed', build, 'worker-a');
        event('member.soleil.blackboard.claimed', check, 'worker-b');
        assert.equal(service.snapshot().messages.filter(m => m.activity === 'handoff').length, 0, 'A claim does not prove a file was read');
        event('pi.tool_execution_end', check, 'worker-b', { toolName: 'workspace_read', isError: true });
        assert.equal(service.snapshot().messages.filter(m => m.activity === 'handoff').length, 0);
        event('member.soleil.blackboard.file_read', check, 'worker-b', { path: 'app.py' });
        event('member.soleil.blackboard.file_read', check, 'worker-b', { path: 'app.py' });
        event('member.soleil.blackboard.message', check, 'worker-b', { content: 'Raw internal protocol and a long tool dump must stay out of the chat.' });
        event('task.completed', check, 'worker-b');
        return { answer: '预约程序已交付；该离线夹具未验证功能正确性。', assignedAgentId: 'worker-b', elapsedMs: 1 };
      }, reviewTask: async () => { throw new Error('No automatic extra review expected'); },
    });
    const taskId = service.postMessage('生成预约程序').tasks[0]!.id;
    await service.waitForIdle();
    const state = service.snapshot(), task = state.tasks[0]!;
    assert.equal(task.status, 'completed');
    assert.deepEqual(task.artifacts, ['app.py']);
    const handoffs = state.messages.filter(m => m.activity === 'handoff');
    assert.equal(handoffs.length, 1); assert.equal(handoffs[0]?.authorId, 'worker-b');
    assert.match(handoffs[0]!.text, /已读取 @worker-a 交付的文件「app.py」.*检查预约冲突/);
    assert.ok(state.messages.some(m => m.authorId === 'worker-b' && m.activity === 'start' && m.text.includes('接过 @worker-a')));
    assert.ok(!state.messages.some(m => m.text.includes('Raw internal protocol')));
    assert.deepEqual(state.messages.at(-1)?.artifacts, ['app.py']);
    assert.ok(!service.artifactBundle(taskId).includes(Buffer.from('old.txt')));
    assert.ok(service.artifactBundle().includes(Buffer.from('old.txt')));
    const reloaded = new WorkspaceService({ path: join(directory, 'state.json'), artifactRoot: root, agents: [], provider: 'mock', model: 'fixture', executeTask: async () => { throw new Error('Not executed'); }, reviewTask: async () => { throw new Error('Not executed'); } });
    assert.deepEqual(reloaded.snapshot().messages.filter(m => m.activity), state.messages.filter(m => m.activity));
    assert.deepEqual(reloaded.snapshot().tasks[0]?.artifacts, ['app.py']);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('HTML previews are isolated and ZIP downloads contain real file bytes with confined paths', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'raft-preview-')), root = join(directory, 'artifacts');
  mkdirSync(join(root, '产品'), { recursive: true });
  const html = '<h1>Offline fixture</h1><script>document.body.dataset.preview="ready"</script>';
  writeFileSync(join(root, '产品', 'slides.html'), html);
  writeFileSync(join(directory, 'secret.txt'), 'private');
  symlinkSync(join(directory, 'secret.txt'), join(root, 'escape.html'));
  const service = new WorkspaceService({ path: join(directory, 'state.json'), artifactRoot: root, agents: [], provider: 'mock', model: 'fixture', executeTask: async () => ({ answer: 'done', elapsedMs: 1 }), reviewTask: async () => ({ answer: 'review', elapsedMs: 1 }) });
  const server = createWorkspaceServer(service); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try {
    const address = server.address(); assert.ok(address && typeof address === 'object'); const base = `http://127.0.0.1:${address.port}`;
    const response = await fetch(`${base}/api/artifact?path=${encodeURIComponent('产品/slides.html')}&preview=1`);
    assert.equal(response.status, 200); assert.equal(await response.text(), html);
    assert.match(response.headers.get('content-type')!, /text\/html/);
    const csp = response.headers.get('content-security-policy')!;
    assert.match(csp, /sandbox allow-scripts/); assert.ok(!csp.includes('allow-same-origin'));
    assert.match(csp, /connect-src 'none'/); assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await fetch(`${base}/api/artifact?path=escape.html&preview=1`)).status, 400);
    assert.equal((await fetch(`${base}/api/artifact?path=..%2Fsecret.txt&preview=1`)).status, 400);
    const zipResponse = await fetch(`${base}/api/artifacts.zip`), zip = Buffer.from(await zipResponse.arrayBuffer());
    assert.match(zipResponse.headers.get('content-type')!, /application\/zip/);
    assert.equal(zip.readUInt32LE(0), 0x04034b50);
    const nameLength = zip.readUInt16LE(26), compressedLength = zip.readUInt32LE(18);
    assert.equal(zip.subarray(30, 30 + nameLength).toString(), '产品/slides.html');
    assert.equal(inflateRawSync(zip.subarray(30 + nameLength, 30 + nameLength + compressedLength)).toString(), html);
    assert.ok(!zip.includes(Buffer.from('secret.txt')));
    assert.equal((await fetch(`${base}/api/artifacts.zip?taskId=missing`)).status, 404);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); rmSync(directory, { recursive: true, force: true }); }
});

test('real offline Pi executions feed worker file handoffs and task attachments into the web service', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'raft-pi-handoff-'));
  try {
    const service = createHandoffWorkspace(directory);
    service.postMessage('演示协作和文件交付'); await service.waitForIdle();
    const state = service.snapshot();
    assert.equal(state.tasks[0]?.status, 'completed', state.tasks[0]?.error);
    assert.deepEqual(state.tasks[0]?.artifacts, ['交付/README.md', '交付/demo.html']);
    assert.ok(state.messages.some(m => m.authorId === 'worker-b' && m.activity === 'handoff' && m.text.includes('@worker-a') && m.artifacts?.length === 2));
    assert.ok(state.messages.some(m => m.authorId === 'worker-c' && m.activity === 'handoff' && m.text.includes('@worker-a')));
    assert.deepEqual(state.messages.at(-1)?.artifacts, ['交付/README.md', '交付/demo.html']);
    assert.equal(service.snapshot().tasks[0]?.review, undefined);
    assert.match(service.artifact('交付/README.md').toString(), /离线测试夹具/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
