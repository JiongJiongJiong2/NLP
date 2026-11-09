import { Type } from '@sinclair/typebox';
import { generateKeyPairSync, sign, randomUUID } from 'node:crypto';
import type { WorkUnitReceipt } from '../../../core/contracts.js';
import { verifyReceipt } from './session.js';
import { TextEvidenceSession } from './session.js';
import { EndSchema, canonical, digest, parse, ProgressSchema, ResponseSchema, ReturnSchema, type EvidenceRequest, type Progress } from './contracts.js';
import { type GapAccess, type UnresolvedGap } from './policy-v2.js';

export const GapSchema=Type.Object({
 targetId:Type.String({minLength:1,maxLength:120}),question:Type.String({minLength:1,maxLength:2000}),helperId:Type.String({minLength:1,maxLength:120}),
 judgment:Type.Union(['supported','refuted','insufficient','unknown'].map(x=>Type.Literal(x))),
 kind:Type.Union(['missing_premise','source_conflict','search_exhausted'].map(x=>Type.Literal(x))),
 accessIds:Type.Array(Type.String({minLength:1,maxLength:120}),{minItems:1,maxItems:12,uniqueItems:true}),
 knownPremise:Type.Optional(Type.String({minLength:1,maxLength:1600})),missingRelation:Type.Optional(Type.String({minLength:1,maxLength:1600}))
},{additionalProperties:false});
export const EndV2Schema=Type.Object({...EndSchema.properties,gap:Type.Optional(GapSchema)},{additionalProperties:false});
export type CheckpointV2={version:'need-evidence-checkpoint-v2';taskSha256:string;corpusSha256:string;owner:string;
 accesses:ReturnType<TextEvidenceSession['audit']>['accesses'];progress:Progress|null;
 action:ReturnType<TextEvidenceSession['actionFor']>|null;gap:UnresolvedGap|null;bindings:GapAccess[];
 semanticSha256:string;continuity:'bounded-public-state-reset'};

/** v1 remains sealed. v2 reuses its signed provenance service with stricter projections. */
export class EvidenceSessionV2 extends TextEvidenceSession {
 /** Only the explicit single-agent blind-review strategy may register this owner work unit. */
 allowOwnerBlindReview=false;
 private refusalKeys=generateKeyPairSync('ed25519');
 private refusals=new Map<string,{receipt:WorkUnitReceipt;answer:string}>();
 private bindings:GapAccess[]=[];
 private gaps=new Map<string,UnresolvedGap>();
 private importedGap:UnresolvedGap|null=null;
 private importedAction:CheckpointV2['action']=null;
 private states=new Map<string,{actor:string;kind:string;active:boolean}>();
 private responsesV2=new Map<string,{hash:string;result:unknown}>();
 private deliveriesV2=new Map<string,{hash:string;actor:string;unit:string;result:ReturnType<TextEvidenceSession['deliver']>}>();
 override register(id:string,actor:string,kind:'research'|'helper'|'final'|'decision',request?:EvidenceRequest){
  if(kind==='helper'&&actor===this.owner&&!this.allowOwnerBlindReview)throw new Error('V2_BLIND_REVIEW_REQUIRES_SEPARATE_ROLE_STATE');
  super.register(id,actor,kind,request);this.states.set(id,{actor,kind,active:true});
 }
 override cancel(id:string,reason:string){super.cancel(id,reason);const state=this.states.get(id);if(state)state.active=false;}
 private assertActive(actor:string,id:string,signal?:AbortSignal){
  const state=this.states.get(id);
  if(signal?.aborted||this.audit().closed||!state?.active||state.actor!==actor)throw new Error('V2_UNIT_SCOPE_OR_CANCELLED');
 }
 searchFor(actor:string,id:string,targetId:string,query:string,offset:number,signal?:AbortSignal){
  this.checkTarget(targetId);const result=super.search(actor,id,query,offset,signal);
  if(actor===this.owner&&this.states.get(id)?.kind!=='helper')this.bindings.push({id:result.queryId,kind:'search',targetId,query,resultCount:result.total});return result;
 }
 readFor(actor:string,id:string,targetId:string,refs:{docId:string;passageId:string}[],signal?:AbortSignal){
  this.checkTarget(targetId);const result=super.read(actor,id,refs,signal);
  if(actor===this.owner&&this.states.get(id)?.kind!=='helper')this.bindings.push({id:result.queryId,kind:'read',targetId,sourceIds:[...new Set(result.passages.map(p=>p.sourceId))]});return result;
 }
 private checkTarget(id:string){if(!this.task.targets.some(t=>t.id===id))throw new Error('UNKNOWN_TARGET');}
 endV2(actor:string,id:string,input:unknown,signal?:AbortSignal){
  const value=parse(EndV2Schema,input),{gap,...action}=value;
  if(action.action==='request_peer'&&(!gap||gap.targetId!==action.targetId||gap.question!==action.question))throw new Error('V2_GAP_REQUIRED');
  if(gap){
   parse(GapSchema,gap);this.checkTarget(gap.targetId);
   if(!this.agents.includes(gap.helperId)||gap.helperId===this.owner)throw new Error('V2_HELPER_NOT_REGISTERED');
   if(gap.accessIds.some(q=>!this.bindings.some(a=>a.id===q&&(a.targetId===gap.targetId||gap.kind!=='search_exhausted'&&a.kind==='read'))))throw new Error('V2_GAP_ACCESS_NOT_BOUND');
   if(gap.kind==='source_conflict'){
    const reads=this.audit().accesses.filter(a=>gap.accessIds.includes(a.id)&&a.actor===this.owner&&a.kind==='read');
    const sources=new Set(reads.flatMap(a=>a.data.passages.map((p:any)=>p.sourceId)));
    if(sources.size<2)throw new Error('V2_CONFLICT_NEEDS_DISTINCT_SOURCES');
   }
  }
  const done=super.end(actor,id,action,signal);if(gap)this.gaps.set(id,structuredClone(gap as UnresolvedGap));return done;
 }
 gapFor(id:string){return structuredClone(this.gaps.get(id));}
 accessBindings(){return structuredClone(this.bindings);}
 decline(actor:string,id:string,reason:string,signal?:AbortSignal){
  this.assertActive(actor,id,signal);
  const old=this.refusals.get(id);
  if(old){if(old.receipt.actor!==actor||old.answer!==JSON.stringify({status:'declined',reason}))throw new Error('V2_CONFLICTING_DECLINE_REPLAY');return structuredClone(old);}
  if(this.states.get(id)?.kind!=='helper'||!reason.trim()||reason.length>1600||this.completionFor(actor,id))throw new Error('V2_REFUSAL_SCOPE');
  const answer=JSON.stringify({status:'declined',reason}),body={version:1 as const,id:randomUUID(),rootTaskId:this.task.id,workUnitId:id,actor,
   kind:'text-evidence-declined-v2',payloadHash:digest(answer),issuedAt:new Date().toISOString()};
  const result={receipt:{...body,signature:sign(null,Buffer.from(canonical(body)),this.refusalKeys.privateKey).toString('base64')},answer};
  this.refusals.set(id,result);this.emit('member.bounty.text_evidence_v2.declined',{actor,workUnitId:id,reason,receipt:result.receipt});return structuredClone(result);
 }
 override deliver(actor:string,id:string,input:unknown,signal?:AbortSignal){
  this.assertActive(actor,id,signal);const value=parse(ReturnSchema,input),hash=digest(canonical(value)),old=this.deliveriesV2.get(value.requestId);
  if(this.refusals.has(id))throw new Error('V2_DECLINED_UNIT_CANNOT_DELIVER');
  if(old){
   if(old.actor!==actor||old.unit!==id)throw new Error('V2_DELIVERY_REPLAY_SCOPE');
   if(old.hash!==hash)throw new Error('V2_CONFLICTING_DELIVERY_REPLAY');return structuredClone(old.result);
  }
  const result=super.deliver(actor,id,value,signal);this.deliveriesV2.set(value.requestId,{hash,actor,unit:id,result});return result;
 }
 override completionFor(actor:string,id:string){const refusal=this.refusals.get(id);return refusal?.receipt.actor===actor?structuredClone(refusal):super.completionFor(actor,id);}
 override verifyWorkUnit(r:WorkUnitReceipt,e:{rootTaskId:string;workUnitId:string;actor:string}){
  const refusal=this.refusals.get(e.workUnitId);
  if(!refusal)return super.verifyWorkUnit(r,e);
  return r.rootTaskId===e.rootTaskId&&r.actor===e.actor&&canonical(r)===canonical(refusal.receipt)&&r.payloadHash===digest(refusal.answer)&&
   verifyReceipt(r,this.refusalKeys.publicKey.export({type:'spki',format:'pem'}).toString());
 }
 override respond(actor:string,id:string,input:unknown,signal?:AbortSignal){
  this.assertActive(actor,id,signal);const p=parse(ResponseSchema,input);
  if(actor!==this.owner||this.states.get(id)?.kind==='helper')throw new Error('OWNER_REQUIRED');
  const old=this.responsesV2.get(p.deliveryId),hash=digest(canonical(p));
  if(old){if(old.hash!==hash)throw new Error('V2_CONFLICTING_RESPONSE_REPLAY');return structuredClone(old.result) as any;}
  const result=super.respond(actor,id,p,signal);this.responsesV2.set(p.deliveryId,{hash,result});return result;
 }
 override packet(actor:string,kind:'research'|'helper'|'final'|'decision',request?:EvidenceRequest){
  const p=super.packet(actor,kind,request);
  // Replay latency is audit metadata, not an observation available to the reasoning policy.
  p.ownRecentAccesses=this.audit().accesses.filter(a=>a.actor===actor&&this.states.get(a.workUnitId)?.kind!=='helper').slice(-12).map(a=>({...a,elapsedMs:0}));
  // A blind reviewer has no owner state even when someone accidentally passes owner identity.
  if(kind==='helper'||kind==='decision'){p.privateProgress=null;p.ownRecentAccesses=[];p.deliveries=[];p.responses=[];}
  const blind=kind==='helper'||kind==='decision';
  return {...p,accessBindings:blind?[]:this.accessBindings(),unresolvedGap:blind?null:[...this.gaps.values()].at(-1)??this.importedGap,
   restoredOwnerAction:blind?null:this.importedAction};
 }
 override save(actor:string,id:string,input:unknown,signal?:AbortSignal){
  if(this.states.get(id)?.kind==='helper')throw new Error('V2_BLIND_REVIEW_CANNOT_EDIT_OWNER_PROGRESS');
  return super.save(actor,id,input,signal);
 }
 override validate(input:unknown){
  const answer=super.validate(input),a=this.audit();
  for(const target of answer.targets)for(const ref of target.evidenceRefs){
   const own=a.accesses.some(x=>x.actor===this.owner&&x.kind==='read'&&this.states.get(x.workUnitId)?.kind!=='helper'&&x.data.passages.some((p:any)=>canonical(p.reference)===canonical(ref)));
   const delivered=a.deliveries.some(d=>d.evidence.some(e=>canonical(e.reference)===canonical(ref)));
   if(!own&&!delivered)throw new Error('V2_BLIND_PRIVATE_READ_NOT_DELIVERED');
  }
  return answer;
 }
 auditV2(){return {...this.audit(),bindings:this.accessBindings(),gaps:[...this.gaps],importedOwnerState:{gap:this.importedGap,action:this.importedAction},refusals:[...this.refusals],
  refusalPublicKey:this.refusalKeys.publicKey.export({type:'spki',format:'pem'}).toString()};}
 neutralRequest(targetId:string,question:string,desired:EvidenceRequest['desired']){
  const request=super.request(targetId,question,desired);
  // Do not send pending judgments or private paraphrases to the blind reviewer.
  return {...request,progress:'Resolve this neutral public evidence question. The owner judgment is withheld.',alreadySeenEvidenceIds:[]};
 }
 exportCheckpoint(unitId:string):CheckpointV2{
  const a=this.audit(),action=this.actionFor(unitId),gap=this.gapFor(unitId);
  if(a.requests.length||a.deliveries.length||a.responses.length||a.accesses.some(x=>x.actor!==this.owner)||!a.units.some(([id,u])=>id===unitId&&u.actor===this.owner&&u.kind==='research'))throw new Error('V2_CHECKPOINT_REQUIRES_OWNER_PREFIX_ONLY');
  const content={version:'need-evidence-checkpoint-v2' as const,taskSha256:digest(canonical(this.task)),corpusSha256:this.corpus.sha256,owner:this.owner,
   accesses:a.accesses,progress:a.privateProgress.find(([actor])=>actor===this.owner)?.[1]??null,
   action:action??null,gap:gap??null,bindings:this.accessBindings(),continuity:'bounded-public-state-reset' as const};
  return {...content,semanticSha256:digest(canonical(content))};
 }
 restoreCheckpoint(checkpoint:CheckpointV2){
  const {semanticSha256,...content}=checkpoint;
  if(semanticSha256!==digest(canonical(content))||checkpoint.version!=='need-evidence-checkpoint-v2'||checkpoint.continuity!=='bounded-public-state-reset'||
   checkpoint.taskSha256!==digest(canonical(this.task))||checkpoint.corpusSha256!==this.corpus.sha256||checkpoint.owner!==this.owner||this.audit().units.length)throw new Error('V2_CHECKPOINT_IDENTITY');
  // Replay retrieval deterministically to verify bytes. No model, no credentials, no copied signing keys.
  this.register('checkpoint-import',this.owner,'research');
  const map=new Map<string,string>();
  for(const old of checkpoint.accesses){
   if(old.actor!==this.owner||old.corpusSha256!==this.corpus.sha256)throw new Error('V2_CHECKPOINT_PRIVATE_ACCESS');
   const binding=checkpoint.bindings.find(b=>b.id===old.id);if(!binding)throw new Error('V2_CHECKPOINT_BINDING');
   const result=old.kind==='search'?this.searchFor(this.owner,'checkpoint-import',binding.targetId,old.data.query,old.data.offset):
    this.readFor(this.owner,'checkpoint-import',binding.targetId,old.data.passages.map((p:any)=>p.reference));
   const {queryId,...data}=result;
   if(canonical(data)!==canonical(old.data))throw new Error('V2_CHECKPOINT_RETRIEVAL_CHANGED');map.set(old.id,queryId);
  }
  if(checkpoint.progress)super.save(this.owner,'checkpoint-import',parse(ProgressSchema,checkpoint.progress));
  const gap=checkpoint.gap?{...checkpoint.gap,accessIds:checkpoint.gap.accessIds.map(id=>{const next=map.get(id);if(!next)throw new Error('V2_CHECKPOINT_GAP');return next;})}:null;
  this.importedGap=gap;this.importedAction=checkpoint.action;
  this.cancel('checkpoint-import','Deterministic import complete; not a model dispatch');
  return {action:checkpoint.action,gap,accessIdMap:Object.fromEntries(map)};
 }
}
