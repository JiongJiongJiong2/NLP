import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { executeCode } from '../../src/services/code-executor.js';
import { contentHash, type PublicCase } from '../../src/services/workspaces.js';
import { loadCooperationDev } from '../adapters/cooperation-dev.js';
import type { Grade, SystemOutput, TaskPackage } from '../contracts.js';
import type { FrozenCode } from './code.js';
import { cooperationDevIdentity } from './cooperation-dev-identity.js';

export async function scoreCooperationDev(task: TaskPackage, output: SystemOutput, artifact: FrozenCode): Promise<Grade> {
  const problem = loadCooperationDev(task);
  if (task.id !== output.taskId || output.artifactRefs[0] !== artifact.ref || artifact.ref !== `sha256:${contentHash(artifact.code)}` || artifact.sha256 !== artifact.ref.slice(7)) throw new Error('Development artifact mismatch.');
  const grade: Grade = { taskId: task.id, passed: false, scorerVersion: cooperationDevIdentity(), evidenceRef: 'final-artifact.json', reason: `execution_${output.executionStatus}` };
  if (output.executionStatus !== 'completed') return grade;
  const hidden = JSON.parse(readFileSync(new URL('./cooperation-dev-hidden.json', import.meta.url), 'utf8')) as Record<string, PublicCase[]>;
  const cases = [...problem.publicCases, ...hidden[task.id]!];
  const result = await executeCode(artifact.code, cases.map((item) => item.input));
  const passed = result.status === 'completed' && cases.every((item, i) => result.cases[i]?.ok && isDeepStrictEqual(result.cases[i]!.value, item.expected));
  return { ...grade, passed, reason: passed ? 'public_and_hidden_tests_passed' : 'code_tests_failed' };
}
