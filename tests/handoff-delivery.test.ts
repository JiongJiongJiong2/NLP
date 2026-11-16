import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DocumentDelivery } from '../src/strategies/bounty/handoff/delivery.js';

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'handoff-delivery-'));
  return { directory, service: new DocumentDelivery('root', directory, 'input-hash'),
    close: () => rmSync(directory, { recursive: true, force: true }) };
}
test('document bundle preserves model content and verifies actual bytes, identity and root scope', () => {
  const f = fixture();
  try {
    const body = '# Report\n\nExplicit uncertainty remains.\n';
    const receipt = f.service.submit('owner.compose.1', 'owner', [{ filename: 'report.md', body }], ['report.md']);
    assert.equal(readFileSync(join(dirname(receipt.ref), 'report.md'), 'utf8'), body);
    assert.equal(f.service.verify(receipt, { rootTaskId: 'root', scope: 'root', actor: 'owner' }), true);
    for (const expected of [{ rootTaskId: 'other' }, { rootTaskId: 'root', scope: 'work' as const }, { rootTaskId: 'root', actor: 'researcher' }]) {
      assert.equal(f.service.verify(receipt, expected), false);
    }
    assert.equal(f.service.verify({ ...receipt, artifactHash: 'forged' }, { rootTaskId: 'root' }), false);
    assert.equal(f.service.completion('other'), undefined);
    assert.deepEqual(f.service.completion('owner.compose.1'), receipt);
    assert.throws(() => f.service.submit('next', 'owner', [{ filename: 'report.md', body }], ['report.md']));
    writeFileSync(join(dirname(receipt.ref), 'report.md'), 'tampered');
    assert.equal(f.service.verify(receipt, { rootTaskId: 'root' }), false);
    assert.equal(f.service.completion('owner.compose.1'), undefined);
  } finally { f.close(); }
});
test('invalid, empty, duplicate, unauthorized and cancelled submissions issue no completion', () => {
  for (const files of [[{ filename: '../escape.md', body: 'x' }], [{ filename: 'report.md', body: ' ' }],
    [{ filename: 'report.md', body: 'x' }, { filename: 'report.md', body: 'y' }], []]) {
    const f = fixture();
    try { assert.throws(() => f.service.submit('compose', 'owner', files, ['report.md'])); assert.equal(f.service.completion('compose'), undefined); }
    finally { f.close(); }
  }
  const f = fixture();
  try {
    const files = [{ filename: 'report.md', body: 'x' }];
    assert.throws(() => f.service.submit('worker', 'researcher', files, ['report.md']));
    assert.throws(() => f.service.submit('compose', 'owner', files, ['report.md'], AbortSignal.abort()));
    assert.equal(f.service.completion('compose'), undefined);
  } finally { f.close(); }
});
test('multi-file Markdown and TXT bundle commits all model-authored bytes together', () => {
 const f = fixture();
 try {
  const receipt = f.service.submit('compose', 'owner', [{ filename: 'comparison.md', body: '# Comparison\nModel analysis.' },
   { filename: 'decision.txt', body: 'Model recommendation with limitations.' }], ['comparison.md', 'decision.txt']);
  assert.equal(f.service.verify(receipt, { rootTaskId: 'root', scope: 'root' }), true);
  assert.equal(JSON.parse(readFileSync(receipt.ref, 'utf8')).files.length, 2);
 } finally { f.close(); }
});
