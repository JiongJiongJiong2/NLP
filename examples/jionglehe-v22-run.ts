import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { platform, release } from 'node:os';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parseConfig, readJson } from '../src/config.js';
import { loadScenarioPack } from '../src/scenarios/pack.js';
import { runScenario } from '../src/scenarios/runner.js';
import type { Scenario, SessionReport } from '../src/scenarios/contracts.js';
import type { TraceEvent } from '../src/core/contracts.js';
import { redact } from '../src/trace.js';
import type { ArtifactFile } from '../src/scenarios/workspace.js';
import { createV21SoftwareScenario } from './jionglehe-v21-run.js';
import { createJiongleHeV22Adapter, type RecordOfWork } from '../src/strategies/jionglehe/v22/adapter.js';
import { createJiongleHeV22Runtime } from '../src/strategies/jionglehe/v22/runtime.js';
import { renderHandoff } from '../src/strategies/jionglehe/v22/handoff.js';
import { V22LiveBudgetLedger, V22_AUTHORIZATION_REF, type V22Arm, type V22CheckpointId, type V22Freeze, type V22Phase } from '../src/strategies/jionglehe/v22/budget.js';
import { loadV22Checkpoint, prepareV22Checkpoints, type V22CheckpointManifest } from '../src/strategies/jionglehe/v22/checkpoints.js';
import { verifyArtifacts } from '../src/strategies/jionglehe/v21/verification/index.js';
import type { ValidationCase, VerificationResult } from '../src/strategies/jionglehe/v21/contracts.js';

const LEDGER = '.cache/jionglehe-v22/live-budget.json';
const CHECKPOINTS = '.cache/jionglehe-v22/checkpoints';
const MATERIALS = 'benchmarks/jionglehe-v21/materials';
export const V22_PAIRED_ORDER = [
  { checkpointId: 'a5-stalled', arm: 'auto-peer' }, { checkpointId: 'a5-stalled', arm: 'owner-only' },
  { checkpointId: 'b1-first-rejection', arm: 'owner-only' }, { checkpointId: 'b1-first-rejection', arm: 'auto-peer' },
] as const;
const sha256 = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const json = <T>(path: string) => readJson(path) as T;
function save(path: string, value: unknown) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' }); }
export function createV22SoftwareScenario(teacher: Scenario): Scenario {
  return { ...createV21SoftwareScenario(teacher), id: 'software-core-v22', title: 'Controlled v2.2 verified booking/statistics core' };
}
export function v22ExecutionSnapshot() {
  const files: { path: string; sha256: string }[] = [];
  const walk = (path: string) => {
    const stat = lstatSync(path); if (stat.isSymbolicLink()) throw new Error('Execution manifest refuses linked input');
    if (stat.isDirectory()) for (const name of readdirSync(path).sort()) walk(join(path, name));
    else if (stat.isFile()) files.push({ path: relative(process.cwd(), path).replaceAll('\\', '/'), sha256: sha256(readFileSync(path)) });
  };
  for (const root of ['src', 'configs', 'examples', 'benchmarks/jionglehe-v21', 'benchmarks/mid-test/pack.json', 'package.json', 'package-lock.json']) walk(root);
  files.sort((a,b) => a.path.localeCompare(b.path));
  return { files, sha256: sha256(JSON.stringify(files)),
    verifierSha256: sha256(JSON.stringify(files.filter(file => file.path.startsWith('src/strategies/jionglehe/v21/verification/')))),
    materialsSha256: sha256(JSON.stringify(files.filter(file => file.path.startsWith(MATERIALS + '/')))) };
}
export function v22DevelopmentFreezeMatches(tested: V22Freeze, current: V22Freeze) {
  return (['executionSha256', 'modelConfigurationSha256', 'scenarioSha256', 'materialsSha256', 'verifierSha256', 'comparisonSha256'] as const)
    .every(key => tested[key] === current[key]);
}
interface Board {
  state: string; accepted: RecordOfWork[]; pending: RecordOfWork['order'][];
  decisions: { type: string; detail: { scope?: 'code' | 'stage'; evidenceFile?: string; taskId?: string; orderId?: string } }[];
}
/** A successful suffix must contain the original owner's real local edit after a completed diagnosis. */
export function hasV22RecoveryWitness(events: readonly TraceEvent[], owner: string, evidence: readonly ArtifactFile[], diagnosisTaskIds: readonly string[]) {
  const completed = events.filter(event => event.type === 'task.completed' && diagnosisTaskIds.includes(event.taskId ?? '')).map(event => event.sequence);
  return events.some(event => {
    if (event.type !== 'pi.tool_execution_end' || event.agentId !== owner || event.data.toolName !== 'patch_artifact' || event.data.isError !== false) return false;
    const receipt = (event.data.result as { details?: { written?: string; changed?: boolean; afterSha256?: string } })?.details;
    return receipt?.changed === true && evidence.some(file => file.path === receipt.written && file.sha256 === receipt.afterSha256)
      && completed.some(sequence => sequence < event.sequence);
  });
}
function originalVerification(directory: string, board: Board): { scope: 'code' | 'stage'; result: VerificationResult } | undefined {
  const decision = [...board.decisions].reverse().find(d => ['verification.completed', 'verification.cached'].includes(d.type));
  if (!decision?.detail.evidenceFile || !decision.detail.scope) return undefined;
  const path = resolve(decision.detail.evidenceFile); const suffix = relative(resolve(directory), path);
  if (isAbsolute(suffix) || suffix === '..' || suffix.startsWith('../') || suffix.startsWith('..\\') || resolve(directory, suffix) !== path) throw new Error('Stored verification evidence escaped its run');
  return { scope: decision.detail.scope, result: json<VerificationResult>(path) };
}
export async function validateV22Run(directory: string, report: SessionReport, caseId: ValidationCase, suffix: string, checkpoint?: V22CheckpointManifest) {
  const baseline = checkpoint?.checkpoint.stageOneEvidence ?? report.stages.find(s => s.stageId === 'task-1')?.artifacts ?? [];
  const stages: { stageId: string; independent: VerificationResult; acceptedRoleCount: number; acceptedWork: number; state: string;
    handoffMatchesRecordedEvidence: boolean; targetAccepted: boolean | undefined; targetEvidence: ArtifactFile[]; diagnosisTaskIds: string[];
    peerDiagnoses: number; unchangedRejections: number }[] = [];
  for (const stage of report.stages) {
    const independent = await verifyArtifacts({ workspace: join(directory, stage.snapshot, 'artifacts'), stageId: stage.stageId, caseId, scope: 'stage',
      outputDirectory: join(directory, suffix, stage.stageId), ...(stage.stageId === 'task-2' ? { expectedStageOne: baseline } : {}) });
    const board = json<Board>(join(directory, 'jionglehe-v22', stage.stageId, 'board.json'));
    const verification = originalVerification(directory, board);
    const expectedHandoff = renderHandoff({ stageId: stage.stageId, state: ['validated', 'repaired-checkpoint'].includes(board.state) ? 'validated' : 'failed',
      accepted: board.accepted, pending: board.pending, artifacts: stage.artifacts, ...(verification ? { verification } : {}),
      ...(stage.stageId === 'task-2' ? { stageOneArtifacts: baseline } : {}), replay: Boolean(checkpoint) });
    stages.push({ stageId: stage.stageId, independent, acceptedRoleCount: ['lead', 'dev', 'qa', 'release'].filter(role => board.accepted.some(work => work.order.owner === role && work.evidence.length > 0)).length,
      acceptedWork: board.accepted.length, state: board.state, handoffMatchesRecordedEvidence: stage.answer === expectedHandoff,
      targetAccepted: checkpoint ? board.accepted.some(work => work.order.id === checkpoint.checkpoint.order.id) : undefined,
      targetEvidence: checkpoint ? board.accepted.find(work => work.order.id === checkpoint.checkpoint.order.id)?.evidence ?? [] : [],
      diagnosisTaskIds: checkpoint ? board.decisions.filter(d => d.type === 'repair.diagnosis-completed' && d.detail.orderId === checkpoint.checkpoint.order.id
        && typeof d.detail.taskId === 'string').map(d => d.detail.taskId!) : [],
      peerDiagnoses: board.decisions.filter(d => d.type === 'repair.diagnosis-completed').length,
      unchangedRejections: board.decisions.filter(d => d.type === 'repair.stalled').length });
  }
  const events = readFileSync(join(directory, 'events.jsonl'), 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line) as TraceEvent);
  const receipts = events.filter(event => event.type === 'pi.tool_execution_end' && event.data.isError === false && ['write_artifact', 'patch_artifact'].includes(String(event.data.toolName)))
    .map(event => ({ agentId: event.agentId, receipt: (event.data.result as { details?: { written?: string; changed?: boolean; afterSha256?: string } })?.details }));
  const target = checkpoint?.checkpoint.order;
  const targetPaths = target ? checkpoint!.checkpoint.ownFiles[target.owner] ?? [] : [];
  const ownerChangedTarget = Boolean(target && receipts.some(item => item.agentId === target.owner && item.receipt?.changed === true
    && targetPaths.includes(item.receipt.written ?? '') && stages.some(stage => stage.independent.artifacts.some(file => file.path === item.receipt!.written && file.sha256 === item.receipt!.afterSha256))));
  const passed = report.execution === 'completed' && report.usageComplete && stages.every(stage => stage.independent.passed && stage.handoffMatchesRecordedEvidence)
    && (checkpoint ? report.stages.length === 1 && stages.every(stage => stage.targetAccepted && stage.state === 'repaired-checkpoint')
      : report.stages.length === 2 && stages.every(stage => stage.acceptedRoleCount === 4 && stage.state === 'validated'));
  return { kind: checkpoint ? 'v22-paired-suffix-check' : 'v22-complete-workflow-check', passed, caseId, stages,
    completedRoleWork: stages.reduce((n, s) => n + s.acceptedRoleCount, 0), roleWorkDenominator: checkpoint ? null : 8,
    ownerChangedTarget, recoveryWitness: Boolean(checkpoint && passed && stages.some(stage => hasV22RecoveryWitness(events,
      checkpoint.checkpoint.order.owner, stage.targetEvidence, stage.diagnosisTaskIds))),
    publicQuality: 'pending', naturalLanguageNotesAudit: 'pending-human-review', notEndToEnd: Boolean(checkpoint) };
}

async function main() {
  const { values } = parseArgs({ options: { help: { type: 'boolean' }, live: { type: 'boolean' }, phase: { type: 'string' }, case: { type: 'string' },
    attempt: { type: 'string' }, candidate: { type: 'string' }, config: { type: 'string' }, checkpoint: { type: 'string' }, arm: { type: 'string' },
    'initialize-budget': { type: 'boolean' }, 'authorization-ref': { type: 'string' }, 'show-budget': { type: 'boolean' },
    'prepare-checkpoints': { type: 'boolean' }, verify: { type: 'string' } } });
  const modes = [values.live, values['initialize-budget'], values['show-budget'], values['prepare-checkpoints'], values.verify].filter(Boolean).length;
  if (modes > 1) throw new Error('Live, initialization, budget, checkpoint preparation and verification are separate operations');
  if (values.help || modes === 0) {
    if (values['authorization-ref']) throw new Error('--authorization-ref requires --initialize-budget');
    console.log('v2.2 defaults offline. --initialize-budget --authorization-ref REF | --show-budget | --prepare-checkpoints | --verify RUN_DIR');
    console.log('Explicit --live --phase dev|paired|final --attempt UNIQUE [--candidate FULL_SHA] [--case dev|final-c|final-d] [--checkpoint a5-stalled|b1-first-rejection --arm auto-peer|owner-only]');
    console.log('New184 only: dev2x40, paired4x6, finalC/Dx40. No extra probes/restarts. Old v2.1 ledger remains read-only.'); return;
  }
  const controlKeys = ['phase', 'case', 'attempt', 'candidate', 'config', 'checkpoint', 'arm'] as const;
  if (!values.live && controlKeys.some(key => values[key])) throw new Error('Run arguments require explicit --live');
  if (values['initialize-budget']) {
    const ledger = V22LiveBudgetLedger.initialize(LEDGER, values['authorization-ref'] ?? '');
    console.log(JSON.stringify({ kind: 'explicit-v22-budget-initialization', caps: ledger.snapshot().caps })); return;
  }
  if (values['authorization-ref']) throw new Error('--authorization-ref requires --initialize-budget');
  if (values['prepare-checkpoints']) { console.log(JSON.stringify(await prepareV22Checkpoints(CHECKPOINTS, 'runs', v22ExecutionSnapshot().verifierSha256))); return; }
  if (values.verify) {
    const directory = resolve(values.verify); const stored = json<{ phase: V22Phase; caseId: ValidationCase; checkpoint?: V22CheckpointManifest }>(join(directory, 'validation-manifest.json'));
    const result = await validateV22Run(directory, json<SessionReport>(join(directory, 'session-report.json')), stored.caseId, 'offline-reverification-' + Date.now(), stored.checkpoint);
    const path = join(directory, 'offline-verification-' + Date.now() + '.json'); save(path, result); console.log(JSON.stringify({ passed: result.passed, resultFile: path })); if (!result.passed) process.exitCode = 1; return;
  }
  const ledger = new V22LiveBudgetLedger(LEDGER);
  if (values['show-budget']) { console.log(JSON.stringify({ ledger: ledger.snapshot(), remaining: { dev: ledger.available('dev'), paired: ledger.available('paired'), final: ledger.available('final') } })); return; }
  const phase = values.phase as V22Phase;
  if (!['dev', 'paired', 'final'].includes(phase)) throw new Error('Explicit --phase dev|paired|final required');
  if (!values.attempt || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(values.attempt)) throw new Error('Unique safe --attempt required');
  const checkpointId = values.checkpoint as V22CheckpointId; const arm = values.arm as V22Arm;
  if (phase === 'paired' ? values.case !== undefined || !['a5-stalled', 'b1-first-rejection'].includes(checkpointId) || !['auto-peer', 'owner-only'].includes(arm)
    : values.checkpoint !== undefined || values.arm !== undefined || (phase === 'dev' ? values.case !== 'dev' : !['final-c', 'final-d'].includes(values.case ?? ''))) throw new Error('Run arguments do not match authorized phase/slot');
  if (phase === 'paired') {
    const next = V22_PAIRED_ORDER[ledger.snapshot().attempts.filter(a => a.phase === 'paired').length];
    if (!next || next.checkpointId !== checkpointId || next.arm !== arm) throw new Error('Paired runs must follow the frozen interleaved arm order');
  }
  const revision = git('rev-parse', 'HEAD'); const dirty = Boolean(git('status', '--porcelain'));
  if (git('branch', '--show-current') !== 'JiongleHe' || dirty || phase !== 'dev' && values.candidate !== revision) throw new Error('Live v2.2 requires clean JiongleHe checkout and the supplied full frozen candidate for paired/final');
  const sources = v22ExecutionSnapshot();
  const checkpoint = phase === 'paired' ? await loadV22Checkpoint(CHECKPOINTS, checkpointId, sources.verifierSha256) : undefined;
  // Secrets are read only after explicit live selection and non-sensitive argument/source admission.
  if (existsSync('.env')) process.loadEnvFile('.env');
  const config = parseConfig(readJson(values.config ?? (phase === 'paired' ? 'configs/jionglehe/v22.paired.example.json' : 'configs/jionglehe/v22.example.json')));
  const cap = phase === 'paired' ? 6 : 40;
  if (config.runtime.provider !== 'ust' || config.maxModelCalls !== cap || config.maxTasks !== 40 || config.runtime.maxTurns !== 6
    || config.runtime.maxOutputTokens !== 4096 || config.runtime.thinkingMode !== 'disabled' || config.runtime.temperature !== 0) throw new Error('Config does not match the frozen authorized v2.2 envelope');
  const { apiKey: secret, ...runtime } = config.runtime; const publicConfig = { ...config, runtime };
  const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json'); const teacher = pack.scenarios.find(s => s.id === 'software');
  if (!teacher) throw new Error('Original four software roles missing');
  const fullScenario = createV22SoftwareScenario(teacher);
  const scenario = checkpoint ? { ...fullScenario, stages: fullScenario.stages.filter(stage => stage.id === checkpoint.manifest.checkpoint.stageId) } : fullScenario;
  const caseId = (checkpoint?.manifest.caseId ?? values.case) as ValidationCase;
  const freeze: V22Freeze = { candidateCommit: revision, configurationSha256: sha256(JSON.stringify(publicConfig)), executionSha256: sources.sha256,
    scenarioSha256: sha256(JSON.stringify(fullScenario)), materialsSha256: sources.materialsSha256, verifierSha256: sources.verifierSha256,
    modelConfigurationSha256: sha256(JSON.stringify(runtime)), comparisonSha256: sha256(JSON.stringify(V22_PAIRED_ORDER)) };
  if (phase !== 'dev') {
    const latestDev = ledger.snapshot().attempts.filter(attempt => attempt.phase === 'dev').at(-1);
    if (!latestDev?.passed || !latestDev.usageComplete || !latestDev.runDirectory) throw new Error('Latest real development attempt must pass before frozen validation');
    const tested = json<{ freeze: V22Freeze }>(join(latestDev.runDirectory, 'validation-manifest.json')).freeze;
    if (!v22DevelopmentFreezeMatches(tested, freeze)) throw new Error('Current execution differs from latest successful development candidate; do not borrow an older pass');
  }
  const manifest = redact({ schemaVersion: 1, experimentId: values.attempt, phase, caseId, revision, dirty, freeze, config: publicConfig,
    scenario, fullScenario, sourceTeacherPackSha256: hash, informationCutoff: '2026-11-16', protocol: 'controlled',
    ...(checkpoint ? { checkpoint: checkpoint.manifest, checkpointSha256: checkpoint.sha256, arm } : {}),
    executionFiles: sources.files, node: process.version, os: `${platform()} ${release()}`,
    humanPolicy: 'Fixed public brief replay; not live-human interaction', releaseScope: 'controlled software core; paired suffix is not fresh end-to-end performance' }, [secret!]);
  ledger.reserve({ attemptId: values.attempt, phase, maxCalls: cap, caseId, ...(phase !== 'dev' ? { freeze } : {}),
    ...(checkpoint ? { checkpointId, arm, checkpointSha256: checkpoint.sha256 } : {}) });
  const attemptDirectory = resolve('.cache/jionglehe-v22/attempts', values.attempt);
  const controller = new AbortController(); const cancel = () => controller.abort(new Error('v2.2 live run cancelled'));
  const timer = setTimeout(() => controller.abort(new Error('v2.2 eight-minute wall-clock limit')), 480000); process.once('SIGINT', cancel);
  let observed: Awaited<ReturnType<typeof runScenario>> | undefined; let settled = false;
  try {
    save(join(attemptDirectory, 'manifest.json'), manifest);
    const brief = readFileSync(join(MATERIALS, 'validation-brief.md'), 'utf8');
    observed = await runScenario(config, scenario, createJiongleHeV22Adapter({ caseId, maxModelCalls: cap, autoPeerDiagnosis: arm !== 'owner-only',
      ...(checkpoint ? { checkpoint: checkpoint.manifest.checkpoint } : {}) }), {
      systemId: 'JiongleHe-v22-' + values.attempt, packId: 'jionglehe-v22-controlled-core', packVersion: '1.0.0', packSha256: sha256(JSON.stringify(fullScenario)),
      informationCutoff: '2026-11-16', protocol: 'controlled', signal: controller.signal, materials: checkpoint?.materials ?? MATERIALS,
      provenance: { revision, dirty, phase, caseId, manifestSha256: sha256(JSON.stringify(manifest)), executionSha256: sources.sha256 },
      human: async () => 'Controlled fixed public brief, not a new human fact:\n' + brief,
      onMessage: message => console.log(`${message.stageId}: ${message.role}${message.agentId ? ' / ' + message.agentId : ''} (${message.text.length} chars)`),
      runtimeFactory: tools => createJiongleHeV22Runtime(config.runtime, tools),
    });
    save(join(observed.directory, 'validation-manifest.json'), manifest);
    const validation = await validateV22Run(observed.directory, observed.report, caseId, 'independent-v22-check', checkpoint?.manifest);
    save(join(observed.directory, 'release-validation.json'), validation);
    const settlement = ledger.settle(values.attempt, { modelCalls: observed.report.usage.modelCalls, usageComplete: observed.report.usageComplete,
      passed: validation.passed, ...(phase === 'paired' ? { recoveryWitness: arm === 'auto-peer' && validation.recoveryWitness } : {}), runDirectory: observed.directory });
    settled = true; save(join(attemptDirectory, 'result.json'), { report: observed.report, validation, settlement });
    console.log(JSON.stringify({ directory: observed.directory, execution: observed.report.execution, validated: validation.passed, modelCalls: observed.report.usage.modelCalls, elapsedMs: observed.report.elapsedMs }));
    if (!validation.passed) process.exitCode = 1;
  } catch (error) {
    if (!settled) ledger.settle(values.attempt, { modelCalls: observed?.report.usage.modelCalls ?? 0, usageComplete: observed?.report.usageComplete ?? false, passed: false,
      ...(observed ? { runDirectory: observed.directory } : {}) });
    throw error;
  } finally { clearTimeout(timer); process.removeListener('SIGINT', cancel); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(error => { console.error(redact(error instanceof Error ? error.message : String(error), [process.env.UST_API_KEY ?? ''])); process.exitCode = 1; });
