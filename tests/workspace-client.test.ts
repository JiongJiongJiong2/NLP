import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createWorkspaceServer } from '../src/strategies/soleil/raft-workspace/server.js';
import { WorkspaceService, type WorkspaceSnapshot } from '../src/strategies/soleil/raft-workspace/workspace.js';

function deferred() { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; }
class Events {
  onopen?: () => void;
  onerror?: () => void;
  closed = false;
  private listener?: (event: { data: string }) => void;
  addEventListener(type: string, listener: (event: { data: string }) => void) { if (type === 'state') this.listener = listener; }
  emit(state: WorkspaceSnapshot) { this.listener?.({ data: JSON.stringify(state) }); }
  close() { this.closed = true; }
}
async function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'workspace-client-'));
  const services = new Map<string, WorkspaceService>();
  const factory = (path: string) => {
    const service = new WorkspaceService({ path, agents: [], provider: 'mock', model: 'fixture',
      executeTask: async task => ({ answer: `MOCK ${task.prompt}`, elapsedMs: 1 }), reviewTask: async () => ({ answer: 'MOCK review', elapsedMs: 1 }) });
    services.set(path, service); return service;
  };
  const server = createWorkspaceServer(factory(join(root, 'state.json')), { createService: factory });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address === 'object'); const base = `http://127.0.0.1:${address.port}`;
  const create = async (name: string) => (await (await fetch(`${base}/api/workspaces`, { method: 'POST', body: JSON.stringify({ name }) })).json() as { workspace: { id: string } }).workspace.id;
  return { base, a: await create('Alpha'), b: await create('Beta'), services,
    close: async () => { await new Promise<void>(resolve => server.close(() => resolve())); rmSync(root, { recursive: true, force: true }); } };
}
async function loadClient(base: string) {
  const response = await fetch(`${base}/workspace-client.js`);
  assert.equal(response.status, 200, 'The actual frontend workspace module must be served');
  const source = await response.text();
  return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
}

test('a slow old workspace response cannot replace the selected workspace even if abort does not stop the response', async () => {
  const f = await fixture(), received = deferred(), release = deferred(), states: { id: string; state: WorkspaceSnapshot }[] = [];
  let session: { select(id: string): Promise<unknown>; close(): void; id: string; state: WorkspaceSnapshot } | undefined;
  try {
    const { WorkspaceSession } = await loadClient(f.base);
    session = new WorkspaceSession({ fetch: async (url: string, init: RequestInit) => {
      const response = await fetch(f.base + url, init);
      const detached = new Response(await response.arrayBuffer(), { status: response.status, headers: response.headers });
      if (url.endsWith(`/${f.a}/state`)) { received.resolve(); await release.promise; }
      return detached;
    }, connectEvents: () => new Events(), onState: (state: WorkspaceSnapshot, id: string) => states.push({ state, id }) });
    const old = session!.select(f.a); await received.promise;
    await session!.select(f.b); release.resolve(); await old;
    assert.equal(session!.id, f.b); assert.equal(states.at(-1)!.id, f.b);
    assert.ok(!states.some(row => row.id === f.a), 'No response from the abandoned selection may render');
  } finally { release.resolve(); session?.close(); await f.close(); }
});

test('old posts and event callbacks cannot enter a new workspace; drafts and attachments remain scoped', async () => {
  const f = await fixture(), received = deferred(), release = deferred(), streams: Events[] = [], states: { id: string; state: WorkspaceSnapshot }[] = [];
  let session: any;
  try {
    const { WorkspaceSession } = await loadClient(f.base);
    session = new WorkspaceSession({ fetch: async (url: string, init: RequestInit) => {
      const response = await fetch(f.base + url, init);
      const detached = new Response(await response.arrayBuffer(), { status: response.status, headers: response.headers });
      if (init?.method === 'POST') { received.resolve(); await release.promise; }
      return detached;
    }, connectEvents: () => { const stream = new Events(); streams.push(stream); return stream; }, onState: (state: WorkspaceSnapshot, id: string) => states.push({ state, id }) });
    await session.select(f.a);
    session.composer().text = 'Unsent Alpha draft'; session.composer().uploads.push({ id: 'upload-a', name: 'source.txt' });
    const posting = session.post('/api/messages', { text: 'ALPHA_ONLY' }); await received.promise;
    await session.select(f.b);
    session.composer().text = 'Beta draft';
    const last = states.at(-1)!;
    streams[0]!.emit({ ...last.state, tasks: [{ id: 'task-stale', prompt: 'ALPHA_STALE' }] } as WorkspaceSnapshot);
    assert.equal(states.at(-1)!.id, f.b); assert.ok(!JSON.stringify(states.at(-1)).includes('ALPHA_STALE'));
    assert.equal(streams[0]!.closed, true);
    release.resolve(); const response = await posting;
    assert.equal(response.active, false); assert.equal(response.workspaceId, f.a);
    assert.equal(session.composer().text, 'Beta draft'); assert.deepEqual(session.composer().uploads, []);
    await [...f.services.values()][1]!.waitForIdle();
    await session.select(f.a);
    assert.equal(session.composer().text, 'Unsent Alpha draft'); assert.equal(session.composer().uploads[0].id, 'upload-a');
    assert.equal(session.state.tasks[0].prompt, 'ALPHA_ONLY');
    assert.match(session.url('/api/artifact?path=result.md'), new RegExp(`/api/workspaces/${f.a}/artifact\\?path=result.md$`));
    assert.match(session.url('/api/uploads?name=source.txt', f.b), new RegExp(`/api/workspaces/${f.b}/uploads\\?name=source.txt$`));
  } finally { release.resolve(); session?.close(); await f.close(); }
});

test('a delayed POST snapshot cannot regress a newer live completion in the same workspace', async () => {
  const f = await fixture(), received = deferred(), release = deferred(), stream = new Events();
  let session: any;
  try {
    const { WorkspaceSession } = await loadClient(f.base);
    session = new WorkspaceSession({ fetch: async (url: string, init: RequestInit) => {
      const response = await fetch(f.base + url, init);
      const detached = new Response(await response.arrayBuffer(), { status: response.status, headers: response.headers });
      if (init?.method === 'POST') { received.resolve(); await release.promise; }
      return detached;
    }, connectEvents: () => stream });
    await session.select(f.a);
    const posting = session.post('/api/messages', { text: 'Complete this task.' }); await received.promise;
    const service = [...f.services.values()][1]!; await service.waitForIdle();
    stream.emit(service.snapshot());
    assert.equal(session.state.tasks[0].status, 'completed');
    release.resolve(); await posting;
    assert.equal(session.state.tasks[0].status, 'completed');
  } finally { release.resolve(); session?.close(); await f.close(); }
});

test('an unknown workspace fails explicitly and never loads the legacy workspace', async () => {
  const f = await fixture(), urls: string[] = [];
  let session: any;
  try {
    const { WorkspaceSession } = await loadClient(f.base);
    session = new WorkspaceSession({ fetch: (url: string, init: RequestInit) => { urls.push(url); return fetch(f.base + url, init); }, connectEvents: () => new Events() });
    await assert.rejects(session.select('missing-workspace'), /工作区不存在/);
    assert.equal(session.state, null); assert.equal(session.id, 'missing-workspace');
    assert.deepEqual(urls, ['/api/workspaces/missing-workspace/state']);
  } finally { session?.close(); await f.close(); }
});

test('parent-directory and encoded workspace selections cannot normalize into legacy reads or writes', async () => {
  const f = await fixture(), urls: string[] = [], rendered: WorkspaceSnapshot[] = [];
  let session: any;
  try {
    const { WorkspaceSession } = await loadClient(f.base);
    session = new WorkspaceSession({ fetch: (url: string, init: RequestInit) => { urls.push(url); return fetch(f.base + url, init); }, connectEvents: () => new Events(), onState: (state: WorkspaceSnapshot) => rendered.push(state) });
    for (const id of ['..', '.', '%2e%2e', '../default', '..\\default', 'default/../../']) {
      await assert.rejects(session.select(id), /工作区不存在|工作区.*无效/);
      assert.equal(session.state, null);
      await assert.rejects(session.post('/api/messages', { text: 'MUST_NOT_ENTER_HISTORY' }), /工作区不存在|工作区.*无效/);
    }
    assert.deepEqual(urls, []); assert.deepEqual(rendered, []);
    assert.equal((await (await fetch(`${f.base}/api/state`)).json() as WorkspaceSnapshot).tasks.length, 0);
  } finally { session?.close(); await f.close(); }
});

test('a late create response keeps the latest user selection and still reports the new workspace', async () => {
  const f = await fixture(), received = deferred(), release = deferred(), created: unknown[] = [];
  let session: any;
  try {
    const { WorkspaceSession } = await loadClient(f.base);
    session = new WorkspaceSession({ fetch: async (url: string, init: RequestInit) => {
      const response = await fetch(f.base + url, init), detached = new Response(await response.arrayBuffer(), { status: response.status, headers: response.headers });
      if (url === '/api/workspaces' && init?.method === 'POST') { received.resolve(); await release.promise; }
      return detached;
    }, connectEvents: () => new Events() });
    await session.select(f.a);
    const pending = session.createWorkspace('New project', { onCreated: (data: unknown) => created.push(data) }); await received.promise;
    await session.select(f.b); release.resolve(); await pending;
    assert.equal(session.id, f.b); assert.equal(created.length, 1);
    const directory = await (await fetch(`${f.base}/api/workspaces`)).json() as { workspaces: { name: string }[] };
    assert.ok(directory.workspaces.some(workspace => workspace.name === 'New project'));
    await session.createWorkspace('Select immediately');
    assert.ok(session.id !== f.b, 'Creating without intervening navigation still selects the new workspace');
    assert.deepEqual(session.state.tasks, []);
  } finally { release.resolve(); session?.close(); await f.close(); }
});
