import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseConfig, readJson } from '../src/config.js';
import { recordStageReview, sessionEvidenceDigest, summarizeSessions } from '../src/scenarios/review.js';
import { runScenario } from '../src/scenarios/runner.js';
import type { Scenario, SessionOptions } from '../src/scenarios/contracts.js';

const scenario: Scenario = {
  id: 'review-fixture', title: 'Synthetic review plumbing',
  agents: [{ id: 'worker', systemPrompt: 'Fixture only.', capabilities: [] }],
  stages: [{ id: 'task-1', title: 'Fixture', prompt: 'Write a fixture.' }],
};
async function fixture(outputDir: string, liveFixture = true, completed = true) {
  const config = parseConfig(readJson('configs/mock.json'), {});
  config.outputDir = outputDir;
  // No model call is made: this deterministic adapter is solely a review fixture.
  if (liveFixture) config.runtime.provider = 'ust';
  const options: SessionOptions = { systemId: 'review-fixture', packId: 'fixture', packVersion: '1', packSha256: 'a'.repeat(64), informationCutoff: '2026-11-15', protocol: liveFixture ? 'controlled' : 'mock-plumbing', human: async () => 'unused' };
  return runScenario(config, scenario, { id: 'deterministic-review-fixture', async runStage(context) {
    context.workspace.write('answer.txt', 'Synthetic artifact, not a teacher task answer.');
    if (!completed) throw new Error('Synthetic execution failure');
    return { answer: 'Synthetic submission.' };
  } }, options);
}
const review = { stageId: 'task-1', reviewer: 'fixture-reviewer', verdict: 'passed' as const, evidence: 'Synthetic fixture only; asserts review plumbing.', rubric: 'Fixture criterion: text file exists. Not a task-quality score.' };

test('manual reviews bind all evidence and preserve prior records without changing reports', async () => {
  const root = mkdtempSync(join(tmpdir(), 'scenario-review-'));
  try {
    const { directory } = await fixture(root);
    const reportBefore = readFileSync(join(directory, 'session-report.json'), 'utf8');
    const digest = sessionEvidenceDigest(directory);
    recordStageReview(directory, review);
    assert.equal(summarizeSessions(root)[0]!.quality, 'passed');
    recordStageReview(directory, { ...review, verdict: 'failed', evidence: 'Correction after additional manual inspection.' });
    assert.equal(readdirSync(join(directory, 'reviews')).length, 2);
    assert.equal(readFileSync(join(directory, 'session-report.json'), 'utf8'), reportBefore);
    assert.equal(sessionEvidenceDigest(directory), digest);
    assert.equal(summarizeSessions(root)[0]!.quality, 'failed');
    assert.ok(readFileSync(join(root, 'summary.csv'), 'utf8').includes('rubricSha256'));
    writeFileSync(join(directory, 'transcript.json'), '[]\n');
    assert.equal(summarizeSessions(root)[0]!.quality, 'invalid-review');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('changed stage files cannot retain a passing review or receive a new review', async () => {
  const root = mkdtempSync(join(tmpdir(), 'scenario-review-'));
  try {
    const { directory } = await fixture(root);
    recordStageReview(directory, review);
    writeFileSync(join(directory, 'stages', 'task-1', 'artifacts', 'answer.txt'), 'tampered');
    assert.throws(() => sessionEvidenceDigest(directory), /snapshot changed/);
    assert.throws(() => recordStageReview(directory, review), /snapshot changed/);
    assert.equal(summarizeSessions(root)[0]!.quality, 'invalid-review');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('mock and incomplete executions cannot acquire passing task reviews', async () => {
  const root = mkdtempSync(join(tmpdir(), 'scenario-review-'));
  try {
    const mock = await fixture(root, false);
    assert.throws(() => recordStageReview(mock.directory, review), /Mock plumbing/);
    const failed = await fixture(root, true, false);
    assert.throws(() => recordStageReview(failed.directory, review), /incomplete stage/);
    recordStageReview(failed.directory, { ...review, verdict: 'failed' });
    const rows = summarizeSessions(root);
    assert.equal(rows.find(r => r.runId === mock.report.runId)!.quality, 'mock-plumbing');
    assert.equal(rows.find(r => r.runId === failed.report.runId)!.quality, 'failed');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
