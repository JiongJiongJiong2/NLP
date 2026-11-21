import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ArtifactWorkspace, assertArtifactPathNoLinks, type ArtifactFile } from '../../../scenarios/workspace.js';
import { currentRequirements, missingAgentTestActions, type TeacherRequirement, type TeacherScenarioId } from './requirements.js';
import type { AgentToolReceipt } from './runtime.js';

export type AcceptanceStatus = 'passed' | 'failed' | 'unverified';
export interface AgentAcceptanceCheck { id: string; status: AcceptanceStatus; evidence: string[]; message: string }
export interface AgentAcceptanceMatrix {
  schemaVersion: 1; scenarioId: TeacherScenarioId; stageId: string; author: string;
  checks: AgentAcceptanceCheck[];
}
export interface IndependentAcceptanceCheck extends AgentAcceptanceCheck { snapshotSha256: string }
export interface AcceptedTeacherWork { order: { id: string; owner: string }; evidence: readonly ArtifactFile[]; receiptIds?: readonly string[] }
export interface VerifyTeacherStage {
  workspace: ArtifactWorkspace; scenarioId: TeacherScenarioId; stageId: string;
  requirements: readonly TeacherRequirement[]; receipts: readonly AgentToolReceipt[];
  accepted: readonly AcceptedTeacherWork[]; signal?: AbortSignal; requireDeliveryManifest?: boolean;
}
export interface AcceptanceAuditRequest {
  schemaVersion: 1; id: string; createdAt: string; expiresAt: string;
  scenarioId: TeacherScenarioId; stageId: string; requirements: TeacherRequirement[];
  snapshotRoot: string; snapshotSha256: string; artifacts: ArtifactFile[];
  agentMatrix: AgentAcceptanceMatrix; receipts: AgentToolReceipt[]; receiptSha256: string;
  accepted: AcceptedTeacherWork[]; instructions: string; requireDeliveryManifest?: boolean;
}
export interface AcceptanceAuditReply {
  schemaVersion: 1; id: string; requestSha256: string; snapshotSha256: string;
  checks: IndependentAcceptanceCheck[]; reviewer: string; reviewedAt: string; requiredDeliveryPaths?: string[];
}
export interface TeacherAcceptanceResult {
  passed: boolean; status: AcceptanceStatus; checks: AgentAcceptanceCheck[];
  /** Diagnostic repair scope only; never an independent passing verdict. */
  repairChecks?: AgentAcceptanceCheck[];
  artifacts: ArtifactFile[]; missingAgentTestActions: string[]; evidenceFile: string;
  source: 'agent-prerequisites' | 'independent-audit'; auditId?: string; snapshotSha256?: string;
  auditWaitMs: number; requiredDeliveryPaths?: string[];
}
export interface TeacherAcceptanceOptions {
  timeoutMs?: number; pollIntervalMs?: number;
  onPending?: (request: Readonly<AcceptanceAuditRequest>) => void;
  /** Offline tests can inject an auditor; production has no default approving evaluator. */
  auditor?: (request: Readonly<AcceptanceAuditRequest>, signal?: AbortSignal) => Promise<{ checks: IndependentAcceptanceCheck[]; reviewer: string; requiredDeliveryPaths?: string[] }>;
}
const roles: Record<TeacherScenarioId, readonly string[]> = {
  software:['lead','dev','qa','release'], newsroom:['chief_editor','reporter','fact_checker','editor'],
  fund:['fund_manager','research','risk','marketing'],
};
const encoded = (value:unknown) => JSON.stringify(value,null,2)+'\n';
const hash = (value:string) => createHash('sha256').update(value).digest('hex');
const statusValid = (value:unknown):value is AcceptanceStatus => typeof value==='string'&&['passed','failed','unverified'].includes(value);
function safeId(id:string) { if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/u.test(id))throw new Error('Invalid acceptance audit ID');return id; }
function sameArtifacts(a:readonly ArtifactFile[],b:readonly ArtifactFile[]) {
  return a.length===b.length && a.every(file=>b.some(other=>other.path===file.path&&other.sha256===file.sha256&&other.bytes===file.bytes));
}
function snapshotHash(files:readonly ArtifactFile[]) { return hash(encoded([...files].sort((a,b)=>a.path.localeCompare(b.path)))); }
function receiptResult(receipt:AgentToolReceipt):unknown {
  const result=receipt.result as {details?:unknown;content?:{type:string;text?:string}[]}|undefined;
  if(result?.details!==undefined)return result.details;
  const text=result?.content?.find(item=>item.type==='text')?.text;
  try{return text?JSON.parse(text):undefined;}catch{return undefined;}
}
function receiptSucceeded(receipt:AgentToolReceipt) {
  if(receipt.error||receipt.result===undefined||(receipt.result as {isError?:boolean}).isError===true)return false;
  const details=receiptResult(receipt) as Record<string,unknown>|undefined;
  return details?.timedOut!==true&&details?.execution!=='failed'&&details?.passed!==false&&details?.ok!==false
    &&(details?.exitCode===undefined||details.exitCode===0);
}
function evidenceErrors(checks:readonly AgentAcceptanceCheck[],requirements:readonly TeacherRequirement[],artifacts:readonly ArtifactFile[],receipts:readonly AgentToolReceipt[]) {
  const errors:string[]=[];const seen=new Set<string>();
  const files=new Set(artifacts.map(file=>file.path));
  const actualReceipts=new Set(receipts.map(receipt=>receipt.id));
  for(const check of checks) {
    if(!check||typeof check.id!=='string'||!requirements.some(requirement=>requirement.id===check.id)||seen.has(check.id)) {errors.push('Unknown or duplicate requirement check');continue;}
    seen.add(check.id);
    if(!statusValid(check.status)||typeof check.message!=='string'||!check.message.trim()||check.message.length>8000
        ||!Array.isArray(check.evidence)||!check.evidence.length||check.evidence.length>100) {errors.push('Incomplete status, message or evidence for '+check.id);continue;}
    for(const reference of check.evidence) {
      if(typeof reference!=='string'||!(reference.startsWith('receipt:')?actualReceipts.has(reference.slice(8)):files.has(reference))) errors.push('Unknown evidence reference for '+check.id);
    }
  }
  for(const requirement of requirements)if(!seen.has(requirement.id))errors.push('Missing required check '+requirement.id);
  return errors;
}

/** Validate only auditor-classified frozen deliverables; never queue or infer files. */
function deliveryManifestValid(request: AcceptanceAuditRequest, checks: readonly IndependentAcceptanceCheck[], paths: unknown) {
  const allPassed=checks.every(check=>check.status==='passed');
  if(paths===undefined)return !request.requireDeliveryManifest||!allPassed;
  if(!Array.isArray(paths)||paths.some(path=>typeof path!=='string'||!request.artifacts.some(file=>file.path===path))
    ||new Set(paths).size!==paths.length)return false;
  if(!request.requireDeliveryManifest||!allPassed)return true;
  if(!paths.length)return false;
  return paths.every(path=>{
    const file=request.artifacts.find(file=>file.path===path)!;
    return request.receipts.some(receipt=>receipt.stageId===request.stageId&&roles[request.scenarioId].includes(receipt.agentId)
      &&/^tool-[a-f0-9-]{36}$/u.test(receipt.id)&&receipt.mode==='work'&&receipt.toolName==='request_github_delivery'&&receiptSucceeded(receipt)
      &&(()=>{
        const result=receiptResult(receipt) as {status?:unknown;artifacts?:ArtifactFile[]};
        return result.status==='pending-not-pushed'&&Array.isArray(result.artifacts)
          &&result.artifacts.some(actual=>actual.path===file.path&&actual.sha256===file.sha256&&actual.bytes===file.bytes);
      })());
  });
}

/**
 * The system's original Agents must perform tests and publish their acceptance matrix first.
 * The independent reviewer reads frozen outputs and those receipts. This broker never
 * runs missing browser/code/source checks on behalf of QA, fact_checker or risk.
 */
export class TeacherAcceptanceBroker {
  readonly root:string;
  private readonly requests:string;
  private readonly replies:string;
  private readonly timeoutMs:number;
  private readonly pollMs:number;
  constructor(root:string,private readonly options:TeacherAcceptanceOptions={}) {
    this.root=resolve(root);assertArtifactPathNoLinks(this.root);
    this.requests=join(this.root,'requests');this.replies=join(this.root,'replies');
    for(const path of [this.requests,this.replies,join(this.root,'attempts')]){assertArtifactPathNoLinks(path);mkdirSync(path,{recursive:true});}
    this.timeoutMs=options.timeoutMs??600000;this.pollMs=options.pollIntervalMs??500;
    if(!Number.isSafeInteger(this.timeoutMs)||this.timeoutMs<10||this.timeoutMs>3600000
        ||!Number.isSafeInteger(this.pollMs)||this.pollMs<10||this.pollMs>60000)throw new Error('Invalid independent acceptance wait limit');
  }
  private path(directory:string,id:string,extension='.json') {const path=join(directory,safeId(id)+extension);assertArtifactPathNoLinks(path);return path;}
  private immutable(path:string,text:string) {
    assertArtifactPathNoLinks(path);if(existsSync(path))throw new Error('Acceptance evidence already exists; replacement refused');
    const temporary=path+'.'+randomUUID()+'.tmp';
    try{writeFileSync(temporary,text,{flag:'wx',mode:0o600});if(existsSync(path))throw new Error('Acceptance evidence already exists');renameSync(temporary,path);}
    finally{if(existsSync(temporary))unlinkSync(temporary);}
  }
  private locked<T>(id:string,fn:()=>T):T {
    const path=this.path(this.requests,id,'.lock');const fd=openSync(path,'wx',0o600);
    try{return fn();}finally{closeSync(fd);unlinkSync(path);}
  }
  private readRequest(id:string) {
    const text=readFileSync(this.path(this.requests,id),'utf8');const sha256=readFileSync(this.path(this.requests,id,'.sha256'),'utf8').trim();
    if(hash(text)!==sha256)throw new Error('Frozen acceptance request changed');
    const request=JSON.parse(text) as AcceptanceAuditRequest;
    if(request.schemaVersion!==1||request.id!==id||!roles[request.scenarioId]||!['task-1','task-2'].includes(request.stageId)
        ||!Array.isArray(request.requirements)||!Array.isArray(request.artifacts)||!Array.isArray(request.receipts)
        ||snapshotHash(request.artifacts)!==request.snapshotSha256||hash(encoded(request.receipts))!==request.receiptSha256)throw new Error('Invalid frozen acceptance request');
    const artifacts=new ArtifactWorkspace(request.snapshotRoot).list();
    if(!sameArtifacts(artifacts,request.artifacts))throw new Error('Frozen acceptance snapshot changed');
    return {request,sha256};
  }
  private readReply(request:AcceptanceAuditRequest,sha256:string) {
    const path=this.path(this.replies,request.id);if(!existsSync(path))return undefined;
    const value=JSON.parse(readFileSync(path,'utf8')) as AcceptanceAuditReply;
    if(value.schemaVersion!==1||value.id!==request.id||value.requestSha256!==sha256||value.snapshotSha256!==request.snapshotSha256
        ||typeof value.reviewer!=='string'||!value.reviewer.trim()||!Number.isFinite(Date.parse(value.reviewedAt))
        ||!Array.isArray(value.checks)||evidenceErrors(value.checks,request.requirements,request.artifacts,request.receipts).length
        ||value.checks.some(check=>check.snapshotSha256!==request.snapshotSha256)
        ||!deliveryManifestValid(request,value.checks,value.requiredDeliveryPaths))throw new Error('Independent acceptance reply has missing checks, bad evidence or stale hashes');
    return value;
  }
  pending():AcceptanceAuditRequest[] {
    return readdirSync(this.requests).filter(name=>name.endsWith('.json')).flatMap(name=>{
      const id=name.slice(0,-5);if(existsSync(this.path(this.requests,id,'.lock')))return [];
      const {request,sha256}=this.readRequest(id);
      if(existsSync(this.path(this.requests,id,'.terminal'))||Date.parse(request.expiresAt)<=Date.now()||this.readReply(request,sha256))return [];
      return [request];
    }).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
  }
  /** Record an independent reading of already executed Agent evidence. No tests are performed here. */
  answer(id:string,checks:readonly IndependentAcceptanceCheck[],reviewer:string,requiredDeliveryPaths?:string[]):AcceptanceAuditReply {
    return this.locked(id,()=>{
      const {request,sha256}=this.readRequest(id);
      if(typeof reviewer!=='string'||!reviewer.trim()||reviewer.length>300||!Array.isArray(checks)
          ||evidenceErrors(checks,request.requirements,request.artifacts,request.receipts).length
          ||checks.some(check=>check.snapshotSha256!==request.snapshotSha256)
          ||!deliveryManifestValid(request,checks,requiredDeliveryPaths))throw new Error('Every independent requirement check needs current snapshot SHA, actual evidence and required final delivery manifest coverage');
      const existing=this.readReply(request,sha256);
      if(existing){if(encoded(existing.checks)!==encoded(checks)||existing.reviewer!==reviewer||encoded(existing.requiredDeliveryPaths)!==encoded(requiredDeliveryPaths))throw new Error('Independent acceptance already answered differently');return existing;}
      if(existsSync(this.path(this.requests,id,'.terminal'))||Date.parse(request.expiresAt)<=Date.now())throw new Error('Acceptance request cancelled or expired');
      const reply:AcceptanceAuditReply={schemaVersion:1,id,requestSha256:sha256,snapshotSha256:request.snapshotSha256,
        checks:structuredClone([...checks]),reviewer,reviewedAt:new Date().toISOString(),...(requiredDeliveryPaths!==undefined?{requiredDeliveryPaths:structuredClone(requiredDeliveryPaths)}:{})};
      this.immutable(this.path(this.replies,id),encoded(reply));return reply;
    });
  }
  async verifyStage(input:VerifyTeacherStage):Promise<TeacherAcceptanceResult> {
    input.signal?.throwIfAborted();
    const requirements=currentRequirements(input.scenarioId,input.stageId);
    const suffix=relative(input.workspace.root,this.root);
    if(!suffix||!isAbsolute(suffix)&&suffix!=='..'&&!suffix.startsWith('../')&&!suffix.startsWith('..\\'))throw new Error('Independent acceptance state must be outside Agent/public workspace');
    const artifacts=input.workspace.list();const id='audit-'+randomUUID();
    const attemptRoot=join(this.root,'attempts',id);mkdirSync(attemptRoot,{recursive:true});
    const evidenceFile=join(attemptRoot,'result.json');
    const missing=missingAgentTestActions(input.scenarioId,input.stageId,input.receipts);
    const reasons:string[]=[...missing];
    if(encoded(input.requirements)!==encoded(requirements))reasons.push('Acceptance input must include every frozen teacher requirement without replacement.');
    const receiptIds=input.receipts.map(receipt=>receipt.id);
    if(new Set(receiptIds).size!==receiptIds.length)reasons.push('Duplicate execution receipt IDs cannot establish evidence.');
    const currentReceipts=input.receipts.filter(receipt=>receipt.stageId===input.stageId&&roles[input.scenarioId].includes(receipt.agentId));
    for(const role of roles[input.scenarioId])if(!input.accepted.some(work=>work.order.owner===role&&(work.evidence.length
      ||work.receiptIds?.some(id=>currentReceipts.some(receipt=>receipt.id===id&&receipt.agentId===role&&receipt.orderId===work.order.id
        &&['work','review','help'].includes(receipt.mode)&&receiptSucceeded(receipt))))))reasons.push('Missing accepted original role work '+role);
    if(input.accepted.some(work=>work.evidence.some(file=>!artifacts.some(actual=>actual.path===file.path&&actual.sha256===file.sha256&&actual.bytes===file.bytes))))reasons.push('Accepted artifacts changed or are missing.');
    const matrixPath='acceptance/'+input.stageId+'.json';const matrixArtifact=artifacts.find(file=>file.path===matrixPath);
    let matrix:AgentAcceptanceMatrix|undefined;
    if(!matrixArtifact)reasons.push('System validation role must publish '+matrixPath+' after executing its checks.');
    else {
      try{matrix=JSON.parse(input.workspace.read(matrixPath)) as AgentAcceptanceMatrix;}catch{reasons.push('Agent acceptance matrix is not valid JSON.');}
      const authors=input.scenarioId==='software'?['qa']:input.scenarioId==='newsroom'?['fact_checker']:input.stageId==='task-1'?['risk']:[...roles.fund];
      if(!matrix||matrix.schemaVersion!==1||matrix.scenarioId!==input.scenarioId||matrix.stageId!==input.stageId||!authors.includes(matrix.author)||!Array.isArray(matrix.checks))reasons.push('Agent matrix has an incorrect original author, scenario, stage or schema.');
      else {
        reasons.push(...evidenceErrors(matrix.checks,requirements,artifacts,currentReceipts));
        const published=currentReceipts.some(receipt=>receipt.agentId===matrix!.author&&receipt.toolName==='publish_artifacts'&&!receipt.error
          &&Array.isArray(receiptResult(receipt))&&(receiptResult(receipt) as (ArtifactFile&{owner?:string})[]).some(file=>file.path===matrixPath&&file.sha256===matrixArtifact.sha256&&file.bytes===matrixArtifact.bytes&&file.owner===matrix!.author));
        if(!published)reasons.push('Agent matrix does not match an actual publication by its claimed system role.');
        if(matrix.checks.some(check=>check?.status!=='passed'))reasons.push('System Agent matrix still contains failed or unverified requirements.');
      }
    }
    const failedIds=new Set(Array.isArray(matrix?.checks)?matrix.checks.filter(check=>check?.status==='failed').map(check=>check.id):[]);
    const finish=(checks:AgentAcceptanceCheck[],source:TeacherAcceptanceResult['source'],extra:Partial<TeacherAcceptanceResult>={}):TeacherAcceptanceResult=>{
      const status:AcceptanceStatus=checks.some(check=>check.status==='failed')?'failed':checks.every(check=>check.status==='passed')?'passed':'unverified';
      const result:TeacherAcceptanceResult={passed:status==='passed',status,checks,artifacts,missingAgentTestActions:missing,evidenceFile,source,auditWaitMs:0,...extra};
      this.immutable(evidenceFile,encoded(result));return result;
    };
    if(reasons.length)return finish(requirements.map(requirement=>({id:requirement.id,status:failedIds.has(requirement.id)?'failed':'unverified',
      evidence:matrixArtifact?[matrixPath]:[],message:reasons.join('\n').slice(0,12000)})),'agent-prerequisites', {repairChecks: reasons.every(reason=>reason==='System Agent matrix still contains failed or unverified requirements.') && matrix ? matrix.checks.filter(check=>check.status!=='passed').map(check=>structuredClone(check)) : requirements.map(requirement=>({id:requirement.id,status:'unverified',evidence:matrixArtifact?[matrixPath]:[],message:reasons.join('\n').slice(0,12000)}))});
    const frozen=input.workspace.snapshot(join(attemptRoot,'snapshot'));
    if(!sameArtifacts(artifacts,frozen))throw new Error('Public candidate changed during acceptance snapshot');
    const request:AcceptanceAuditRequest={schemaVersion:1,id,createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+this.timeoutMs).toISOString(),
      scenarioId:input.scenarioId,stageId:input.stageId,requirements,snapshotRoot:join(attemptRoot,'snapshot'),snapshotSha256:snapshotHash(frozen),artifacts:frozen,
      agentMatrix:structuredClone(matrix!),receipts:structuredClone([...currentReceipts]),receiptSha256:hash(encoded(currentReceipts)),accepted:structuredClone([...input.accepted]),...(input.requireDeliveryManifest?{requireDeliveryManifest:true}:{}),
      instructions:'Read the frozen candidate, original requirements, Agent matrix and actual system-Agent receipts. Audit every required claim. Do not run missing tests, browse missing pages or perform application actions for the system Agents. Missing or unsupported evidence is unverified/failed; no automatic approval. Bind every check to this snapshot SHA. For required final delivery manifests, identify every existing deliverable needed for the task in requiredDeliveryPaths; distinguish supporting audit/source evidence. All passed replies require every listed file to have actual matching Agent Git delivery receipts. Return unverified checks to request missing Agent delivery actions; never queue them yourself.'};
    const requestText=encoded(request);const sha256=hash(requestText);
    this.locked(id,()=>{this.immutable(this.path(this.requests,id),requestText);this.immutable(this.path(this.requests,id,'.sha256'),sha256+'\n');});
    const started=performance.now();
    try {
      this.options.onPending?.(structuredClone(request));
      if(this.options.auditor){const response=await this.options.auditor(structuredClone(request),input.signal);this.answer(id,response.checks,response.reviewer,response.requiredDeliveryPaths);}
      for(;;) {
        input.signal?.throwIfAborted();const current=this.readRequest(id);if(current.sha256!==sha256)throw new Error('Frozen acceptance request changed');
        const reply=this.readReply(request,sha256);
        if(reply) {
          if(!sameArtifacts(input.workspace.list(),artifacts))throw new Error('Published files changed while independent acceptance was pending');
          this.immutable(this.path(this.requests,id,'.terminal'),encoded({status:'reviewed',at:new Date().toISOString(),requestSha256:sha256}));
          return finish(reply.checks,'independent-audit',{auditId:id,snapshotSha256:request.snapshotSha256,auditWaitMs:performance.now()-started,...(reply.requiredDeliveryPaths!==undefined?{requiredDeliveryPaths:reply.requiredDeliveryPaths}:{})});
        }
        const remaining=Date.parse(request.expiresAt)-Date.now();if(remaining<=0)throw new Error('Independent acceptance timed out without a judgment');
        await delay(Math.min(this.pollMs,remaining),undefined,{signal:input.signal});
      }
    } catch(error) {
      if(!existsSync(this.path(this.requests,id,'.terminal')))this.immutable(this.path(this.requests,id,'.terminal'),encoded({status:input.signal?.aborted?'cancelled':'failed',at:new Date().toISOString(),requestSha256:sha256}));
      if(input.signal?.aborted)throw error;
      return finish(requirements.map(requirement=>({id:requirement.id,status:'unverified',evidence:[],message:error instanceof Error?error.message:'Independent acceptance failed'})),
        'independent-audit',{auditId:id,snapshotSha256:request.snapshotSha256,auditWaitMs:performance.now()-started});
    }
  }
}
