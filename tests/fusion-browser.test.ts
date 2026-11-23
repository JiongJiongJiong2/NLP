import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBrowserTool, findFusionChromium } from '../src/collaboration/browser-check.js';

test('browser rejects paths beyond its artifact workspace', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-browser-path-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tool = createBrowserTool(dir, dir);
  await assert.rejects(tool.execute('outside', { entry: '../outside.html', steps: [] }), /inside workspace/);
});

test('real browser records UI observations and isolates named sessions between runs', { skip: !findFusionChromium() }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-browser-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const workspace = join(dir, 'artifacts'), evidence = join(dir, 'run');
  mkdirSync(workspace);
  writeFileSync(join(workspace, 'unused.js'), '/* not linked */');
  writeFileSync(join(workspace, 'counter.html'),
    '<title>Counter</title><output id="count"></output><button id="increment">Increase</button><script src="counter.js"></script>');
  writeFileSync(join(workspace, 'counter.js'), [
    "const draw = () => document.querySelector('#count').textContent = 'count=' + (localStorage.getItem('count') || 0);",
    "document.querySelector('#increment').onclick = () => { if (confirm('Increase?')) localStorage.setItem('count', Number(localStorage.getItem('count')) + 1); draw(); };",
    'draw();',
  ].join('\n'));
  const tool = createBrowserTool(workspace, evidence);
  const first = await tool.execute('one', { entry: 'counter.html', reviewArtifact: 'counter.js', session: 'demo', dialog: 'accept', screenshot: true,
    steps: [{ action: 'click', selector: '#increment' }, { action: 'expect', selector: '#count', value: 'count=1' }] });
  assert.equal(first.details.status, 'observed');
  assert.deepEqual(first.details.dialogs, [{ message: 'Increase?', response: 'accept' }]);
  assert.ok(first.details.servedFiles['counter.js']);
  assert.equal(first.details.reviewArtifactHash, createHash('sha256').update(readFileSync(join(workspace, 'counter.js'))).digest('hex'));
  assert.notEqual(first.details.reviewArtifactHash, first.details.entryHash);
  assert.ok(first.details.page.controls.some((c: { id: string }) => c.id === 'increment'));
  const bytes = readFileSync(join(evidence, first.details.screenshotFile.path));
  assert.equal(bytes.toString('ascii', 1, 4), 'PNG');
  assert.equal(createHash('sha256').update(bytes).digest('hex'), first.details.screenshotFile.sha256);
  const read = (which: typeof tool, value: string) => which.execute('read', { entry: 'counter.html', session: 'demo',
    steps: [{ action: 'expect', selector: '#count', value }] });
  assert.equal((await read(tool, 'count=1')).details.status, 'observed');
  const fresh = await read(createBrowserTool(workspace, evidence), 'count=1');
  assert.equal(fresh.details.status, 'failed');
  assert.equal(fresh.details.reviewArtifactHash, fresh.details.entryHash);
  assert.equal(fresh.details.observations[0].visibleText, 'count=0');
  const unused = await tool.execute('unused', { entry: 'counter.html', reviewArtifact: 'unused.js', steps: [] });
  assert.equal(unused.details.status, 'failed');
  assert.equal(unused.details.reviewArtifactHash, undefined);
  assert.match(unused.details.error, /not served/);
});
