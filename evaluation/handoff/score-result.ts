import { readFileSync } from 'node:fs';
import { scoreDocumentBundle, type IndependentRubric, type HumanReview } from './score.js';
/** Score one sealed batch root, retaining method and original task identity. */
export function scoreHandoffResult(resultPath: string, rubric: IndependentRubric, review?: HumanReview) {
 const result = JSON.parse(readFileSync(resultPath, 'utf8'));
 if (result.version !== 'document-handoff-v1' || result.originalTaskId !== rubric.taskId || !['S', 'B', 'R'].includes(result.method)) throw Error('SCORE_RESULT_IDENTITY');
 const root = result.report.results[0];
 if (!root?.artifact) return { taskId: rubric.taskId, method: result.method, executionStatus: root?.status ?? 'failed',
  methodCompliant: result.methodCompliant, artifactSubmitted: false, semanticStatus: 'not_run', score: null, error: root?.error ?? null };
 if (root.taskId !== `${rubric.taskId}-${result.method}` || root.artifact.rootTaskId !== root.taskId) throw Error('SCORE_ROOT_BINDING');
 return { ...scoreDocumentBundle(root.artifact.ref, rubric, review, root.taskId), method: result.method,
  methodCompliant: result.methodCompliant, artifactSubmitted: true, usage: result.report.usage,
  usageCompleteness: result.usageCompleteness, httpAttempts: result.httpAttempts, elapsedMs: result.elapsedMs };
}
