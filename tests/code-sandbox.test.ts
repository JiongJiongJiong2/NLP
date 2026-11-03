import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { executeCode } from '../src/services/code-executor.js';
import { WorkspaceStore } from '../src/services/workspaces.js';

function store(t: { after(fn: () => void): void }) {
  const root = mkdtempSync(join(tmpdir(), 'bounty-private-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return new WorkspaceStore(root, ['A', 'B', 'C'], 'export function solve(x){return x}', [{ input: 1, expected: 1 }]);
}

test('guest code has no process, filesystem, network, loader or host-function bridge', async () => {
  const result = await executeCode('export function solve(){return [typeof process, typeof require, typeof fetch, typeof console, typeof WebAssembly]}', [null]);
  assert.equal(result.status, 'completed');
  assert.deepEqual(result.cases[0]!.value, Array(5).fill('undefined'));
  const imported = await executeCode('import fs from "node:fs"; export function solve(){return fs.readFileSync("evaluation/scorers/code-hidden.json","utf8")}', [null]);
  assert.equal(imported.cases[0]!.ok, false);
  const escaped = await executeCode('export function solve(){return ({}).constructor.constructor("return typeof process")()}', [null]);
  assert.equal(escaped.cases[0]!.value, 'undefined');
});

test('guest loops, allocation and mutation are bounded; caller data and later guests stay intact', async () => {
  for (const code of ['export function solve(){while(true){}}', 'export function solve(){return new Array(100000000).fill("x")}', 'export function solve(x){x.sort();return x}']) {
    const result = await executeCode(code, [[2, 1]]);
    assert.ok(result.status !== 'completed' || !result.cases[0]!.ok);
  }
  const input = [2, 1];
  const result = await executeCode('globalThis.secret=1; export function solve(x){return x}', [input]);
  assert.deepEqual(input, [2, 1]);
  assert.deepEqual(result.cases[0]!.value, [2, 1]);
  const fresh = await executeCode('export function solve(){return typeof secret}', [null]);
  assert.equal(fresh.cases[0]!.value, 'undefined');
});

test('worker cancellation waits for termination', async () => {
  const controller = new AbortController();
  const result = executeCode('export function solve(){while(true){}}', [null], { signal: controller.signal });
  controller.abort();
  assert.equal((await result).status, 'cancelled');
});

test('private file capabilities prevent cross-agent reads, traversal, symlinks and public-test changes', async (t) => {
  const files = store(t);
  files.write('B', 'notes.md', 'B-private');
  files.write('A', 'notes.md', 'A-private');
  assert.equal(files.read('A', 'notes.md'), 'A-private');
  for (const name of ['../private-1/notes.md', '/etc/hosts', 'evaluation/scorers/code-hidden.json']) assert.throws(() => files.read('A', name), /denied/);
  assert.throws(() => files.write('A', 'public-cases.json', '[]'), /read-only/);
  const outside = join(files.directory, 'outside.txt'); writeFileSync(outside, 'unchanged');
  const candidate = join(files.directory, 'private-0', 'candidate.js'); rmSync(candidate); symlinkSync(outside, candidate);
  assert.throws(() => files.read('A'), /Non-regular/);
  assert.throws(() => files.write('A', 'candidate.js', 'bad'), /Non-regular/);
  assert.equal(readFileSync(outside, 'utf8'), 'unchanged');
  await files.close();
});

test('only explicit exports transfer files; hashes preserve snapshots and sealing rejects late writes', async (t) => {
  const files = store(t);
  const original = files.read('B');
  files.write('A', 'candidate.js', 'export function solve(){return 2}');
  assert.equal(files.read('B'), original);
  const artifact = files.export('A');
  assert.ok(!JSON.stringify(files.list()).includes('notes.md'));
  files.write('A', 'candidate.js', 'export function solve(){return 3}');
  files.import('B', artifact.ref);
  assert.equal(files.read('B'), 'export function solve(){return 2}');
  assert.throws(() => files.import('C', `sha256:${'0'.repeat(64)}`), /Unknown/);
  await files.close();
  assert.throws(() => files.write('A', 'candidate.js', 'late'), /sealed/);
});

test('closing a workspace drains running checks before allowing a final freeze', async (t) => {
  const files = store(t);
  files.write('A', 'candidate.js', 'export function solve(){while(true){}}');
  const running = files.track(() => files.check('A'));
  await files.close();
  assert.equal((await running).execution.status, 'cancelled');
  assert.throws(() => files.write('A', 'notes.md', 'late side effect'), /sealed/);
});
