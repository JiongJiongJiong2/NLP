import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { contentHash } from '../../src/services/workspaces.js';
import type { CodeProblem } from './code.js';
import { parseTaskPackages, type TaskPackage } from '../contracts.js';

export function loadCooperationDev(task: TaskPackage): CodeProblem {
  const tasks = parseTaskPackages(JSON.parse(readFileSync(new URL('../fixtures/cooperation-dev-v2/tasks.json', import.meta.url), 'utf8')));
  const problems = JSON.parse(readFileSync(new URL('../fixtures/cooperation-dev-v2/problems.json', import.meta.url), 'utf8')) as CodeProblem[];
  const canonical = tasks.find((item) => item.id === task.id); const problem = problems.find((item) => item.id === task.id);
  if (!canonical || !problem || !isDeepStrictEqual({ ...canonical, limits: task.limits }, task)) throw new Error('Unknown independent development task.');
  const hashes: Record<string, string> = { 'candidate.js': contentHash(problem.seed), 'public-cases.json': contentHash(JSON.stringify(problem.publicCases)) };
  if (task.inputArtifacts.some((item) => hashes[item.id] !== item.sha256)) throw new Error('Development input hash mismatch.');
  return structuredClone(problem);
}
