import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { documentHash } from '../../src/strategies/bounty/handoff/delivery.js';
export interface ReviewItem { id: string; weight: number; critical: boolean; description: string }
export interface IndependentRubric { taskId: string; requiredFiles: string[]; items: ReviewItem[] }
export interface HumanReview { taskId: string; artifactHash: string; reviewer: string;
  decisions: { id: string; passed: boolean; evidence: string }[] }
/** Called after sealing. This module is never imported by task runtimes or source tools. */
export function scoreDocumentBundle(manifestPath: string, rubric: IndependentRubric, review?: HumanReview, expectedRootTaskId = rubric.taskId) {
  const text = readFileSync(manifestPath, 'utf8');
  const artifactHash = documentHash(text);
  const manifest = JSON.parse(text) as { rootTaskId: string; files: { filename: string; sha256: string; bytes: number }[] };
  if (!rubric.items.length || new Set(rubric.items.map(i => i.id)).size !== rubric.items.length || rubric.items.some(i => !Number.isFinite(i.weight) || i.weight <= 0)) throw Error('SCORE_RUBRIC_INVALID');
  if (manifest.rootTaskId !== expectedRootTaskId || new Set(manifest.files.map(f => f.filename)).size !== manifest.files.length ||
      manifest.files.length !== rubric.requiredFiles.length || rubric.requiredFiles.some(name => !manifest.files.some(f => f.filename === name))) throw Error('SCORE_FILE_SET');
  for (const file of manifest.files) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*\.(md|txt)$/.test(file.filename)) throw Error('SCORE_PATH');
    const bytes = readFileSync(join(dirname(manifestPath), file.filename));
    if (documentHash(bytes) !== file.sha256 || bytes.length !== file.bytes || !bytes.toString('utf8').trim()) throw Error('SCORE_FILE_INTEGRITY');
  }
  if (!review) return { taskId: rubric.taskId, artifactHash, structuralPassed: true, semanticStatus: 'not_run', score: null, passed: null };
  if (review.taskId !== rubric.taskId || review.artifactHash !== artifactHash || !review.reviewer.trim() ||
      review.decisions.length !== rubric.items.length || new Set(review.decisions.map(d => d.id)).size !== rubric.items.length ||
      rubric.items.some(item => !review.decisions.some(d => d.id === item.id && typeof d.passed === 'boolean' && d.evidence.trim()))) throw Error('SCORE_REVIEW_BINDING');
  const total = rubric.items.reduce((n, i) => n + i.weight, 0);
  const score = rubric.items.reduce((n, i) => n + (review.decisions.find(d => d.id === i.id)!.passed ? i.weight : 0), 0) / total;
  const criticalPassed = rubric.items.filter(i => i.critical).every(i => review.decisions.find(d => d.id === i.id)!.passed);
  return { taskId: rubric.taskId, artifactHash, structuralPassed: true, semanticStatus: 'reviewed', reviewer: review.reviewer,
    score, criticalPassed, passed: criticalPassed && score >= 0.8, decisions: review.decisions };
}
