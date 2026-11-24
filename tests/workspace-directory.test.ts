import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { request } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createWorkspaceServer, createWorkspaceService } from '../src/strategies/soleil/raft-workspace/server.js';
import { WorkspaceService } from '../src/strategies/soleil/raft-workspace/workspace.js';
import { FileMemoryStore } from '../src/collaboration/memory.js';
import { call, claim, mockIntent, script } from './fixtures/workspace-handoff.js';

interface WorkspaceInfo { id: string; name: string; createdAt: string }
interface DirectoryResponse { workspaces: WorkspaceInfo[]; defaultWorkspaceId: string; workspace?: WorkspaceInfo }

function simpleService(path: string) {
  return new WorkspaceService({ path, artifactRoot: join(dirname(path), 'artifacts'), agents: [{ id: 'worker-a', capabilities: ['files'] }], provider: 'mock', model: 'fixture',
    executeTask: async task => ({ answer: `MOCK completed: ${task.prompt}`, elapsedMs: 1 }), reviewTask: async () => ({ answer: 'MOCK review', elapsedMs: 1 }),
  });
}
async function host(service: WorkspaceService, factory = simpleService) {
  const server = createWorkspaceServer(service, { createService: factory });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address === 'object');
  return { base: `http://127.0.0.1:${address.port}`, close: () => new Promise<void>(resolve => server.close(() => resolve())) };
}
async function create(base: string, name: string) {
  const response = await fetch(`${base}/api/workspaces`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
  assert.equal(response.status, 201, await response.clone().text());
  return (await response.json() as DirectoryResponse).workspace!;
}
const scoped = (base: string, id: string, path: string) => `${base}/api/workspaces/${id}/${path}`;
async function post(url: string, body: Record<string, unknown>) {
  return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
}

test('existing history stays fully usable while new workspace names and empty storage persist across restart', async () => {
  const root = mkdtempSync(join(tmpdir(), 'workspace-directory-'));
  let running: Awaited<ReturnType<typeof host>> | undefined;
  try {
    const path = join(root, 'state.json'), legacy = simpleService(path);
    legacy.postMessage('Existing history'); await legacy.waitForIdle();
    mkdirSync(join(root, 'artifacts')); writeFileSync(join(root, 'artifacts', 'old.txt'), 'Existing product.');
    const bytes = readFileSync(path);
    running = await host(legacy);
    const directoryResponse = await fetch(`${running.base}/api/workspaces`);
    assert.equal(directoryResponse.status, 200);
    const directory = await directoryResponse.json() as DirectoryResponse;
    assert.equal(directory.defaultWorkspaceId, 'default');
    assert.deepEqual(directory.workspaces.map(item => ({ id: item.id, name: item.name })), [{ id: 'default', name: '历史工作区' }]);
    const project = await create(running.base, '  预约项目  ');
    assert.equal(project.name, '预约项目'); assert.ok(project.id !== 'default');
    assert.deepEqual(readFileSync(path), bytes, 'Creating a workspace must not move or rewrite legacy history');
    const empty = await (await fetch(scoped(running.base, project.id, 'state'))).json() as { tasks: unknown[]; messages: unknown[]; artifacts: unknown[]; uploads: unknown[] };
    assert.deepEqual([empty.tasks, empty.messages, empty.artifacts, empty.uploads], [[], [], [], []]);
    assert.equal((await fetch(scoped(running.base, project.id, 'rename'), { method: 'POST', body: JSON.stringify({ name: '新闻项目' }) })).status, 200);
    assert.equal((await post(scoped(running.base, 'default', 'messages'), { text: 'Continue using history normally.' })).status, 202);
    await legacy.waitForIdle();
    assert.equal(legacy.snapshot().tasks[0]!.status, 'completed');
    assert.equal(legacy.snapshot().tasks.length, 2);
    assert.equal(await (await fetch(scoped(running.base, 'default', 'artifact?path=old.txt'))).text(), 'Existing product.');
    await running.close(); running = undefined;
    running = await host(simpleService(path));
    const reloaded = await (await fetch(`${running.base}/api/workspaces`)).json() as DirectoryResponse;
    assert.deepEqual(reloaded.workspaces.map(item => ({ id: item.id, name: item.name })), [{ id: 'default', name: '历史工作区' }, { id: project.id, name: '新闻项目' }]);
    assert.equal((await (await fetch(`${running.base}/api/state`)).json() as { tasks: unknown[] }).tasks.length, 2);
  } finally { await running?.close(); rmSync(root, { recursive: true, force: true }); }
});

test('all scoped downloads and legacy endpoints keep same-named products in their owning workspace', async () => {
  const root = mkdtempSync(join(tmpdir(), 'workspace-products-')), services = new Map<string, WorkspaceService>();
  let running: Awaited<ReturnType<typeof host>> | undefined;
  try {
    const legacy = simpleService(join(root, 'state.json'));
    running = await host(legacy, path => { const service = simpleService(path); services.set(path, service); return service; });
    const a = await create(running.base, '软件'), b = await create(running.base, '新闻');
    const directories = [...services.keys()].map(dirname);
    for (const [index, directory] of directories.entries()) {
      mkdirSync(join(directory, 'artifacts'));
      writeFileSync(join(directory, 'artifacts', 'result.html'), `<h1>${index ? 'B_ONLY' : 'A_ONLY'}</h1>`);
    }
    for (const [info, marker] of [[a, 'A_ONLY'], [b, 'B_ONLY']] as const) {
      const preview: Response = await fetch(scoped(running.base, info.id, 'artifact?path=result.html&preview=1'));
      assert.equal(await preview.text(), `<h1>${marker}</h1>`);
      assert.match(preview.headers.get('content-security-policy')!, /sandbox allow-scripts/);
      const zip: Buffer = Buffer.from(await (await fetch(scoped(running.base, info.id, 'artifacts.zip'))).arrayBuffer());
      const nameLength = zip.readUInt16LE(26), size = zip.readUInt32LE(18);
      assert.equal(inflateRawSync(zip.subarray(30 + nameLength, 30 + nameLength + size)).toString(), `<h1>${marker}</h1>`);
      assert.equal((await fetch(scoped(running.base, info.id, 'artifact?path=..%2Fstate.json'))).status, 400);
    }
    assert.deepEqual(await (await fetch(`${running.base}/api/artifacts`)).json(), [], 'Legacy routes must remain bound to the original workspace');
    assert.equal((await fetch(scoped(running.base, 'missing', 'state'))).status, 404);
    assert.equal((await fetch(scoped(running.base, '..%2Fdefault', 'state'))).status, 404);
    assert.equal((await fetch(scoped(running.base, a.id, 'artifacts.zip?taskId=task-from-another-workspace'))).status, 404);
  } finally { await running?.close(); rmSync(root, { recursive: true, force: true }); }
});

test('workspace management rejects invalid names, duplicates, forged filesystem fields and cross-origin writes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'workspace-names-'));
  const running = await host(simpleService(join(root, 'state.json')));
  try {
    const project = await create(running.base, 'Project A');
    for (const name of ['', '  ', 'x'.repeat(121), 'line\nbreak']) assert.equal((await post(`${running.base}/api/workspaces`, { name })).status, 400);
    assert.equal((await post(`${running.base}/api/workspaces`, { name: 'project a' })).status, 409);
    assert.equal((await post(scoped(running.base, 'default', 'rename'), { name: 'PROJECT A' })).status, 409);
    assert.equal((await post(`${running.base}/api/workspaces`, { name: 'Forged', statePath: '/private/tmp/sibling/state.json' })).status, 400);
    assert.equal((await fetch(`${running.base}/api/workspaces`, { method: 'POST', headers: { origin: 'https://example.com' }, body: JSON.stringify({ name: 'External' }) })).status, 403);
    assert.equal((await post(scoped(running.base, project.id, 'rename'), { name: 'Project A' })).status, 200);
    assert.equal((await (await fetch(`${running.base}/api/workspaces`)).json() as DirectoryResponse).workspaces.length, 2);
  } finally { await running.close(); rmSync(root, { recursive: true, force: true }); }
});

test('raw scoped paths are rejected before URL normalization can send them to the legacy workspace', async () => {
  const root = mkdtempSync(join(tmpdir(), 'workspace-url-normalization-'));
  const legacy = simpleService(join(root, 'state.json')), running = await host(legacy);
  const raw = (path: string, method = 'GET') => new Promise<number>(resolve => {
    const outgoing = request(running.base, { path, method, headers: { 'content-type': 'application/json' } }, response => { response.resume(); response.on('end', () => resolve(response.statusCode!)); });
    outgoing.end(method === 'POST' ? JSON.stringify({ text: 'MUST_NOT_ENTER_HISTORY' }) : undefined);
  });
  try {
    for (const path of ['/api/workspaces/../state', '/api/workspaces/%2e%2e/state', '/api/workspaces/default/../../state', '/api\\workspaces\\..\\state']) assert.equal(await raw(path), 404);
    assert.equal(await raw('/api/workspaces/default/%2E%2E/%2E%2E/messages', 'POST'), 404);
    await legacy.waitForIdle(); assert.equal(legacy.snapshot().tasks.length, 0);
    assert.equal((await fetch(`${running.base}/api/state`)).status, 200, 'The genuine legacy route remains compatible');
  } finally { await running.close(); rmSync(root, { recursive: true, force: true }); }
});

test('catalog growth cannot acknowledge a create or rename that would make the next restart unreadable', async () => {
  const root = mkdtempSync(join(tmpdir(), 'workspace-catalog-size-'));
  let running: Awaited<ReturnType<typeof host>> | undefined;
  try {
    const date = new Date().toISOString(), candidates: WorkspaceInfo[] = [{ id: 'default', name: 'H', createdAt: date }];
    for (let index = 0; index < 10000; index++) candidates.push({ id: `workspace-${randomUUID()}`, name: '项'.repeat(60) + index, createdAt: date });
    const serialize = (records: WorkspaceInfo[]) => JSON.stringify({ version: 1, workspaces: records }, null, 2) + '\n';
    let low = 1, high = candidates.length;
    while (low < high) { const middle = Math.ceil((low + high) / 2); if (Buffer.byteLength(serialize(candidates.slice(0, middle))) <= 2_000_000) low = middle; else high = middle - 1; }
    const saved = serialize(candidates.slice(0, low)); assert.ok(2_000_000 - Buffer.byteLength(saved) < 359);
    const catalog = join(root, 'workspaces.json'); writeFileSync(catalog, saved);
    running = await host(simpleService(join(root, 'state.json')));
    assert.equal((await post(scoped(running.base, 'default', 'rename'), { name: '名'.repeat(120) })).status, 400);
    assert.equal((await post(`${running.base}/api/workspaces`, { name: '新'.repeat(120) })).status, 400);
    assert.equal(readFileSync(catalog, 'utf8'), saved);
    await running.close(); running = undefined;
    running = await host(simpleService(join(root, 'state.json')));
    assert.equal((await fetch(`${running.base}/api/workspaces`)).status, 200);
  } finally { await running?.close(); rmSync(root, { recursive: true, force: true }); }
});

test('managed workspace directories cannot be replaced with links to another project', async () => {
  const root = mkdtempSync(join(tmpdir(), 'workspace-links-'));
  let running: Awaited<ReturnType<typeof host>> | undefined;
  try {
    running = await host(simpleService(join(root, 'state.json')));
    const a = await create(running.base, 'Alpha'), b = await create(running.base, 'Beta');
    const aRoot = join(root, 'workspaces', a.id), bRoot = join(root, 'workspaces', b.id);
    rmSync(bRoot, { recursive: true }); symlinkSync(aRoot, bRoot);
    assert.equal((await fetch(scoped(running.base, b.id, 'state'))).status, 400);
    const outside = join(root, 'outside'); mkdirSync(outside);
    rmSync(join(root, 'workspaces'), { recursive: true }); symlinkSync(outside, join(root, 'workspaces'));
    assert.equal((await post(`${running.base}/api/workspaces`, { name: 'Escape' })).status, 400);
  } finally { await running?.close(); rmSync(root, { recursive: true, force: true }); }
});

test('a tampered workspace catalog never interprets client IDs as storage paths', async () => {
  const root = mkdtempSync(join(tmpdir(), 'workspace-catalog-'));
  let running: Awaited<ReturnType<typeof host>> | undefined;
  try {
    running = await host(simpleService(join(root, 'state.json')));
    await create(running.base, 'Saved project');
    await running.close(); running = undefined;
    const catalog = join(root, 'workspaces.json'), saved = JSON.parse(readFileSync(catalog, 'utf8')) as { workspaces: WorkspaceInfo[] };
    saved.workspaces[1]!.id = '../../outside'; writeFileSync(catalog, JSON.stringify(saved));
    assert.throws(() => createWorkspaceServer(simpleService(join(root, 'state.json'))), /工作区|catalog/i);
  } finally { await running?.close(); rmSync(root, { recursive: true, force: true }); }
});

test('a misconfigured workspace factory cannot reuse the legacy service as a new project', async () => {
  const root = mkdtempSync(join(tmpdir(), 'workspace-factory-'));
  const legacy = simpleService(join(root, 'state.json')), running = await host(legacy, () => legacy);
  try {
    const response = await post(`${running.base}/api/workspaces`, { name: 'Must be isolated' });
    assert.equal(response.status, 400);
    assert.equal((await (await fetch(`${running.base}/api/workspaces`)).json() as DirectoryResponse).workspaces.length, 1);
  } finally { await running.close(); rmSync(root, { recursive: true, force: true }); }
});

test('live events and human answers remain bound to the requested workspace while other tasks keep running', async () => {
  const root = mkdtempSync(join(tmpdir(), 'workspace-events-')), services: WorkspaceService[] = [], controllers: AbortController[] = [];
  const factory = (path: string) => {
    const controller = new AbortController(); controllers.push(controller);
    let service: WorkspaceService;
    service = new WorkspaceService({ path, artifactRoot: join(dirname(path), 'artifacts'), agents: [{ id: 'worker-a', capabilities: ['files'] }], provider: 'mock', model: 'fixture',
      executeTask: async task => {
        if (task.parentTaskId) return { answer: 'MOCK continued attempt', elapsedMs: 1 };
        if (task.prompt === 'fail') throw new Error('Offline failed attempt');
        return { answer: await service.askHuman(task.id, 'worker-a', 'Which output format?', controller.signal), elapsedMs: 1 };
      }, reviewTask: async () => ({ answer: 'MOCK optional review', elapsedMs: 1 }),
    });
    services.push(service); return service;
  };
  const legacy = factory(join(root, 'state.json')), running = await host(legacy, factory), eventControllers = [new AbortController(), new AbortController()];
  const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];
  try {
    const a = await create(running.base, 'Alpha'), b = await create(running.base, 'Beta');
    const nextStates: (() => Promise<{ tasks: { prompt: string }[] }>)[] = [];
    for (const [index, info] of [a, b].entries()) {
      const response = await fetch(scoped(running.base, info.id, 'events'), { signal: eventControllers[index]!.signal });
      assert.equal(response.status, 200); const reader = response.body!.getReader(); readers.push(reader);
      let buffer = ''; const decoder = new TextDecoder();
      nextStates.push(async () => {
        while (true) {
          const end = buffer.indexOf('\n\n');
          if (end !== -1) { const frame = buffer.slice(0, end); buffer = buffer.slice(end + 2); if (frame.startsWith('event: state\n')) return JSON.parse(frame.slice('event: state\ndata: '.length)); continue; }
          const chunk = await reader.read(); if (chunk.done) throw new Error('Event stream ended unexpectedly'); buffer += decoder.decode(chunk.value, { stream: true });
        }
      });
      assert.deepEqual((await nextStates[index]!()).tasks, []);
    }
    const questionReady = (service: WorkspaceService) => new Promise<void>(resolve => { const stop = service.subscribe(event => { if (event.type === 'question.created') { stop(); resolve(); } }); });
    const aAsked = questionReady(services[1]!), bAsked = questionReady(services[2]!);
    await post(scoped(running.base, a.id, 'messages'), { text: 'ALPHA_QUESTION' }); await aAsked;
    await post(scoped(running.base, b.id, 'messages'), { text: 'BETA_QUESTION' }); await bAsked;
    const aEvent = await nextStates[0]!(), bEvent = await nextStates[1]!();
    assert.equal(aEvent.tasks[0]!.prompt, 'ALPHA_QUESTION'); assert.equal(bEvent.tasks[0]!.prompt, 'BETA_QUESTION');
    const aQuestion = services[1]!.snapshot().questions[0]!, bQuestion = services[2]!.snapshot().questions[0]!;
    assert.equal((await post(scoped(running.base, b.id, `questions/${aQuestion.id}/answer`), { answer: 'Wrong workspace' })).status, 400);
    assert.equal(services[1]!.snapshot().tasks[0]!.status, 'waiting_for_input');
    assert.equal((await post(scoped(running.base, a.id, `questions/${aQuestion.id}/answer`), { answer: 'Alpha answer' })).status, 200);
    await services[1]!.waitForIdle();
    assert.equal(services[1]!.snapshot().tasks[0]!.answer, 'Alpha answer');
    assert.equal(services[2]!.snapshot().tasks[0]!.status, 'waiting_for_input', 'Switching or answering Alpha must not cancel Beta');
    await post(scoped(running.base, b.id, `questions/${bQuestion.id}/answer`), { answer: 'Beta answer' }); await services[2]!.waitForIdle();
    await post(scoped(running.base, a.id, 'messages'), { text: 'fail' }); await services[1]!.waitForIdle();
    const failed = services[1]!.snapshot().tasks[0]!;
    assert.equal((await post(scoped(running.base, b.id, `tasks/${failed.id}/continue`), {})).status, 404);
    assert.equal((await post(scoped(running.base, a.id, `tasks/${failed.id}/continue`), {})).status, 202);
    await services[1]!.waitForIdle();
    assert.equal(services[1]!.snapshot().tasks[0]!.parentTaskId, failed.id);
  } finally {
    controllers.forEach(controller => controller.abort()); eventControllers.forEach(controller => controller.abort());
    await Promise.allSettled(readers.map(reader => reader.cancel())); await running.close(); rmSync(root, { recursive: true, force: true });
  }
});

test('production offline Pi keeps uploads, shared memory and same-named deliverables separate across workspaces and reloads', async () => {
  const root = mkdtempSync(join(tmpdir(), 'workspace-engine-isolation-'));
  const services: WorkspaceService[] = [], paths: string[] = [], readSharedResults: { isError: boolean }[] = [];
  const factory = (path: string) => {
    paths.push(path);
    const service = createWorkspaceService(path, { mockStream: agent => {
      if (agent.id === 'board-dispatcher') return script([[call('board_plan', { intent: mockIntent, steps: [], finalAgentId: 'worker-a', reason: 'Offline scope fixture.' })]]);
      let selectedText = '', lookup = '';
      return script([claim, [call('request_read'), call('list_attachments'), call('memory_search', { query: 'ALPHA_CANARY' })], context => {
        const results = context.messages.flatMap(message => message.role === 'toolResult' ? [message] : []);
        const request = JSON.parse(results.find(result => result.toolName === 'request_read')!.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('')) as { request: string };
        lookup = request.request.match(/lookup=(task-[a-z0-9-]+)/)?.[1] ?? '';
        const { files } = JSON.parse(results.find(result => result.toolName === 'list_attachments')!.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('')) as { files: { id: string }[] };
        return lookup ? [call('read_shared', { taskId: lookup })] : files.length ? [call('read_attachment', { id: files[0]!.id })] : [call('board_read')];
      }, context => {
        const result = context.messages.filter(message => message.role === 'toolResult').at(-1)!;
        if (lookup) { readSharedResults.push({ isError: Boolean(result.isError) }); return 'MOCK lookup complete.'; }
        if (result.toolName === 'read_attachment') selectedText = (JSON.parse(result.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('')) as { text: string }).text;
        return [call('workspace_write', { path: 'result.md', content: selectedText }), call('memory_write', { content: selectedText, scope: 'shared' })];
      }, 'MOCK deliverable saved.']);
    } });
    services.push(service); return service;
  };
  let running: Awaited<ReturnType<typeof host>> | undefined;
  try {
    running = await host(factory(join(root, 'state.json')), factory);
    const a = await create(running.base, 'Alpha'), b = await create(running.base, 'Beta');
    const upload = async (info: WorkspaceInfo, text: string) => {
      const response = await fetch(scoped(running!.base, info.id, 'uploads?name=source.txt'), { method: 'POST', body: text });
      assert.equal(response.status, 201); return (await response.json() as { file: { id: string } }).file.id;
    };
    const aUpload = await upload(a, 'ALPHA_CANARY source'), bUpload = await upload(b, 'BETA_ONLY source');
    assert.equal((await post(scoped(running.base, a.id, 'messages'), { text: 'Use my attached source.', uploadIds: [aUpload] })).status, 202);
    await services[1]!.waitForIdle();
    const aTask = services[1]!.snapshot().tasks[0]!;
    assert.equal(aTask.status, 'completed', aTask.error);
    assert.equal((await post(scoped(running.base, b.id, 'messages'), { text: 'Use my attached source.', uploadIds: [bUpload] })).status, 202);
    await services[2]!.waitForIdle(); assert.equal(services[2]!.snapshot().tasks[0]!.status, 'completed', services[2]!.snapshot().tasks[0]!.error);
    assert.equal(await (await fetch(scoped(running.base, a.id, 'artifact?path=result.md'))).text(), 'ALPHA_CANARY source');
    assert.equal(await (await fetch(scoped(running.base, b.id, 'artifact?path=result.md'))).text(), 'BETA_ONLY source');
    assert.equal((await fetch(scoped(running.base, b.id, `uploads/${aUpload}/original`))).status, 400);
    assert.equal((await post(scoped(running.base, b.id, 'messages'), { text: 'Wrong attachment.', uploadIds: [aUpload] })).status, 400);
    for (const info of [b, a]) {
      assert.equal((await post(scoped(running.base, info.id, 'messages'), { text: `lookup=${aTask.id}` })).status, 202);
      await services[info.id === a.id ? 1 : 2]!.waitForIdle();
    }
    assert.deepEqual(readSharedResults, [{ isError: true }, { isError: false }]);
    const aMemory = new FileMemoryStore(join(dirname(paths[1]!), 'artifacts.memory.json'));
    const bMemory = new FileMemoryStore(join(dirname(paths[2]!), 'artifacts.memory.json'));
    assert.ok((await aMemory.search('ALPHA_CANARY', 'worker-a')).length);
    assert.deepEqual(await bMemory.search('ALPHA_CANARY', 'worker-a'), []);
    await running.close(); running = undefined;
    running = await host(factory(join(root, 'state.json')), factory);
    assert.equal(await (await fetch(scoped(running.base, a.id, 'artifact?path=result.md'))).text(), 'ALPHA_CANARY source');
    assert.equal(await (await fetch(scoped(running.base, b.id, 'artifact?path=result.md'))).text(), 'BETA_ONLY source');
  } finally { await running?.close(); rmSync(root, { recursive: true, force: true }); }
});
