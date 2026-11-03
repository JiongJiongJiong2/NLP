import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { executeCode } from '../../src/services/code-executor.js';
import { contentHash, type PublicCase } from '../../src/services/workspaces.js';
import { loadCodeProblem } from '../adapters/code.js';
import type { Grade, SystemOutput, TaskPackage } from '../contracts.js';
import { codeScorerIdentity } from '../scorer-identity.js';

export interface FrozenCode { ref: string; sha256: string; code: string }

/** Called only by the post-freeze grading process. Hidden cases stay on this side. */
export async function scoreCode(task: TaskPackage, output: SystemOutput, artifact: FrozenCode): Promise<Grade> {
  const problem = loadCodeProblem(task);
  if (output.taskId !== task.id || output.artifactRefs[0] !== artifact.ref || artifact.ref !== `sha256:${artifact.sha256}`
    || contentHash(artifact.code) !== artifact.sha256) throw new Error('Frozen candidate identity mismatch.');
  const grade: Grade = { taskId: task.id, passed: false, scorerVersion: codeScorerIdentity(), evidenceRef: 'final-artifact.json', reason: `execution_${output.executionStatus}` };
  if (output.executionStatus !== 'completed') return grade;
  const hidden = JSON.parse(readFileSync(new URL('./code-hidden.json', import.meta.url), 'utf8')) as Record<string, PublicCase[]>;
  if (!hidden[task.id]?.length) throw new Error('Missing hidden test package.');
  const cases = [...problem.publicCases, ...hidden[task.id]!];
  const result = await executeCode(artifact.code, cases.map((item) => item.input));
  const checks = cases.map((item, i) => result.cases[i]?.ok === true && isDeepStrictEqual(result.cases[i]!.value, item.expected));
  const passed = result.status === 'completed' && checks.every(Boolean);
  return { ...grade, passed, reason: passed ? 'public_and_hidden_tests_passed' : `code_tests_failed:${checks.filter(Boolean).length}/${checks.length}` };
}
