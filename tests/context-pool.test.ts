import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Type } from '@sinclair/typebox';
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

test('captured reads remain exact across file changes and are scoped to one execution', async () => {
  const pool = new ContextPool([{ id: 'root', prompt: '' }], text => text.replaceAll('private-key', '[REDACTED]'), () => {});
  const path = 'draft.md';
  const original = 'Context line.\n'.repeat(150) + 'Deadline: 16:45 UTC.\n' + 'Details.\n'.repeat(150);
  let content = original;
  const [read, lookup] = pool.toolsFor({ rootId: 'root', agentId: 'author', taskId: 'write' }, [{
    name: 'workspace_read', label: 'Read', description: 'Read saved content', parameters: Type.Object({}),
    async execute() {
      const sha256 = createHash('sha256').update(content).digest('hex');
      return { content: [{ type: 'text', text: JSON.stringify({ path, sha256, content }) }], details: {} };
    },
  }], () => {});
  const result = await read!.execute('read-one', { path, startLine: 2, endLine: 400 });
  assert.equal(result.content[0]?.type, 'text');
  const ref = result.details.contextObservation;
  assert.deepEqual((await read!.execute('read-again', { path, startLine: 2, endLine: 400 })).details.contextObservation, ref);
  assert.notEqual((await read!.execute('different-range', { path, startLine: 3 })).details.contextObservation.observationId, ref.observationId);

  content = 'New version.\n'.repeat(200);
  const replacement = await read!.execute('read-new', { path, startLine: 2, endLine: 400 });
  assert.notEqual(replacement.details.contextObservation.observationId, ref.observationId);
  const part = (await lookup!.execute('lookup', { observationId: ref.observationId, offset: original.indexOf('Deadline:'), maxChars: 110 })).content[0];
  assert.ok(part?.type === 'text');
  const observation = JSON.parse(part.text);
  assert.deepEqual([observation.path, observation.startLine, observation.endLine], [path, 2, 400]);
  assert.ok(observation.text.startsWith('Deadline: 16:45 UTC.'));
  assert.ok(observation.nextOffset > observation.offset);
  assert.equal(observation.sha256, createHash('sha256').update(original).digest('hex'));

  const [other] = pool.toolsFor({ rootId: 'root', agentId: 'reviewer', taskId: 'review' }, [], () => {});
  await assert.rejects(other!.execute('unscoped', { observationId: ref.observationId }), /unavailable in this execution/);
  content += 'private-key';
  assert.equal((await read!.execute('sensitive', { path })).details.contextObservation, undefined);
});
