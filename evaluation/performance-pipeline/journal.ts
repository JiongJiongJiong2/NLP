import { mkdirSync, openSync, writeSync, fsyncSync, closeSync, readFileSync, existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { canonical, digest } from '../../src/strategies/bounty/text-evidence/contracts.js';
import type { LogicalRequest, RequestGate } from '../../src/strategies/bounty/performance-pipeline/request-gate.js';
export interface JournalPolicy {
 planSha256:string;mode:'fixture'|'live';logicalLimit:number;httpLimit:number;stageLimits:Record<string,number>;
 attempts:Record<string,{stage:string;maxCalls:number;outputTokens:number|null}>;model:string;baseUrl:string;
 /** Live authority must be validated against a received user approval by the controller. */
 liveAuthorizationSha256?:string;
 actors?:readonly string[];
}
type Row={sequence:number;previousHash:string;kind:string;data:Record<string,any>;hash:string};
const safeId=(value:string)=>/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(value);
const hash=(value:string)=>/^[a-f0-9]{64}$/.test(value);
/** One exclusive writer; synchronous fsynced reservations precede all awaited requests. */
export class RequestJournal {
 private fd:number|undefined;private readonly lockToken:string;private readonly file:string;private readonly lock:string;
 private sequence=0;private previousHash='0'.repeat(64);private closed=false;poisoned=false;
 private logical=0;private http=0;private readonly spent=new Map<string,number>();
 private readonly units=new Map<string,LogicalRequest&{attemptId:string;sent:boolean}>();
 private readonly attempts=new Map<string,{status:string;logical:number;http:number}>();
 private readonly openedStages=new Set<string>();
 constructor(readonly directory:string,readonly policy:JournalPolicy){
  if(!hash(policy.planSha256)||policy.mode==='live'&&!hash(policy.liveAuthorizationSha256??'')||![policy.logicalLimit,policy.httpLimit,...Object.values(policy.stageLimits)].every(x=>Number.isSafeInteger(x)&&x>=0))throw Error('JOURNAL_POLICY');
  mkdirSync(directory,{recursive:true});this.file=join(directory,'requests.jsonl');this.lock=join(directory,'writer.lock.json');
  this.lockToken=JSON.stringify({pid:process.pid,nonce:randomUUID(),planSha256:policy.planSha256});
  const lockFd=openSync(this.lock,'wx',0o600);writeSync(lockFd,this.lockToken);fsyncSync(lockFd);closeSync(lockFd);
  try{
   if(existsSync(this.file)){
    const text=readFileSync(this.file,'utf8');if(text&&!text.endsWith('\n'))throw Error('JOURNAL_TORN_TAIL');
    for(const line of text.split('\n').filter(Boolean)){
     const row:Row=JSON.parse(line),{hash:expected,...body}=row;
     if(row.sequence!==this.sequence+1||row.previousHash!==this.previousHash||digest(canonical(body))!==expected)throw Error('JOURNAL_HASH_CHAIN');
     if(row.sequence===1&&row.kind!=='identity')throw Error('JOURNAL_MISSING_IDENTITY');
     this.apply(row);this.sequence=row.sequence;this.previousHash=row.hash;
    }
   }
   this.fd=openSync(this.file,'a',0o600);
   if(this.sequence===0)this.append('identity',{policySha256:digest(canonical(policy)),planSha256:policy.planSha256,mode:policy.mode});
   for(const [attemptId,state]of this.attempts)if(state.status==='started')this.append('interrupted',{attemptId,reason:'Previous writer ended without a terminal attempt record; no replay permitted.'});
  }catch(error){if(this.fd!==undefined)closeSync(this.fd);if(readFileSync(this.lock,'utf8')===this.lockToken)unlinkSync(this.lock);throw error;}
 }
 private apply(row:Row){
  const d=row.data;
  if(row.kind==='identity'){if(row.sequence!==1||d.policySha256!==digest(canonical(this.policy))||d.planSha256!==this.policy.planSha256||d.mode!==this.policy.mode)throw Error('JOURNAL_IDENTITY');}
  else if(row.kind==='stage_open')this.openedStages.add(d.stage);
  else if(row.kind==='attempt_started'){if(this.attempts.has(d.attemptId))throw Error('JOURNAL_DUPLICATE_ATTEMPT');this.attempts.set(d.attemptId,{status:'started',logical:0,http:0});}
  else if(row.kind==='logical_reserved'){
   this.logical++;this.spent.set(d.stage,(this.spent.get(d.stage)??0)+1);const a=this.attempts.get(d.attemptId);if(!a)throw Error('JOURNAL_UNKNOWN_ATTEMPT');a.logical++;
   if(this.units.has(d.reservationId))throw Error('JOURNAL_DUPLICATE_RESERVATION');this.units.set(d.reservationId,{...d.request,attemptId:d.attemptId,sent:false});
  }else if(row.kind==='http_reserved'){
   const unit=this.units.get(d.reservationId);if(!unit||unit.sent||unit.attemptId!==d.attemptId)throw Error('JOURNAL_HTTP_PAIR');unit.sent=true;this.http++;this.attempts.get(d.attemptId)!.http++;
  }else if(['attempt_ended','interrupted'].includes(row.kind)){const a=this.attempts.get(d.attemptId);if(!a||a.status!=='started')throw Error('JOURNAL_TERMINAL_STATE');a.status=row.kind==='interrupted'?'interrupted':d.status;}
  else throw Error('JOURNAL_EVENT_KIND');
  if(this.logical>this.policy.logicalLimit||this.http>this.policy.httpLimit||[...this.spent].some(([stage,n])=>n>(this.policy.stageLimits[stage]??0)))throw Error('JOURNAL_BUDGET_INTEGRITY');
 }
 private append(kind:string,data:Record<string,any>){
  if(this.fd===undefined||this.closed||this.poisoned)throw Error('JOURNAL_CLOSED_OR_POISONED');
  const body={sequence:this.sequence+1,previousHash:this.previousHash,kind,data:JSON.parse(JSON.stringify(data))},row={...body,hash:digest(canonical(body))};
  const bytes=Buffer.from(JSON.stringify(row)+'\n');
  try{let offset=0;while(offset<bytes.length){const n=writeSync(this.fd,bytes,offset,bytes.length-offset);if(n<=0)throw Error('JOURNAL_WRITE');offset+=n;}fsyncSync(this.fd);this.apply(row);this.sequence=row.sequence;this.previousHash=row.hash;}
  catch(error){this.poisoned=true;throw error;}
 }
 openStage(stage:string,evidenceSha256:string){
  if(!Object.hasOwn(this.policy.stageLimits,stage)||!hash(evidenceSha256))throw Error('STAGE_GATE_EVIDENCE');
  if(!this.openedStages.has(stage))this.append('stage_open',{stage,evidenceSha256});
 }
 beginAttempt(attemptId:string){
  const allowed=this.policy.attempts[attemptId];if(!safeId(attemptId)||!allowed||!this.openedStages.has(allowed.stage))throw Error('ATTEMPT_NOT_PLANNED_OR_GATED');
  if(this.attempts.has(attemptId))throw Error('ATTEMPT_REPLAY_FORBIDDEN');
  this.append('attempt_started',{attemptId,stage:allowed.stage});
 }
 endAttempt(attemptId:string,status:'submitted'|'failed',outputSha256:string){
  if(this.attempts.get(attemptId)?.status!=='started'||!hash(outputSha256))throw Error('ATTEMPT_END_SCOPE');this.append('attempt_ended',{attemptId,status,outputSha256});
 }
 private checkRequest(request:LogicalRequest){
  if(!safeId(request.unitId)||!(this.policy.actors??['owner','researcher','verifier']).includes(request.actor))throw Error('REQUEST_SCOPE');
  if(this.policy.mode==='fixture'){
   if(request.provider==='ust'&&(!request.baseUrl||!['localhost','127.0.0.1','[::1]'].includes(new URL(request.baseUrl).hostname)))throw Error('FIXTURE_NETWORK_FORBIDDEN');
  }else if(request.provider!=='ust'||request.model!==this.policy.model||request.baseUrl!==this.policy.baseUrl)throw Error('AUTHORIZED_DEPLOYMENT_MISMATCH');
 }
 gate(attemptId:string):RequestGate{
  return {reserveLogical:request=>{
   this.checkRequest(request);const allowed=this.policy.attempts[attemptId],state=this.attempts.get(attemptId);
   if(!allowed||state?.status!=='started'||this.closed||this.poisoned)throw Error('REQUEST_ATTEMPT_NOT_ACTIVE');
   if(this.logical>=this.policy.logicalLimit||state.logical>=allowed.maxCalls||(this.spent.get(allowed.stage)??0)>=(this.policy.stageLimits[allowed.stage]??0))throw Error('AUTHORIZED_LOGICAL_BUDGET_EXHAUSTED');
   const reservationId=`L${String(this.logical+1).padStart(7,'0')}`;this.append('logical_reserved',{attemptId,stage:allowed.stage,reservationId,request});return reservationId;
  },reserveHttp:request=>{
   this.checkRequest(request);const allowed=this.policy.attempts[attemptId],state=this.attempts.get(attemptId),unit=this.units.get(request.reservationId);
   if(!allowed||state?.status!=='started'||!unit||unit.attemptId!==attemptId||unit.sent||unit.unitId!==request.unitId||unit.actor!==request.actor)throw Error('HTTP_WITHOUT_MATCHING_RESERVATION');
   const lengthAllowed = allowed.outputTokens === null ? request.maxTokens === undefined
     : typeof request.maxTokens === 'number' && Number.isSafeInteger(request.maxTokens)
       && request.maxTokens >= 1 && request.maxTokens <= allowed.outputTokens;
   if(!hash(request.bodySha256)||!lengthAllowed||request.temperature!==0||request.bodyModel!==request.model)throw Error('HTTP_PARAMETER_BOUNDARY');
   if(this.http>=this.policy.httpLimit||state.http>=allowed.maxCalls)throw Error('AUTHORIZED_HTTP_BUDGET_EXHAUSTED');
   this.append('http_reserved',{attemptId,reservationId:request.reservationId,logicalCall:request.logicalCall,bodySha256:request.bodySha256,maxTokens:request.maxTokens,bodyModel:request.bodyModel});
  }};
 }
 snapshot(){return {logicalReservations:this.logical,httpReservations:this.http,spentByStage:Object.fromEntries(this.spent),attempts:Object.fromEntries([...this.attempts].map(([id,s])=>[id,{...s}])),poisoned:this.poisoned,lastHash:this.previousHash};}
 static recoverStoppedWriter(directory:string,planSha256:string){
  const lock=join(directory,'writer.lock.json');if(!existsSync(lock))return false;
  const recovery=join(directory,'recovery.lock.json'),token=JSON.stringify({pid:process.pid,nonce:randomUUID()}),fd=openSync(recovery,'wx',0o600);
  try{
   writeSync(fd,token);fsyncSync(fd);
   const text=readFileSync(lock,'utf8'),owner=JSON.parse(text);
   if(owner.planSha256!==planSha256||!Number.isSafeInteger(owner.pid)||owner.pid<1)throw Error('WRITER_IDENTITY_UNVERIFIED');
   let stopped=false;try{process.kill(owner.pid,0);}catch(error){if((error as NodeJS.ErrnoException).code==='ESRCH')stopped=true;else throw Error('WRITER_STATE_UNVERIFIED');}
   if(!stopped)throw Error('WRITER_STILL_ALIVE');
   const archive=join(directory,`writer-stopped-${randomUUID()}.json`);
   writeFileSync(archive,JSON.stringify({owner,verifiedStoppedAt:new Date().toISOString(),oldLockSha256:digest(text)})+'\n',{flag:'wx',mode:0o600});
   if(readFileSync(lock,'utf8')!==text)throw Error('WRITER_CHANGED_DURING_RECOVERY');unlinkSync(lock);return true;
  }finally{closeSync(fd);if(existsSync(recovery)&&readFileSync(recovery,'utf8')===token)unlinkSync(recovery);}
 }
 close(){if(this.closed)return;this.closed=true;if(this.fd!==undefined)closeSync(this.fd);if(existsSync(this.lock)&&readFileSync(this.lock,'utf8')===this.lockToken)unlinkSync(this.lock);}
}
