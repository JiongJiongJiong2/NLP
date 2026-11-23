import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ContextPool } from '../src/collaboration/context-pool.js';
import { createResearchTools } from '../src/collaboration/research.js';

test('a reviewer retrieves the captured web extract across transitive dependencies without fetching it again', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'pool-source-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  let fetches = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    fetches++;
    return new Response('<title>Sample</title><main>Observed value: 17.</main>', { headers: { 'content-type': 'text/html' } });
  });
  const pool = new ContextPool([{ id: 'a', prompt: '' }, { id: 'b', dependsOn: ['a'], prompt: '' },
    { id: 'c', dependsOn: ['b'], prompt: '' }], s => s, () => {});
  const writer = { rootId: 'a', taskId: 'fetch', agentId: 'researcher' };
  const tools = createResearchTools(directory, join(directory, 'research.jsonl'), true, () => {}, { allowedDomains: ['example.org'] });
  const fetchTool = pool.toolsFor(writer, tools, () => {}).find(tool => tool.name === 'web_fetch')!;
  for (let i = 1; i <= 10; i++) await fetchTool.execute('source-' + i, { url: 'https://example.org/' + i });
  const reader = pool.toolsFor({ rootId: 'c', taskId: 'deliver', agentId: 'reviewer' }, [], () => {})[0]!;
  const lookup = async (args: object) => {
    const part = (await reader.execute('lookup', args)).content[0];
    assert.ok(part?.type === 'text');
    return JSON.parse(part.text);
  };
  const recent = await lookup({ query: 'observed' });
  assert.equal(recent.entries.length, 8);
  assert.deepEqual((await lookup({ query: 'observed', before: recent.nextBefore })).entries.map((e: { id: number }) => e.id), [2, 1]);
  const first = await lookup({ id: 1 });
  assert.equal(first.url, 'https://example.org/1');
  assert.equal(first.text, 'Observed value: 17.');
  assert.equal(first.toolCallId, 'source-1');
  assert.equal(first.agentId, 'researcher');
  assert.equal(fetches, 10);
});
