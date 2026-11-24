import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ARTIFACT_LIMITS, ArtifactWorkspace } from '../src/scenarios/workspace.js';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'nlp-artifacts-'));
  return { root, workspace: new ArtifactWorkspace(join(root, 'workspace')), close: () => rmSync(root, { recursive: true, force: true }) };
}

test('artifact stages preserve independent bytes, nested paths and verifiable hashes', () => {
  const f = fixture();
  try {
    f.workspace.write('app/index.html', '<h1>阶段一</h1>');
    f.workspace.write('data/bookings.json', '[]');
    const files = f.workspace.snapshot(join(f.root, 'stages', 'one', 'artifacts'));
    assert.equal(files.length, 2);
    assert.deepEqual(files[0], { path: 'app/index.html', bytes: Buffer.byteLength('<h1>阶段一</h1>'),
      sha256: createHash('sha256').update('<h1>阶段一</h1>').digest('hex') });
    f.workspace.write('app/index.html', '<h1>Stage two</h1>');
    assert.equal(readFileSync(join(f.root, 'stages', 'one', 'artifacts', 'app', 'index.html'), 'utf8'), '<h1>阶段一</h1>');
    assert.equal(f.workspace.read('app/index.html'), '<h1>Stage two</h1>');
    assert.throws(() => f.workspace.snapshot(join(f.root, 'stages', 'one', 'artifacts')), /already exists/);
    assert.throws(() => f.workspace.snapshot(join(f.workspace.root, 'nested')), /outside/);
    assert.throws(() => f.workspace.snapshot(f.workspace.root), /outside/);
  } finally { f.close(); }
});

test('workspace rejects traversal, credential paths and portable path aliases', () => {
  const f = fixture();
  try {
    for (const path of ['../outside.txt', 'a/../../outside.txt', '/outside.txt', 'C:\\outside.txt',
      '\\\\server\\share\\file', 'C:relative.txt', 'a\\..\\outside.txt', '.env', '.env.local',
      'nested/.git/config', 'node_modules/a.js', '.ssh/id_rsa', '.aws/credentials', 'credentials.json',
      'CON.txt', 'a./file', 'a /file', 'a//file', './file', 'a\0file']) {
      assert.throws(() => f.workspace.write(path, 'unsafe'), Error, path);
      assert.throws(() => f.workspace.read(path), Error, path);
    }
    f.workspace.write('nested\\valid.txt', 'valid');
    assert.equal(f.workspace.read('nested/valid.txt'), 'valid');
    assert.deepEqual(f.workspace.list().map((file) => file.path), ['nested/valid.txt']);
    mkdirSync(join(f.workspace.root, '.git'));
    assert.throws(() => f.workspace.list(), /Credential/);
  } finally { f.close(); }
});

test('configured secrets cannot be written or copied into submitted snapshots', () => {
  const f = fixture();
  try {
    const secure = new ArtifactWorkspace(f.workspace.root, ['unit-test-private-value']);
    assert.throws(() => secure.write('report.txt', 'unit-test-private-value'), /configured secret/);
    writeFileSync(join(secure.root, 'external.txt'), 'unit-test-private-value');
    assert.equal(secure.read('external.txt'), 'unit-test-private-value');
    assert.throws(() => secure.snapshot(join(f.root, 'submission')), /configured secret/);
    secure.write('external.txt', 'cleaned');
    assert.equal(secure.snapshot(join(f.root, 'submission'))[0]?.path, 'external.txt');
  } finally { f.close(); }
});

test('file, count and total byte limits also apply to externally created artifacts', () => {
  const f = fixture();
  try {
    assert.throws(() => f.workspace.write('large.txt', 'a'.repeat(ARTIFACT_LIMITS.fileBytes + 1)), /1 MiB/);
    for (let index = 0; index < ARTIFACT_LIMITS.files; index++) writeFileSync(join(f.workspace.root, `${index}.txt`), 'a');
    assert.throws(() => f.workspace.write('extra.txt', 'a'), /200 file/);
    f.workspace.write('0.txt', 'replacement');
    assert.equal(f.workspace.list().length, ARTIFACT_LIMITS.files);
    writeFileSync(join(f.workspace.root, 'extra.txt'), 'a');
    assert.throws(() => f.workspace.list(), /200 file/);
    assert.throws(() => f.workspace.snapshot(join(f.root, 'too-many')), /200 file/);
  } finally { f.close(); }
  const g = fixture();
  try {
    const chunk = Buffer.alloc(ARTIFACT_LIMITS.fileBytes, 'a');
    for (let index = 0; index < 10; index++) writeFileSync(join(g.workspace.root, `${index}.txt`), chunk);
    assert.throws(() => g.workspace.write('extra.txt', 'a'), /10 MiB/);
    writeFileSync(join(g.workspace.root, 'extra.txt'), 'a');
    assert.throws(() => g.workspace.snapshot(join(g.root, 'too-large')), /10 MiB/);
    writeFileSync(join(g.workspace.root, 'large.txt'), Buffer.alloc(ARTIFACT_LIMITS.fileBytes + 1));
    assert.throws(() => g.workspace.read('large.txt'), /1 MiB/);
  } finally { g.close(); }
});

test('workspace never follows directory links, root links or linked snapshot parents', (context) => {
  const f = fixture();
  try {
    const outside = join(f.root, 'outside');
    mkdirSync(outside);
    writeFileSync(join(outside, 'private.txt'), 'outside');
    const link = join(f.workspace.root, 'linked');
    try { symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir'); }
    catch (error) {
      if (['EPERM', 'EACCES', 'ENOSYS'].includes((error as NodeJS.ErrnoException).code ?? '')) {
        context.skip('Creating symbolic links is not permitted in this environment.');
        return;
      }
      throw error;
    }
    assert.throws(() => f.workspace.read('linked/private.txt'), /symbolic links or junctions/);
    assert.throws(() => f.workspace.write('linked/new.txt', 'unsafe'), /symbolic links or junctions/);
    assert.throws(() => f.workspace.list(), /symbolic links or junctions/);
    assert.throws(() => f.workspace.snapshot(join(f.root, 'snapshot')), /symbolic links or junctions/);
    const clean = new ArtifactWorkspace(join(f.root, 'clean'));
    const outsideLink = join(f.root, 'outside-link');
    symlinkSync(outside, outsideLink, process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => new ArtifactWorkspace(join(outsideLink, 'workspace')), /symbolic links or junctions/);
    assert.throws(() => clean.snapshot(join(outsideLink, 'snapshot')), /symbolic links or junctions/);
    assert.equal(readFileSync(join(outside, 'private.txt'), 'utf8'), 'outside');
  } finally { f.close(); }
});

test('hard-linked files cannot overwrite or submit a file outside the workspace', (context) => {
  const f = fixture();
  try {
    const outside = join(f.root, 'outside.txt');
    writeFileSync(outside, 'original');
    try { linkSync(outside, join(f.workspace.root, 'linked.txt')); }
    catch (error) {
      if (['EPERM', 'EACCES', 'ENOSYS', 'ENOTSUP'].includes((error as NodeJS.ErrnoException).code ?? '')) {
        context.skip('Creating hard links is not permitted in this environment.');
        return;
      }
      throw error;
    }
    assert.throws(() => f.workspace.read('linked.txt'), /hard links/);
    assert.throws(() => f.workspace.write('linked.txt', 'overwrite'), /hard links/);
    assert.throws(() => f.workspace.snapshot(join(f.root, 'snapshot')), /hard links/);
    assert.equal(readFileSync(outside, 'utf8'), 'original');
  } finally { f.close(); }
});
