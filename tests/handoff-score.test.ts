import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DocumentDelivery } from '../src/strategies/bounty/handoff/delivery.js';
import { scoreDocumentBundle } from '../evaluation/handoff/score.js';
test('structurally valid wrong content fails independent review; missing review stays not_run', () => {
 const directory = mkdtempSync(join(tmpdir(), 'handoff-score-'));
 try {
  const receipt = new DocumentDelivery('task', directory, 'input').submit('compose', 'owner', [{ filename: 'report.md', body: 'An unsupported wrong recommendation.' }], ['report.md']);
  const rubric = { taskId: 'task', requiredFiles: ['report.md'], items: [{ id: 'decision', weight: 1, critical: true, description: 'Recommendation follows source constraints' }] };
  assert.equal(scoreDocumentBundle(receipt.ref, rubric).semanticStatus, 'not_run');
  const review = { taskId: 'task', artifactHash: receipt.artifactHash, reviewer: 'offline-test-reviewer', decisions: [{ id: 'decision', passed: false, evidence: 'Recommendation contradicts the supplied constraint.' }] };
  assert.equal(scoreDocumentBundle(receipt.ref, rubric, review).passed, false);
  assert.throws(() => scoreDocumentBundle(receipt.ref, rubric, { ...review, artifactHash: 'other' }));
 } finally { rmSync(directory, { recursive: true, force: true }); }
});
test('method-specific root requires explicit original-task binding for scoring', () => {
 const directory = mkdtempSync(join(tmpdir(), 'handoff-root-score-'));
 try {
  const receipt = new DocumentDelivery('task-R', directory, 'input').submit('compose', 'owner', [{ filename: 'report.md', body: 'Model report.' }], ['report.md']);
  const rubric = { taskId: 'task', requiredFiles: ['report.md'], items: [{ id: 'fact', weight: 1, critical: true, description: 'Correct fact' }] };
  assert.throws(() => scoreDocumentBundle(receipt.ref, rubric));
  assert.equal(scoreDocumentBundle(receipt.ref, rubric, undefined, 'task-R').semanticStatus, 'not_run');
 } finally { rmSync(directory, { recursive: true, force: true }); }
});
