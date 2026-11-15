import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256, safeId } from './pack.js';
import type { SessionReport } from './contracts.js';
import { ArtifactWorkspace, assertArtifactPathNoLinks } from './workspace.js';

export interface StageReview {
  schemaVersion: 1;
  kind: 'manual-stage-review';
  id: string;
  sequence: number;
  runId: string;
  stageId: string;
  reviewer: string;
  verdict: 'passed' | 'failed';
  evidence: string;
  rubric: { text: string; sha256: string };
  sessionEvidenceSha256: string;
  createdAt: string;
}
function json<T>(path: string): T { return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')) as T; }
export function readSession(directory: string): SessionReport {
  assertArtifactPathNoLinks(join(directory, 'session-report.json'));
  const report = json<SessionReport>(join(directory, 'session-report.json'));
  if (report.schemaVersion !== 1 || report.kind !== 'scenario-session' || !Array.isArray(report.stages)) throw new Error('Not a scenario session report');
  for (const stage of report.stages) {
    safeId(stage.stageId, 'stageId');
    if (stage.snapshot !== `stages/${stage.stageId}`) throw new Error('Invalid stage snapshot path');
  }
  return report;
}
/** Binds reviews to the report, conversation, configuration and actual frozen files. */
export function sessionEvidenceDigest(directory: string): string {
  const report = readSession(directory);
  const evidence: unknown[] = ['session-report.json', 'session-config.json', 'events.jsonl', 'transcript.json'].map(path => {
    assertArtifactPathNoLinks(join(directory, path));
    return { path, hash: sha256(readFileSync(join(directory, path))) };
  });
  for (const stage of report.stages) {
    const artifactPath = join(directory, 'stages', stage.stageId, 'artifacts');
    if (!existsSync(artifactPath) || !lstatSync(artifactPath).isDirectory()) throw new Error('Missing stage artifact snapshot');
    const artifacts = new ArtifactWorkspace(artifactPath).list();
    if (JSON.stringify(artifacts) !== JSON.stringify(stage.artifacts)) throw new Error(`Stage artifact snapshot changed: ${stage.stageId}`);
    const submissionPath = join(directory, 'stages', stage.stageId, 'submission.json');
    assertArtifactPathNoLinks(submissionPath);
    evidence.push({ stage: stage.stageId, artifacts, submissionHash: sha256(readFileSync(submissionPath)) });
  }
  return sha256(JSON.stringify(evidence));
}
export function recordStageReview(directory: string, input: { stageId: string; reviewer: string; verdict: 'passed' | 'failed'; evidence: string; rubric: string }): string {
  const report = readSession(directory);
  if (report.provider === 'mock' || report.protocol === 'mock-plumbing') throw new Error('Mock plumbing sessions cannot receive task correctness reviews');
  const stage = report.stages.find(s => s.stageId === input.stageId);
  if (!stage) throw new Error('Unknown stage');
  if (input.verdict !== 'passed' && input.verdict !== 'failed') throw new Error('Review verdict must be passed or failed');
  if (input.verdict === 'passed' && stage.execution !== 'completed') throw new Error('An incomplete stage cannot pass review');
  if (input.verdict === 'passed' && !report.usageComplete) throw new Error('A session with incomplete metering cannot pass comparison review');
  for (const value of [input.reviewer, input.evidence, input.rubric]) if (!value.trim()) throw new Error('Reviewer, evidence and rubric must be non-empty');
  const digest = sessionEvidenceDigest(directory);
  const reviewDir = join(directory, 'reviews');
  assertArtifactPathNoLinks(reviewDir);
  mkdirSync(reviewDir, { recursive: true });
  assertArtifactPathNoLinks(reviewDir);
  const sequence = readdirSync(reviewDir).filter(file => file.endsWith('.json')).length + 1;
  const review: StageReview = {
    schemaVersion: 1, kind: 'manual-stage-review', id: randomUUID(), sequence, runId: report.runId,
    stageId: input.stageId, reviewer: input.reviewer, verdict: input.verdict, evidence: input.evidence,
    rubric: { text: input.rubric, sha256: sha256(input.rubric) }, sessionEvidenceSha256: digest, createdAt: new Date().toISOString(),
  };
  // Exclusive creation also refuses a racing writer rather than replacing a review.
  const path = join(reviewDir, `${String(sequence).padStart(8, '0')}.json`);
  writeFileSync(path, JSON.stringify(review, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  return path;
}
export interface SummaryRow {
  runId: string; systemId: string; scenarioId: string; stageId: string; provider: string; model: string;
  protocol: string; informationCutoff: string; packSha256: string; execution: string;
  quality: 'unreviewed' | 'passed' | 'failed' | 'invalid-review' | 'mock-plumbing';
  rubricSha256: string; usageComplete: boolean; modelCalls: number; toolCalls: number; totalTokens: number; elapsedMs: number; humanWaitMs: number;
}
/** Per-stage records only: no uncalibrated cross-domain leaderboard. */
export function summarizeSessions(input: string): SummaryRow[] {
  const rows: SummaryRow[] = [];
  for (const entry of readdirSync(input, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const directory = join(input, entry.name);
    if (!existsSync(join(directory, 'session-report.json'))) continue;
    const report = readSession(directory);
    const reviewDir = join(directory, 'reviews');
    let reviews: StageReview[] = [];
    let damaged = false;
    if (existsSync(reviewDir)) {
      if (lstatSync(reviewDir).isSymbolicLink()) throw new Error('Review directory cannot be a symlink');
      for (const file of readdirSync(reviewDir).filter(f => f.endsWith('.json')).sort()) {
        try {
          if (lstatSync(join(reviewDir, file)).isSymbolicLink()) throw new Error('Review cannot be a symlink');
          const review = json<StageReview>(join(reviewDir, file));
          if (review.kind !== 'manual-stage-review' || review.schemaVersion !== 1 || review.runId !== report.runId || !Number.isSafeInteger(review.sequence) || review.sequence < 1 || !report.stages.some(stage => stage.stageId === review.stageId) || !['passed', 'failed'].includes(review.verdict) || !review.reviewer?.trim() || !review.evidence?.trim() || sha256(review.rubric.text) !== review.rubric.sha256) throw new Error('Invalid review');
          reviews.push(review);
        } catch { damaged = true; }
      }
    }
    let digest: string | undefined;
    try { digest = sessionEvidenceDigest(directory); } catch { damaged = true; }
    if (new Set(reviews.map(review => review.sequence)).size !== reviews.length) damaged = true;
    reviews = reviews.sort((a, b) => a.sequence - b.sequence);
    for (const stage of report.stages) {
      const review = reviews.filter(r => r.stageId === stage.stageId).at(-1);
      const quality: SummaryRow['quality'] = report.provider === 'mock' ? 'mock-plumbing' : damaged || (review && (review.sessionEvidenceSha256 !== digest || (review.verdict === 'passed' && stage.execution !== 'completed'))) ? 'invalid-review' : review?.verdict ?? 'unreviewed';
      rows.push({ runId: report.runId, systemId: report.systemId, scenarioId: report.scenarioId, stageId: stage.stageId, provider: report.provider, model: report.model,
        protocol: report.protocol, informationCutoff: report.informationCutoff, packSha256: report.packSha256, execution: stage.execution, quality, rubricSha256: review?.rubric.sha256 ?? '',
        usageComplete: report.usageComplete, modelCalls: stage.usage.modelCalls, toolCalls: stage.usage.toolCalls, totalTokens: stage.usage.totalTokens, elapsedMs: stage.elapsedMs, humanWaitMs: stage.humanWaitMs });
    }
  }
  writeFileSync(join(input, 'summary.json'), JSON.stringify({ schemaVersion: 1, kind: 'scenario-stage-summary', rows }, null, 2) + '\n', 'utf8');
  const keys: (keyof SummaryRow)[] = ['runId', 'systemId', 'scenarioId', 'stageId', 'provider', 'model', 'protocol', 'informationCutoff', 'packSha256', 'execution', 'quality', 'rubricSha256', 'usageComplete', 'modelCalls', 'toolCalls', 'totalTokens', 'elapsedMs', 'humanWaitMs'];
  const cell = (value: unknown) => { const text = String(value); return '"' + (/^[=+@-]/.test(text) ? "'" + text : text).replaceAll('"', '""') + '"'; };
  writeFileSync(join(input, 'summary.csv'), keys.join(',') + '\n' + rows.map(row => keys.map(key => cell(row[key])).join(',')).join('\n') + '\n', 'utf8');
  return rows;
}
