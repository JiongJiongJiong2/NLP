import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DocumentDelivery } from '../src/strategies/bounty/handoff/delivery.js';
import { scoreCodeArtifact } from '../evaluation/handoff/code-score.js';
test('independent QuickJS checks distinguish a wrong boundary from a correct implementation', async () => {
 const dir = mkdtempSync(join(tmpdir(), 'handoff-code-score-'));
 try {
  for (const [name, code, expected] of [['wrong', 'export function solve(x){return x < 500 ? "letter" : "parcel"}', false],
   ['correct', 'export function solve(x){return x <= 500 ? "letter" : "parcel"}', true]] as const) {
   const receipt = new DocumentDelivery(name, join(dir, name), 'input').submit('compose', 'owner', [{ filename: 'code.txt', body: code }], ['code.txt']);
   const grade = await scoreCodeArtifact(receipt.ref, { artifact: 'code.txt', cases: [{ input: 500, expected: 'letter' }, { input: 501, expected: 'parcel' }] });
   assert.equal(grade.passed, expected, JSON.stringify(grade.execution));
   assert.equal(grade.explanationAcceptance, 'requires_independent_review');
  }
 } finally { rmSync(dir, { recursive: true, force: true }); }
});
