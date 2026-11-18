import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { SessionReport, StageReport } from '../../../scenarios/contracts.js';
import { ArtifactWorkspace, assertArtifactPathNoLinks } from '../../../scenarios/workspace.js';
import { redact } from '../../../trace.js';
import type { AcceptanceAuditReply, AcceptanceAuditRequest, TeacherAcceptanceResult } from './acceptance.js';
import type { TeacherFullAttempt, TeacherFullBudgetState, TeacherFullFreeze } from './budget.js';
import { latestFinalizedTeacherAttempts } from './selection.js';
import { teacherSnapshotSha256 } from './delivery.js';
import { currentRequirements, missingAgentTestActions, type TeacherScenarioId } from './requirements.js';
import type { AgentToolReceipt } from './runtime.js';

const scenarios: TeacherScenarioId[] = ['software','newsroom','fund'];
const stageIds = ['task-1','task-2'] as const;
const encoded = (value: unknown) => JSON.stringify(value,null,2)+'\n';
const hash = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');
const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)])) : value;
const equal = (a: unknown,b: unknown) => JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const nonnegative = (value: unknown): value is number => typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
const duration = (value: unknown): value is number => typeof value==='number'&&Number.isFinite(value)&&value>=0;
const within = (root: string,path: string) => {const suffix=relative(root,path);return !suffix||!isAbsolute(suffix)&&suffix!=='..'&&!suffix.startsWith('..'+sep);};
const charge = (attempt: TeacherFullAttempt) => attempt.status==='settled'?attempt.modelCalls!:attempt.maxCalls;
export interface TeacherReportEvidence {
  path: string; sha256: string; bytes: number; kind: 'session-state'|'session-report'|'controller-board'|'tool-receipt'|'acceptance-result'|'audit-request'|'audit-request-hash'|'audit-reply'|'browser-attachment'|'source-attachment';
  agentId?: string; toolName?: string; stageId?: string; taskId?: string; receiptId?: string;
}
export interface TeacherReportCheck {
  id: string; recordedStatus: 'passed'|'failed'|'unverified'|'missing'; status: 'passed'|'failed'|'unverified'; evidence: string[];
}
export interface TeacherReportWorkOrder {
  id: string; owner: string; reviewer?: string; outcome: 'peer-accepted'|'pending'|'superseded';
  actualToolActions: number; includedInIndependentStageEvidence: boolean;
}
export interface TeacherReportStage {
  scenarioId: TeacherScenarioId; stageId: string; attemptId?: string;
  execution: StageReport['execution']|'not-recorded'; validation: 'passed'|'failed'|'unverified'; mock: boolean;
  elapsedMs: number|null; humanWaitMs: number|null; auditWaitMs: number|null; modelCalls: number|null;
  checks: TeacherReportCheck[]; workOrders: TeacherReportWorkOrder[]; failureReasons: string[];
  artifactCount: number; snapshotSha256?: string; auditId?: string;
}
export interface TeacherReportAttempt {
  attemptId: string; scenarioId: TeacherScenarioId; ledgerStatus: TeacherFullAttempt['status']; finalized: boolean;
  execution: 'completed'|'failed'|'not-recorded'; validation: 'passed'|'failed'|'unverified'; mock: boolean;
  elapsedMs: number|null; humanWaitMs: number|null; observedModelCalls: number|null; chargedModelCalls: number;
  usageComplete: boolean; selected: boolean; failureReasons: string[]; stages: TeacherReportStage[];
}
export interface TeacherSuiteReport {
  schemaVersion: 1; kind: 'teacher-full-suite-report'; suiteId: string; generatedAt: string; freeze: TeacherFullFreeze;
  selection: 'latest-finalized-attempt-per-scenario'; officialTeacherGrade: 'not-recorded';
  validation: 'passed'|'failed'|'unverified'; scope: string;
  metrics: {
    expectedTeacherTasks: 6; independentlyPassedTasks: number; failedTasks: number; unverifiedTasks: number; taskCompletionRate: number;
    executedTasks: number; completedExecutions: number; mockTasks: number;
    finalizedAttempts: number; pendingAttempts: number; observedModelCalls: number; chargedModelCalls: number; usageComplete: boolean;
    elapsedMs: number; humanWaitMs: number; elapsedExcludingHumanWaitMs: number; auditWaitMs: number; timingComplete: boolean;
    knownWorkOrders: number; peerAcceptedWorkOrders: number; pendingWorkOrders: number; supersededWorkOrders: number;
    globalChargedModelCalls: number; globalRemainingCalls: number;
  };
  stages: TeacherReportStage[]; attempts: TeacherReportAttempt[]; evidence: TeacherReportEvidence[]; limitations: string[];
}
export interface BuildTeacherSuiteReportOptions {
  suiteId: string; ledger: TeacherFullBudgetState;
  /** Only caller-provided attempt roots are read. Raw answers and private conversations are never indexed. */
  attemptDirectories: Readonly<Record<string,string>>; secrets?: readonly string[];
}
interface SavedSession {
  schemaVersion: number; kind: string; attemptId: string; phase: string; scenarioId: TeacherScenarioId;
  suiteId?: string; freeze?: TeacherFullFreeze; state: string; protocol: string; directory?: string;
  quality?: {passed:boolean;status:string;stages:(TeacherAcceptanceResult&{stageId:string})[]};
  budget?: TeacherFullAttempt; cleanupErrors?: string[]; error?: string;
}
interface Board {
  state?: string; error?: string;
  accepted?: {order:{id:string;owner:string;reviewer?:string}}[];
  pending?: {id:string;owner:string;reviewer?:string}[];
  decisions?: {type:string;detail?:{plan?:{orders?:{id:string;owner:string;reviewer?:string}[]};orders?:{id:string;owner:string;reviewer?:string}[]}}[];
}

/** A read-only evidence summary. It never runs task tests, creates answers, or grants an official grade. */
export function buildTeacherSuiteReport(options: BuildTeacherSuiteReportOptions): TeacherSuiteReport {
  const suite=options.ledger.suites.find(suite=>suite.suiteId===options.suiteId);
  if(!suite)throw new Error('Unknown final suite');
  const suiteAttempts=options.ledger.attempts.filter(attempt=>attempt.phase==='final'&&attempt.suiteId===options.suiteId);
  if(suiteAttempts.some(attempt=>!attempt.scenarioId||!scenarios.includes(attempt.scenarioId)||!equal(attempt.freeze,suite.freeze)))throw new Error('Final attempt differs from its immutable suite');
  const clean = (value:string,max=500) => {
    let text=String(redact(value,options.secrets??[]));
    for(const [attemptId,directory] of Object.entries(options.attemptDirectories)){
      const absolute=resolve(directory);
      for(const variant of new Set([absolute,absolute.replaceAll('\\','/'),absolute.replaceAll('\\','\\\\')]))text=text.split(variant).join('attempts/'+attemptId);
    }
    return text.replace(/\b(?:sk-[a-zA-Z0-9_-]{16,}|gh[pousr]_[a-zA-Z0-9]{20,}|AKIA[A-Z0-9]{16})\b/gu,'[REDACTED]')
      .replace(/([?&](?:api[_-]?key|token|password|secret)=)[^\s&#]+/giu,'$1[REDACTED]').replace(/[\r\n\t]+/gu,' ').slice(0,max);
  };
  const evidence:TeacherReportEvidence[]=[];
  const latest=latestFinalizedTeacherAttempts(suiteAttempts,options.suiteId);
  function read<T>(root:string,path:string,kind:TeacherReportEvidence['kind'],attemptId:string,metadata:Partial<TeacherReportEvidence>={}):T {
    const absolute=resolve(path);if(!within(root,absolute))throw new Error('Report evidence must remain inside its actual attempt directory');
    assertArtifactPathNoLinks(absolute);
    const bytes=readFileSync(absolute);if(bytes.length>16*1024*1024)throw new Error('Evidence file exceeds report read limit');
    const name=`attempts/${attemptId}/${relative(root,absolute).replaceAll('\\','/')}`;
    if(!evidence.some(item=>item.path===name))evidence.push({path:clean(name,2000),sha256:hash(bytes),bytes:bytes.length,kind,...metadata});
    return JSON.parse(bytes.toString('utf8')) as T;
  }
  function readHash(root:string,path:string,attemptId:string) {
    const absolute=resolve(path);if(!within(root,absolute))throw new Error('Audit hash escapes its attempt');assertArtifactPathNoLinks(absolute);
    const bytes=readFileSync(absolute);evidence.push({path:clean(`attempts/${attemptId}/${relative(root,absolute).replaceAll('\\','/')}`,2000),sha256:hash(bytes),bytes:bytes.length,kind:'audit-request-hash'});
    return bytes.toString('utf8').trim();
  }
  function workOrders(board:Board|undefined,receipts:AgentToolReceipt[],audit?:AcceptanceAuditRequest):TeacherReportWorkOrder[] {
    const orders=new Map<string,{id:string;owner:string;reviewer?:string}>();
    for(const decision of board?.decisions??[])for(const order of decision.detail?.plan?.orders??decision.detail?.orders??[])orders.set(order.id,order);
    for(const work of board?.accepted??[])orders.set(work.order.id,work.order);
    for(const order of board?.pending??[])orders.set(order.id,order);
    return [...orders.values()].map(order=>({id:clean(order.id,100),owner:clean(order.owner,100),...(order.reviewer?{reviewer:clean(order.reviewer,100)}:{}),
      outcome:board?.accepted?.some(work=>work.order.id===order.id)?'peer-accepted':board?.pending?.some(pending=>pending.id===order.id)?'pending':'superseded',
      actualToolActions:receipts.filter(receipt=>receipt.orderId===order.id&&receipt.agentId===order.owner).length,
      includedInIndependentStageEvidence:!!audit?.accepted.some(work=>work.order.id===order.id&&work.order.owner===order.owner)}));
  }
  const attempts:TeacherReportAttempt[]=suiteAttempts.map(attempt=>{
    const selected=latest.get(attempt.scenarioId!)?.attemptId===attempt.attemptId;
    const result:TeacherReportAttempt={attemptId:attempt.attemptId,scenarioId:attempt.scenarioId!,ledgerStatus:attempt.status,finalized:attempt.status!=='reserved',
      execution:'not-recorded',validation:'unverified',mock:false,elapsedMs:null,humanWaitMs:null,observedModelCalls:null,chargedModelCalls:charge(attempt),
      usageComplete:false,selected,failureReasons:[],stages:[]};
    if(!result.finalized){result.failureReasons.push('Attempt is still reserved; no final result is available.');return result;}
    const provided=options.attemptDirectories[attempt.attemptId];
    if(!provided){result.failureReasons.push('Finalized attempt evidence directory was not supplied.');return result;}
    const root=resolve(provided);let saved:SavedSession;let session:SessionReport|undefined;
    try{
      saved=read<SavedSession>(root,join(root,'session-state.json'),'session-state',attempt.attemptId);
      if(saved.schemaVersion!==1||saved.kind!=='original-teacher-full-session'||saved.attemptId!==attempt.attemptId||saved.scenarioId!==attempt.scenarioId
        ||saved.phase!=='final'||saved.suiteId!==options.suiteId||!equal(saved.freeze,suite.freeze)||!['settled','failed'].includes(saved.state)
        ||!equal(saved.budget,attempt))throw new Error('Finalized session identity, freeze or ledger settlement does not match');
      result.mock=saved.protocol==='mock-plumbing';
      if(saved.error)result.failureReasons.push(clean(saved.error));
      for(const error of saved.cleanupErrors??[])result.failureReasons.push('Cleanup: '+clean(error));
      if(saved.directory){
        session=read<SessionReport>(root,join(saved.directory,'session-report.json'),'session-report',attempt.attemptId);
        if(session.schemaVersion!==1||session.kind!=='scenario-session'||session.scenarioId!==attempt.scenarioId||session.packSha256!==suite.freeze.taskPackSha256
          ||!Array.isArray(session.stages)||new Set(session.stages.map(stage=>stage.stageId)).size!==session.stages.length
          ||session.stages.some(stage=>!stageIds.includes(stage.stageId as typeof stageIds[number]))
          ||!duration(session.elapsedMs)||!duration(session.humanWaitMs)||session.humanWaitMs>session.elapsedMs+0.001
          ||!nonnegative(session.usage?.modelCalls)||session.stages.some(stage=>!Array.isArray(stage.artifacts)||!duration(stage.elapsedMs)
            ||!duration(stage.humanWaitMs)||stage.humanWaitMs>stage.elapsedMs+0.001||!nonnegative(stage.usage?.modelCalls)))throw new Error('Session report identity, timing or stages are invalid');
        result.mock ||= session.provider==='mock'||session.protocol==='mock-plumbing';
        result.execution=session.execution;result.elapsedMs=session.elapsedMs;result.humanWaitMs=session.humanWaitMs;result.observedModelCalls=session.usage.modelCalls;
        result.usageComplete=attempt.status==='settled'&&attempt.usageComplete===true&&session.usageComplete===true&&attempt.modelCalls===session.usage.modelCalls;
        if(!result.usageComplete)result.failureReasons.push('Model usage is incomplete or differs from its durable settlement; full reserved charge is retained for unknown usage.');
      }else result.failureReasons.push('No finalized scenario session report was recorded.');
    }catch(error){result.failureReasons.push(clean(error instanceof Error?error.message:String(error)));return result;}
    const receipts:AgentToolReceipt[]=[];
    // Index only broker-generated attachment names; never copy private contents or URLs.
    for(const [folder,pattern,kind] of [
      ['browser',/^browser-[a-f0-9-]{36}\.(?:json|png)$/u,'browser-attachment'],
      ['research',/^source-\d{3,}-[a-f0-9]{8}\.(?:json|raw\.txt|md)$/u,'source-attachment'],
    ] as const){
      const directory=join(root,folder);
      if(!existsSync(directory))continue;
      try{
        assertArtifactPathNoLinks(directory);
        for(const name of readdirSync(directory).filter(name=>pattern.test(name))){
          const path=join(directory,name);assertArtifactPathNoLinks(path);
          const bytes=readFileSync(path);
          evidence.push({path:`attempts/${attempt.attemptId}/${folder}/${name}`,sha256:hash(bytes),bytes:bytes.length,kind});
        }
      }catch{result.failureReasons.push('Private broker attachments are unavailable or unsafe to index.');}
    }
    const receiptRoot=join(root,'evidence');
    if(existsSync(receiptRoot))for(const name of readdirSync(receiptRoot).filter(name=>/^tool-[a-f0-9-]{36}\.json$/u.test(name))){
      try{
        const receipt=read<AgentToolReceipt>(root,join(receiptRoot,name),'tool-receipt',attempt.attemptId);
        if(receipt.id+'.json'!==name||!stageIds.includes(receipt.stageId as typeof stageIds[number])||typeof receipt.agentId!=='string'||typeof receipt.toolName!=='string')throw new Error('Malformed actual tool receipt');
        Object.assign(evidence.find(item=>item.path.endsWith('/evidence/'+name))!,{agentId:clean(receipt.agentId,100),toolName:clean(receipt.toolName,100),stageId:receipt.stageId,taskId:clean(receipt.taskId,100),receiptId:receipt.id});
        receipts.push(receipt);
      }catch(error){result.failureReasons.push(clean(error instanceof Error?error.message:String(error)));}
    }
    for(const stageId of stageIds){
      const actual=session?.stages.find(stage=>stage.stageId===stageId);
      const required=currentRequirements(attempt.scenarioId!,stageId);
      const stage:TeacherReportStage={scenarioId:attempt.scenarioId!,stageId,attemptId:attempt.attemptId,execution:actual?.execution??'not-recorded',validation:'unverified',mock:result.mock,
        elapsedMs:actual&&duration(actual.elapsedMs)?actual.elapsedMs:null,humanWaitMs:actual&&duration(actual.humanWaitMs)?actual.humanWaitMs:null,
        auditWaitMs:null,modelCalls:actual&&nonnegative(actual.usage?.modelCalls)?actual.usage.modelCalls:null,checks:[],workOrders:[],failureReasons:[],artifactCount:actual?.artifacts.length??0};
      let board:Board|undefined;let audit:AcceptanceAuditRequest|undefined;
      const stageReceipts=receipts.filter(receipt=>receipt.stageId===stageId);
      const boardPath=join(root,'controller',stageId,'board.json');
      if(existsSync(boardPath))try{board=read<Board>(root,boardPath,'controller-board',attempt.attemptId);}catch{stage.failureReasons.push('Controller board is unavailable or invalid.');}
      const quality=saved.quality?.stages.find(item=>item.stageId===stageId);
      const checks=quality?.checks??[];
      let bound=false;
      if(actual?.error)stage.failureReasons.push(clean(actual.error));
      if(board?.error)stage.failureReasons.push(clean(board.error));
      if(quality){
        stage.auditWaitMs=duration(quality.auditWaitMs)?quality.auditWaitMs:null;
        if(quality.auditId)stage.auditId=clean(quality.auditId,100);
        if(quality.snapshotSha256)stage.snapshotSha256=quality.snapshotSha256;
        try{
          const stored=read<TeacherAcceptanceResult>(root,quality.evidenceFile,'acceptance-result',attempt.attemptId);
          const {stageId:_stageId,...expected}=quality;
          if(!equal(stored,expected))throw new Error('Stored independent acceptance differs from the finalized session');
          if(quality.source!=='independent-audit'||!quality.auditId||!/^audit-[a-f0-9-]{36}$/u.test(quality.auditId)||!quality.snapshotSha256)throw new Error('No independently frozen stage audit was recorded');
          const auditPath=join(root,'audit','requests',quality.auditId+'.json');
          audit=read<AcceptanceAuditRequest>(root,auditPath,'audit-request',attempt.attemptId);
          const requestSha256=readHash(root,auditPath+'.sha256',attempt.attemptId);
          if(hash(readFileSync(auditPath))!==requestSha256||audit.id!==quality.auditId||audit.scenarioId!==attempt.scenarioId||audit.stageId!==stageId
            ||audit.snapshotSha256!==quality.snapshotSha256||!equal(audit.requirements,required)||hash(encoded(audit.receipts))!==audit.receiptSha256
            ||!within(root,resolve(audit.snapshotRoot))||teacherSnapshotSha256(new ArtifactWorkspace(audit.snapshotRoot).list())!==quality.snapshotSha256
            ||teacherSnapshotSha256(audit.artifacts)!==quality.snapshotSha256||teacherSnapshotSha256(quality.artifacts)!==quality.snapshotSha256)
            throw new Error('Independent audit request, snapshot or receipt hash differs');
          if(audit.receipts.some(receipt=>!stageReceipts.some(actual=>equal(actual,receipt))))throw new Error('An independently audited Agent receipt is missing or changed');
          const reply=read<AcceptanceAuditReply>(root,join(root,'audit','replies',quality.auditId+'.json'),'audit-reply',attempt.attemptId);
          if(reply.schemaVersion!==1||reply.id!==quality.auditId||reply.requestSha256!==requestSha256||reply.snapshotSha256!==quality.snapshotSha256
            ||!equal(reply.checks,quality.checks)||reply.checks.some(check=>check.snapshotSha256!==quality.snapshotSha256))throw new Error('Independent audit reply does not bind these checks to the frozen snapshot');
          if(quality.passed&&quality.status==='passed'){
            const paths=quality.requiredDeliveryPaths;
            if(audit.requireDeliveryManifest!==true||!Array.isArray(paths)||!paths.length
              ||paths.some(path=>typeof path!=='string'||!path.length||!audit!.artifacts.some(file=>file.path===path))
              ||new Set(paths).size!==paths.length||!equal(paths,reply.requiredDeliveryPaths))
              throw new Error('Passed independent audit lacks a matching required delivery manifest bound to audited artifacts');
          }
          const references=new Set([...audit.artifacts.map(file=>file.path),...audit.receipts.map(receipt=>'receipt:'+receipt.id)]);
          if(new Set(checks.map(check=>check.id)).size!==checks.length||checks.length!==required.length||checks.some(check=>!required.some(requirement=>requirement.id===check.id)
            ||!['passed','failed','unverified'].includes(check.status)||!Array.isArray(check.evidence)||!check.evidence.length||check.evidence.some(reference=>!references.has(reference))))
            throw new Error('Independent checks contain duplicate IDs, absent or unknown evidence');
          const missing=missingAgentTestActions(attempt.scenarioId!,stageId,audit.receipts);
          if(missing.length)throw new Error(missing.join(' '));
          bound=true;
        }catch(error){stage.failureReasons.push(clean(error instanceof Error?error.message:String(error)));}
        for(const missing of quality.missingAgentTestActions??[])stage.failureReasons.push(clean(missing));
      }else stage.failureReasons.push('No independent acceptance result was recorded for this original task.');
      for(const requirement of required){
        const check=checks.find(check=>check.id===requirement.id);
        const recordedStatus=check&&['passed','failed','unverified'].includes(check.status)?check.status:'missing';
        const status=bound&&!result.mock&&recordedStatus==='passed'?'passed':bound&&!result.mock&&recordedStatus==='failed'?'failed':'unverified';
        stage.checks.push({id:requirement.id,recordedStatus,status,evidence:(check?.evidence??[]).map(reference=>clean(reference,2000))});
        if(recordedStatus!=='passed')stage.failureReasons.push(requirement.id+': '+(check?clean(check.message):'Required original-task check is missing.'));
      }
      if(result.mock)stage.failureReasons.push('MOCK plumbing evidence cannot validate a teacher task.');
      if(actual?.execution!=='completed')stage.failureReasons.push('Original task execution did not complete.');
      if(bound&&!result.mock&&quality?.passed&&quality.status==='passed'&&!quality.missingAgentTestActions.length&&stage.checks.every(check=>check.status==='passed'))stage.validation='passed';
      else if(stage.checks.some(check=>check.status==='failed'))stage.validation='failed';
      stage.workOrders=workOrders(board,stageReceipts,bound&&!result.mock?audit:undefined);
      stage.failureReasons=[...new Set(stage.failureReasons)];result.stages.push(stage);
    }
    if(result.stages.length===2&&result.stages.every(stage=>stage.validation==='passed')&&result.execution==='completed'&&result.usageComplete
      &&saved.state==='settled'&&saved.quality?.passed&&(saved.cleanupErrors??[]).length===0&&attempt.passed)result.validation='passed';
    else if(result.stages.some(stage=>stage.validation==='failed'))result.validation='failed';
    return result;
  });
  const stages:TeacherReportStage[]=scenarios.flatMap(scenarioId=>stageIds.map(stageId=>{
    const selected=attempts.find(attempt=>attempt.scenarioId===scenarioId&&attempt.selected);
    return selected?.stages.find(stage=>stage.stageId===stageId)??{scenarioId,stageId,...(selected?{attemptId:selected.attemptId}:{}),execution:'not-recorded' as const,validation:'unverified' as const,mock:selected?.mock??false,
      elapsedMs:null,humanWaitMs:null,auditWaitMs:null,modelCalls:null,checks:currentRequirements(scenarioId,stageId).map(requirement=>({id:requirement.id,recordedStatus:'missing' as const,status:'unverified' as const,evidence:[]})),
      workOrders:[],failureReasons:['No finalized task evidence is available in the selected final attempt.'],artifactCount:0};
  }));
  const finalized=attempts.filter(attempt=>attempt.finalized);const pending=attempts.filter(attempt=>!attempt.finalized);
  const sum=(get:(attempt:TeacherReportAttempt)=>number|null)=>finalized.reduce((total,attempt)=>total+(get(attempt)??0),0);
  const allWork=finalized.flatMap(attempt=>attempt.stages.flatMap(stage=>stage.workOrders));
  const passed=stages.filter(stage=>stage.validation==='passed').length;const failed=stages.filter(stage=>stage.validation==='failed').length;
  const globalCharged=options.ledger.attempts.reduce((total,attempt)=>total+charge(attempt),0);
  const elapsedMs=sum(attempt=>attempt.elapsedMs);const humanWaitMs=sum(attempt=>attempt.humanWaitMs);
  return {schemaVersion:1,kind:'teacher-full-suite-report',suiteId:options.suiteId,generatedAt:new Date().toISOString(),freeze:structuredClone(suite.freeze),selection:'latest-finalized-attempt-per-scenario',officialTeacherGrade:'not-recorded',
    validation:passed===6&&!pending.length&&attempts.filter(attempt=>attempt.selected).length===3&&attempts.filter(attempt=>attempt.selected).every(attempt=>attempt.validation==='passed')?'passed':failed?'failed':'unverified',
    scope:'Local independent acceptance of the six original Mid_Test tasks; official teacher grading is not supplied by this report.',
    metrics:{expectedTeacherTasks:6,independentlyPassedTasks:passed,failedTasks:failed,unverifiedTasks:6-passed-failed,taskCompletionRate:passed/6,
      executedTasks:stages.filter(stage=>stage.execution!=='not-recorded'&&stage.execution!=='skipped').length,completedExecutions:stages.filter(stage=>stage.execution==='completed').length,mockTasks:stages.filter(stage=>stage.mock).length,
      finalizedAttempts:finalized.length,pendingAttempts:pending.length,observedModelCalls:sum(attempt=>attempt.observedModelCalls),chargedModelCalls:attempts.reduce((total,attempt)=>total+attempt.chargedModelCalls,0),
      usageComplete:!pending.length&&finalized.length>0&&finalized.every(attempt=>attempt.usageComplete),elapsedMs,humanWaitMs,elapsedExcludingHumanWaitMs:Math.max(0,elapsedMs-humanWaitMs),
      auditWaitMs:finalized.reduce((total,attempt)=>total+attempt.stages.reduce((value,stage)=>value+(stage.auditWaitMs??0),0),0),timingComplete:finalized.length>0&&finalized.every(attempt=>attempt.elapsedMs!==null&&attempt.humanWaitMs!==null),
      knownWorkOrders:allWork.length,peerAcceptedWorkOrders:allWork.filter(order=>order.outcome==='peer-accepted').length,pendingWorkOrders:allWork.filter(order=>order.outcome==='pending').length,supersededWorkOrders:allWork.filter(order=>order.outcome==='superseded').length,
      globalChargedModelCalls:globalCharged,globalRemainingCalls:options.ledger.totalLimit-globalCharged},stages,attempts,evidence:evidence.sort((a,b)=>a.path.localeCompare(b.path)),
    limitations:['Execution completion and peer acceptance are separate from independently validated task correctness.','Work-order outcomes describe recorded orchestration state; no independent per-work-order correctness score is inferred.',
      'Task completion uses all six original tasks as its denominator; missing and MOCK evidence never contributes a pass.','Timing sums finalized attempts, including retries. Human wait is included in elapsed time and also reported separately; audit wait is a subset, not an additional charge.',
      'Observed model calls are a lower bound when usage is incomplete; the durable ledger charge and remaining authorization are reported separately.','Private conversations, task answers, memory contents and arbitrary tool stdout are not copied into this report.']};
}

function markdown(report:TeacherSuiteReport) {
  const cell=(value:unknown)=>String(value??'unknown').replaceAll('|','\\|').replace(/[\r\n]+/gu,' ');
  const table=(header:string,separator:string,rows:string[])=>[header,separator,...rows].join('\n');
  return [`# Original Mid_Test final-suite report`,
    `Suite ${cell(report.suiteId)}: **${report.validation}**. ${report.scope}`,
    `Independent task completion: ${report.metrics.independentlyPassedTasks}/6 (${(report.metrics.taskCompletionRate*100).toFixed(1)}%). Official teacher grade: not recorded. Selection: latest finalized attempt per scenario.`,
    table('| Scenario | Task | Execution | Independent validation | Model calls | Elapsed ms | Human wait ms |','| --- | --- | --- | --- | ---: | ---: | ---: |',
      report.stages.map(stage=>`| ${stage.scenarioId} | ${stage.stageId} | ${stage.execution} | ${stage.validation}${stage.mock?' (MOCK)':''} | ${cell(stage.modelCalls)} | ${cell(stage.elapsedMs)} | ${cell(stage.humanWaitMs)} |`)),
    `All finalized attempts: ${report.metrics.finalizedAttempts}; pending reservations: ${report.metrics.pendingAttempts}. Observed model calls: ${report.metrics.observedModelCalls}; charged calls: ${report.metrics.chargedModelCalls}; usage complete: ${report.metrics.usageComplete}. Global remaining calls: ${report.metrics.globalRemainingCalls}.`,
    `Elapsed: ${report.metrics.elapsedMs} ms; human wait: ${report.metrics.humanWaitMs} ms; elapsed excluding human wait: ${report.metrics.elapsedExcludingHumanWaitMs} ms; audit wait included in elapsed: ${report.metrics.auditWaitMs} ms. Timing complete: ${report.metrics.timingComplete}.`,
    `Known work orders: ${report.metrics.knownWorkOrders}; peer accepted: ${report.metrics.peerAcceptedWorkOrders}; pending: ${report.metrics.pendingWorkOrders}; superseded: ${report.metrics.supersededWorkOrders}. These are recorded coordination outcomes.`,
    '## Attempts',table('| Attempt | Scenario | Selected | Execution | Validation | Observed / charged calls |','| --- | --- | --- | --- | --- | ---: |',
      report.attempts.map(attempt=>`| ${cell(attempt.attemptId)} | ${attempt.scenarioId} | ${attempt.selected} | ${attempt.execution} | ${attempt.validation} | ${cell(attempt.observedModelCalls)} / ${attempt.chargedModelCalls} |`)),
    '## Recorded failures and missing evidence',
    ...report.attempts.flatMap(attempt=>[...attempt.failureReasons,...attempt.stages.flatMap(stage=>stage.failureReasons.map(reason=>stage.stageId+': '+reason))].map(reason=>`${cell(attempt.attemptId)}: ${cell(reason)}\n`)),
    '## Evidence index','Canonical paths are relative to the supplied attempt roots. SHA-256 values refer to the actual evidence bytes; private file contents are omitted.',
    table('| Evidence path | SHA-256 | Actor / tool |','| --- | --- | --- |',
      report.evidence.map(item=>`| ${cell(item.path)} | ${item.sha256} | ${cell([item.agentId,item.toolName].filter(Boolean).join(' / '))} |`)),
    '## Reproduction',
    'From the same candidate checkout with its pinned dependencies, run `npm run jionglehe:teacher -- --report-suite '+cell(report.suiteId)+'`. This reads the existing private ledger and attempt files and writes a fresh local summary without model calls. It does not rerun Agent tests or reproduce a teacher grade. Verify indexed SHA-256 values against the original private files under each supplied attempt root; attachments remain private and are not bundled.',
    '## Measurement limits',...report.limitations.map(limitation=>limitation+'\n'),''
  ].join('\n\n');
}
/** Writes public, already redacted summaries into a fresh directory without changing run evidence. */
export function writeTeacherSuiteReport(report:TeacherSuiteReport,outputDirectory:string) {
  if(report.schemaVersion!==1||report.kind!=='teacher-full-suite-report'||report.officialTeacherGrade!=='not-recorded')throw new Error('A built teacher-suite evidence report is required');
  const directory=resolve(outputDirectory);assertArtifactPathNoLinks(directory);
  if(existsSync(directory))throw new Error('Report output must be a fresh directory');
  mkdirSync(directory,{recursive:true});
  const json=encoded(report);const md=markdown(report);const jsonFile=join(directory,'report.json');const markdownFile=join(directory,'report.md');
  writeFileSync(jsonFile,json,{flag:'wx'});writeFileSync(markdownFile,md,{flag:'wx'});
  return {jsonFile,markdownFile,sha256:hash(json),markdownSha256:hash(md)};
}
