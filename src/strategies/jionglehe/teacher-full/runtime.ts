import { createHash } from 'node:crypto';
import { Value } from '@sinclair/typebox/value';
import { Type } from '@sinclair/typebox';
import { parseTeacherWorkReply } from './adapter.js';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentTool, StreamFn } from '@mariozechner/pi-agent-core';
import type { RuntimeConfig } from '../../../core/contracts.js';
import { PiRuntime } from '../../../runtime/pi-runtime.js';
import { redact } from '../../../trace.js';
import type { AgentSandbox } from './sandbox.js';
import { createSandboxTools } from './sandbox-tools.js';
import type { ResearchBroker } from './research.js';
import type { BrowserBroker } from './browser.js';
import type { ArtifactFile } from '../../../scenarios/workspace.js';
import { TeacherToolDrain, drainTeacherTools } from './tool-drain.js';
import { classifyReviewRecovery } from './review-recovery.js';
import { currentRequirements, type TeacherScenarioId } from './requirements.js';
import { checklistEnabled, duplicateChecklistIds } from './checklist.js';
import type { AgentAcceptanceCheck } from './acceptance.js';

export interface TeacherRequest {
  reviewScope?: {orderId:string;goal:string;acceptance:string};
  acceptanceChecklist?: { scenarioId: TeacherScenarioId; testerId: string; requirementIds: string[] };
  reviewRecovery?: { kind: 'sandbox-host-loopback-refused'; serviceIds: string[]; receiptIds: string[] };
  currentServices?: readonly { id: string; url: string }[];
  qaPublicationReportPath?: string;
  scenarioId?: string;
  workContract?: { acceptedExecution?: {receiptId:string} };
  priorQaReview?: {currentVerification?: {acceptedReviewReceiptId:string;privateTest:ArtifactFile;candidate:ArtifactFile}};
  finalQaReview?: { report: ArtifactFile & { owner?: string; version?: number; publicationId?: string }; acceptedB: unknown; evidence: unknown; duty: string };
  finalQaReviewRecoveryTool?: 'import_artifacts' | 'sandbox_read';
  developmentProfile?: 'bounded-handoff-v1';
  mode: 'plan' | 'work' | 'review' | 'help';
  stageId: string;
  order?: { id: string; owner: string; reviewer?: string };
  repair?: { error: string; previousReply: string };
  orderCloseout?: { taskId: string; receiptIds: string[] };
  acceptedDelivery?: { acceptanceId?: string; originalTaskId?: string; orderId: string; artifacts: (ArtifactFile & {owner?:string;version?:number;publicationId?:string})[] };
}
export interface AgentToolReceipt {
  id: string; agentId: string; taskId: string; stageId: string;
  orderId?: string; mode: TeacherRequest['mode']; toolName: string;
  arguments: unknown; result?: unknown; error?: string; observedAt: string;
  parentToolCallId?: string;
  toolCallId?: string;
  publishedBefore?: readonly ArtifactFile[];
  privateFilesBefore?: readonly ArtifactFile[];
  contextWarning?: string;
}
/** Observations establish recovery context, never a passing application verdict. */
export function responseOnlyReviewRecoveryEvidence(agentId: string, taskId: string, request: TeacherRequest,
  receipts: readonly AgentToolReceipt[]): string[] {
  if (request.mode !== 'review' || request.order?.reviewer !== agentId || request.repair || request.acceptedDelivery) return [];
  const observations = new Set(['sandbox_read', 'import_artifacts', 'browser_run', 'sandbox_exec',
    'sandbox_service_logs', 'sandbox_git_diff', 'fetch_source', 'search_web']);
  return receipts.filter(receipt => receipt.agentId === agentId && receipt.taskId === taskId
    && receipt.stageId === request.stageId && receipt.orderId === request.order?.id && receipt.mode === 'review'
    && observations.has(receipt.toolName) && !receipt.error && receipt.result !== undefined).map(receipt => receipt.id);
}
export class AgentToolEvidence {
  private readonly receipts: AgentToolReceipt[] = [];
  constructor(private readonly directory: string, private readonly secrets: readonly string[] = []) {}
  records(): AgentToolReceipt[] { return structuredClone(this.receipts); }
  get(id: string): AgentToolReceipt | undefined {
    const value = this.receipts.find(receipt => receipt.id === id);
    return value ? structuredClone(value) : undefined;
  }
  add(value: Omit<AgentToolReceipt, 'id' | 'observedAt'>): AgentToolReceipt {
    const receipt = redact({ ...value, id: 'tool-' + randomUUID(), observedAt: new Date().toISOString() }, [...this.secrets]) as AgentToolReceipt;
    mkdirSync(this.directory, { recursive: true });
    writeFileSync(join(this.directory, receipt.id + '.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
    this.receipts.push(receipt);
    return structuredClone(receipt);
  }
}
export interface TeacherRuntimeTools {
  sandboxes: ReadonlyMap<string, AgentSandbox>;
  research: ResearchBroker;
  browser: BrowserBroker;
  collaboration: { tools(agentId: string): AgentTool[]; view?(agentId: string): { artifacts: readonly (ArtifactFile & {owner?:string;version?:number;publicationId?:string})[] } };
  evidence: AgentToolEvidence;
  delivery?: { tools(agentId: string, scope: import('./delivery.js').GitDeliveryScope): AgentTool[] };
  drainErrorFile?: string;
  requirePeerAcceptedDelivery?: boolean;
}
function requestFrom(prompt: string, agentId: string): TeacherRequest {
  const encoded = /(?:^|\n)TEACHER_FULL_REQUEST\n([^\n]+)\nEND_TEACHER_FULL_REQUEST(?:\n|$)/u.exec(prompt)?.[1];
  if (!encoded) throw new Error('Full teacher runtime requires a controller request');
  const request = JSON.parse(encoded) as TeacherRequest;
  if (!['plan', 'work', 'review', 'help'].includes(request.mode) || !['task-1', 'task-2'].includes(request.stageId)
      || (request.mode !== 'plan' && (!request.order || typeof request.order.id !== 'string'
        || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/u.test(request.order.id)))
      || (request.mode === 'work' && (!request.order || request.order.owner !== agentId))) {
    throw new Error('Full teacher request has an invalid mode, stage or work owner');
  }
  const accepted = request.acceptedDelivery;
  if (accepted && (accepted.acceptanceId !== undefined || accepted.originalTaskId !== undefined)
      && (typeof accepted.acceptanceId !== 'string' || !accepted.acceptanceId.trim()
        || typeof accepted.originalTaskId !== 'string' || !accepted.originalTaskId.trim())) {
    throw new Error('Malformed accepted delivery identity');
  }
  return request;
}
function permitted(request: TeacherRequest, tools: readonly AgentTool[]): string[] {
  if (request.mode === 'plan') return tools.filter(tool =>
    ['list_team_artifacts', 'read_messages', 'memory_get', 'memory_read'].includes(tool.name)).map(tool => tool.name);
  if(request.acceptedDelivery) return ['request_github_delivery','submit_work'];
  if (request.mode === 'work') return [...tools.map(tool => tool.name), ...(!request.repair || request.qaPublicationReportPath ? ['submit_work'] : [])];
  return tools.filter(tool => !['publish_artifacts', 'handover_artifact', 'sandbox_git_commit', 'request_github_delivery'].includes(tool.name)).map(tool => tool.name);
}

/** Controller-supplied recovery selects only an observation tool, never its arguments or verdict. */
export function finalQaReviewRecoveryFirstTool(config: RuntimeConfig, agentId: string, request: TeacherRequest): 'import_artifacts' | 'sandbox_read' | undefined {
  if (config.provider !== 'ust' || config.thinkingMode !== 'disabled' || !config.baseUrl
      || new URL(config.baseUrl).hostname !== 'api.deepseek.com' || request.developmentProfile !== 'bounded-handoff-v1'
      || request.mode !== 'review' || agentId !== 'lead' || request.order?.owner !== 'qa' || request.order.reviewer !== 'lead'
      || request.acceptedDelivery || request.repair || !request.finalQaReview) return undefined;
  const report = request.finalQaReview.report;
  if (!report || report.owner !== 'qa' || report.path !== `acceptance/${request.stageId}.json`
      || !Number.isSafeInteger(report.version) || !report.publicationId || !/^[a-f0-9]{64}$/u.test(report.sha256)) return undefined;
  return ['import_artifacts', 'sandbox_read'].includes(request.finalQaReviewRecoveryTool ?? '') ? request.finalQaReviewRecoveryTool : undefined;
}

/** Force only tool selection; the reviewer still supplies and executes its own browser actions. */
export function loopbackReviewRecoveryFirstTool(config: RuntimeConfig, agentId: string, request: TeacherRequest,
  receipts: readonly AgentToolReceipt[]): 'browser_run' | undefined {
  if (config.provider !== 'ust' || config.thinkingMode !== 'disabled' || !config.baseUrl
    || new URL(config.baseUrl).hostname !== 'api.deepseek.com' || request.mode !== 'review'
    || request.order?.reviewer !== agentId || request.acceptedDelivery || request.repair
    || request.reviewRecovery?.kind !== 'sandbox-host-loopback-refused') return undefined;
  const recovery = request.reviewRecovery;
  if (!Array.isArray(recovery.receiptIds) || !Array.isArray(recovery.serviceIds) || !Array.isArray(request.currentServices)) return undefined;
  const selected = receipts.filter(receipt => recovery.receiptIds.includes(receipt.id));
  const services = request.currentServices.filter(service => recovery.serviceIds.includes(service.id));
  const classified = classifyReviewRecovery(selected, { agentId, stageId: request.stageId,
    orderId: request.order.id, taskIds: selected.map(receipt => receipt.taskId) }, services);
  return classified?.receiptIds.length && classified.serviceIds.length ? 'browser_run' : undefined;
}

/** Tool receipts are generated only after a system Agent actually invokes a Pi tool. */
export function createTeacherFullRuntime(config: RuntimeConfig, dependencies: TeacherRuntimeTools, stream?: StreamFn): PiRuntime {
  const checklistBindings = new Map<string, Map<string, string>>();
  const checklistState = new Map<string, Map<string, AgentAcceptanceCheck>>();
  const drain = new TeacherToolDrain({ ...(dependencies.drainErrorFile ? { errorFile: dependencies.drainErrorFile } : {}) });
  const buildTools = (agentId: string, request: TeacherRequest, taskId: string) => {
    const sandbox = dependencies.sandboxes.get(agentId);
    if (!sandbox) throw new Error('Private execution sandbox has not been initialized for this Agent');
    return [...createSandboxTools(sandbox), ...dependencies.research.tools(agentId),
      ...dependencies.browser.tools(agentId), ...dependencies.collaboration.tools(agentId),
      ...(request.mode === 'work' && request.order ? dependencies.delivery?.tools(agentId, {
        stageId: request.stageId, taskId, orderId: request.order.id, ...(request.acceptedDelivery?.acceptanceId && request.acceptedDelivery.originalTaskId ? {acceptedDelivery:{acceptanceId:request.acceptedDelivery.acceptanceId,originalTaskId:request.acceptedDelivery.originalTaskId,artifacts:request.acceptedDelivery.artifacts}} : {}) }) ?? [] : [])];
  };
  const runtime = new PiRuntime(config, {
    captureMessages: true,
    recoverResponseOnlyError: (agent, task) => {
      const request = requestFrom(task.prompt, agent.id);
      return responseOnlyReviewRecoveryEvidence(agent.id, task.id, request, dependencies.evidence.records());
    },
    jsonOnResponseOnlyTurn: config.provider === 'ust' && Boolean(config.baseUrl && new URL(config.baseUrl).hostname === 'api.deepseek.com'),
    policyForTask: (agent, task) => {
      const request = requestFrom(task.prompt, agent.id);
      const nativeTerminal = config.provider === 'ust' && config.thinkingMode === 'disabled' && Boolean(config.baseUrl && new URL(config.baseUrl).hostname === 'api.deepseek.com') && request.mode === 'work';
      const planOrRepair = config.provider === 'ust' && (request.mode === 'plan' || request.repair !== undefined);
      const boundedAcceptedQueue = request.developmentProfile==='bounded-handoff-v1' && !!request.workContract
        && dependencies.requirePeerAcceptedDelivery===true && request.mode==='work' && request.order?.owner===agent.id
        && ['lead','dev','qa','release'].includes(agent.id) && request.acceptedDelivery?.orderId===request.order.id
        && !!request.acceptedDelivery.acceptanceId && !!request.acceptedDelivery.originalTaskId && request.acceptedDelivery.artifacts.length>0
        && config.provider==='ust' && config.thinkingMode==='disabled' && !!config.baseUrl && new URL(config.baseUrl).hostname==='api.deepseek.com';
      if(boundedAcceptedQueue) return {allowedToolNames:['request_github_delivery'],terminalToolName:'request_github_delivery',
        firstToolName:'request_github_delivery',maxModelCalls:2,maxToolCalls:2,maxIdenticalToolCalls:1,concludeBeforeLimit:true};
      if(request.orderCloseout && request.mode==='work' && request.order?.owner===agent.id && !request.developmentProfile && !request.acceptedDelivery) return {allowedToolNames:['sandbox_list','sandbox_read','sandbox_write','publish_artifacts','submit_work'],terminalToolName:'submit_work',maxModelCalls:3,maxToolCalls:6,maxIdenticalToolCalls:1,concludeBeforeLimit:true};
      const recoveryFirstTool = loopbackReviewRecoveryFirstTool(config, agent.id, request, dependencies.evidence.records())
        ?? finalQaReviewRecoveryFirstTool(config, agent.id, request);
      return { ...(recoveryFirstTool ? {firstToolName: recoveryFirstTool} : {}), ...(request.acceptedDelivery&&!planOrRepair&&config.provider==='ust'&&config.thinkingMode==='disabled'&&Boolean(config.baseUrl&&new URL(config.baseUrl).hostname==='api.deepseek.com')&&!dependencies.evidence.records().some(r=>r.agentId===agent.id&&r.stageId===request.stageId&&r.mode==='work'&&r.orderId===request.order?.id&&r.toolName==='request_github_delivery'&&!r.error&&JSON.stringify(r.publishedBefore)===JSON.stringify(request.acceptedDelivery?.artifacts))?{firstToolName:'request_github_delivery'}:{}), ...(nativeTerminal ? { terminalToolName: 'submit_work' } : {}), allowedToolNames: planOrRepair ? nativeTerminal ? ['submit_work'] : [] : [...permitted(request, buildTools(agent.id, request, task.id)), ...(checklistEnabled(request, agent.id) ? ['acceptance_checklist'] : [])].filter(name=>!dependencies.requirePeerAcceptedDelivery || Boolean(request.acceptedDelivery) || !['request_github_delivery','sandbox_git_commit'].includes(name)),
        maxModelCalls: planOrRepair ? 1 : request.mode === 'plan' ? 2 : request.mode === 'review' ? (request.developmentProfile==='bounded-handoff-v1' && agent.id==='qa' && request.order?.owner==='dev' && request.order.reviewer==='qa' ? 5 : 3) : 6, maxToolCalls: 30,
        maxIdenticalToolCalls: 2, concludeBeforeLimit: true };
    },
    createTools: (agent, task) => {
      const request = requestFrom(task.prompt, agent.id);
      let submitted = false;
      const fields = { summary: Type.String({ minLength: 1, maxLength: 12000 }), evidence: Type.Array(Type.String({ minLength: 1 }), { maxItems: 24 }) };
      const variants = [
        Type.Object({ action: Type.Literal('done'), ...fields, lesson: Type.Optional(Type.String()) }, { additionalProperties: false }),
        Type.Object({ action: Type.Literal('continue'), ...fields }, { additionalProperties: false }),
        Type.Object({ action: Type.Literal('help'), ...fields, to: Type.String(), question: Type.String() }, { additionalProperties: false }),
        Type.Object({ action: Type.Literal('human'), ...fields, question: Type.String() }, { additionalProperties: false }),
        Type.Object({ action: Type.Literal('replan'), ...fields, reason: Type.String() }, { additionalProperties: false }),
        Type.Object({ action: Type.Literal('context'), ...fields, query: Type.String() }, { additionalProperties: false }),
      ];
      const paths = Type.Array(Type.String({ minLength: 1, maxLength: 1000 }), { minItems: 1, maxItems: 200 });
      const ordinarySubmissionSchema = Type.Object({ workAction: Type.Union(variants), publishPaths: Type.Optional(paths),
        githubDelivery: Type.Optional(Type.Object({ paths, message: Type.String({ minLength: 1, maxLength: 4000 }) }, { additionalProperties: false })) }, { additionalProperties: false });
      const scopedQaReport = request.developmentProfile==='bounded-handoff-v1' && request.mode==='work' && agent.id==='qa'
        && request.order?.owner==='qa' && request.qaPublicationReportPath===`acceptance/${request.stageId}.json` && !request.acceptedDelivery;
      const qaReportSchema=Type.Object({qaReport:Type.Object({executionReceiptId:Type.String({minLength:1}),
        status:Type.Union([Type.Literal('passed'),Type.Literal('failed'),Type.Literal('unverified')]),
        message:Type.String({minLength:1,maxLength:12000})},{additionalProperties:false})},{additionalProperties:false});
      const submissionSchema=scopedQaReport?Type.Object({...ordinarySubmissionSchema.properties,workAction:Type.Optional(Type.Union(variants)),qaReport:Type.Optional(qaReportSchema.properties.qaReport)},{additionalProperties:false}):ordinarySubmissionSchema;
      let wrapped: AgentTool[];
      const checklist = request.acceptanceChecklist;
      const checklistTools: AgentTool[] = [];
      if (checklist && checklistEnabled(request, agent.id)) {
        const requirements = currentRequirements(checklist.scenarioId, request.stageId);
        const tester = checklist.scenarioId === 'software' ? 'qa' : checklist.scenarioId === 'newsroom' ? 'fact_checker' : 'risk';
        if (tester !== agent.id || JSON.stringify(checklist.requirementIds) !== JSON.stringify(requirements.map(r => r.id))) throw new Error('Checklist must contain exact current requirement IDs and designated tester');
        checklistTools.push({ name:'acceptance_checklist', label:'Record itemized acceptance', description:'Submit your own checks with explicit status, evidence references and message. Partial corrections preserve other valid items. Complete valid checks are written and published to acceptance/<stage>.json.',
          parameters:Type.Object({checks:Type.Array(Type.Object({id:Type.String(),status:Type.Union([Type.Literal('passed'),Type.Literal('failed'),Type.Literal('unverified')]),evidence:Type.Array(Type.String(),{minItems:1,maxItems:100}),message:Type.String({minLength:1,maxLength:8000})},{additionalProperties:false}),{maxItems:100})},{additionalProperties:false}),
          execute:async(id,args,signal,onUpdate)=>{
            const key = `${checklist.scenarioId}:${request.stageId}:${agent.id}`;
            const state = checklistState.get(key) ?? new Map<string, AgentAcceptanceCheck>();
            checklistState.set(key, state);
            const bindings = checklistBindings.get(key) ?? new Map<string, string>();
            checklistBindings.set(key, bindings);
            const files = dependencies.collaboration.view?.(agent.id).artifacts ?? [];
            const receipts = dependencies.evidence.records().filter(receipt => receipt.stageId === request.stageId);
            const validReference = (reference: string) => reference.startsWith('receipt:')
              ? receipts.some(receipt => receipt.id === reference.slice(8))
              : files.some(file => file.path === reference);
            const valid = (check: AgentAcceptanceCheck) => requirements.some(requirement => requirement.id === check.id)
              && ['passed', 'failed', 'unverified'].includes(check.status)
              && typeof check.message === 'string' && Boolean(check.message.trim()) && check.message.length <= 8000
              && Array.isArray(check.evidence) && check.evidence.length > 0 && check.evidence.length <= 100
              && check.evidence.every(reference => typeof reference === 'string' && validReference(reference));
            const fingerprint = (check: AgentAcceptanceCheck) => JSON.stringify(check.evidence
              .filter(reference => !reference.startsWith('receipt:'))
              .map(reference => files.find(file => file.path === reference)));

            // A previous judgment cannot retain evidence for superseded artifact bytes.
            for (const [checkId, check] of state) {
              if (!valid(check) || bindings.get(checkId) !== fingerprint(check)) {
                state.delete(checkId);
                bindings.delete(checkId);
              }
            }
            const patch = (args as { checks: AgentAcceptanceCheck[] }).checks;
            const duplicates = duplicateChecklistIds(patch);
            const invalid: string[] = [];
            for (const check of patch) {
              if (!duplicates.has(check.id) && valid(check)) {
                state.set(check.id, structuredClone(check));
                bindings.set(check.id, fingerprint(check));
              } else {
                invalid.push(check.id);
              }
            }
            for (const [checkId, check] of state) {
              if (!valid(check)) state.delete(checkId);
            }
            const remaining = requirements.filter(requirement => !state.has(requirement.id)).map(requirement => requirement.id);
            if (invalid.length || remaining.length) {
              return {
                content: [{ type: 'text', text: JSON.stringify({ recorded: [...state.keys()], invalid, remaining }) }],
                details: { invalid, remaining },
              };
            }

            const path = `acceptance/${request.stageId}.json`;
            const content = JSON.stringify({
              schemaVersion: 1, scenarioId: checklist.scenarioId, stageId: request.stageId,
              author: agent.id, checks: requirements.map(requirement => state.get(requirement.id)),
            }, null, 2) + '\n';
            const expectedHash = createHash('sha256').update(content).digest('hex');
            const confirmed = () => dependencies.collaboration.view?.(agent.id).artifacts.some(file =>
              file.path === path && file.sha256 === expectedHash
              && file.bytes === Buffer.byteLength(content) && file.owner === agent.id);
            if (confirmed()) {
              return {
                content: [{ type: 'text', text: 'Canonical acceptance matrix already published: ' + path }],
                details: { path, remaining: [] },
              };
            }
            parentToolCallId = id;
            try {
              const operations = [
                ['sandbox_write', { path, content }],
                ['publish_artifacts', { paths: [path] }],
              ] as const;
              for (const [name, values] of operations) {
                const result = await wrapped.find(tool => tool.name === name)!.execute(id + ':' + name, values, signal, onUpdate);
                if ((result as { isError?: boolean }).isError) throw new Error('Checklist ' + name + ' failed');
              }
            } finally {
              parentToolCallId = undefined;
            }
            if (!confirmed()) throw new Error('Checklist publication did not confirm canonical path, hash and author');
            return {
              content: [{ type: 'text', text: 'Agent-authored complete acceptance matrix published: ' + path }],
              details: { path, remaining: [] },
            };
          }});
      }
      let parentToolCallId: string | undefined;
      let submissionPrivateFiles: ArtifactFile[] | undefined;
      const submission: AgentTool = {
        name: 'submit_work', label: 'Submit structured work action',
        description: scopedQaReport ? 'Final QA: send ONLY {qaReport:{executionReceiptId,status,message}}. Choose your actual current execution ID and judged status/message. Omit workAction, publishPaths and githubDelivery from this form. Alternatively use the separate ordinary workAction form without qaReport. Successful submission closes tools; this is not task acceptance.' : 'Submit your actual work action once, after all necessary tools. This records your action, not task acceptance. No further tools are permitted after submission.',
        parameters: submissionSchema,
        execute: async (id, args, signal, onUpdate) => {
          if(scopedQaReport && args && typeof args==='object' && 'qaReport' in args && Object.keys(args).some(k=>k!=='qaReport')) throw new Error('Send ONLY {qaReport:{executionReceiptId,status,message}}; omit workAction/publishPaths/githubDelivery. Your submission was not recorded.');
          if (!Value.Check(submissionSchema, args) || !(Value.Check(ordinarySubmissionSchema,args) || scopedQaReport && Value.Check(qaReportSchema,args))) throw new Error('Invalid structured submission request');
          let selected = args as { workAction: unknown; publishPaths?: string[]; githubDelivery?: { paths: string[]; message: string } };
          let authoredReport: string | undefined;
          if ('qaReport' in (args as object)) {
            const report=(args as {qaReport:{executionReceiptId:string;status:'passed'|'failed'|'unverified';message:string}}).qaReport;
            const receipt=dependencies.evidence.get(report.executionReceiptId);
            const observed=receipt?.result as {isError?:boolean;details?:{exitCode?:number;timedOut?:boolean}}|undefined;
            if (!scopedQaReport || !receipt || receipt.agentId!==agent.id || receipt.stageId!==request.stageId || receipt.orderId!==request.order?.id
                || receipt.mode!=='work' || receipt.toolName!=='sandbox_exec' || receipt.error || !observed || observed.isError
                || !Number.isInteger(observed.details?.exitCode) || observed.details?.timedOut!==false || report.status==='passed' && observed.details.exitCode!==0) throw new Error('QA report requires a successful actual current-order execution receipt');
            const acceptedId=request.workContract?.acceptedExecution?.receiptId;
            const accepted=acceptedId?dependencies.evidence.get(acceptedId):undefined;
            const verification=request.priorQaReview?.currentVerification;
            const command=(r:AgentToolReceipt)=>r.arguments as {argv?:unknown;cwd?:unknown};
            const privateTest=verification?.privateTest;
            if(!accepted || !verification || verification.acceptedReviewReceiptId!==acceptedId || accepted.agentId!==agent.id
                || accepted.stageId!==request.stageId || accepted.mode!=='review' || accepted.toolName!=='sandbox_exec'
                || accepted.error || (accepted.result as {details?:{exitCode?:number;timedOut?:boolean}})?.details?.exitCode!==0
                || (accepted.result as {details?:{timedOut?:boolean}})?.details?.timedOut!==false
                || !verification.candidate || !privateTest || !accepted.privateFilesBefore?.some(f=>f.path===privateTest.path&&f.sha256===privateTest.sha256&&f.bytes===privateTest.bytes)
                || !receipt.privateFilesBefore?.some(f=>f.path===privateTest.path&&f.sha256===privateTest.sha256&&f.bytes===privateTest.bytes)
                || JSON.stringify(command(receipt).argv)!==JSON.stringify(command(accepted).argv)
                || (command(receipt).cwd??'.')!==(command(accepted).cwd??'.')
                || dependencies.evidence.records().findIndex(r=>r.id===receipt.id)<=dependencies.evidence.records().findIndex(r=>r.id===accepted.id))
              throw new Error('QA execution does not match the authenticated accepted test and command');
            const current=dependencies.collaboration.view?.(agent.id).artifacts??[];
            const candidate=receipt.publishedBefore?.find(f=>f.path===verification.candidate.path && f.sha256===verification.candidate.sha256 && f.bytes===verification.candidate.bytes && (f as ArtifactFile & {owner?:string}).owner==='dev' && receipt.privateFilesBefore?.some(p=>p.path===f.path&&p.sha256===f.sha256&&p.bytes===f.bytes));
            if(!candidate || !current.some(f=>f.path===candidate.path&&f.sha256===candidate.sha256&&f.bytes===candidate.bytes
                && f.owner===(candidate as ArtifactFile & {owner?:string}).owner && f.version===(candidate as ArtifactFile & {version?:number}).version
                && !!f.publicationId && f.publicationId===(candidate as ArtifactFile & {publicationId?:string}).publicationId)) throw new Error('QA execution is not bound to the current candidate publication');
            const path=request.qaPublicationReportPath!;
            authoredReport=JSON.stringify({schemaVersion:1,scenarioId:request.scenarioId??'software',stageId:request.stageId,author:agent.id,
              checks:[{id:'private-qa-repair-retest',status:report.status,message:report.message,evidence:['receipt:'+receipt.id]}]},null,2)+'\n';
            selected={workAction:{action:'done',summary:report.message,evidence:[path,'receipt:'+receipt.id]},publishPaths:[path]};
          }
          const workAction = parseTeacherWorkReply(JSON.stringify(selected.workAction), [...dependencies.sandboxes.keys()]);
          if (workAction.evidence.length > 24) throw new Error('Work action evidence exceeds 24 entries');
          if(authoredReport!==undefined){
            parentToolCallId=id;
            try {
              const writer=wrapped.find(tool=>tool.name==='sandbox_write');
              if(!writer)throw new Error('QA report writer unavailable');
              const result=await writer.execute(id+':sandbox_write',{path:request.qaPublicationReportPath!,content:authoredReport},signal,onUpdate);
              if((result as {isError?:boolean}).isError)throw new Error('QA report write failed');
              submissionPrivateFiles=await dependencies.sandboxes.get(agent.id)!.listFiles(signal);
            } finally {parentToolCallId=undefined;}
          }
          const reusedPublications: {path:string;receiptId:string;publicationId:string;version?:number;owner?:string;sha256:string;bytes:number}[]=[];
          let publishPaths=selected.publishPaths;
          if(publishPaths && request.developmentProfile==='bounded-handoff-v1' && (agent.id==='dev' || agent.id==='qa' && !!request.qaPublicationReportPath || !!request.workContract && ['release','lead'].includes(agent.id)) && request.mode==='work' && !request.acceptedDelivery){
            const current=dependencies.collaboration.view?.(agent.id).artifacts??[];
            const privateFiles=submissionPrivateFiles ?? await dependencies.sandboxes.get(agent.id)!.listFiles(signal);
            const earlier=dependencies.evidence.records().filter(r=>r.taskId===task.id&&r.agentId===agent.id&&r.stageId===request.stageId&&r.orderId===request.order?.id&&r.mode===request.mode&&r.toolName==='publish_artifacts'&&!r.error&&(!r.parentToolCallId||authoredReport!==undefined));
            publishPaths=publishPaths.filter(path=>{
              if(agent.id==='qa' && path!==request.qaPublicationReportPath)return true;
              return !earlier.some(receipt=>{
              const result=receipt.result as {isError?:boolean;details?:unknown};
              if(result?.isError)return false;
              const details=result?.details as {artifacts?:unknown[]}|unknown[]|undefined;
              const items=Array.isArray(details)?details:details?.artifacts;
              const latest=current.find(file=>file.path===path&&file.owner===agent.id);
              const privateFile=privateFiles.find(file=>file.path===path);
              if (!latest?.publicationId || !privateFile || privateFile.sha256 !== latest.sha256 || privateFile.bytes !== latest.bytes || !Array.isArray(items)) return false;
              const matches=items.some(raw=>{
                const file=raw as typeof latest;
                return file.path===latest.path&&file.sha256===latest.sha256&&file.bytes===latest.bytes&&file.owner===latest.owner&&file.version===latest.version&&file.publicationId===latest.publicationId;
              });
              if(matches && agent.id==='qa')reusedPublications.push({path,receiptId:receipt.id,publicationId:latest.publicationId,version:latest.version,owner:latest.owner,sha256:latest.sha256,bytes:latest.bytes});
              return matches;
            });
            });
          }
          const operations = [
            ...(publishPaths?.length ? [{ name: 'publish_artifacts', args: { paths: publishPaths } }] : []),
            ...(selected.githubDelivery ? [{ name: 'request_github_delivery', args: selected.githubDelivery }] : []),
          ];
          for (const operation of operations) if (!wrapped.some(tool => tool.name === operation.name)) throw new Error('Requested submission tool is unavailable: ' + operation.name);
          parentToolCallId = id;
          try {
            for (const operation of operations) {
              signal?.throwIfAborted();
              const result = await wrapped.find(tool => tool.name === operation.name)!.execute(id + ':' + operation.name, operation.args, signal, onUpdate);
              if ((result as { isError?: boolean }).isError) throw new Error('Submission operation failed: ' + operation.name);
            }
          } finally { parentToolCallId = undefined; }
          signal?.throwIfAborted();
          if (request.qaPublicationReportPath && agent.id === 'qa' && request.mode === 'work' && workAction.action === 'done') {
            const path = request.qaPublicationReportPath;
            const privateFile = (await dependencies.sandboxes.get(agent.id)!.listFiles(signal)).find(file => file.path === path);
            const published = dependencies.collaboration.view?.(agent.id).artifacts.find(file => file.path === path && file.owner === agent.id);
            if (!privateFile || !published || privateFile.sha256 !== published.sha256 || privateFile.bytes !== published.bytes) {
              throw new Error('QA report publication is missing or stale: ' + path + '. Retry submit_work({workAction: your action, publishPaths: [' + JSON.stringify(path) + ']}) to explicitly publish your current private report. Submission was not recorded.');
            }
          }
          submitted = true;
          return { content: [{ type: 'text', text: 'Structured work action recorded. Return the same action as JSON.' }], details: { workAction, ...(reusedPublications.length ? {reusedPublications} : {}) } };
        },
      };
      wrapped = [...buildTools(agent.id, request, task.id), ...checklistTools, ...(request.mode === 'work' ? [submission] : [])].map(tool => ({
        ...tool,
        execute: async (id, args, signal, onUpdate) => drain.track({ agentId: agent.id, taskId: task.id, toolName: tool.name }, async () => {
          const scope: Omit<AgentToolReceipt, 'id' | 'observedAt'> = {
            agentId: agent.id, taskId: task.id, stageId: request.stageId, mode: request.mode,
            ...(request.order ? { orderId: request.order.id } : {}), toolName: tool.name, arguments: args, toolCallId:id, ...(parentToolCallId ? { parentToolCallId } : {}) };
          try {
            signal?.throwIfAborted();
            if(request.acceptedDelivery && !['request_github_delivery','submit_work'].includes(tool.name)) throw new Error('Accepted delivery permits only queueing and structured submission');
            if(tool.name==='sandbox_git_commit' && dependencies.requirePeerAcceptedDelivery) throw new Error('Controlled delivery requires the peer-accepted queue');
            if(tool.name==='request_github_delivery' && request.acceptedDelivery && dependencies.evidence.records().some(r=>r.taskId===task.id&&r.stageId===request.stageId&&r.agentId===agent.id&&r.orderId===request.order?.id&&r.toolName==='request_github_delivery'&&!r.error&&!(r.result as {isError?:boolean})?.isError))throw new Error('Accepted work already queued successfully in this task; submit_work without githubDelivery. Do not queue again.');
            if(tool.name==='request_github_delivery' && dependencies.requirePeerAcceptedDelivery){
              const accepted=request.acceptedDelivery;
              if(!accepted || request.mode!=='work' || request.order?.owner!==agent.id || accepted.orderId!==request.order.id) throw new Error('Git delivery requires this owner’s peer-accepted version');
              const paths=(args as {paths?:unknown}).paths;
              if(!Array.isArray(paths)||!paths.length||paths.some(path=>typeof path!=='string'||!accepted.artifacts.some(file=>file.path===path))) throw new Error('Delivery paths must be explicitly peer-accepted');
              const current=dependencies.collaboration.view?.(agent.id).artifacts??[];
              if(paths.some(path=>!accepted.artifacts.some(file=>file.path===path&&current.some(now=>now.path===file.path&&now.sha256===file.sha256&&now.bytes===file.bytes&&(!file.publicationId||now.publicationId===file.publicationId&&now.version===file.version&&now.owner===file.owner))))) throw new Error('Peer-accepted delivery version is stale');
            }
            if (submitted) throw new Error('Work action already submitted; further tool execution is closed');
            const published = dependencies.collaboration.view?.(agent.id).artifacts;
            if (published) scope.publishedBefore = structuredClone(published);
            if (['sandbox_write', 'sandbox_exec', 'sandbox_start_service', 'browser_run'].includes(tool.name) || tool.name==='sandbox_read' && request.mode==='review' && request.reviewScope) {
              try { scope.privateFilesBefore = await dependencies.sandboxes.get(agent.id)!.listFiles(signal); }
              catch (cause) {
                signal?.throwIfAborted();
                scope.contextWarning = 'Private source inventory unavailable: ' + String(cause).slice(0, 300);
              }
            }
            const reportPath = request.qaPublicationReportPath;
            const requestedPaths = (args as {publishPaths?:unknown}).publishPaths;
            if (tool.name === 'submit_work' && agent.id === 'qa' && request.mode === 'work'
              && request.developmentProfile === 'bounded-handoff-v1' && reportPath
              && Array.isArray(requestedPaths) && requestedPaths.includes(reportPath)) {
              submissionPrivateFiles = (await dependencies.sandboxes.get(agent.id)!.listFiles(signal)).filter(file => file.path === reportPath);
              scope.privateFilesBefore = structuredClone(submissionPrivateFiles);
            }
            let result;
            try { result = await tool.execute(id, args, signal, onUpdate); }
            finally { if (tool.name === 'submit_work') submissionPrivateFiles = undefined; }
            signal?.throwIfAborted();
            const receipt = dependencies.evidence.add({ ...scope, result });
            return { ...result, content: [...result.content, { type: 'text' as const,
              text: `System Agent execution evidence receipt: ${receipt.id}. Reference as receipt:${receipt.id}.` }] };
          } catch (cause) {
            dependencies.evidence.add({ ...scope, error: cause instanceof Error ? cause.message : String(cause) });
            throw cause;
          }
        }),
      }));
      return wrapped;
    },
    ...(stream ? { stream } : {}),
  });
  const execute = runtime.execute.bind(runtime);
  runtime.execute = (agent, task, context) => drainTeacherTools(drain, { agentId: agent.id, taskId: task.id }, () => execute(agent, task, context));
  return runtime;
}
