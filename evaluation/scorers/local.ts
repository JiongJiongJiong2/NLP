import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { parseTaskPackages, type Grade, type SystemOutput, type TaskPackage } from '../contracts.js';
import { localScorerIdentity } from '../scorer-identity.js';

// Evaluation-side data. Never import this module from a runtime or Agent tool.
const expected: Record<string, unknown> = {
  'local-sort-01': ['apricot', 'kiwi', 'pear'],
  'local-extract-01': { city: 'Harbour', date: '2026-10-28', owner: 'Lin' },
  'local-join-01': { deadline: '2026-11-08', source: 'memo-b' },
  'local-aggregate-01': { u1: 2, u2: 1 },
  'local-dependency-01': ['fetch', 'lint', 'parse', 'test', 'ship'],
};
const publicFixture = readFileSync(new URL('../fixtures/local-v1/tasks.json', import.meta.url));
const canonical = parseTaskPackages(JSON.parse(publicFixture.toString('utf8')));
export const localScorerVersion = localScorerIdentity();

/** Exact structural JSON equality: object key order ignored; array order preserved. */
export function scoreLocal(task: TaskPackage, output: SystemOutput): Grade {
  const original = canonical.find((row) => row.id === task.id);
  // Resource caps may vary between experiments; the actual task content may not.
  if (!original || !isDeepStrictEqual({ ...original, limits: task.limits }, task) || !Object.hasOwn(expected, task.id)) {
    throw new Error('Scorer does not recognize this exact task package/version.');
  }
  if (output.taskId !== task.id) throw new Error('Scoring task/output ID mismatch.');
  const grade: Grade = {
    taskId: task.id, passed: false, scorerVersion: localScorerVersion,
    evidenceRef: 'output.json', reason: `execution_${output.executionStatus}`,
  };
  if (output.executionStatus !== 'completed') return grade;
  let value: unknown;
  try { value = JSON.parse(output.finalAnswer) as unknown; }
  catch { return { ...grade, reason: 'invalid_json_answer' }; }
  const passed = isDeepStrictEqual(value, expected[task.id]);
  return { ...grade, passed, reason: passed ? 'exact_json_match' : 'answer_mismatch' };
}
