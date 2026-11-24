import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { FileMemoryStore } from '../src/collaboration/memory.js';
import { CheckpointStore } from '../src/strategies/soleil/blackboard/checkpoints.js';
import { UploadStore } from '../src/strategies/soleil/raft-workspace/uploads.js';
import { WorkspaceService } from '../src/strategies/soleil/raft-workspace/workspace.js';
import { listArtifacts, readArtifact } from '../src/strategies/soleil/raft-workspace/artifacts.js';

test('a running project cannot overwrite sibling history if its directory becomes a link before completion', async () => {
  const root = mkdtempSync(join(tmpdir(), 'workspace-background-link-')), a = join(root, 'a'), b = join(root, 'b');
  mkdirSync(a); mkdirSync(b);
  let release!: () => void, began!: () => void;
  const entered = new Promise<void>(resolve => { began = resolve; }), gate = new Promise<void>(resolve => { release = resolve; });
  writeFileSync(join(a, 'state.json'), JSON.stringify({ version: 1, tasks: [], messages: [{ text: 'A_ONLY preserved history' }], questions: [] }));
  const preserved = readFileSync(join(a, 'state.json'));
  const service = new WorkspaceService({ path: join(b, 'state.json'), artifactRoot: join(b, 'artifacts'), agents: [], provider: 'mock', model: 'fixture',
    executeTask: async () => { began(); await gate; return { answer: 'B background result', elapsedMs: 1 }; }, reviewTask: async () => ({ answer: 'MOCK review', elapsedMs: 1 }) });
  try {
    service.postMessage('Run in B'); await entered;
    renameSync(b, join(root, 'b-saved')); symlinkSync(a, b);
    const finished = service.waitForIdle(); release(); await finished;
    assert.deepEqual(readFileSync(join(a, 'state.json')), preserved);
    assert.throws(() => service.snapshot(), /symbolic|存储|工作区/i);
  } finally { release(); rmSync(root, { recursive: true, force: true }); }
});

test('an in-flight upload rechecks its ancestors after parsing before it writes source bytes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'workspace-upload-link-')), a = join(root, 'a'), b = join(root, 'b');
  mkdirSync(a); mkdirSync(b);
  const owner = new UploadStore(join(a, 'uploads')), other = new UploadStore(join(b, 'uploads'));
  try {
    const saved = await owner.add('source.txt', Buffer.from('A_ONLY source'));
    const incoming = other.add('source.txt', Buffer.from('B_MUST_NOT_ENTER_A')); await Promise.resolve();
    renameSync(b, join(root, 'b-saved')); symlinkSync(a, b);
    await assert.rejects(incoming, /symbolic|存储|目录/i);
    assert.equal(owner.list().length, 1); assert.equal(owner.text(saved.id), 'A_ONLY source');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('memory, checkpoints and file reads reject a replaced workspace ancestor', async () => {
  const root = mkdtempSync(join(tmpdir(), 'workspace-memory-link-')), a = join(root, 'a'), b = join(root, 'b');
  mkdirSync(a); mkdirSync(b);
  const aMemoryPath = join(a, 'artifacts.memory.json'), bMemoryPath = join(b, 'artifacts.memory.json');
  const owner = new FileMemoryStore(aMemoryPath), other = new FileMemoryStore(bMemoryPath);
  const aProgressPath = join(a, 'artifacts.progress.json'), aProgress = new CheckpointStore(aProgressPath, join(a, 'artifacts'), () => {});
  const bProgress = new CheckpointStore(join(b, 'artifacts.progress.json'), join(b, 'artifacts'), () => {});
  try {
    await owner.put({ id: 'a', scope: 'shared', content: 'A_ONLY memory', sourceTaskIds: [] });
    await other.put({ id: 'b', scope: 'shared', content: 'B_ONLY memory', sourceTaskIds: [] });
    aProgress.note('a', 'a', 'worker-a', 'A_ONLY progress', 'Next A'); bProgress.note('b', 'b', 'worker-a', 'B_ONLY progress', 'Next B');
    mkdirSync(join(a, 'artifacts')); writeFileSync(join(a, 'artifacts/result.md'), 'A_ONLY product');
    const memory = readFileSync(aMemoryPath), progress = readFileSync(aProgressPath);
    renameSync(b, join(root, 'b-saved')); symlinkSync(a, b);
    await assert.rejects(other.put({ id: 'b2', scope: 'shared', content: 'B must not enter A', sourceTaskIds: [] }), /symbolic|存储|目录/i);
    assert.throws(() => new FileMemoryStore(bMemoryPath), /symbolic|存储|目录/i);
    assert.throws(() => bProgress.note('b', 'b', 'worker-a', 'Do not overwrite A', ''), /symbolic|存储|目录/i);
    assert.throws(() => readArtifact(join(b, 'artifacts'), 'result.md'), /symbolic|存储|目录/i);
    assert.deepEqual(listArtifacts(join(b, 'artifacts')), []);
    assert.deepEqual(readFileSync(aMemoryPath), memory); assert.deepEqual(readFileSync(aProgressPath), progress);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
