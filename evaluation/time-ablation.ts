import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadEnvFile } from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { isDeepStrictEqual } from 'node:util';
import { parseConfig, readJson, redact, type RunConfig } from '../src/index.js';
import { timingPolicy, type TimingProfile } from '../src/strategies/bounty/v2-timing.js';
import { parseTaskPackages, type TaskPackage } from './contracts.js';
import { loadCooperationDev } from './adapters/cooperation-dev.js';
import { freezeJson, jsonBytes, readFrozenJson, sha256 } from './io.js';
import { runTaskPackage, sourceIdentity, type Method } from './run-suite.js';

export const conditions = Object.freeze([
  { id: 'A', method: 'bounty-v2', wallTimeMs: 180000, timingProfile: 'current' },
  { id: 'B', method: 'bounty-v2', wallTimeMs: 600000, timingProfile: 'current' },
  { id: 'C', method: 'bounty-v2', wallTimeMs: 600000, timingProfile: 'relaxed' },
  { id: 'S180', method: 'single', wallTimeMs: 180000, timingProfile: 'current' },
  { id: 'S600', method: 'single', wallTimeMs: 600000, timingProfile: 'current' },
] as const);
const canonicalTasks = () => parseTaskPackages(readJson(fileURLToPath(new URL('./fixtures/cooperation-dev-v2/tasks.json', import.meta.url))));
type Entry = { order: number; taskId: string; repeat: number; condition: string };
export function plannedOrder(tasks = canonicalTasks()): Entry[] {
  if (!isDeepStrictEqual(tasks, canonicalTasks())) throw new Error('Time experiment uses the unchanged three canonical development tasks.');
  const rows: Entry[] = [];
  for (const [index, task] of tasks.entries()) for (const repeat of [1, 2]) {
    const shift = (index * 2 + repeat - 1) % conditions.length;
    for (const condition of [...conditions.slice(shift), ...conditions.slice(0, shift)]) {
      rows.push({ order: rows.length + 1, taskId: task.id, repeat, condition: condition.id });
    }
  }
  return rows;
}
const publicConfig = (config: RunConfig) => redact(config, config.runtime.apiKey ? [config.runtime.apiKey] : []);
function validateConfig(config: RunConfig) {
  if (config.maxModelCalls !== 32 || config.maxTasks !== 12 || config.runtime.temperature !== 0
    || config.runtime.maxOutputTokens !== 2048 || config.agents.length !== 3) throw new Error('Time experiment fixed configuration changed.');
}
interface Plan {
  schemaVersion: 1; experimentId: string; createdAt: string; kind: 'scripted-tool-fixture' | 'exploratory';
  source: ReturnType<typeof sourceIdentity>; config: unknown; tasks: TaskPackage[]; order: Entry[];
  conditions: typeof conditions; timing: ReturnType<typeof timingPolicy>[]; taskFiles: Record<string, string>;
  suites: { condition: string; repeat: number; method: Method; suiteId: string }[];
  maxAttempts: number; maxLogicalCalls: number; fixtureScenario: string;
}
export function prepareTimeExperiment(config: RunConfig, output: string, fixture = false, fixtureScenario = 'help'): string {
  validateConfig(config);
  if (fixture !== (config.runtime.provider === 'mock')) throw new Error('Fixture plans require mock; real plans require ust.');
  const source = sourceIdentity();
  if (!fixture && source.dirty) throw new Error('Commit implementation and plan document before preparing a real plan.');
  const experimentId = `matrix-${randomUUID()}`; const directory = join(resolve(output), experimentId);
  mkdirSync(directory, { recursive: true });
  const tasks = canonicalTasks(); tasks.forEach(loadCooperationDev);
  const taskFiles: Record<string, string> = {};
  for (const condition of conditions) {
    const filename = `tasks-${condition.id}.json`;
    taskFiles[filename] = freezeJson(join(directory, filename), tasks.map((task) => ({ ...task, limits: { logicalCalls: 32, wallTimeMs: condition.wallTimeMs } })));
  }
  const plan: Plan = { schemaVersion: 1, experimentId, createdAt: new Date().toISOString(), kind: fixture ? 'scripted-tool-fixture' : 'exploratory',
    source, config: publicConfig(config), tasks, order: plannedOrder(tasks), conditions,
    timing: [timingPolicy('current'), timingPolicy('relaxed')], taskFiles,
    suites: conditions.flatMap((condition) => [1, 2].map((repeat) => ({ condition: condition.id, repeat, method: condition.method,
      suiteId: `local-${condition.method}-${randomUUID()}` }))), maxAttempts: 30, maxLogicalCalls: 960, fixtureScenario };
  freezeJson(join(directory, 'time-plan.json'), plan);
  return directory;
}

export async function executeTimeExperiment(directory: string, config: RunConfig, signal?: AbortSignal) {
  validateConfig(config);
  const plan = readFrozenJson(join(directory, 'time-plan.json')) as Plan;
  const fixture = plan.kind === 'scripted-tool-fixture';
  if (plan.schemaVersion !== 1 || plan.maxAttempts !== 30 || plan.maxLogicalCalls !== 960
    || !isDeepStrictEqual(plan.order, plannedOrder(plan.tasks)) || !isDeepStrictEqual(plan.conditions, conditions)
    || !isDeepStrictEqual(plan.config, publicConfig(config)) || fixture !== (config.runtime.provider === 'mock')
    || !isDeepStrictEqual(plan.timing, [timingPolicy('current'), timingPolicy('relaxed')])) throw new Error('Frozen time plan does not match fixed conditions/configuration.');
  for (const [name, expected] of Object.entries(plan.taskFiles)) {
    if (sha256(readFileSync(join(directory, name))) !== expected) throw new Error('Experiment task snapshot changed.');
    readFrozenJson(join(directory, name));
  }
  const source = sourceIdentity();
  if (!isDeepStrictEqual(source, plan.source) || (!fixture && source.dirty)) throw new Error('Source differs from the frozen plan.');
  const planSha256 = sha256(readFileSync(join(directory, 'time-plan.json')));
  // Exclusive marker prevents accidental retries or running the 30-attempt plan twice.
  freezeJson(join(directory, 'execution-started.json'), { planSha256, at: new Date().toISOString() });
  const suites = plan.suites.map((suite) => ({ ...suite, runs: [] as { runId: string; taskId: string; executionStatus: string }[] }));
  const attempted: Record<string, unknown>[] = []; let blocked: string | null = null; let consecutiveServiceFailures = 0;
  try {
    for (const entry of plan.order) {
      if (signal?.aborted) { blocked = 'operator_cancelled'; break; }
      if (!isDeepStrictEqual(sourceIdentity(), plan.source)) { blocked = 'source_changed_after_freeze'; break; }
      const condition = conditions.find((row) => row.id === entry.condition)!;
      const task = structuredClone(plan.tasks.find((row) => row.id === entry.taskId)!);
      task.limits.wallTimeMs = condition.wallTimeMs;
      const suite = suites.find((row) => row.condition === condition.id && row.repeat === entry.repeat)!;
      const suitePath = join(directory, suite.suiteId); mkdirSync(suitePath, { recursive: true });
      freezeJson(join(directory, `attempt-${entry.order}-started.json`), { ...entry, at: new Date().toISOString(), planSha256, suiteId: suite.suiteId });
      console.log(`[${entry.order}/30] ${entry.condition} ${entry.taskId} repeat=${entry.repeat} started; correctness=pending`);
      try {
        const run = await runTaskPackage({ task, config, method: condition.method, timingProfile: condition.timingProfile as TimingProfile,
          outputDir: suitePath, fixture, fixtureScenario: plan.fixtureScenario, signal,
          attemptMetadata: { condition: condition.id, repeat: entry.repeat, order: entry.order, planSha256 } });
        suite.runs.push({ runId: run.runId, taskId: task.id, executionStatus: run.output.executionStatus });
        const errors = readFileSync(join(run.directory, 'events.jsonl'), 'utf8').trim().split('\n')
          .map((line) => JSON.parse(line) as { data: { error?: unknown } })
          .map((event) => typeof event.data.error === 'string' ? event.data.error : '').join('\n');
        const authenticationFailure = /\b(401|403)\b|invalid.api.key|authentication.failed|unauthorized/i.test(errors);
        const serviceFailure = authenticationFailure || /\b(429|500|502|503|504)\b|ECONNRESET|ECONNREFUSED|ENOTFOUND|fetch failed|rate.limit.exceeded/i.test(errors);
        consecutiveServiceFailures = serviceFailure ? consecutiveServiceFailures + 1 : 0;
        const row = { ...entry, runId: run.runId, directory: run.directory, executionStatus: run.output.executionStatus,
          authenticationFailure, serviceFailure, at: new Date().toISOString() };
        attempted.push(row); freezeJson(join(directory, `attempt-${entry.order}-ended.json`), row);
        console.log(`[${entry.order}/30] ${entry.condition} ${entry.taskId}: ${run.output.executionStatus}; correctness=pending`);
        if (authenticationFailure || consecutiveServiceFailures >= 3) { blocked = authenticationFailure ? 'authentication_failure' : 'three_consecutive_service_failures'; break; }
      } catch (error) {
        blocked = 'orchestration_error';
        const row = { ...entry, error: redact(error instanceof Error ? error.message : String(error), config.runtime.apiKey ? [config.runtime.apiKey] : []),
          partialDirectories: readdirSync(suitePath), at: new Date().toISOString() };
        attempted.push(row); freezeJson(join(directory, `attempt-${entry.order}-ended.json`), row); break;
      }
    }
  } finally {
    const nonempty = suites.filter((suite) => suite.runs.length);
    for (const suite of nonempty) freezeJson(join(directory, suite.suiteId, 'suite.json'), { schemaVersion: 1, ...suite });
    freezeJson(join(directory, 'matrix.json'), { schemaVersion: 1, experimentId: plan.experimentId,
      suites: nonempty.map(({ suiteId, method, condition, repeat }) => ({ suiteId, method, condition, repeat })) });
    freezeJson(join(directory, 'execution.json'), { planned: 30, actualAttempts: attempted.length, frozenAttempts: nonempty.reduce((n, s) => n + s.runs.length, 0),
      unrun: plan.order.slice(attempted.length), blocked, attempts: attempted, endedAt: new Date().toISOString() });
  }
  return { directory, attempted: attempted.length, blocked };
}

async function main() {
  if (existsSync('.env')) loadEnvFile('.env');
  const { values } = parseArgs({ options: { action: { type: 'string' }, config: { type: 'string', default: 'configs/bounty/hkgai-v2.json' },
    out: { type: 'string', default: 'runs/bounty-v2-time' }, plan: { type: 'string' }, fixture: { type: 'boolean', default: false },
    'fixture-scenario': { type: 'string', default: 'help' } } });
  const config = parseConfig(readJson(values.config!));
  if (values.action === 'plan') { console.log(`Frozen time plan: ${prepareTimeExperiment(config, values.out!, values.fixture, values['fixture-scenario'])}`); return; }
  if (values.action !== 'run' || !values.plan) throw new Error('Use --action plan [--fixture], then --action run --plan DIRECTORY.');
  const abort = new AbortController(); const cancel = () => abort.abort(); process.once('SIGINT', cancel); process.once('SIGTERM', cancel);
  try { const result = await executeTimeExperiment(resolve(values.plan), config, abort.signal); console.log(JSON.stringify(result)); if (result.blocked) process.exitCode = 1; }
  finally { process.removeListener('SIGINT', cancel); process.removeListener('SIGTERM', cancel); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((error: unknown) => {
  console.error(redact(error instanceof Error ? error.message : String(error), [process.env.UST_API_KEY ?? ''])); process.exitCode = 1;
});
