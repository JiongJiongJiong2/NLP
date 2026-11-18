import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import test from 'node:test';
import { commitTeacherDeliverables, teacherSnapshotSha256 } from '../src/strategies/jionglehe/teacher-full/delivery.js';

// Actual local Git fixture only. No teacher Agent work, task acceptance, network or remote push.
test('local Git preserves frozen CRLF bytes and Unicode/space paths with autocrlf enabled, including a clean delivery retry', async t => {
  const root = mkdtempSync(join(tmpdir(), 'teacher-delivery-local-git-'));
  t.after(() => {
    const absolute = resolve(root);
    assert.ok(absolute.startsWith(resolve(tmpdir()) + sep + 'teacher-delivery-local-git-'));
    rmSync(absolute, { recursive: true, force: true });
  });
  const git = (...args: string[]) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
  git('init', '--initial-branch=JiongleHe');
  git('config', 'user.name', 'Offline Git Fixture'); git('config', 'user.email', 'fixture@local.invalid');
  git('config', 'core.autocrlf', 'true'); git('config', 'core.quotePath', 'true');
  const attributes = readFileSync(resolve('.gitattributes'));
  writeFileSync(join(root, '.gitattributes'), attributes);
  writeFileSync(join(root, 'README.md'), 'Offline Git fixture, not a teacher submission.\n');
  git('add', '--', '.gitattributes', 'README.md'); git('commit', '--quiet', '--message', 'Fixture source candidate');
  const candidateCommit = git('rev-parse', 'HEAD');
  const origin = 'https://github.com/OfflineFixture/NotPushed.git'; git('remote', 'add', 'origin', origin);
  const relative = 'deliverables/teacher-mid/offline-fixture'; const directory = join(root, ...relative.split('/'));
  mkdirSync(directory, { recursive: true });
  const content = new Map([
    ['示例 app.html', 'MOCK first line\r\nMOCK 第二行\r\n'],
    ['nested/source file.py', '# MOCK local Git source fixture\r\nprint("fixture")\r\n'],
    ['provenance.json', JSON.stringify({ kind: 'teacher-mid-delivery-export', suiteId: 'offline-fixture',
      freeze: { candidateCommit }, stages: Array.from({ length: 6 }, () => ({ protocol: 'mock-plumbing' })) }, null, 2) + '\n'],
  ]);
  for (const [path, text] of content) {
    const absolute = join(directory, ...path.split('/')); mkdirSync(resolve(absolute, '..'), { recursive: true }); writeFileSync(absolute, text, 'utf8');
  }
  const files = [...content].map(([path, text]) => ({ path, bytes: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex') }));
  assert.match(git('check-attr', 'text', '--', relative + '/示例 app.html'), /text: unset$/);
  // This confirms the old line-oriented parser sees a quoted path on this machine.
  assert.match(git('status', '--porcelain=v1', '--untracked-files=all'), /"deliverables\//);
  const options = { repositoryRoot: root.replaceAll('\\', '/'), exportDirectory: directory, expectedExportSha256: teacherSnapshotSha256(files),
    expectedOriginUrl: origin, message: 'Offline fixture exact bytes; no remote push', push: false };
  const committed = await commitTeacherDeliverables(options);
  assert.equal(committed.status, 'committed-not-pushed'); assert.equal(committed.pushed, false);
  assert.notEqual(committed.commit, candidateCommit);
  for (const [path, text] of content) {
    const bytes = execFileSync('git', ['show', `HEAD:${relative}/${path}`], { cwd: root, windowsHide: true });
    assert.deepEqual(bytes, Buffer.from(text, 'utf8'));
  }
  assert.equal(git('status', '--porcelain=v1', '--untracked-files=all'), '');
  const retried = await commitTeacherDeliverables(options);
  assert.equal(retried.commit, committed.commit); assert.equal(retried.pushed, false);
});
