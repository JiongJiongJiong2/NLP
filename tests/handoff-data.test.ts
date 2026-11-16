import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { loadHandoffInput } from '../src/strategies/bounty/handoff/input.js';
import { documentHash } from '../src/strategies/bounty/handoff/delivery.js';
test('development manifest hashes match and loaded sources exclude evaluator-only material', () => {
 const root = resolve('evaluation/data/handoff-v1');
 const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
 assert.equal(manifest.tasks.filter((t: any) => t.split === 'smoke').length, 2);
 assert.equal(manifest.tasks.filter((t: any) => t.split === 'development').length, 6);
 assert.equal(manifest.tasks.filter((t: any) => t.split === 'confirmation').length, 12);
 for (const family of ['multi-source-decision', 'version-exception-conflict', 'rules-js']) {
  assert.equal(manifest.tasks.filter((t: any) => t.split === 'development' && t.family === family).length, 2);
  assert.equal(manifest.tasks.filter((t: any) => t.split === 'confirmation' && t.family === family).length, 4);
 }
 for (const file of manifest.files) assert.equal(documentHash(readFileSync(join(root, file.path))), file.sha256, file.path);
 for (const task of manifest.tasks) {
  const loaded = loadHandoffInput(join(root, task.path));
  assert.equal(loaded.input.id, task.id);
  assert.ok(loaded.sourceManifest.every(source => source.path.startsWith(join(root, 'public') + '/')));
  assert.ok(loaded.sources.length >= 1);
  const rubric = JSON.parse(readFileSync(join(root, 'evaluator-only', `${task.id}.json`), 'utf8'));
  assert.equal(rubric.taskId, task.id);
  assert.ok(rubric.items.every((item: any) => item.critical));
 }
});
