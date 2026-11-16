import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeFinal, type Gold } from '../evaluation/performance-pipeline/score.js';
import { fixtureCorpus, fixtureTask } from '../evaluation/performance-pipeline/fixture.js';
const corpus = fixtureCorpus(), task = fixtureTask('easy');
task.targets[0]!.requiredFields = ['version', 'encryption'];
const gold: Gold = { version: 'performance-structured-gold-v1', taskId: task.id, targets: [{ targetId: 't1', verdict: 'supported', findings: { version: ['B'], encryption: ['required'] }, evidencePackages: [['policy/p1']] }] };
const answer = () => ({ taskId: task.id, claims: [{ targetId: 't1', verdict: 'supported', explanation: 'Version B requires encryption.', findings: { version: 'B', encryption: 'required' }, citations: [corpus.read({ docId: 'policy', passageId: 'p1' }).reference] }], markdown: 'Version B requires encryption.' });
test('structured scorer covers paraphrase, wrong inference, missing evidence, absence, version, extras and forgery', () => {
  assert.equal(gradeFinal(answer(), task, corpus, gold).structuredPass, true);
  const paraphrase = answer(); paraphrase.claims[0]!.explanation = 'Encryption is obligatory under B.';
  assert.equal(gradeFinal(paraphrase, task, corpus, gold).structuredPass, true);
  const wrong = answer(); wrong.claims[0]!.findings.encryption = 'optional';
  assert.equal(gradeFinal(wrong, task, corpus, gold).structuredPass, false);
  const missing = answer(); missing.claims[0]!.citations = [];
  assert.equal(gradeFinal(missing, task, corpus, gold).structuredPass, false);
  const absence = answer(); absence.claims[0]!.verdict = 'refuted';
  assert.equal(gradeFinal(absence, task, corpus, gold).structuredPass, false);
  const version = answer(); version.claims[0]!.findings.version = 'A';
  assert.equal(gradeFinal(version, task, corpus, gold).structuredPass, false);
  const background = answer(); background.claims[0]!.citations.push(background.claims[0]!.citations[0]!);
  assert.equal(gradeFinal(background, task, corpus, gold).structuredPass, true);
  const forged = answer(); forged.claims[0]!.citations[0]!.passageSha256 = '0'.repeat(64);
  assert.equal(gradeFinal(forged, task, corpus, gold).structuredPass, false);
  const partial = answer(); partial.claims = [];
  assert.equal(gradeFinal(partial, task, corpus, gold).structuredPass, false);
  // No claim that automatic field checks verify arbitrary prose reasoning.
  const contradicted = answer(); contradicted.markdown = 'Version B makes encryption optional.';
  assert.equal(gradeFinal(contradicted, task, corpus, gold).proseReviewRequired, true);
});

test('sealed score binds actual runtime answer and requires hash-bound prose review', async () => {
  const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const { sealScoreInput } = await import('../evaluation/performance-pipeline/seal.js');
  const { gradeSealed } = await import('../evaluation/performance-pipeline/score.js');
  const file = join(mkdtempSync(join(tmpdir(), 'pipeline-score-')), 'output.json');
  const final = answer();
  const output = { final, report: { results: [{ taskId: task.id, status: 'success', answer: JSON.stringify(final) }] }, validationError: null, methodCompliance: true };
  writeFileSync(file, JSON.stringify(output)); const seal = sealScoreInput(file, task, corpus);
  assert.equal(gradeSealed(file, task, corpus, gold).rootPass, null);
  assert.equal(gradeSealed(file, task, corpus, gold, { outputSha256: seal.outputSha256, allExplanationsAndMarkdownConsistent: false, reviewer: 'test fixture', limitation: 'scripted' }).rootPass, false);
  assert.equal(gradeSealed(file, task, corpus, gold, { outputSha256: seal.outputSha256, allExplanationsAndMarkdownConsistent: true, reviewer: 'test fixture', limitation: 'scripted, not independent human review' }).rootPass, true);
  assert.throws(() => sealScoreInput(file, task, corpus));
  writeFileSync(file, readFileSync(file, 'utf8') + ' ');
  assert.throws(() => gradeSealed(file, task, corpus, gold), /SEAL_MISMATCH/);
});

test('execution import canary allows pipeline but rejects scoring module', async () => {
  const { execFileSync } = await import('node:child_process');
  const env = { ...process.env, NLP_PERFORMANCE_EXECUTION: '1' };
  execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', "await import('./src/strategies/bounty/performance-pipeline/pipeline.ts')"], { cwd: process.cwd(), env });
  assert.throws(() => execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', "await import('./evaluation/performance-pipeline/score.ts')"], { cwd: process.cwd(), env, stdio: 'pipe' }), /SCORER_IMPORTED_DURING_EXECUTION/);
});
