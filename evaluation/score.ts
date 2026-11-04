import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parseSystemOutput, parseTaskPackages, type Grade } from './contracts.js';
import { freezeJson, readFrozenJson, sha256 } from './io.js';
import { localScorerVersion, scoreLocal } from './scorers/local.js';
import { scoreCode, type FrozenCode } from './scorers/code.js';
import { codeScorerIdentity } from './scorer-identity.js';
import { cooperationDevIdentity } from './scorers/cooperation-dev-identity.js';
import { scoreCooperationDev } from './scorers/cooperation-dev.js';

const requiredFiles = ['manifest.json', 'task-package.json', 'output.json', 'usage.json', 'config.json', 'tasks.json', 'events.jsonl'];

function readSealedAttempt(directory: string) {
  const completion = readFrozenJson(join(directory, 'completion.json')) as {
    schemaVersion?: number; runId?: string; files?: Record<string, unknown>;
  };
  if (!completion || completion.schemaVersion !== 1 || completion.runId !== basename(directory) || !completion.files
    || requiredFiles.some((name) => typeof completion.files?.[name] !== 'string')
    || Object.keys(completion.files).some((name) => ![...requiredFiles, 'report.json', 'final-artifact.json', 'published-artifacts.json', 'phases.json', 'cooperation.json'].includes(name)
      && !/^workspaces\/published\/[a-f0-9]{64}\.js$/.test(name))) {
    throw new Error('Attempt has no valid completion seal.');
  }
  for (const [name, digest] of Object.entries(completion.files)) {
    if (sha256(readFileSync(join(directory, name))) !== digest) throw new Error(`Frozen attempt changed: ${name}`);
  }
  const manifest = readFrozenJson(join(directory, 'manifest.json')) as { scorerVersion?: string };
  const task = parseTaskPackages([readFrozenJson(join(directory, 'task-package.json'))])[0]!;
  const expected = task.dataset === 'cooperation-dev-v2' ? cooperationDevIdentity() : task.environment.kind === 'quickjs-function' ? codeScorerIdentity() : localScorerVersion;
  if (!manifest || manifest.scorerVersion !== expected) throw new Error('Scorer version differs from the pre-run manifest. Preserve the original scorer to grade this attempt.');
  if (task.environment.kind === 'quickjs-function' && !completion.files['final-artifact.json']) throw new Error('Missing sealed final code artifact.');
  const output = parseSystemOutput(readFrozenJson(join(directory, 'output.json')));
  return { task, output };
}

export function scoreFrozenAttempt(directory: string): Grade {
  const { task, output } = readSealedAttempt(directory);
  if (task.environment.kind !== 'local-text') throw new Error('Use scoreFrozenCodeAttempt for code tasks.');
  return scoreLocal(task, output);
}

export async function scoreFrozenCodeAttempt(directory: string): Promise<Grade> {
  const { task, output } = readSealedAttempt(directory);
  const artifact = readFrozenJson(join(directory, 'final-artifact.json')) as FrozenCode;
  return task.dataset === 'cooperation-dev-v2' ? scoreCooperationDev(task, output, artifact) : scoreCode(task, output, artifact);
}

export async function scoreSuite(suiteDir: string) {
  const suite = readFrozenJson(join(suiteDir, 'suite.json')) as {
    suiteId?: string; method?: string; runs?: { runId: string; taskId: string; executionStatus: string }[];
  };
  if (!suite || suite.suiteId !== basename(suiteDir) || !Array.isArray(suite.runs) || !suite.runs.length) throw new Error('Invalid suite manifest.');
  const seen = new Set<string>();
  const grades = [];
  const usage: { elapsedMs: number; logicalCalls: number | null; toolCalls: number | null }[] = [];
  for (const run of suite.runs) {
    if (typeof run.runId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(run.runId) || seen.has(run.taskId)) throw new Error('Invalid or duplicate suite run.');
    seen.add(run.taskId);
    const directory = join(suiteDir, run.runId);
    const { task } = readSealedAttempt(directory);
    const grade = task.environment.kind === 'quickjs-function' ? await scoreFrozenCodeAttempt(directory) : scoreFrozenAttempt(directory);
    if (grade.taskId !== run.taskId) throw new Error('Suite task ID mismatch.');
    const measured = readFrozenJson(join(directory, 'usage.json')) as { elapsedMs: number; logicalCalls: number | null; toolCalls: number | null };
    usage.push(measured);
    grades.push({ ...grade, runId: run.runId, executionStatus: run.executionStatus, elapsedMs: measured.elapsedMs, logicalCalls: measured.logicalCalls, toolCalls: measured.toolCalls });
  }
  const directory = join(suiteDir, `grading-${randomUUID()}`);
  mkdirSync(directory);
  for (const grade of grades) freezeJson(join(directory, `${grade.taskId}.json`), grade);
  const passed = grades.filter((grade) => grade.passed).length;
  const summary = {
    suiteId: suite.suiteId, method: suite.method, passed, total: grades.length, passRate: passed / grades.length,
    totalElapsedMs: usage.reduce((sum, row) => sum + row.elapsedMs, 0),
    logicalCalls: usage.every((row) => row.logicalCalls !== null) ? usage.reduce((sum, row) => sum + row.logicalCalls!, 0) : null,
    interpretation: 'Independent correctness of frozen outputs. Mock scores are plumbing checks, not model capability results.',
    grades,
  };
  freezeJson(join(directory, 'summary.json'), summary);
  console.log(`Independent grading: ${passed}/${grades.length}. Evidence: ${directory}`);
  return summary;
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { suite: { type: 'string' }, matrix: { type: 'string' } } });
  if (Boolean(values.suite) === Boolean(values.matrix)) throw new Error('Provide exactly one of --suite DIRECTORY or --matrix DIRECTORY.');
  if (values.suite) { await scoreSuite(resolve(values.suite)); return; }
  const directory = resolve(values.matrix!);
  const matrix = readFrozenJson(join(directory, 'matrix.json')) as { experimentId: string; suites: { suiteId: string; method: string }[] };
  if (matrix.experimentId !== basename(directory) || !Array.isArray(matrix.suites)) throw new Error('Invalid matrix.');
  const summaries = [];
  for (const suite of matrix.suites) {
    if (!/^local-(single|fixed|bounty|bounty-v2)-[a-f0-9-]+$/.test(suite.suiteId)) throw new Error('Invalid suite path.');
    summaries.push(await scoreSuite(join(directory, suite.suiteId)));
  }
  const path = join(directory, `comparison-${randomUUID()}.json`);
  freezeJson(path, { experimentId: matrix.experimentId, summaries });
  console.table(summaries.map(({ method, passed, total, totalElapsedMs, logicalCalls }) => ({ method, passed, total, elapsedMs: Math.round(totalElapsedMs), logicalCalls })));
  console.log(`Comparison: ${path}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
}
