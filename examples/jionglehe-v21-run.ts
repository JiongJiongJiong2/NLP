import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { platform, release } from 'node:os';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { loadScenarioPack, parseConfig, readJson, redact, runScenario, type Scenario, type SessionReport } from '../src/index.js';
import { createJiongleHeV21Adapter } from '../src/strategies/jionglehe/v21/adapter.js';
import { createJiongleHeV21Runtime } from '../src/strategies/jionglehe/v21/runtime.js';
import { LiveBudgetLedger, type FinalFreeze } from '../src/strategies/jionglehe/v21/budget.js';
import { verifyArtifacts } from '../src/strategies/jionglehe/v21/verification/index.js';
import type { ValidationCase } from '../src/strategies/jionglehe/v21/contracts.js';

const MATERIALS = 'benchmarks/jionglehe-v21/materials';
const BUDGET_FILE = '.cache/jionglehe-v21/live-budget.json';
const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();

/** Original role prompts; this is the explicitly labelled backend-core derivative. */
export function createV21SoftwareScenario(teacher: Scenario): Scenario {
  return { id: 'software-core-v21', title: 'Controlled v2.1 software core; not the original full UI benchmark', agents: structuredClone(teacher.agents), stages: [
    { id: 'task-1', title: 'Deliver a verified booking engine', prompt: 'Build booking-v1.mjs and booking-usage.md exactly according to validation-brief.md. The complete brief is supplied by the controller. Plan four concise orders, each with one assigned artifact: dev implements ONLY the engine first; qa writes a short edge-case audit note using independent-check feedback; lead writes a short requirements/integration note; release writes ONLY the canonical runnable usage document after implementation. Every original role must own meaningful new work and have a different peer reviewer. Do not assign two owners to edit the same file or require extra dev/release notes. Keep notes short. Independent execution is controller-managed; do not claim you ran code with unavailable tools. Accepted files cannot be overwritten. This is a controlled software-core derivative, not delivery of the full teacher UI.' },
    { id: 'task-2', title: 'Extend the accepted engine with usage statistics', prompt: 'Keep the accepted Stage 1 booking-v1.mjs bytes unchanged. Implement usage-v2.mjs and usage.md per validation-brief.md; these are dashboard data, not an interactive dashboard. Plan four concise orders, each with one assigned artifact: dev implements ONLY statistics against prior booking records first; qa writes a NEW short range/clipping/cancellation audit note; lead writes a NEW short integration/preservation note; release writes ONLY the canonical runnable usage document after implementation. Preserve all four original roles with meaningful new work and different peer reviewers; no multiple owners editing the same file or extra dev/release notes. Do not rebuild or replace a missing Stage 1 engine. No arbitrary code-execution tool is available: independent verification is controller-managed.' },
  ] };
}

function treeFiles(root: string): { path: string; sha256: string }[] {
  const found: { path: string; sha256: string }[] = [];
  const walk = (path: string): void => {
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) throw new Error('Execution snapshot refuses linked inputs');
    if (stat.isDirectory()) for (const name of readdirSync(path).sort()) walk(join(path, name));
    else if (stat.isFile()) found.push({ path: relative(process.cwd(), path).replaceAll('\\', '/'), sha256: sha256(readFileSync(path)) });
  };
  walk(root); return found;
}
function executionSnapshot(): { files: { path: string; sha256: string }[]; sha256: string; verifierSha256: string; materialsSha256: string } {
  const roots = ['src', 'configs', 'examples', 'benchmarks/jionglehe-v21', 'benchmarks/mid-test/pack.json', 'package.json', 'package-lock.json'];
  const files = roots.flatMap(treeFiles).sort((a, b) => a.path.localeCompare(b.path));
  return { files, sha256: sha256(JSON.stringify(files)),
    verifierSha256: sha256(JSON.stringify(files.filter(f => f.path.startsWith('src/strategies/jionglehe/v21/verification/')))),
    materialsSha256: sha256(JSON.stringify(files.filter(f => f.path.startsWith(MATERIALS + '/')))) };
}
function jsonFile(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
}
interface Board { state?: string; accepted?: { order?: { owner?: string; goal?: string }; evidence?: unknown[] }[] }
async function validateRun(directory: string, report: SessionReport, caseId: ValidationCase, suffix: string) {
  const stageOne = report.stages.find(stage => stage.stageId === 'task-1');
  const expected = stageOne?.artifacts.filter(file => file.path === 'booking-v1.mjs') ?? [];
  const verification = [];
  for (const stage of report.stages) verification.push(await verifyArtifacts({
    workspace: join(directory, stage.snapshot, 'artifacts'), stageId: stage.stageId, caseId,
    outputDirectory: join(directory, suffix, stage.stageId), scope: 'stage',
    ...(stage.stageId === 'task-2' ? { expectedStageOne: expected } : {}),
  }));
  const roleParticipation = report.stages.map(stage => {
    let board: Board = {};
    const file = join(directory, 'jionglehe-v21', stage.stageId, 'board.json');
    if (existsSync(file)) board = JSON.parse(readFileSync(file, 'utf8')) as Board;
    return { stageId: stage.stageId, validated: board.state === 'validated',
      roles: ['lead', 'dev', 'qa', 'release'].map(role => ({ role, acceptedWork: (board.accepted ?? []).filter(work => work.order?.owner === role && work.order.goal?.trim() && work.evidence?.length).length })) };
  });
  const stageTwo = report.stages.find(stage => stage.stageId === 'task-2');
  const preserved = expected.length === 1 && stageTwo?.artifacts.some(file => file.path === expected[0]!.path && file.sha256 === expected[0]!.sha256 && file.bytes === expected[0]!.bytes) === true;
  const passed = report.execution === 'completed' && report.usageComplete && report.stages.length === 2 && report.stages.every(stage => stage.execution === 'completed') &&
    verification.every(result => result.passed) && preserved && roleParticipation.every(stage => stage.validated && stage.roles.every(role => role.acceptedWork > 0));
  return { kind: 'member-v21-independent-release-check', caseId, passed, execution: report.execution, independentQuality: 'pending-public-review',
    stageOneBookingPreserved: preserved, roleParticipation, verification };
}

export async function main(): Promise<void> {
  const { values } = parseArgs({ options: { help: { type: 'boolean' }, live: { type: 'boolean' },
    phase: { type: 'string' }, case: { type: 'string' }, attempt: { type: 'string' }, candidate: { type: 'string' },
    config: { type: 'string' }, cutoff: { type: 'string' }, verify: { type: 'string' }, 'show-budget': { type: 'boolean' },
    'authorize-final-extension': { type: 'boolean' }, 'authorize-final-continuation': { type: 'boolean' },
    'authorization-ref': { type: 'string' } } });
  const extending = values['authorize-final-extension'] === true;
  const continuing = values['authorize-final-continuation'] === true;
  const authorizing = extending || continuing;
  if (extending && continuing) throw new Error('Budget authorization operations are mutually exclusive');
  if (values['authorization-ref'] && !authorizing) throw new Error('--authorization-ref requires an explicit budget authorization operation');
  if (authorizing && (!values['authorization-ref']?.trim() || values.live || values.verify || values['show-budget'] ||
      values.phase || values.case || values.attempt || values.candidate || values.config || values.cutoff)) {
    throw new Error('Budget authorization is a separate offline operation with --authorization-ref only');
  }
  if (values.help || !values.live && !values.verify && !values['show-budget'] && !authorizing) {
    console.log('Explicit live v2.1: --live --phase dev|final --case dev|final-a|final-b --attempt UNIQUE_ID [--candidate FULL_SHA] [--config PATH] [--cutoff YYYY-MM-DD]');
    console.log('Offline: --show-budget | --verify RUN_DIRECTORY | --authorize-final-extension or --authorize-final-continuation with --authorization-ref USER_APPROVAL_REFERENCE. Default invocation never loads .env or calls a model.');
    console.log('One durable ledger: .cache/jionglehe-v21/live-budget.json; total256, default final128. Explicit audited authorizations: final164, then final196 with the last two attempts≤32 each. Raw artifacts stay in ignored runs/.');
    return;
  }
  if (values.verify) {
    if (values.live || values['show-budget']) throw new Error('Offline verification cannot be combined with live/budget mode');
    const directory = resolve(values.verify);
    const report = readJson(join(directory, 'session-report.json')) as SessionReport;
    const manifest = readJson(join(directory, 'validation-manifest.json')) as { caseId: ValidationCase };
    if (!['dev', 'final-a', 'final-b'].includes(manifest.caseId)) throw new Error('Stored run has no known validation case');
    const suffix = 'offline-reverification-' + Date.now();
    const result = await validateRun(directory, report, manifest.caseId, suffix);
    jsonFile(join(directory, suffix + '.json'), { ...result, currentVerifierSha256: executionSnapshot().verifierSha256 });
    console.log(JSON.stringify({ passed: result.passed, resultFile: join(directory, suffix + '.json') }));
    if (!result.passed) process.exitCode = 1;
    return;
  }
  const ledger = new LiveBudgetLedger(BUDGET_FILE);
  if (authorizing) {
    if (extending) ledger.authorizeFinalExtension(values['authorization-ref']!);
    else ledger.authorizeFinalContinuation(values['authorization-ref']!);
    const authorized = ledger.snapshot();
    console.log(JSON.stringify({ kind: 'explicit-user-authorized-budget-migration', caps: authorized.caps,
      retainedAttempts: authorized.attempts.length, remainingFinal: ledger.available('final') }));
    return;
  }
  if (values['show-budget']) {
    if (values.live) throw new Error('Budget display cannot start a live attempt');
    console.log(JSON.stringify({ ledger: ledger.snapshot(), remaining: { probe: ledger.available('probe'), dev: ledger.available('dev'), final: ledger.available('final') } }, null, 2)); return;
  }
  if (values.phase !== 'dev' && values.phase !== 'final') throw new Error('--phase must be dev or final');
  const phase = values.phase;
  const caseId = values.case as ValidationCase;
  if (phase === 'dev' ? caseId !== 'dev' : !['final-a', 'final-b'].includes(caseId)) throw new Error('Case does not match the phase');
  if (!values.attempt || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(values.attempt)) throw new Error('Supply a unique safe --attempt ID');
  const revision = git('rev-parse', 'HEAD');
  const dirty = Boolean(git('status', '--porcelain'));
  if (git('branch', '--show-current') !== 'JiongleHe') throw new Error('Live v2.1 runs must use the JiongleHe branch');
  if (phase === 'final' && (dirty || values.candidate !== revision)) throw new Error('Final runs require a clean checkout at the supplied full candidate SHA');
  const cutoff = values.cutoff ?? '2026-11-16';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoff) || new Date(cutoff).toISOString().slice(0, 10) !== cutoff) throw new Error('Invalid information cutoff');
  // Credentials are loaded only after explicit live selection and argument admission checks.
  if (existsSync('.env')) process.loadEnvFile('.env');
  const config = parseConfig(readJson(values.config ?? 'configs/jionglehe/v21.example.json'));
  if (config.runtime.provider !== 'ust') throw new Error('This entry is live only; use the dedicated offline demo');
  if (config.runtime.maxTurns > 6 || config.maxModelCalls > 64 || config.maxTasks > 40 || config.runtime.thinkingMode !== 'disabled') throw new Error('Config exceeds the frozen v2.1 execution envelope or omits thinking disable');
  const remaining = ledger.available(phase);
  const cap = phase === 'dev' ? Math.min(config.maxModelCalls, remaining) : config.maxModelCalls;
  if (cap < 1) throw new Error('Live phase budget exhausted');
  config.maxModelCalls = cap;
  const { apiKey: secret, ...publicRuntime } = config.runtime;
  const publicConfig = { ...config, runtime: publicRuntime };
  const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json');
  const teacher = pack.scenarios.find(scenario => scenario.id === 'software');
  if (!teacher) throw new Error('Original teacher software roles missing');
  const scenario = createV21SoftwareScenario(teacher);
  const taskPack = { schemaVersion: 1, id: 'jionglehe-v21-controlled-core', version: '1.0.0', sourceTeacherPackSha256: hash, scenarios: [scenario] };
  const taskPackSha256 = sha256(JSON.stringify(taskPack));
  const sources = executionSnapshot();
  const configurationSha256 = sha256(JSON.stringify({ config: publicConfig, cutoff }));
  const freeze: FinalFreeze = { candidateCommit: revision, configurationSha256, executionSha256: sources.sha256,
    scenarioSha256: sha256(JSON.stringify(scenario)), materialsSha256: sources.materialsSha256, verifierSha256: sources.verifierSha256 };
  const manifest = { schemaVersion: 1, experimentId: values.attempt, phase, caseId, createdAt: new Date().toISOString(), revision, dirty,
    freeze, config: publicConfig, informationCutoff: cutoff, scenario, taskPack, taskPackSha256, teacherPackSha256: hash, executionFiles: sources.files,
    node: process.version, os: `${platform()} ${release()}`, protocol: 'controlled',
    humanPolicy: 'No invented human answer; controlled clarifications replay the fixed public brief only',
    releaseScope: 'controlled booking/statistics core, not the original complete teacher UI benchmark' };
  const cleanManifest = redact(manifest, [secret!]);
  const manifestText = JSON.stringify(cleanManifest, null, 2) + '\n';
  const manifestSha256 = sha256(manifestText);
  const admitted = ledger.reserve({ attemptId: values.attempt, phase, caseId, maxCalls: cap, ...(phase === 'final' ? { freeze } : {}) });
  const attemptDirectory = resolve('.cache/jionglehe-v21/attempts', values.attempt);
  let observed: { report: SessionReport; directory: string } | undefined;
  let settled = false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('v2.1 controlled live wall-clock limit (8 min)')), 480000);
  const cancel = () => controller.abort(new Error('Live run cancelled'));
  process.once('SIGINT', cancel);
  try {
    jsonFile(join(attemptDirectory, 'manifest.json'), cleanManifest);
    writeFileSync(join(attemptDirectory, 'manifest.sha256'), manifestSha256 + '\n', { flag: 'wx' });
    console.log(JSON.stringify({ attempt: admitted.attemptId, phase, caseId, reservedCalls: cap, remainingAfterReservation: ledger.available(phase) }));
    const brief = readFileSync(join(MATERIALS, 'validation-brief.md'), 'utf8');
    observed = await runScenario(config, scenario, createJiongleHeV21Adapter({ caseId }), {
      systemId: 'JiongleHe-v21-' + values.attempt, packId: taskPack.id, packVersion: taskPack.version, packSha256: taskPackSha256,
      informationCutoff: cutoff, protocol: 'controlled', materials: MATERIALS, signal: controller.signal,
      provenance: { revision, dirty, manifestSha256, executionSha256: sources.sha256, caseId, phase },
      human: async () => 'Controlled fixed test brief, not a new live-human response:\n' + brief,
      onMessage: message => console.log(`${message.stageId}: ${message.role}${message.agentId ? ' / ' + message.agentId : ''} (${message.text.length} chars)`),
      runtimeFactory: tools => createJiongleHeV21Runtime(config.runtime, tools),
    });
    jsonFile(join(observed.directory, 'validation-manifest.json'), cleanManifest);
    const validation = await validateRun(observed.directory, observed.report, caseId, 'independent-release-check');
    jsonFile(join(observed.directory, 'release-validation.json'), validation);
    const settlement = ledger.settle(values.attempt, { modelCalls: observed.report.usage.modelCalls,
      usageComplete: observed.report.usageComplete, passed: validation.passed, runDirectory: observed.directory }); settled = true;
    jsonFile(join(attemptDirectory, 'result.json'), { runDirectory: observed.directory, report: observed.report, validation, settlement });
    console.log(JSON.stringify({ directory: observed.directory, execution: observed.report.execution, releasePassed: validation.passed,
      quality: 'pending-public-review', modelCalls: observed.report.usage.modelCalls, elapsedMs: observed.report.elapsedMs,
      ledgerRemaining: { dev: ledger.available('dev'), final: ledger.available('final') } }));
    if (!validation.passed) process.exitCode = 1;
  } catch (error) {
    if (!settled) ledger.settle(values.attempt, { modelCalls: observed?.report.usage.modelCalls ?? 0,
      usageComplete: observed?.report.usageComplete ?? false, passed: false, ...(observed ? { runDirectory: observed.directory } : {}) });
    throw error;
  } finally { clearTimeout(timer); process.removeListener('SIGINT', cancel); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(redact(error instanceof Error ? error.message : String(error), [process.env.UST_API_KEY ?? ''])); process.exitCode = 1; });
}
