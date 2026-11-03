import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { WorkspaceStore } from '../src/services/workspaces.js';
import { codeTools } from '../evaluation/adapters/code.js';

test('file tools bind identity outside model arguments and never list private notes', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'bounty-tool-identity-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const files = new WorkspaceStore(root, ['A', 'B', 'C'], 'export function solve(x){return x}', []);
  files.write('A', 'notes.md', 'A-private'); files.write('B', 'notes.md', 'B-private');
  const tools = codeTools(files, 'A', () => {}, 'root');
  const read = tools.find((tool) => tool.name === 'read_file')!;
  const value = await read.execute('test', { name: 'notes.md', actor: 'B' });
  assert.ok(JSON.stringify(value).includes('A-private'));
  assert.ok(!JSON.stringify(value).includes('B-private'));
  const list = await tools.find((tool) => tool.name === 'list_artifacts')!.execute('test', {});
  assert.ok(!JSON.stringify(list).includes('private'));
  await files.close();
});
