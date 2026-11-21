import { auditSavedQaReceipts, type QaReviewDecision } from './qa-receipt-audit.js';
import { HANDOFF_FIXTURE, HANDOFF_PACK_ID, HANDOFF_REQUIREMENTS } from './handoff-fixture.js';
import { randomUUID, createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { AgentRuntime, RunConfig } from '../../../core/contracts.js';
import type { Scenario, ScenarioAdapter, SessionMessage, SessionReport } from '../../../scenarios/contracts.js';
import { runScenario } from '../../../scenarios/runner.js';
import { ArtifactWorkspace, assertArtifactPathNoLinks } from '../../../scenarios/workspace.js';
import { redact } from '../../../trace.js';
import { TeacherAcceptanceBroker, type AcceptanceStatus, type TeacherAcceptanceOptions, type TeacherAcceptanceResult } from './acceptance.js';
import { createTeacherFullAdapter, type TeacherFullAdapterOptions, type TeacherStageVerification } from './adapter.js';
import type { TeacherFullAttempt, TeacherFullBudgetLedger, TeacherFullFreeze, TeacherPhase, TeacherScenario } from './budget.js';
import { BrowserBroker, type BrowserBrokerOptions } from './browser.js';
import { createTeacherCollaboration, type PublishedArtifact } from './collaboration.js';
import { HumanInbox, type HumanRecord } from './human.js';
import { ResearchBroker, type ResearchOptions } from './research.js';
import { AgentToolEvidence, createTeacherFullRuntime, type TeacherRuntimeTools } from './runtime.js';
import { DockerSandboxManager, type AgentSandbox, type SandboxOptions } from './sandbox.js';
import { FileSearchRelay, type SearchRelayRequest } from './search-relay.js';
import { createGitDeliveryBroker } from './delivery.js';

export interface TeacherSessionProgress {
  type: 'preparing' | 'ready' | 'message' | 'human-pending' | 'search-pending' | 'audit-pending' | 'settled';
  detail: unknown;
}
export interface TeacherSessionQuality {
  passed: boolean;
  status: AcceptanceStatus;
  stages: (TeacherAcceptanceResult & { stageId: string })[];
}
export interface TeacherFullSessionOptions {
  config: RunConfig;
  /** Explicit synthetic development mode; never a Mid_Test outcome. */
  developmentProfile?: 'bounded-handoff-v1';
  /** Explicit isolated vnext execution only. */
  vnextDeliveryReconciliation?: boolean;
  workContracts?: boolean;
  orderHandoff?: boolean;
  targetedAcceptance?: boolean;
  scenario: Scenario;
  pack: { id: string; version: string; hash: string };
  attemptId: string;
  phase: TeacherPhase;
  ledger: Pick<TeacherFullBudgetLedger, 'reserve' | 'settle'>;
  maxCalls: number;
  suiteId?: string;
  freeze?: TeacherFullFreeze;
  /** Attempt-owned directory; the durable human/search/audit inboxes are direct children. */
  stateRoot: string;
  informationCutoff: string;
  signal?: AbortSignal;
  onProgress?: (event: Readonly<TeacherSessionProgress>) => void;
}
type SessionManager = Pick<DockerSandboxManager, 'ensureReady' | 'createAgent' | 'listServices' | 'destroy'>;
type SessionBrowser = Pick<BrowserBroker, 'tools' | 'close'>;
type SessionResearch = Pick<ResearchBroker, 'tools'>;
type SessionAcceptance = Pick<TeacherAcceptanceBroker, 'verifyStage'>;

/** Dependency injection is for explicitly labelled offline plumbing tests, never a teacher scorer. */
export interface TeacherFullSessionDependencies {
  createManager?: (options: SandboxOptions) => SessionManager;
  createBrowser?: (options: BrowserBrokerOptions) => SessionBrowser;
  createResearch?: (options: ResearchOptions) => SessionResearch;
  createAcceptance?: (root: string, options: TeacherAcceptanceOptions) => SessionAcceptance;
  createRuntime?: (config: RunConfig['runtime'], tools: TeacherRuntimeTools) => AgentRuntime;
  createAdapter?: (options: TeacherFullAdapterOptions) => ScenarioAdapter;
  run?: typeof runScenario;
}
export interface TeacherFullSessionResult {
  directory: string;
  stateDirectory: string;
  report: SessionReport;
  quality: TeacherSessionQuality;
  budget: TeacherFullAttempt;
  cleanupErrors: string[];
}
export class TeacherFullSessionError extends Error {
  constructor(message: string, readonly stateDirectory: string, readonly budget?: TeacherFullAttempt) {
    super(message); this.name = 'TeacherFullSessionError';
  }
}
const roles: Record<TeacherScenario, readonly string[]> = {
  software: ['lead', 'dev', 'qa', 'release'],
  newsroom: ['chief_editor', 'reporter', 'fact_checker', 'editor'],
  fund: ['fund_manager', 'research', 'risk', 'marketing'],
};
/** Final work remains current independently of the historical A/B protocol audit. */
function currentContractWork(input: TeacherStageVerification, publications: readonly PublishedArtifact[]): string[] {
  const missing: string[]=[];
  const files=input.workspace.list();
  const same=(a:Record<string,unknown>,b:Record<string,unknown>)=>['path','sha256','bytes','version','publicationId','owner'].every(key=>a[key]!==undefined&&a[key]===b[key]);
  const current=(work:TeacherStageVerification['accepted'][number])=>work.evidence.every(file=>files.some(f=>f.path===file.path&&f.sha256===file.sha256&&f.bytes===file.bytes)
    && publications.some(p=>same(p as unknown as Record<string,unknown>,file as unknown as Record<string,unknown>)));
  for(const owner of ['dev','release','qa','lead']) {
    const works=input.accepted.filter(work=>work.order.owner===owner&&current(work));
    if(works.length!==1){missing.push(`Missing one current peer-accepted ${owner} order`);continue;}
    const work=works[0]!;
    if(!work.review.agentId || work.review.agentId!==work.order.reviewer || work.review.agentId===owner || !work.summary.trim())missing.push(`Missing independent ${owner} review or summary`);
    const owned=work.evidence.filter(file=>file.bytes>0&&publications.some(p=>p.owner===owner&&same(p as unknown as Record<string,unknown>,file as unknown as Record<string,unknown>)));
    const ownReceipts=input.receipts.filter(receipt=>work.receiptIds.includes(receipt.id)&&receipt.stageId===input.stageId&&receipt.orderId===work.order.id&&receipt.agentId===owner&&receipt.mode==='work'
      && !receipt.error&&receipt.result!==undefined&&(receipt.result as {isError?:boolean}).isError!==true);
    const summaryOnly=owner==='lead'&&work.summary.trim().length>0&&ownReceipts.some(receipt=>{
      const result=(receipt.result as {details?:{exitCode?:number;timedOut?:boolean;passed?:boolean;ok?:boolean;execution?:string}}).details;
      return ['publish_artifacts','sandbox_exec','browser_run','fetch_source','search_web','send_message'].includes(receipt.toolName)
        && result?.timedOut!==true&&result?.passed!==false&&result?.ok!==false&&result?.execution!=='failed'&&(result?.exitCode===undefined||result.exitCode===0);
    });
    if(!owned.length&&!summaryOnly)missing.push(`Missing current ${owner}-authored deliverable or substantive reviewed lead submission`);
    if(owner==='qa'&&!owned.some(file=>file.path===`acceptance/${input.stageId}.json`))missing.push('Missing current QA-authored acceptance matrix');
    if(owner==='dev'&&!owned.some(file=>file.path===HANDOFF_FIXTURE.path))missing.push('Missing current accepted developer candidate');
    if(!summaryOnly&&!input.receipts.some(receipt=>receipt.stageId===input.stageId&&receipt.orderId===work.order.id&&receipt.agentId===owner&&receipt.mode==='work'&&receipt.toolName==='publish_artifacts'
      && !receipt.error&&receipt.result!==undefined&&(receipt.result as {isError?:boolean}).isError!==true
      && Array.isArray((receipt.result as {details?:unknown}).details)
      && ((receipt.result as {details:Record<string,unknown>[]}).details).some(p=>owned.some(file=>same(p,file as unknown as Record<string,unknown>)))))missing.push(`Missing actual ${owner} publication for this accepted order`);
  }
  return missing;
}
function validate(options: TeacherFullSessionOptions): TeacherScenario {
  const scenarioId = options.scenario.id as TeacherScenario;
  const expected = roles[scenarioId];
  if (!expected || options.scenario.agents.length !== 4 || new Set(options.scenario.agents.map(agent => agent.id)).size !== 4
      || options.scenario.agents.some(agent => !expected.includes(agent.id))) throw new Error('A complete original four-role teacher scenario is required');
  if (options.targetedAcceptance && options.developmentProfile) throw new Error('Targeted acceptance requires the original two-stage teacher path');
  const development = options.developmentProfile === 'bounded-handoff-v1';
  if (options.developmentProfile && (!development || options.phase !== 'dev' || scenarioId !== 'software' || options.pack.id !== HANDOFF_PACK_ID || options.suiteId || options.freeze
      || options.scenario.stages.length !== 1 || options.scenario.stages[0]?.id !== 'task-1')) throw new Error('Bounded development requires its separate pack, dev software and one task-1');
  if (options.workContracts && (!development || !options.vnextDeliveryReconciliation)) throw new Error('Work contracts requires bounded development with delivery reconciliation');
  if (options.vnextDeliveryReconciliation && !development) throw new Error('Vnext reconciliation requires bounded development');
  if (!development && (options.scenario.stages.length !== 2 || options.scenario.stages[0]?.id !== 'task-1' || options.scenario.stages[1]?.id !== 'task-2')) {
    throw new Error('Both original teacher stages must run in their original order');
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/u.test(options.attemptId)) throw new Error('A safe attempt ID is required');
  if (!Number.isSafeInteger(options.maxCalls) || options.maxCalls < 1 || options.maxCalls > 1024) throw new Error('Invalid scenario call reservation');
  if (!options.pack.id || !options.pack.version || !/^[a-f0-9]{64}$/u.test(options.pack.hash)) throw new Error('Original pack identity and SHA-256 are required');
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(options.informationCutoff) || !Number.isFinite(Date.parse(options.informationCutoff))
      || new Date(options.informationCutoff).toISOString().slice(0, 10) !== options.informationCutoff) throw new Error('Information cutoff requires a real YYYY-MM-DD date');
  if (options.phase === 'final' && (!options.suiteId || !options.freeze)) throw new Error('Final sessions require an immutable final-suite freeze');
  options.signal?.throwIfAborted();
  return scenarioId;
}

/**
 * One original scenario, two stages, four private Docker workspaces. The host wires
 * tools and waits for actual human/search/audit replies; only Pi Agents do task work.
 */
export async function runTeacherFullSession(options: TeacherFullSessionOptions, dependencies: TeacherFullSessionDependencies = {}): Promise<TeacherFullSessionResult> {
  options = { ...options, config: structuredClone(options.config), scenario: structuredClone(options.scenario), pack: { ...options.pack },
    ...(options.freeze ? { freeze: structuredClone(options.freeze) } : {}) };
  const scenarioId = validate(options);
  if (options.config.runtime.provider !== 'mock' && Object.values(dependencies).some(value => value !== undefined)) {
    throw new Error('Dependency injection is restricted to explicit mock-plumbing sessions');
  }
  const stateDirectory = resolve(options.stateRoot);
  assertArtifactPathNoLinks(stateDirectory);
  const stateFile = join(stateDirectory, 'session-state.json');
  if (existsSync(stateFile)) throw new Error('Attempt state already exists; replacement and automatic resume refused');
  mkdirSync(stateDirectory, { recursive: true });
  const secrets = [options.config.runtime.apiKey ?? ''];
  const clean = <T>(value: T) => redact(value, secrets) as T;
  const save = (value: unknown) => {
    assertArtifactPathNoLinks(stateFile);
    const temporary = stateFile + '.' + randomUUID() + '.tmp';
    try {
      writeFileSync(temporary, JSON.stringify(clean(value), null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      renameSync(temporary, stateFile);
    } finally { if (existsSync(temporary)) unlinkSync(temporary); }
  };
  const progress = (type: TeacherSessionProgress['type'], detail: unknown) => {
    try { options.onProgress?.(Object.freeze(clean({ type, detail }))); } catch { /* An observer cannot change execution or accounting. */ }
  };
  const reservation = options.ledger.reserve({ attemptId: options.attemptId, phase: options.phase, scenarioId, maxCalls: options.maxCalls,
    ...(options.suiteId ? { suiteId: options.suiteId } : {}), ...(options.freeze ? { freeze: options.freeze } : {}) });
  let manager: SessionManager | undefined;
  let browser: SessionBrowser | undefined;
  let directory: string | undefined;
  let report: SessionReport | undefined;
  let handoffAudit: (() => ReturnType<typeof auditSavedQaReceipts>) | undefined;
  let runtimeCalls = 0;
  let usageComplete = true;
  let failure: unknown;
  const cleanupErrors: string[] = [];
  const stages = new Map<string, TeacherAcceptanceResult & { stageId: string }>();
  const metadata = { schemaVersion: 1, kind: options.developmentProfile ? 'bounded-development-handoff-session' : 'original-teacher-full-session', attemptId: options.attemptId, phase: options.phase,
    scenarioId, pack: options.pack, maxCalls: options.maxCalls, protocol: options.config.runtime.provider === 'mock' ? 'mock-plumbing' : 'live-human',
    informationCutoff: options.informationCutoff, startedAt: new Date().toISOString(),
    ...(options.suiteId ? { suiteId: options.suiteId } : {}), ...(options.freeze ? { freeze: options.freeze } : {}) };
  try {
    save({ ...metadata, state: 'preparing', reservation });
    progress('preparing', { stateDirectory, scenarioId });
    manager = (dependencies.createManager ?? (settings => new DockerSandboxManager(settings)))({ runId: options.attemptId });
    const environment = await manager.ensureReady();
    if (options.freeze?.dockerImageSha256 && environment.imageId !== 'sha256:' + options.freeze.dockerImageSha256) {
      throw new Error('Docker image differs from the immutable final-suite freeze');
    }
    options.signal?.throwIfAborted();
    const sandboxes = new Map<string, AgentSandbox>();
    // Keep admission and resource ownership deterministic if creation fails partway through.
    for (const agent of options.scenario.agents) sandboxes.set(agent.id, await manager.createAgent(agent.id));
    if (options.developmentProfile) {
      const seeded = await sandboxes.get('dev')!.writeFile(HANDOFF_FIXTURE.path, HANDOFF_FIXTURE.content, options.signal);
      writeFileSync(join(stateDirectory, 'fixture-provenance.json'), JSON.stringify({ kind: 'controlled-preexisting-input', version: 'A', agentId: 'dev', ...seeded }, null, 2), { flag: 'wx' });
    }
    const human = new HumanInbox(join(stateDirectory, 'human'), {
      onPending: (record: HumanRecord) => progress('human-pending', record),
    });
    const relay = new FileSearchRelay(join(stateDirectory, 'search'), {
      onPending: (request: Readonly<SearchRelayRequest>) => progress('search-pending', request),
    });
    const research = (dependencies.createResearch ?? (settings => new ResearchBroker(settings)))({
      evidenceRoot: join(stateDirectory, 'research'), searchProvider: relay.asProvider(), maxTextChars: 5000,
    });
    browser = (dependencies.createBrowser ?? (settings => new BrowserBroker(settings)))({
      evidenceRoot: join(stateDirectory, 'browser'), services: () => manager!.listServices(),
    });
    const acceptance = (dependencies.createAcceptance ?? ((root, settings) => new TeacherAcceptanceBroker(root, settings)))(join(stateDirectory, 'audit'), {
      onPending: request => progress('audit-pending', request),
    });
    const evidence = new AgentToolEvidence(join(stateDirectory, 'evidence'), secrets);
    let adapter: ScenarioAdapter | undefined;
    let runtime: AgentRuntime | undefined;
    let workspaceRoot: string | undefined;
    const lazyAdapter: ScenarioAdapter = {
      id: 'jionglehe-original-teacher-full',
      async runStage(context) {
        if (workspaceRoot && workspaceRoot !== context.workspace.root) throw new Error('Session workspace changed');
        if (!adapter) {
          workspaceRoot = context.workspace.root;
          // StageContext.workspace is a stage-scoped proxy. The collaboration broker
          // needs the same bounded artifact root through both stages, not a closed proxy.
          const publicWorkspace = new ArtifactWorkspace(context.workspace.root, secrets);
          const collaboration = createTeacherCollaboration({ root: join(stateDirectory, 'collaboration'), workspace: publicWorkspace,
            manager: manager!, agentIds: options.scenario.agents.map(agent => agent.id) });
          handoffAudit = () => {
            const boardFile = join(stateDirectory, 'controller', 'task-1', 'board.json');
            let decisions: { sequence: number; type: string; detail: QaReviewDecision }[] = [];
            try { decisions = (JSON.parse(readFileSync(boardFile, 'utf8')) as { decisions: typeof decisions }).decisions; }
            catch { /* Early termination has no authenticated board evidence. */ }
            return auditSavedQaReceipts({ receipts: evidence.records(), boardEvents: decisions,
              decisions: decisions.filter(item => item.type === 'review.decision').map(item => item.detail),
              candidatePath: HANDOFF_FIXTURE.path, testPath: 'qa/range-total.test.mjs',
              candidateASha256: createHash('sha256').update(HANDOFF_FIXTURE.content).digest('hex'),
              currentArtifacts: collaboration.view('qa').artifacts }, join(stateDirectory, 'evidence'));
          };
          const delivery = createGitDeliveryBroker({ root: join(stateDirectory, 'delivery'), workspace: publicWorkspace, manager: manager!,
            agentIds: options.scenario.agents.map(agent => agent.id), scenarioId, attemptId: options.attemptId, phase: options.phase,
            ...(options.suiteId ? { suiteId: options.suiteId } : {}), secrets });
          // The factory never receives shared host filesystem tools. All model tools bind to the actual original Agent.
          runtime = (dependencies.createRuntime ?? createTeacherFullRuntime)(options.config.runtime, {
            sandboxes, research: research as ResearchBroker, browser: browser as BrowserBroker, collaboration, evidence, delivery,
            requirePeerAcceptedDelivery: options.phase === 'final' || Boolean(options.developmentProfile),
            drainErrorFile: join(stateDirectory, 'evidence', 'tool-drain-error.json'),
          });
          adapter = (dependencies.createAdapter ?? createTeacherFullAdapter)({ scenarioId, collaboration, evidence,
            targetedAcceptance: options.targetedAcceptance,
            orderHandoff: options.orderHandoff,
            ...(options.workContracts ? { workContracts: true, workContractAudit: { candidatePath: HANDOFF_FIXTURE.path,
              testPath: 'qa/range-total.test.mjs', candidateASha256: createHash('sha256').update(HANDOFF_FIXTURE.content).digest('hex') } } : {}),
            ...(options.vnextDeliveryReconciliation ? { deliveryReconcile: delivery.reconcile } : {}),
            services: () => manager!.listServices(), stateDirectory: join(stateDirectory, 'controller'), maxModelCalls: options.maxCalls,
            requireGitDelivery: options.config.runtime.provider !== 'mock' && (options.phase === 'final' || Boolean(options.developmentProfile)),
            ...(options.developmentProfile ? { developmentProfile: options.developmentProfile, requirements: () => HANDOFF_REQUIREMENTS, missingAgentTestActions: () => [] } : {}),
            verifyStage: async input => {
              if (options.developmentProfile) {
                const audited = handoffAudit!();
                const evidenceFile = join(stateDirectory, 'handoff-audit.json');
                const missing=options.workContracts?currentContractWork(input,collaboration.view('qa').artifacts):[];
                const passed = audited.status === 'verified' && missing.length===0;
                const result: TeacherAcceptanceResult = { passed, status: passed ? 'passed' : 'unverified', checks: audited.checks.map(check => ({ ...check,
                  status:passed?'passed':'unverified', message:missing.length?audited.message+'; final work: '+missing.join('; '):check.message,
                  evidence: passed ? [HANDOFF_FIXTURE.path] : [] })), artifacts: [], missingAgentTestActions: passed ? [] : [...(audited.status==='verified'?[]:[audited.message]),...missing], evidenceFile, source: 'agent-prerequisites', auditWaitMs: 0 };
                stages.set(input.stageId, { ...result, stageId: input.stageId });
                return { checks: result.checks, evidenceFile };
              }
              const result = await acceptance.verifyStage({...input,requireDeliveryManifest:options.phase==='final'});
              stages.set(input.stageId, { ...result, stageId: input.stageId });
              return { checks: result.checks, repairChecks: result.repairChecks, evidenceFile: result.evidenceFile };
            },
          });
        }
        return adapter.runStage(context);
      },
    };
    save({ ...metadata, state: 'running', reservation, environment });
    progress('ready', { stateDirectory, environment, agentIds: [...sandboxes.keys()] });
    const outcome = await (dependencies.run ?? runScenario)({ ...options.config, maxModelCalls: options.maxCalls,
      outputDir: join(stateDirectory, 'runs') }, structuredClone(options.scenario), lazyAdapter, {
      ...(options.targetedAcceptance ? { protectedFinalStageCalls: Math.ceil(options.maxCalls / 3) } : {}),
      systemId: 'jionglehe-teacher-full', packId: options.pack.id, packVersion: options.pack.version, packSha256: options.pack.hash,
      informationCutoff: options.informationCutoff, protocol: metadata.protocol as SessionReport['protocol'],
      human: human.asResponder({ attemptId: options.attemptId, scenarioId }), signal: options.signal,
      provenance: { originalTeacherFull: !options.developmentProfile, boundedDevelopment: Boolean(options.developmentProfile), attemptId: options.attemptId, phase: options.phase, dockerImageId: environment.imageId },
      onMessage: (message: Readonly<SessionMessage>) => progress('message', message),
      runtimeFactory: () => ({ execute: async (agent, task, context) => {
        if (!runtime) throw new Error('Original teacher runtime is not initialized');
        try {
          const result = await runtime.execute(agent, task, context);
          if (!Number.isSafeInteger(result.usage.modelCalls) || result.usage.modelCalls < 0) throw new Error('Invalid observed model call count');
          runtimeCalls += result.usage.modelCalls;
          return result;
        } catch (error) { usageComplete = false; throw error; }
      } }),
    });
    directory = outcome.directory; report = outcome.report;
    if (report.usage.modelCalls !== runtimeCalls || report.usageComplete !== usageComplete) usageComplete = false;
  } catch (error) { failure = error; }
  finally {
    if (browser) try { await browser.close(); } catch (error) { cleanupErrors.push(clean('Browser cleanup: ' + String(error))); }
    if (manager) try { await manager.destroy(); } catch (error) { cleanupErrors.push(clean('Docker cleanup: ' + String(error))); }
  }
  const acceptedStages = [...stages.values()];
  const passed = options.config.runtime.provider !== 'mock' && !failure && report?.execution === 'completed' && usageComplete && cleanupErrors.length === 0
    && options.scenario.stages.every(stage => stages.get(stage.id)?.passed === true && stages.get(stage.id)?.status === 'passed');
  const status: AcceptanceStatus = passed ? 'passed' : failure || report?.execution === 'failed' || cleanupErrors.length
    || acceptedStages.some(stage => stage.status === 'failed') ? 'failed' : 'unverified';
  const quality: TeacherSessionQuality = { passed, status, stages: acceptedStages };
  if (options.developmentProfile) try {
    const audited = handoffAudit?.() ?? auditSavedQaReceipts({ receipts: [], decisions: [], boardEvents: [],
      candidatePath: HANDOFF_FIXTURE.path, testPath: 'qa/range-total.test.mjs',
      candidateASha256: createHash('sha256').update(HANDOFF_FIXTURE.content).digest('hex'), currentArtifacts: [] }, join(stateDirectory, 'evidence'));
    writeFileSync(join(stateDirectory, 'handoff-audit.json'), JSON.stringify(clean({
      kind: 'bounded-development-protocol-audit', protocol: metadata.protocol, originalTeacherFull: false,
      taskCorrectness: 'unscored', ...audited, sessionOutcome: { execution: report?.execution ?? 'failed',
        quality, usageComplete, cleanupErrors, ...(failure ? { error: String(failure) } : {}) },
    }), null, 2));
  } catch (error) {
    cleanupErrors.push(clean('Handoff evidence audit: ' + String(error)));
    quality.passed = false; quality.status = 'failed';
  }

  // A thrown/unknown runtime retains its full reservation; no guessed refund or retry.
  const budget = options.ledger.settle(options.attemptId, { modelCalls: Math.min(runtimeCalls, options.maxCalls),
    usageComplete: usageComplete && runtimeCalls <= options.maxCalls, passed: quality.passed, ...(directory ? { runDirectory: directory } : {}) });
  save({ ...metadata, state: failure ? 'failed' : 'settled', directory, quality, budget, cleanupErrors,
    ...(failure ? { error: clean(failure instanceof Error ? failure.message : String(failure)) } : {}) });
  progress('settled', { stateDirectory, directory, quality, budget, cleanupErrors });
  if (failure || !report || !directory) throw new TeacherFullSessionError(clean(failure instanceof Error ? failure.message : String(failure ?? 'Session produced no report')), stateDirectory, budget);
  return { directory, stateDirectory, report, quality, budget, cleanupErrors };
}
