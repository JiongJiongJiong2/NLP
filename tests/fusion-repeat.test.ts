import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type } from '@sinclair/typebox';
import { createFusionTools } from '../src/collaboration/fusion-tools.js';
import { fileExcerpt } from '../src/collaboration/workspace-read.js';

const file = 'article.md';
const result = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }], details: {} });

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'fusion-repeat-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, file), 'intro\nEvidence in the middle.\nend');
  const events: { type: string; data: Record<string, unknown>; scope?: { agentId?: string; taskId?: string } }[] = [];
  const fusion = createFusionTools(root, root, (type, data, scope) => events.push({ type, data, scope }));
  const read: AgentTool = {
    name: 'workspace_read', label: 'Read workspace', description: 'Fixture reader',
    parameters: Type.Object({ path: Type.String(), startLine: Type.Optional(Type.Integer()), endLine: Type.Optional(Type.Integer()) }),
    async execute(_callId, args) {
      const { path, startLine, endLine } = args as { path: string; startLine?: number; endLine?: number };
      return result({ path, content: fileExcerpt(readFileSync(join(root, path), 'utf8'), startLine, endLine) });
    },
  };
  const fetch: AgentTool = {
    name: 'web_fetch', label: 'Read source', description: 'Fixture source', parameters: Type.Object({ url: Type.String() }),
    async execute(callId, input) {
      const { url } = input as { url: string };
      return url.endsWith('/missing') ? result({ unavailable: true })
        : result({ url, text: 'Public artifact data supports the headline.', retrievedAt: callId });
    },
  };
  const worker = (agent: string, task: string) => {
    const tools = fusion.forWorker(agent, task, () => {}, [read, fetch]);
    return async (tool: string, id: string, args: object) => {
      const response = await tools.find(item => item.name === tool)!.execute(id, args);
      const text = response.content[0];
      assert.ok(text?.type === 'text');
      return JSON.parse(text.text);
    };
  };
  return { root, events, worker };
}

test('exact repeats keep full text and tag the effective range, file version and original call', async t => {
  const { root, events, worker } = fixture(t);
  const review = worker('reviewer', 'review');
  assert.equal((await review('workspace_read', 'first', { path: file })).repeatRead, undefined);
  assert.equal((await review('workspace_read', 'different-range', { path: file, startLine: 2, endLine: 2 })).repeatRead, undefined);
  await assert.rejects(review('workspace_read', 'bad-range', { path: file, startLine: 8 }), /beyond the end/);
  const repeated = await review('workspace_read', 'same-range', { path: file, startLine: 1, endLine: 100 });
  assert.equal(repeated.content, 'intro\nEvidence in the middle.\nend');
  assert.equal(repeated.repeatRead.firstToolCallId, 'first');
  assert.equal(repeated.repeatRead.readsWithoutProgress, 2);
  const readEvent = events.find(event => event.type.endsWith('.artifact') && event.data.toolCallId === 'same-range');
  const receipt = readEvent?.data.receipt as Record<string, unknown>;
  assert.deepEqual(receipt.range, { startLine: 1, endLine: 3 });
  assert.equal(receipt.contentSha256, createHash('sha256').update(repeated.content).digest('hex'));
  assert.equal(events.filter(event => event.type.endsWith('.repeat_read')).length, 1);
  assert.equal((await worker('peer', 'review')('workspace_read', 'peer-read', { path: file })).repeatRead, undefined);
  assert.equal((await worker('reviewer', 'recheck')('workspace_read', 'recheck-read', { path: file })).repeatRead, undefined);
  assert.equal((await worker('reviewer', 'review')('workspace_read', 'new-execution', { path: file })).repeatRead, undefined);
  writeFileSync(join(root, file), 'changed version');
  assert.equal((await review('workspace_read', 'changed', { path: file })).repeatRead, undefined);
});

test('recorded checks require scoped tool evidence and reset nudges only for a new claim and evidence', async t => {
  const { events, worker } = fixture(t);
  const review = worker('reviewer', 'review');
  const peer = worker('peer', 'review');
  const read = (id: string) => review('workspace_read', id, { path: file });
  const record = (id: string, evidenceCallId: string, check = 'Headline wording') => review('review_record_check', id, {
    check, evidenceCallId, outcome: 'supported', finding: 'The source describes the headline event.',
  });
  await read('first');
  await read('first-repeat');
  assert.equal((await review('web_fetch', 'failed-fetch', { url: 'https://example.com/missing' })).evidenceCallId, undefined);
  await assert.rejects(record('failed-check', 'failed-fetch'), /actual check/);
  await peer('web_fetch', 'peer-fetch', { url: 'https://example.com/source' });
  await assert.rejects(record('peer-check', 'peer-fetch'), /this worker execution/);
  const fetched = await review('web_fetch', 'fetch-1', { url: 'https://example.com/source' });
  const observed = await record('check-1', fetched.evidenceCallId);
  assert.equal(observed.evidenceTool, 'web_fetch');
  assert.equal(observed.recorded, true);
  assert.equal((await read('after-progress')).repeatRead, undefined);
  const fetchedAgain = await review('web_fetch', 'fetch-2', { url: 'https://example.com/source' });
  assert.equal((await record('same-check', fetchedAgain.evidenceCallId, '  HEADLINE    WORDING ')).recorded, false);
  const repeated = await read('post-duplicate-check');
  assert.equal(repeated.repeatRead.readsWithoutProgress, 2);
  assert.equal(repeated.repeatRead.recentChecks[0].evidenceCallId, fetchedAgain.evidenceCallId);
  const checkEvent = events.find(event => event.type.endsWith('.check') && event.data.toolCallId === 'check-1');
  assert.deepEqual(checkEvent?.scope, { agentId: 'reviewer', taskId: 'review' });
});
