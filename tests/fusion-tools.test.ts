import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type } from '@sinclair/typebox';
import { createFusionTools } from '../src/collaboration/fusion-tools.js';
import { createResearchTools } from '../src/collaboration/research.js';

test('fusion receipts bind actual files, prior reads and a scoped repair/recheck', async t => {
  const root = mkdtempSync(join(tmpdir(), 'fusion-tools-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const events: { type: string; data: Record<string, unknown>; scope?: { agentId?: string; taskId?: string } }[] = [];
  const fusion = createFusionTools(root, root, (type, data, scope) => events.push({ type, data, scope }));
  // Simulate CXQ's existing JSON tool protocol with real files. The research and calculation tools are production implementations.
  const workspace = (name: string): AgentTool => ({ name, label: name, description: name, parameters: Type.Object({}),
    async execute(_id, input) {
      const { path, content } = input as { path: string; content: string };
      const file = join(root, path);
      if (name === 'workspace_write') writeFileSync(file, content);
      const data = name === 'workspace_write' ? { path, written: true } : { path, content: readFileSync(file, 'utf8') };
      return { content: [{ type: 'text', text: JSON.stringify(data) }], details: {} };
    } });
  const base = [workspace('workspace_write'), workspace('workspace_read'), ...createResearchTools(root, join(root, 'research.jsonl'), false, () => {})];
  const worker = (agent: string, task: string) => {
    const tools = fusion.forWorker(agent, task, () => {}, base);
    return (name: string, id: string, args: object) => tools.find(tool => tool.name === name)!.execute(id, args);
  };
  const writer = worker('author', 'build'), reviewer = worker('peer', 'check');
  const target = 'counter.md', targetArgs = { path: target };
  const calculation = { reviewArtifact: target, inputs: [{ name: 'n', value: 2, source: 'two items in fixture' }],
    steps: [{ name: 'total', operation: 'sum', operands: ['n'] }] };
  const verify = (id: string) => reviewer('verify_calculation', id, calculation);
  const lastReceipt = () => events.at(-1)!.data.receipt as Record<string, unknown>;
  await writer('workspace_write', 'write-1', { ...targetArgs, content: 'total 1' });
  await verify('no-read');
  assert.equal(lastReceipt().registered, false);
  await reviewer('workspace_read', 'read-1', targetArgs);
  await verify('calc-1');
  assert.equal(lastReceipt().registered, true);
  assert.deepEqual(events.at(-1)!.scope, { agentId: 'peer', taskId: 'check' });
  const issue = await reviewer('review_issue', 'issue', { artifact: target, finding: 'recomputed 2; artifact claims 1', evidenceCallId: 'calc-1' });
  const findingId = issue.details.findingId;
  await writer('workspace_write', 'write-2', { ...targetArgs, content: 'total 2' });
  await writer('review_fixed', 'fix', { findingId, change: 'updated total' });
  await verify('stale');
  assert.equal(lastReceipt().registered, false);
  await reviewer('workspace_read', 'read-2', targetArgs);
  await verify('calc-2');
  await reviewer('review_recheck', 'recheck', { findingId, passed: true, finding: 'displayed and computed value are both 2', evidenceCallId: 'calc-2' });
  assert.deepEqual(fusion.ledger.openFindings(), []);
  assert.equal(lastReceipt().status, 'verified');
  await reviewer('web_fetch', 'offline', { url: 'https://example.com/' });
  assert.equal(lastReceipt().status, 'unavailable');
  assert.equal(lastReceipt().url, undefined);
  await assert.rejects(reviewer('workspace_read', 'escape', { path: '../counter.md' }), /Invalid workspace path/);
  assert.equal(lastReceipt().status, 'failed');
  assert.equal(events.at(-1)!.data.toolCallId, 'escape');
});
