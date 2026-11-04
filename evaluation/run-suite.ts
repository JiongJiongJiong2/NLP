import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadEnvFile } from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  parseConfig, PiRuntime, readJson, redact, runExperiment, singleAgentStrategy, TraceRecorder,
  type AgentRuntime, type RunConfig, type RunReport,
} from '../src/index.js';
import { createFixedStrategy } from '../src/strategies/bounty/fixed.js';
import { createBountyStrategy } from '../src/strategies/bounty/strategy.js';
import { BountySession } from '../src/strategies/bounty/coordination.js';
import { WorkspaceStore } from '../src/services/workspaces.js';
import { executorVersion } from '../src/services/code-executor.js';
import { codeTools, loadCodeProblem } from './adapters/code.js';
import { scriptedCodeStream } from './fixtures/scripted-code.js';
import { BountyV2 } from '../src/strategies/bounty/v2-strategy.js';
import { PhaseRuntime } from '../src/strategies/bounty/v2-phases.js';
import { timingPolicy, type TimingProfile } from '../src/strategies/bounty/v2-timing.js';
import { loadCooperationDev } from './adapters/cooperation-dev.js';
import { cooperationDevIdentity } from './scorers/cooperation-dev-identity.js';
import { developmentRepairs, scriptedV2 } from './fixtures/scripted-bounty-v2.js';
import { toRuntimeTask, toSystemOutput } from './adapters/local.js';
import { parseSystemOutput, parseTaskPackages, type SystemOutput, type TaskPackage } from './contracts.js';
import { freezeJson, jsonBytes, sha256 } from './io.js';
import { codeScorerIdentity, localScorerIdentity } from './scorer-identity.js';

export type Method = 'single' | 'fixed' | 'bounty' | 'bounty-v2';
const repository = fileURLToPath(new URL('..', import.meta.url));

export function sourceIdentity(): Record<string, unknown> {
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
  const files = git('ls-files', '--cached', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean)
    .filter((path) => path.endsWith('.ts') || /(^|\/)tsconfig.*\.json$/.test(path) || /^package(-lock)?\.json$/.test(path));
  return {
    commit: git('rev-parse', 'HEAD'), dirty: Boolean(git('status', '--porcelain')),
    // Hashes identify a dirty checkout; retain the checkout for reproducibility.
    sourceHashes: Object.fromEntries(files.sort().map((path) => [path, sha256(readFileSync(join(repository, path)))])),
    lockSha256: sha256(readFileSync(join(repository, 'package-lock.json'))),
  };
}

export async function runTaskPackage(options: {
  task: TaskPackage; config: RunConfig; method: Method; outputDir: string;
  runtime?: AgentRuntime; signal?: AbortSignal;
  fixture?: boolean;
  fixtureScenario?: string;
  timingProfile?: TimingProfile;
  attemptMetadata?: { condition: string; repeat: number; order: number; planSha256: string };
}): Promise<{ runId: string; directory: string; output: SystemOutput; report?: RunReport }> {
  const started = performance.now();
  const { task, method } = options;
  if (!['single', 'fixed', 'bounty', 'bounty-v2'].includes(method)) throw new Error('Unknown method.');
  // Validate again for programmatic callers, including exclusion of gold fields.
  parseTaskPackages([task]);
  const config: RunConfig = structuredClone(options.config);
  const secrets = config.runtime.apiKey ? [config.runtime.apiKey] : [];
  if (secrets.some((secret) => JSON.stringify(task).includes(secret))) throw new Error('Public task package contains a configured credential.');
  config.maxModelCalls = task.limits.logicalCalls;
  config.outputDir = options.outputDir;
  const independentDev = task.dataset === 'cooperation-dev-v2';
  const problem = task.environment.kind === 'quickjs-function' ? independentDev ? loadCooperationDev(task) : loadCodeProblem(task) : undefined;
  if (method.startsWith('bounty') && !problem) throw new Error('Bounty requires code tasks.');
  if (options.fixture && (!problem || config.runtime.provider !== 'mock' || options.runtime)) throw new Error('Scripted fixtures require a code task, mock provider, and the real PiRuntime.');
  // Single gets the same whole-root call cap; collaborators use bounded rounds.
  if (problem && method === 'single') {
    config.runtime.maxTurns = config.maxModelCalls;
    // The outer deadline is authoritative; an old config must not cut S600 at 180s.
    if (independentDev) config.runtime.timeoutMs = task.limits.wallTimeMs;
  }
  const timing = timingPolicy(options.timingProfile);
  const runId = `${task.id}-${method}-${randomUUID()}`;
  const trace = new TraceRecorder(runId, config.outputDir, config.runtime.apiKey ? [config.runtime.apiKey] : []);
  const files = problem ? new WorkspaceStore(join(trace.directory, 'workspaces'), config.agents.map((agent) => agent.id), problem.seed, problem.publicCases) : undefined;
  const owner = config.agents[0]!.id;
  const bounty = method.startsWith('bounty') ? new BountySession(owner, config.agents.map((agent) => agent.id), files!, trace.emit, { autoIntegrate: method !== 'bounty-v2' }) : undefined;
  const phases = method === 'bounty-v2' ? new PhaseRuntime((phase, calls, wallMs) => options.runtime ?? new PiRuntime({ ...config.runtime, maxTurns: calls, timeoutMs: wallMs }, {
    includeBuiltInTools: ['owner_work', 'solve'].includes(phase),
    createTools: (agent, runtimeTask) => ['owner_work', 'solve'].includes(phase) ? [
      ...codeTools(files!, agent.id, trace.emit, runtimeTask.id).filter((tool) => tool.name !== 'import_artifact'),
      ...(phase === 'solve' ? bounty!.tools(agent.id, runtimeTask.id).filter((tool) => tool.name === 'submit_bounty') : []),
    ] : [],
    ...(options.fixture ? { createMockStream: (_agent, runtimeTask) => scriptedV2(problem!, runtimeTask, files!, options.fixtureScenario ?? 'help') } : {}),
  })) : undefined;
  const v2 = phases ? new BountyV2(bounty!, phases, { totalModelCalls: config.maxModelCalls, deadline: started + task.limits.wallTimeMs, maxTasks: config.maxTasks, timingProfile: timing.profile }) : undefined;
  const policy = { totalModelCalls: config.maxModelCalls, maxCallsPerStage: config.runtime.maxTurns };
  const strategy = v2 ?? (method === 'fixed' ? createFixedStrategy({ ...policy, ...(problem ? { ownerId: owner } : {}) })
    : bounty ? createBountyStrategy(bounty, policy) : singleAgentStrategy);
  const codingTools = ['text_stats', 'read_shared', 'read_file', 'write_file', 'run_public', 'export_artifact', 'list_artifacts'];
  const publicConfig = redact({ ...config, strategyOverride: strategy.id }, config.runtime.apiKey ? [config.runtime.apiKey] : []);
  trace.writeJson('config.json', publicConfig);
  trace.writeJson('tasks.json', [toRuntimeTask(task)]);
  freezeJson(join(trace.directory, 'task-package.json'), task);
  freezeJson(join(trace.directory, 'manifest.json'), {
    schemaVersion: 1, runId, kind: options.fixture ? 'scripted-tool-fixture' : config.runtime.provider === 'mock' ? 'mock-plumbing' : 'exploratory',
    source: sourceIdentity(), nodeVersion: process.version,
    method, strategyId: strategy.id, dataset: task.dataset, revision: task.revision,
    family: task.family, split: task.split, taskSha256: sha256(jsonBytes(task)),
    scorerVersion: independentDev ? cooperationDevIdentity() : problem ? codeScorerIdentity() : localScorerIdentity(),
    ...(v2 ? { cooperationPolicy: { version: 2, decisionSchema: 'explicit-help-assessment-v1', optionalPeerOffer: true, phaseLimits: timing.phases, timing, finalReserveCalls: 2, maxDispatches: Math.min(12, config.maxTasks), maxRequests: 2 }, fixtureScenario: options.fixture ? options.fixtureScenario ?? 'help' : null } : {}),
    ...(options.attemptMetadata ? { timeAblation: options.attemptMetadata } : {}),
    effectiveTimeouts: { episodeMs: task.limits.wallTimeMs, singleRuntimeMs: method === 'single' ? config.runtime.timeoutMs : null,
      phaseRuntime: v2 ? 'per-dispatch minimum of phase limit and remaining episode minus final reserve' : null },
    configSha256: sha256(jsonBytes(publicConfig)), limits: task.limits,
    tools: v2 ? [...codingTools, 'submit_bounty'] : ['text_stats', 'read_shared', ...(problem ? ['read_file', 'write_file', 'run_public', 'export_artifact', 'list_artifacts', 'import_artifact'] : []),
      ...(bounty ? ['read_board', 'post_bounty', 'bid_bounty', 'submit_bounty'] : [])],
    ...(v2 ? { phaseTools: { offer: [], decision: [], bid: [], integrate: [], final: [], owner_work: codingTools, solve: [...codingTools, 'submit_bounty'] },
      schedulerOperations: ['post_bounty', 'bid_bounty', 'assign', 'verify', 'import_artifact'] } : {}),
    stateReset: 'new runtime, private workspaces and runExperiment per task',
    isolation: problem ? { executor: executorVersion, guestHostBridges: [], scopedToolLimit: 64, guestMemoryMiB: 16, batchTimeoutMs: 2000 }
      : 'public-input API only; no arbitrary file/exec tools',
    tokenUsageAvailability: 'unavailable for live calls: upstream lacks per-response availability metadata',
    seed: 'unsupported', repeat: 1,
  });
  const controller = new AbortController();
  let timedOut = false;
  const cancel = () => controller.abort();
  options.signal?.addEventListener('abort', cancel, { once: true });
  if (options.signal?.aborted) cancel();
  const remainingMs = task.limits.wallTimeMs - (performance.now() - started);
  const deadline = setTimeout(() => { timedOut = true; controller.abort(); }, Math.max(1, remainingMs));
  if (remainingMs <= 0) { timedOut = true; controller.abort(); }
  let report: RunReport | undefined;
  let usageComplete = true;
  let output: SystemOutput;
  const implementation = phases ?? options.runtime ?? new PiRuntime(config.runtime, {
    ...(files ? { createTools: (agent, runtimeTask) => [
      ...codeTools(files, agent.id, trace.emit, runtimeTask.id), ...(bounty?.tools(agent.id, runtimeTask.id) ?? []),
    ] } : {}),
    ...(options.fixture ? { createMockStream: (_agent, runtimeTask) => scriptedCodeStream(problem!, runtimeTask, files!, method,
      independentDev ? developmentRepairs[problem!.id] ?? problem!.seed : undefined) } : {}),
  });
  const metered: AgentRuntime = { async execute(...args) {
    try { return await implementation.execute(...args); }
    catch (error) { usageComplete = false; throw error; }
  } };
  try {
    report = await runExperiment(config, [toRuntimeTask(task)], metered, trace.emit, {
      runId, signal: controller.signal, strategy,
    });
    trace.writeJson('report.json', report);
    output = toSystemOutput(report, task.id, timedOut);
  } catch (error) {
    trace.emit('evaluation.attempt_error', { error: error instanceof Error ? error.message : String(error) });
    output = { taskId: task.id, finalAnswer: '', artifactRefs: [], executionStatus: timedOut ? 'timeout' : 'failed' };
  } finally {
    clearTimeout(deadline);
    options.signal?.removeEventListener('abort', cancel);
  }
  let finalArtifact: { ref: string; sha256: string; code: string } | undefined;
  let publishedFiles: string[] = [];
  if (files) {
    const actor = report?.results[0]?.agentId || owner;
    const artifact = files.export(actor);
    finalArtifact = { ref: artifact.ref, sha256: artifact.sha256, code: files.artifact(artifact.ref) };
    const published = files.list();
    publishedFiles = published.map((item) => `workspaces/published/${item.sha256}.js`);
    freezeJson(join(trace.directory, 'published-artifacts.json'), published);
    await files.close();
    output.artifactRefs = [artifact.ref];
    freezeJson(join(trace.directory, 'final-artifact.json'), finalArtifact);
  }
  if (performance.now() - started > task.limits.wallTimeMs) output.executionStatus = 'timeout';
  if (v2) {
    freezeJson(join(trace.directory, 'cooperation.json'), redact(v2.diagnostics, secrets));
    freezeJson(join(trace.directory, 'phases.json'), redact(phases!.records, secrets));
  }
  output = parseSystemOutput(redact(output, secrets));
  freezeJson(join(trace.directory, 'output.json'), output);
  const elapsedMs = performance.now() - started;
  freezeJson(join(trace.directory, 'usage.json'), {
    elapsedMs, reportedUsage: report?.usage ?? null,
    usageComplete: Boolean(report) && usageComplete,
    scopedToolCalls: files?.countedToolCalls ?? 0,
    publicExecutions: files?.executionCount ?? 0,
    logicalCalls: usageComplete ? report?.usage.modelCalls ?? null : null,
    toolCalls: usageComplete ? report?.usage.toolCalls ?? null : null,
    inputTokens: null, outputTokens: null, tokenUsageAvailable: false,
    reason: config.runtime.provider === 'mock' ? 'Mock usage is synthetic.' : 'Per-response availability is not exposed by the platform.',
  });
  // Only this final marker enables scoring. Score runs in a separate invocation.
  const sealedFiles = ['manifest.json', 'task-package.json', 'output.json', 'usage.json', 'config.json', 'tasks.json', 'events.jsonl'];
  if (report) sealedFiles.push('report.json');
  if (finalArtifact) sealedFiles.push('final-artifact.json', 'published-artifacts.json', ...publishedFiles);
  if (v2) sealedFiles.push('cooperation.json', 'phases.json');
  freezeJson(join(trace.directory, 'completion.json'), {
    schemaVersion: 1, runId,
    files: Object.fromEntries(sealedFiles.map((name) => [name, sha256(readFileSync(join(trace.directory, name)))])),
  });
  return { runId, directory: trace.directory, output, report };
}

async function main(): Promise<void> {
  if (existsSync('.env')) loadEnvFile('.env');
  const { values } = parseArgs({ options: {
    method: { type: 'string', default: 'single' }, config: { type: 'string' },
    tasks: { type: 'string' }, track: { type: 'string', default: 'text' }, fixture: { type: 'boolean', default: false },
    'fixture-scenario': { type: 'string', default: 'help' },
    'timing-profile': { type: 'string', default: 'current' },
    out: { type: 'string', default: 'runs/local' },
  } });
  if (!['single', 'fixed', 'bounty', 'bounty-v2', 'all'].includes(values.method)) throw new Error('Unknown method.');
  if (!['text', 'code', 'cooperation-dev'].includes(values.track)) throw new Error('Unknown track.');
  const timingProfile = timingPolicy(values['timing-profile'] as TimingProfile).profile;
  const config = parseConfig(readJson(values.config ?? (values.track !== 'text' ? 'configs/bounty/code-mock.json' : 'configs/bounty/mock.json')));
  const tasks = parseTaskPackages(readJson(values.tasks ?? (values.track === 'cooperation-dev' ? 'evaluation/fixtures/cooperation-dev-v2/tasks.json' : values.track === 'code' ? 'evaluation/fixtures/code-v1/tasks.json' : 'evaluation/fixtures/local-v1/tasks.json')));
  const methods: Method[] = values.method === 'all' ? ['single', 'fixed', 'bounty'] : [values.method as Method];
  if (methods.some((method) => method.startsWith('bounty')) && tasks.some((task) => task.environment.kind !== 'quickjs-function')) throw new Error('Bounty requires code tasks.');
  const experimentId = `matrix-${randomUUID()}`;
  const base = methods.length > 1 ? resolve(values.out, experimentId) : resolve(values.out);
  const suites = methods.map((method) => ({ method, suiteId: `local-${method}-${randomUUID()}`, runs: [] as { runId: string; taskId: string; executionStatus: string }[] }));
  suites.forEach((suite) => mkdirSync(join(base, suite.suiteId), { recursive: true }));
  freezeJson(join(base, methods.length > 1 ? 'plan.json' : `${suites[0]!.suiteId}-plan.json`), {
    experimentId, methods, tasks: tasks.map((task) => task.id), repeat: 1,
    kind: values.fixture ? 'scripted-tool-fixture' : config.runtime.provider === 'mock' ? 'mock-plumbing' : 'exploratory',
    methodOrder: tasks.map((task, i) => ({ taskId: task.id, methods: [...methods.slice(i % methods.length), ...methods.slice(0, i % methods.length)] })),
  });
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once('SIGINT', cancel);
  try {
    for (const [index, task] of tasks.entries()) {
      const order = [...methods.slice(index % methods.length), ...methods.slice(0, index % methods.length)];
      for (const method of order) {
        const suite = suites.find((item) => item.method === method)!;
        const result = await runTaskPackage({ task, config, method, outputDir: join(base, suite.suiteId), signal: controller.signal, fixture: values.fixture, fixtureScenario: values['fixture-scenario'], timingProfile });
        suite.runs.push({ runId: result.runId, taskId: task.id, executionStatus: result.output.executionStatus });
        console.log(`[${values.fixture ? 'SCRIPTED FIXTURE' : config.runtime.provider === 'mock' ? 'MOCK plumbing' : 'EXPLORATORY'}] ${method}/${task.id}: ${result.output.executionStatus}; correctness=pending`);
      }
    }
    for (const suite of suites) {
      freezeJson(join(base, suite.suiteId, 'suite.json'), { schemaVersion: 1, ...suite });
      console.log(`Frozen suite: ${join(base, suite.suiteId)}`);
    }
    if (methods.length > 1) {
      freezeJson(join(base, 'matrix.json'), { schemaVersion: 1, experimentId, suites: suites.map(({ suiteId, method }) => ({ suiteId, method })) });
      console.log(`Frozen matrix: ${base}`);
    }
    if (suites.some((suite) => suite.runs.some((run) => run.executionStatus !== 'completed'))) process.exitCode = 1;
  } finally {
    process.removeListener('SIGINT', cancel);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(redact(error instanceof Error ? error.message : String(error), [process.env.UST_API_KEY ?? '']));
    process.exitCode = 1;
  });
}
