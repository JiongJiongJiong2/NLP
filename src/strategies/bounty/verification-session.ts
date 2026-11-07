import { generateKeyPairSync, randomUUID, sign, verify, createPublicKey } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { Value } from '@sinclair/typebox/value';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import type { EmitEvent, ResourceAccount, WorkUnitAuthority, WorkUnitReceipt } from '../../core/contracts.js';
import { ArtifactService } from '../../services/artifacts.js';
import { contentHash } from '../../services/workspaces.js';
import { BountyLedger } from './ledger.js';
import { ObservationSchema, QuestionSchema, ResponseSchema, YieldSchema, verificationVersion, type RuleQuestion, type ObservationRequest } from './verification-protocol.js';

type Assignment={id:string;actor:string;workUnitId:string;targetHash:string;question:RuleQuestion;self:boolean;expiresAt:number;cancelled:boolean};
export type ObservationDelivery={version:string;id:string;rootTaskId:string;contractId:string;actor:string;workUnitId:string;targetHash:string;
  status:ObservationRequest['status'];ruleId:string;ruleBasis:string;basisSource:'agent_interpretation_of_public_spec';summary:string;
  checks:ReturnType<ArtifactService['sharedCheckRecord']>[];deliveredAt:string;semanticVerdict:'not_evaluated';reward:0};
const unsigned=(r:WorkUnitReceipt)=>{const{signature:_,...x}=r;return JSON.stringify(Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))));};
export function verifyWorkUnitSignature(r:WorkUnitReceipt,publicKey:string){try{return r.version===1&&verify(null,Buffer.from(unsigned(r)),createPublicKey(publicKey),Buffer.from(r.signature,'base64'));}catch{return false;}}

/** Lightweight observations, independently completed from SOLVE/CHALLENGE correctness settlement. */
export class VerificationSession implements WorkUnitAuthority {
  readonly ledger:BountyLedger;
  readonly publicKey:string;
  readonly deliveries:ObservationDelivery[]=[];
  readonly responses:Record<string,unknown>[]=[];
  private keys=generateKeyPairSync('ed25519');
  private completions=new Map<string,{receipt:WorkUnitReceipt;answer:string}>();
  private assignments=new Map<string,Assignment>();
  private yields=new Map<string,{expectedHash:string;intent:string;question:RuleQuestion}>();
  private fingerprints=new Map<string,string>();
  private directory:string;
  constructor(readonly owner:string,readonly agents:readonly string[],readonly service:ArtifactService,readonly emit:EmitEvent,
    directory:string,readonly ruleIds:readonly string[],readonly clock=()=>Date.now()){
    this.ledger=new BountyLedger(agents,{clock});this.directory=join(directory,'verification');mkdirSync(this.directory,{recursive:true});
    this.publicKey=this.keys.publicKey.export({type:'spki',format:'pem'}).toString();
  }
  private mint(actor:string,workUnitId:string,kind:string,payload:unknown){
    const answer=JSON.stringify(payload),old=this.completions.get(workUnitId);
    if(old){if(old.receipt.actor!==actor||old.answer!==answer)throw new Error('WORK_UNIT_COMPLETION_CONFLICT');return old;}
    const body={version:1 as const,id:randomUUID(),rootTaskId:this.service.rootTaskId,workUnitId,actor,kind,payloadHash:contentHash(answer),issuedAt:new Date(this.clock()).toISOString()};
    const receipt={...body,signature:sign(null,Buffer.from(unsigned({...body,signature:''})),this.keys.privateKey).toString('base64')};
    writeFileSync(join(this.directory,`${receipt.id}.json`),JSON.stringify({receipt,payload},null,2)+'\n',{flag:'wx'});
    const result={receipt,answer};this.completions.set(workUnitId,result);return result;
  }
  completionFor(actor:string,workUnitId:string){const x=this.completions.get(workUnitId);return x?.receipt.actor===actor?structuredClone(x):undefined;}
  verifyWorkUnit(receipt:WorkUnitReceipt,expected:{rootTaskId:string;workUnitId:string;actor:string}){
    const value=this.completions.get(expected.workUnitId);
    return !!value&&isDeepStrictEqual(value.receipt,receipt)&&receipt.rootTaskId===expected.rootTaskId&&receipt.actor===expected.actor
      &&receipt.workUnitId===expected.workUnitId&&contentHash(value.answer)===receipt.payloadHash&&verifyWorkUnitSignature(receipt,this.publicKey);
  }
  yieldFor(id:string){return structuredClone(this.yields.get(id));}
  private validateQuestion(q:RuleQuestion){if(!Value.Check(QuestionSchema,q)||!this.ruleIds.includes(q.ruleId))throw new Error('UNKNOWN_PUBLIC_RULE_OR_QUESTION');}
  yieldWork(actor:string,workUnitId:string,p:unknown,signal?:AbortSignal){
    if(signal?.aborted)throw new Error('YIELD_CANCELLED');if(actor!==this.owner||!Value.Check(YieldSchema,p))throw new Error('YIELD_SCOPE_OR_SCHEMA');this.validateQuestion(p.question);
    if(contentHash(this.service.files.read(actor))!==p.expectedHash)throw new Error('YIELD_STALE_HASH');
    if(this.service.receiptFor(workUnitId))throw new Error('ROOT_ALREADY_SUBMITTED');
    const existing=this.yields.get(workUnitId);if(existing){if(!isDeepStrictEqual(existing,p))throw new Error('YIELD_REPLAY_CONFLICT');return this.completionFor(actor,workUnitId)!;}
    this.yields.set(workUnitId,structuredClone(p));const done=this.mint(actor,workUnitId,'yield',p);
    this.emit('member.bounty.verification.owner_yielded',{...p,workUnitId,receipt:done.receipt,rootCompleted:false},{agentId:actor,taskId:workUnitId});return done;
  }
  post(q:RuleQuestion,expectedHash:string){
    this.validateQuestion(q);if(contentHash(this.service.files.read(this.owner))!==expectedHash)throw new Error('REQUEST_STALE_HASH');
    const published=this.service.files.export(this.owner);
    const row=this.ledger.post(this.owner,{id:`verify-${randomUUID()}`,kind:'VERIFY',description:q.question,acceptanceSpec:'Deliver authentic shared version-bound check observations; no semantic verdict or reward.',target:{id:'candidate',revision:1,artifactHash:expectedHash}});
    this.emit('member.bounty.verification.posted',{version:verificationVersion,bounty:row,question:q,published});return row;
  }
  async assign(id:string,actor:string,workUnitId:string,q:RuleQuestion,leaseMs:number,signal?:AbortSignal){
    if(signal?.aborted)throw new Error('ASSIGNMENT_CANCELLED');const row=this.ledger.get(id);this.ledger.claim(actor,id,row.version,leaseMs);
    const assigned=this.ledger.get(id),ref=`sha256:${assigned.target.artifactHash}`;
    await this.service.import(actor,ref,'Exact version for read-only rule verification',signal);
    this.addAssignment({id,actor,workUnitId,targetHash:row.target.artifactHash,question:q,self:false,expiresAt:assigned.lease!.expiresAt,cancelled:false});
    this.emit('member.bounty.verification.claimed',{contractId:id,actor,workUnitId,targetHash:row.target.artifactHash,question:q});
  }
  assignSelf(workUnitId:string,q:RuleQuestion,leaseMs:number){
    this.validateQuestion(q);const a={id:`self-${randomUUID()}`,actor:this.owner,workUnitId,targetHash:contentHash(this.service.files.read(this.owner)),question:q,self:true,expiresAt:this.clock()+leaseMs,cancelled:false};
    this.addAssignment(a);this.emit('member.bounty.verification.self_started',{...a});return a.id;
  }
  private active(a:Assignment){
    if(a.cancelled||this.clock()>=a.expiresAt)throw new Error('VERIFICATION_LEASE_EXPIRED_OR_CANCELLED');
    if(!a.self){const row=this.ledger.get(a.id);if(row.claimant!==a.actor||row.status!=='claimed'||row.target.artifactHash!==a.targetHash)throw new Error('VERIFICATION_ASSIGNMENT_STALE');}
    if(contentHash(this.service.files.read(a.actor))!==a.targetHash)throw new Error('VERIFICATION_WORKSPACE_CHANGED');
  }
  private addAssignment(a:Assignment){
    if(this.assignments.has(a.workUnitId))throw new Error('ASSIGNMENT_REUSED');this.assignments.set(a.workUnitId,a);
    this.service.grant({actor:a.actor,workUnitId:a.workUnitId,scope:'work',goalId:a.id,baseHash:a.targetHash,authorize:()=>this.active(a)});
  }
  assignment(workUnitId:string){return structuredClone(this.assignments.get(workUnitId));}
  deliver(actor:string,workUnitId:string,p:unknown,signal?:AbortSignal){
    if(signal?.aborted)throw new Error('OBSERVATION_CANCELLED');if(!Value.Check(ObservationSchema,p))throw new Error('OBSERVATION_SCHEMA_INVALID');
    const a=this.assignments.get(workUnitId);if(!a||a.actor!==actor||a.id!==p.contractId||a.targetHash!==p.expectedHash)throw new Error('OBSERVATION_SCOPE_DENIED');
    const fingerprint=contentHash(JSON.stringify(p));const prior=this.fingerprints.get(workUnitId);
    if(prior){if(prior!==fingerprint)throw new Error('OBSERVATION_REPLAY_CONFLICT');return this.completionFor(actor,workUnitId)!;}
    this.active(a);if(p.ruleId!==a.question.ruleId)throw new Error('OBSERVATION_RULE_MISMATCH');
    if(p.status!=='insufficient_information'&&!p.checkIds.length)throw new Error('OBSERVATION_REQUIRES_CHECK');
    const checks=p.checkIds.map(id=>this.service.sharedCheckRecord(id,{actor,workUnitId,artifactHash:a.targetHash},signal));
    const report:ObservationDelivery={version:verificationVersion,id:randomUUID(),rootTaskId:this.service.rootTaskId,contractId:a.id,actor,workUnitId,targetHash:a.targetHash,
      status:p.status,ruleId:p.ruleId,ruleBasis:p.ruleBasis,basisSource:'agent_interpretation_of_public_spec',summary:p.summary,checks,deliveredAt:new Date(this.clock()).toISOString(),semanticVerdict:'not_evaluated',reward:0};
    const done=this.mint(actor,workUnitId,'observation',report);
    if(!a.self){const row=this.ledger.get(a.id);this.ledger.submit(actor,a.id,row.version,row.lease!.token,{evidenceRef:done.receipt.id,evidenceHash:done.receipt.payloadHash,reproduction:'Service-recorded input and actual output in shared checks',target:row.target});const submitted=this.ledger.get(a.id);this.ledger.completeVerification(a.id,submitted.version,done.receipt.payloadHash);}
    this.deliveries.push(report);this.fingerprints.set(workUnitId,fingerprint);
    this.emit('member.bounty.verification.delivered',{report,receipt:done.receipt,ownerHash:contentHash(this.service.files.read(this.owner)),ownerChanged:contentHash(this.service.files.read(this.owner))!==a.targetHash,rootCompleted:false});return done;
  }
  evidenceForOwner(){const hash=contentHash(this.service.files.read(this.owner));return this.deliveries.map(d=>({...structuredClone(d),current:d.targetHash===hash}));}
  requireOwnerResponses(){if(this.deliveries.some(d=>!this.responses.some(r=>r.deliveryId===d.id)))throw new Error('OWNER_OBSERVATION_RESPONSE_REQUIRED');}
  respond(actor:string,workUnitId:string,p:unknown,signal?:AbortSignal){
    if(signal?.aborted)throw new Error('RESPONSE_CANCELLED');if(actor!==this.owner||!Value.Check(ResponseSchema,p))throw new Error('RESPONSE_SCOPE_OR_SCHEMA');
    const d=this.deliveries.find(d=>d.id===p.deliveryId);if(!d)throw new Error('UNKNOWN_DELIVERY');const current=contentHash(this.service.files.read(actor));if(p.expectedHash!==current)throw new Error('RESPONSE_STALE_HASH');
    const rechecks=(p.recheckIds??[]).map(id=>this.service.sharedCheckRecord(id,{actor,workUnitId,artifactHash:current},signal));
    if(p.action==='adopt'&&d.targetHash!==current&&(!rechecks.length||!d.checks.every(c=>c.cases.every((old:any)=>rechecks.some(c=>c.cases.some((now:any)=>isDeepStrictEqual(now.input,old.input)))))))throw new Error('STALE_DELIVERY_REQUIRES_CURRENT_RECHECK');
    const value={...p,actor,workUnitId,targetHash:d.targetHash,currentHash:current,current:d.targetHash===current,rechecks};
    const old=this.responses.find(r=>r.workUnitId===workUnitId&&r.deliveryId===p.deliveryId);if(old){if(!isDeepStrictEqual(old,value))throw new Error('RESPONSE_REPLAY_CONFLICT');return old;}
    this.responses.push(value);this.emit('member.bounty.verification.owner_response',value);return value;
  }
  ownerTools(actor:string,workUnitId:string):AgentTool[]{
    const make=(name:string,parameters:any,description:string,fn:(p:unknown,s?:AbortSignal)=>unknown):AgentTool=>({name,label:name,parameters,description,execute:async(_id,p,s)=>({content:[{type:'text',text:JSON.stringify(fn(p,s))}],details:{}})});
    return[make('yield_work',YieldSchema,'End this work round with your CURRENT draft and one question. intent=request_check asks a peer; self_check checks yourself; continue or stop remain valid. No root submission occurs.',(p,s)=>this.yieldWork(actor,workUnitId,p,s)),
      make('respond_to_observation',ResponseSchema,'Record your own adopt/reject/retain/uncertain decision about a delivered observation. Expected values from another agent are hypotheses. Stale observations require your current-version recheck before adoption.',(p,s)=>this.respond(actor,workUnitId,p,s))];
  }
  inspectionTools(actor:string,workUnitId:string,budget:ResourceAccount):AgentTool[]{
    const a=this.assignments.get(workUnitId);if(!a||a.actor!==actor)throw new Error('INSPECTION_SCOPE_DENIED');
    const readonly=this.service.tools(actor,workUnitId,budget).filter(t=>['get_state','run_checks'].includes(t.name));
    return [...readonly,{name:'return_observation',label:'return_observation',parameters:ObservationSchema,
      description:'Finish this rule verification once. Reference only your explicitly shared service check IDs; actual outputs are read from the service, never supplied by you. Non-reproduction and insufficient information can complete normally. This is not program submission, correctness certification or a reward.',
      execute:async(_id,p,s)=>({content:[{type:'text',text:JSON.stringify(this.deliver(actor,workUnitId,p,s))}],details:{}})}];
  }
  cancel(workUnitId:string,reason:string){const a=this.assignments.get(workUnitId);if(!a)return;a.cancelled=true;if(!a.self){const row=this.ledger.get(a.id);if(['open','claimed','submitted'].includes(row.status))this.ledger.cancel(a.id,row.version,reason);}this.emit('member.bounty.verification.cancelled',{contractId:a.id,actor:a.actor,reason});}
  close(){for(const a of this.assignments.values())if(!this.completions.has(a.workUnitId))this.cancel(a.workUnitId,'Root work ended');for(const row of this.ledger.board())if(['open','claimed','submitted'].includes(row.status))this.ledger.cancel(row.id,row.version,'Root work ended');this.emit('member.bounty.verification.closed',{board:this.ledger.board(),credits:this.ledger.credits()});}
}
