import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parseConfig, readJson } from '../src/config.js';
import { loadScenarioPack, safeId } from '../src/scenarios/pack.js';
import { assertArtifactPathNoLinks } from '../src/scenarios/workspace.js';
import { redact } from '../src/trace.js';
import { TeacherFullBudgetLedger, ORDER_HANDOFF_SUITE_STATE, ORDER_HANDOFF_SUITE_AUTHORIZATION_REF, TARGETED_SUITE_STATE, TARGETED_SUITE_AUTHORIZATION_REF, RECOVERY_SUITE_STATE, RECOVERY_SUITE_AUTHORIZATION_REF, TEACHER_FULL_AUTHORIZATION_REF, type TeacherScenario, type FinalScenarioCalls } from '../src/strategies/jionglehe/teacher-full/budget.js';
import { HumanInbox } from '../src/strategies/jionglehe/teacher-full/human.js';
import { FileSearchRelay, type SearchServiceEvidence } from '../src/strategies/jionglehe/teacher-full/search-relay.js';
import { extractInstalledSearchResponse } from '../src/strategies/jionglehe/teacher-full/installed-search.js';
import { TeacherAcceptanceBroker, type IndependentAcceptanceCheck } from '../src/strategies/jionglehe/teacher-full/acceptance.js';
import { DockerSandboxManager } from '../src/strategies/jionglehe/teacher-full/sandbox.js';
import { TEACHER_LEDGER, TEACHER_STATE, TEACHER_PACK, publicConfiguration, teacherExecutionSnapshot, createTeacherFreeze, assertTeacherFreeze, teacherInformationCutoff, hash } from '../src/strategies/jionglehe/teacher-full/manifest.js';
import { runTeacherFullSession } from '../src/strategies/jionglehe/teacher-full/session.js';
import { exportTeacherDeliverables, commitTeacherDeliverables, type AcceptedDeliveryStage, type GitDeliveryRequest, type TeacherDeliveryExport } from '../src/strategies/jionglehe/teacher-full/delivery.js';
import type { AgentToolReceipt } from '../src/strategies/jionglehe/teacher-full/runtime.js';
import type { TeacherSessionQuality } from '../src/strategies/jionglehe/teacher-full/session.js';
import { requireTeacherDeliverySelection, requireTeacherExportSelection } from '../src/strategies/jionglehe/teacher-full/selection.js';
import { buildTeacherSuiteReport, writeTeacherSuiteReport } from '../src/strategies/jionglehe/teacher-full/report.js';

function attemptRoot(id: string, mustExist = false, stateRoot = TEACHER_STATE) {
  safeId(id, 'attempt'); const target = resolve(stateRoot, 'attempts', id);
  assertArtifactPathNoLinks(target);
  if (mustExist && !existsSync(target)) throw new Error('Unknown teacher-full attempt');
  return target;
}
export async function main(args = process.argv.slice(2)) {
  const { values } = parseArgs({ args, options: {
    'order-handoff-suite-budget': { type: 'boolean' }, 'targeted-suite-budget': { type: 'boolean' }, 'recovery-suite-budget': { type: 'boolean' }, help: { type: 'boolean' }, live: { type: 'boolean' },
    'initialize-budget': { type: 'boolean' }, 'authorization-ref': { type: 'string' }, 'show-budget': { type: 'boolean' },
    pending: { type: 'string' }, 'answer-human': { type: 'string' }, 'answer-search': { type: 'string' }, 'answer-audit': { type: 'string' },
    'answer-file': { type: 'string' }, 'raw-file': { type: 'string' },
    'begin-suite': { type: 'string' }, 'close-suite': { type: 'string' }, 'configure-final': { type: 'string' }, reason: { type: 'string' },
    'deliver-suite': { type: 'string' },
    'report-suite': { type: 'string' },
    scenario: { type: 'string' }, attempt: { type: 'string' }, phase: { type: 'string' }, suite: { type: 'string' },
    'max-calls': { type: 'string' }, config: { type: 'string' },
  } });
  const orderHandoff = values['order-handoff-suite-budget'] === true;
  if ([orderHandoff, values['targeted-suite-budget'], values['recovery-suite-budget']].filter(Boolean).length > 1) throw new Error('Select exactly one budget namespace');
  const targeted = values['targeted-suite-budget'] === true;
  if(targeted && values['recovery-suite-budget'])throw new Error('Select exactly one budget namespace');
  const recovery = orderHandoff || targeted || values['recovery-suite-budget'] === true;
  const budgetProfile = orderHandoff ? 'order-handoff' as const : targeted ? 'targeted' as const : recovery;
  const stateRoot = orderHandoff ? ORDER_HANDOFF_SUITE_STATE : targeted ? TARGETED_SUITE_STATE : recovery ? RECOVERY_SUITE_STATE : TEACHER_STATE;
  const ledgerFile = recovery ? join(stateRoot, 'live-budget.json') : TEACHER_LEDGER;
  const rootFor = (id: string, mustExist = false) => attemptRoot(id, mustExist, stateRoot);
  if (recovery && !values.help) {
    if (values['configure-final'] || (values.live && values.phase !== 'final')) {
      throw new Error('Recovery budget permits final runs with fixed reservations only');
    }
    if ((values.live || values['begin-suite']) && Number(values['max-calls'] ?? 128) !== 128) {
      throw new Error('Recovery suite requires a fixed 128-call cap');
    }
  }
  const modes = [values.live, values['initialize-budget'], values['show-budget'], values.pending, values['answer-human'], values['answer-search'],
    values['answer-audit'], values['begin-suite'], values['close-suite'], values['configure-final'], values['deliver-suite'], values['report-suite']].filter(Boolean);
  if (modes.length > 1) throw new Error('Choose exactly one teacher-full operation');
  if (values.help || !modes.length) {
    if (Object.keys(values).some(key => key !== 'help' && !(values.help && (key === 'order-handoff-suite-budget' || key === 'recovery-suite-budget' || key === 'targeted-suite-budget')))) throw new Error('Arguments require an explicit operation');
    console.log('Teacher-full defaults offline. No environment file or model is loaded by help/budget/inbox operations.');
    console.log('--order-handoff-suite-budget selects the isolated order handoff one-shot 384-call namespace');
    console.log('--targeted-suite-budget selects the separate targeted acceptance one-shot 384-call namespace');
    console.log('--recovery-suite-budget selects the separate one-shot 384-call final suite namespace for every operation');
    console.log('--initialize-budget --authorization-ref REF | --show-budget | --pending ATTEMPT');
    console.log('--live --phase dev|final --scenario software|newsroom|fund --attempt UNIQUE [--max-calls 128] [--suite ID]');
    console.log('--begin-suite ID | --close-suite ID --reason TEXT | --configure-final JSON_FILE --reason TEXT');
    console.log('--deliver-suite ID exports and pushes only an independently accepted complete final suite to existing origin/JiongleHe');
    console.log('--report-suite ID writes an evidence summary locally without model calls');
    console.log('--answer-human ID --attempt ATTEMPT --answer-file TXT | --answer-search ID --attempt ATTEMPT --raw-file JSON | --answer-audit ID --attempt ATTEMPT --answer-file JSON');
    console.log('Agent tools perform the task tests. Missing tests are returned to the system Agents; host audits cannot fill them.');
    return;
  }
  if (values['authorization-ref'] && !values['initialize-budget']) throw new Error('Authorization reference is only for explicit budget initialization');
  if (values['initialize-budget']) {
    const ledger = TeacherFullBudgetLedger.initialize(ledgerFile, values['authorization-ref'] ?? '', budgetProfile);
    console.log(JSON.stringify({ kind: 'teacher-full-budget', limit: ledger.snapshot().totalLimit, remaining: ledger.remaining(), authorization: orderHandoff ? ORDER_HANDOFF_SUITE_AUTHORIZATION_REF : targeted ? TARGETED_SUITE_AUTHORIZATION_REF : recovery ? RECOVERY_SUITE_AUTHORIZATION_REF : TEACHER_FULL_AUTHORIZATION_REF })); return;
  }
  if (values.pending) {
    const root = rootFor(values.pending, true);
    console.log(JSON.stringify({ human: new HumanInbox(join(root, 'human')).pending(), search: new FileSearchRelay(join(root, 'search')).pending(),
      audit: new TeacherAcceptanceBroker(join(root, 'audit')).pending().map(request => ({ id: request.id, scenarioId: request.scenarioId,
        stageId: request.stageId, snapshotRoot: request.snapshotRoot, snapshotSha256: request.snapshotSha256, requirements: request.requirements, requireDeliveryManifest: request.requireDeliveryManifest, expiresAt: request.expiresAt })) })); return;
  }
  if (values['answer-human'] || values['answer-search'] || values['answer-audit']) {
    const root = rootFor(values.attempt ?? '', true);
    if (values['answer-human']) {
      if (!values['answer-file']) throw new Error('A file containing the actual user reply is required');
      const reply = new HumanInbox(join(root, 'human')).answer(values['answer-human'], readFileSync(values['answer-file'], 'utf8'));
      console.log(JSON.stringify({ answered: reply.requestId, source: reply.source }));
    } else if (values['answer-search']) {
      if (!values['raw-file']) throw new Error('The untouched installed-service response envelope is required');
      const relay = new FileSearchRelay(join(root, 'search'));
      const pending = relay.pending().find(request => request.id === values['answer-search']);
      if (!pending) throw new Error('Search request is no longer pending');
      const raw = readJson(values['raw-file']) as SearchServiceEvidence;
      if (raw.toolName !== 'mcp__codex_apps__search_service_web_run' || raw.query !== pending.query) throw new Error('Search relay must forward the exact Agent query to the installed service');
      const reply = relay.answer(pending.id, extractInstalledSearchResponse(raw.result, pending.count), raw);
      console.log(JSON.stringify({ answered: reply.id, rawSha256: reply.rawSha256 }));
    } else {
      if (!values['answer-file']) throw new Error('An evidence audit response is required');
      const input = readJson(values['answer-file']) as { checks: IndependentAcceptanceCheck[]; reviewer: string; requiredDeliveryPaths?: string[] };
      const reply = new TeacherAcceptanceBroker(join(root, 'audit')).answer(values['answer-audit']!, input.checks, input.reviewer, input.requiredDeliveryPaths);
      console.log(JSON.stringify({ answered: reply.id, snapshotSha256: reply.snapshotSha256 }));
    }
    return;
  }
  const ledger = new TeacherFullBudgetLedger(ledgerFile, budgetProfile);
  if (values['report-suite']) {
    const suiteId = safeId(values['report-suite'], 'suite');
    const state = ledger.snapshot();
    const attemptDirectories = Object.fromEntries(state.attempts.filter(attempt => attempt.suiteId === suiteId)
      .map(attempt => [attempt.attemptId, rootFor(attempt.attemptId)]));
    if (existsSync('.env')) process.loadEnvFile('.env');
    const report = buildTeacherSuiteReport({ suiteId, ledger: state, attemptDirectories, secrets: [process.env.UST_API_KEY ?? ''] });
    const files = writeTeacherSuiteReport(report, resolve(stateRoot, 'reports', suiteId + '-' + Date.now()));
    console.log(JSON.stringify({ kind: 'teacher-full-suite-report', validation: report.validation, metrics: report.metrics, ...files })); return;
  }
  if (values['show-budget']) { console.log(JSON.stringify({ remaining: ledger.remaining(), developmentAvailable: ledger.available('dev'), state: ledger.snapshot() })); return; }
  if (values['close-suite']) { console.log(JSON.stringify(ledger.closeFinalSuite(values['close-suite'], values.reason ?? ''))); return; }
  if (values['configure-final']) { console.log(JSON.stringify(ledger.configureFinalReservation(readJson(values['configure-final']) as FinalScenarioCalls, values.reason ?? ''))); return; }
  const phase = values.phase;
  if (values.live && (!['dev', 'final'].includes(phase ?? '') || !['software', 'newsroom', 'fund'].includes(values.scenario ?? '') || !values.attempt)) throw new Error('Live requires phase, original scenario and a unique attempt');
  if (values.live && ((phase === 'final') !== Boolean(values.suite))) throw new Error('Only final runs require their frozen suite ID');
  const maxCalls = Number(values['max-calls'] ?? '128');
  if (!Number.isSafeInteger(maxCalls) || maxCalls < 1 || maxCalls > 1024) throw new Error('Invalid run call cap');
  if (existsSync('.env')) process.loadEnvFile('.env');
  const config = { ...parseConfig(readJson(values.config ?? 'configs/jionglehe/teacher-full.example.json')), maxModelCalls: maxCalls };
  if (config.runtime.provider !== 'ust') throw new Error('Teacher live runs require the shared DeepSeek/HKGAI runtime');
  if (!/(deepseek|hkgai)/iu.test(config.runtime.model + ' ' + config.runtime.baseUrl)) throw new Error('Only DeepSeek/HKGAI is authorized for teacher-full runs');
  if (values['begin-suite']) {
    const manager = new DockerSandboxManager({ runId: 'freeze-' + Date.now() });
    const ready = await manager.ensureReady();
    console.log(JSON.stringify(ledger.beginFinalSuite({ suiteId: values['begin-suite'], freeze: createTeacherFreeze(config, ready.imageId) }))); return;
  }
  if (values['deliver-suite']) {
    const suiteId = safeId(values['deliver-suite'], 'suite');
    const state = ledger.snapshot(); const suite = state.suites.find(item => item.suiteId === suiteId && item.state === 'active');
    if (!suite) throw new Error('An active complete final suite is required for delivery');
    const selectedAttempts = requireTeacherDeliverySelection(state.attempts, suiteId);
    const selectedAttemptIds = selectedAttempts.map(attempt => attempt.attemptId);
    const exportState = resolve(stateRoot, 'delivery-export-' + suiteId + '.json');
    const prepared = existsSync(exportState) ? readJson(exportState) as TeacherDeliveryExport & { selectedAttemptIds?: string[] } : undefined;
    if (prepared) requireTeacherExportSelection(prepared, selectedAttemptIds);
    const ready = await new DockerSandboxManager({ runId: 'delivery-check-' + Date.now() }).ensureReady();
    if (prepared) {
      if (teacherExecutionSnapshot().sha256 !== suite.freeze.executionSha256
        || hash(JSON.stringify(publicConfiguration(config))) !== suite.freeze.configurationSha256
        || ready.imageId !== 'sha256:' + suite.freeze.dockerImageSha256) throw new Error('Delivery retry differs from the tested source, configuration or image');
      const exported = prepared;
      const pushed = await commitTeacherDeliverables({ repositoryRoot: process.cwd(), exportDirectory: exported.directory, expectedExportSha256: exported.sha256,
        expectedOriginUrl: 'https://github.com/JiongJiongJiong2/NLP.git', message: `feat(jionglehe): deliver validated teacher Mid_Test suite ${suiteId}`, push: true });
      writeFileSync(resolve(stateRoot, 'delivery-' + suiteId + '.json'), JSON.stringify({ exported, pushed }, null, 2));
      console.log(JSON.stringify({ kind: 'teacher-full-delivery', directory: exported.directory, ...pushed })); return;
    }
    assertTeacherFreeze(suite.freeze, createTeacherFreeze(config, ready.imageId));
    const stages: AcceptedDeliveryStage[] = [];
    for (const scenarioId of ['software', 'newsroom', 'fund'] as const) {
      const attempt = selectedAttempts.find(item => item.scenarioId === scenarioId);
      if (!attempt) throw new Error('Final scenario has no validated result: ' + scenarioId);
      const root = rootFor(attempt.attemptId, true);
      const saved = readJson(join(root, 'session-state.json')) as { state: string; quality: TeacherSessionQuality };
      if (saved.state !== 'settled' || !saved.quality.passed) throw new Error('A final session is not independently accepted');
      const receiptDirectory = join(root, 'evidence');
      const receipts = readdirSync(receiptDirectory).filter(name => /^tool-[a-f0-9-]{36}\.json$/u.test(name))
        .map(name => readJson(join(receiptDirectory, name)) as AgentToolReceipt);
      const brokerRoot = join(root, 'delivery');
      const queued = readdirSync(join(brokerRoot, 'requests')).filter(name => /^delivery-[a-f0-9-]{36}\.json$/u.test(name)).map(name => {
        const request = readJson(join(brokerRoot, 'requests', name)) as GitDeliveryRequest;
        return { request, reference: { brokerRoot, requestId: request.id, requestSha256: readFileSync(join(brokerRoot, 'requests', name + '.sha256'), 'utf8').trim() } };
      });
      for (const stageId of ['task-1', 'task-2']) {
        const { stageId: _stageId, ...acceptance } = saved.quality.stages.find(item => item.stageId === stageId) ?? (() => { throw new Error('Missing final stage'); })();
        if (!acceptance.auditId || !acceptance.snapshotSha256) throw new Error('Missing actual independent audit');
        const audit = readJson(join(root, 'audit', 'requests', acceptance.auditId + '.json')) as { snapshotRoot: string; receipts: AgentToolReceipt[] };
        const stageRequests = queued.filter(({ request, reference }) => request.scope.stageId === stageId
          && request.artifacts.every(file => acceptance.artifacts.some(accepted => accepted.path === file.path && accepted.sha256 === file.sha256 && accepted.bytes === file.bytes))
          && audit.receipts.some(receipt => {
            const details = (receipt.result as { details?: { status?: string; requestId?: string; requestSha256?: string } } | undefined)?.details;
            return receipt.toolName === 'request_github_delivery' && !receipt.error && receipt.agentId === request.agentId
              && receipt.taskId === request.scope.taskId && receipt.orderId === request.scope.orderId && details?.status === 'pending-not-pushed'
              && details.requestId === reference.requestId && details.requestSha256 === reference.requestSha256;
          }));
        stages.push({ scenarioId, stageId, snapshotRoot: audit.snapshotRoot, snapshotSha256: acceptance.snapshotSha256,
          acceptance, receiptDirectory, receipts: receipts.filter(receipt => receipt.stageId === stageId),
          requests: stageRequests.map(item => item.reference) });
      }
    }
    const exported = exportTeacherDeliverables({ repositoryRoot: process.cwd(), suiteId, freeze: suite.freeze, stages, secrets: [config.runtime.apiKey ?? ''] });
    writeFileSync(exportState, JSON.stringify({ ...exported, selectedAttemptIds }, null, 2), { flag: 'wx' });
    const pushed = await commitTeacherDeliverables({ repositoryRoot: process.cwd(), exportDirectory: exported.directory, expectedExportSha256: exported.sha256,
      expectedOriginUrl: 'https://github.com/JiongJiongJiong2/NLP.git', message: `feat(jionglehe): deliver validated teacher Mid_Test suite ${suiteId}`, push: true });
    writeFileSync(resolve(stateRoot, 'delivery-' + suiteId + '.json'), JSON.stringify({ exported, pushed }, null, 2), { flag: 'wx' });
    console.log(JSON.stringify({ kind: 'teacher-full-delivery', directory: exported.directory, ...pushed })); return;
  }
  const attemptId = safeId(values.attempt, 'attempt');
  const root = rootFor(attemptId); mkdirSync(root, { recursive: true });
  const { pack, hash: packHash } = loadScenarioPack(TEACHER_PACK);
  const scenario = pack.scenarios.find(item => item.id === values.scenario)!;
  const suite = values.suite ? ledger.snapshot().suites.find(item => item.suiteId === values.suite && item.state === 'active') : undefined;
  if (phase === 'final') {
    if (!suite) throw new Error('An active final suite is required');
    const ready = await new DockerSandboxManager({ runId: 'check-' + Date.now() }).ensureReady();
    assertTeacherFreeze(suite.freeze, createTeacherFreeze(config, ready.imageId));
  }
  writeFileSync(join(root, 'invocation.json'), JSON.stringify({ schemaVersion: 1, attemptId, phase, scenarioId: scenario.id, configuration: publicConfiguration(config),
    execution: teacherExecutionSnapshot(), cutoff: new Date().toISOString(), ...(suite ? { suiteId: suite.suiteId, freeze: suite.freeze } : {}) }, null, 2), { flag: 'wx' });
  const controller = new AbortController(); const cancel = () => controller.abort(new Error('Teacher-full run cancelled'));
  process.once('SIGINT', cancel); process.once('SIGTERM', cancel);
  try {
    const result = await runTeacherFullSession({ orderHandoff, targetedAcceptance:targeted || orderHandoff, config, scenario, pack: { id: pack.id, version: pack.version, hash: packHash }, attemptId,
      phase: phase as 'dev' | 'final', ledger, maxCalls, stateRoot: root, informationCutoff: teacherInformationCutoff(),
      ...(suite ? { suiteId: suite.suiteId, freeze: suite.freeze } : {}), signal: controller.signal,
      onProgress: event => console.log(JSON.stringify(event)) });
    console.log(JSON.stringify({ kind: 'teacher-full-result', directory: result.directory, quality: result.quality, budget: result.budget }));
    if (!result.quality.passed) process.exitCode = 1;
  } finally { process.removeListener('SIGINT', cancel); process.removeListener('SIGTERM', cancel); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(error => {
  console.error(redact(error instanceof Error ? error.message : String(error), [process.env.UST_API_KEY ?? ''])); process.exitCode = 1;
});
