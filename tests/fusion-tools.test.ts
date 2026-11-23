import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type } from '@sinclair/typebox';
import { findFusionChromium } from '../src/collaboration/browser-check.js';
import { createFusionTools } from '../src/collaboration/fusion-tools.js';
import { createResearchTools } from '../src/collaboration/research.js';

// Simulate CXQ's existing JSON tool protocol with real files. Research, browser and calculation tools use their production implementations.
function workspace(root: string, name: string): AgentTool {
  return { name, label: name, description: name, parameters: Type.Object({}),
    async execute(_id, input) {
      const { path, content } = input as { path: string; content: string };
      const file = join(root, path);
      if (name === 'workspace_write') writeFileSync(file, content);
      const data = name === 'workspace_write' ? { path, written: true } : { path, content: readFileSync(file, 'utf8') };
      return { content: [{ type: 'text', text: JSON.stringify(data) }], details: {} };
    } };
}

test('fusion receipts bind actual files, prior reads and a scoped repair/recheck', async t => {
  const root = mkdtempSync(join(tmpdir(), 'fusion-tools-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const events: { type: string; data: Record<string, unknown>; scope?: { agentId?: string; taskId?: string } }[] = [];
  const fusion = createFusionTools(root, root, (type, data, scope) => events.push({ type, data, scope }));
  const base = [workspace(root, 'workspace_write'), workspace(root, 'workspace_read'), ...createResearchTools(root, join(root, 'research.jsonl'), false, () => {})];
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

test('browser evidence points to the served JS author and becomes stale when another served file changes',
  { skip: !findFusionChromium() }, async t => {
    const root = mkdtempSync(join(tmpdir(), 'fusion-browser-review-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const fusion = createFusionTools(root, root, () => {});
    const worker = (agent: string) => {
      const tools = fusion.forWorker(agent, 'build-or-review', () => {}, [workspace(root, 'workspace_write')]);
      return (name: string, id: string, args: object) => tools.find(tool => tool.name === name)!.execute(id, args);
    };
    const html = worker('page-author'), js = worker('script-author'), qa = worker('qa');
    const entry = 'page.html', asset = 'render.js', style = 'style.css';
    await html('workspace_write', 'page', { path: entry,
      content: '<link rel="stylesheet" href="style.css"><div id="state"></div><script src="render.js"></script>' });
    await html('workspace_write', 'style', { path: style, content: '#state { color: blue; }' });
    const writeScript = (text: string) => js('workspace_write', 'script-' + text, { path: asset,
      content: 'document.getElementById("state").textContent = ' + JSON.stringify(text) });
    const check = (id: string) => qa('browser_check', id, { entry, reviewArtifact: asset,
      steps: [{ action: 'expect', selector: '#state', value: 'ready' }] });
    await writeScript('waiting');
    const failed = await check('first');
    assert.equal(failed.details.status, 'failed');
    const issue = await qa('review_issue', 'issue', { artifact: asset, finding: 'page displays waiting', evidenceCallId: 'first' });
    assert.equal(issue.details.producerId, 'script-author');
    assert.equal(issue.details.originalCheck.resources[style], failed.details.servedFiles[style]);
    assert.ok(issue.details.originalCheck.resources[style]);
    const findingId = issue.details.findingId;
    await writeScript('ready');
    await js('review_fixed', 'fixed', { findingId, change: 'set the ready status' });
    await check('second');
    const retest = await qa('review_recheck', 'retest', { findingId, passed: true, finding: 'ready appeared', evidenceCallId: 'second' });
    assert.equal(retest.details.status, 'verified');
    await html('workspace_write', 'restyle', { path: style, content: '#state { display: none; }' });
    assert.equal(fusion.ledger.list()[0]?.status, 'stale');
    const afterRestyle = await check('after-restyle');
    assert.equal(afterRestyle.details.status, 'failed');
    assert.equal(afterRestyle.details.observations[0].visible, false);
  });
