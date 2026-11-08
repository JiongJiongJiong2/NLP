import { existsSync,openSync,writeFileSync,fsyncSync,closeSync,readFileSync } from 'node:fs';
import { join,dirname } from 'node:path';
import { canonical } from '../src/strategies/bounty/text-evidence/contracts.js';
import { decideGap } from '../src/strategies/bounty/text-evidence/policy-v2.js';
import { runEvidenceAttemptV2,validatePrefixEnvelope,type PrefixEnvelopeV2 } from './need-evidence-run.js';
import { loadTextTask } from './adapters/text-evidence.js';
import { exclusiveText,verifyAttempt } from './text-evidence-io.js';
import { freezeJson,readFrozenJson } from './io.js';
import { configV2,hashFileV2,validateLiveBundleV2,authorizedCallsV2 } from './need-evidence-plan.js';
export function durableAppendV2(path:string,record:unknown){const fd=openSync(path,'a');try{writeFileSync(fd,JSON.stringify(record)+'\n');fsyncSync(fd);}finally{closeSync(fd);}}
export class BatchMeterV2 {
 logical=0;http=0;consecutiveFailures=0;
 constructor(readonly path:string,readonly caps:{logicalCalls:number;httpAttempts:number},readonly cancelled:()=>boolean=()=>false){
  if(!Number.isSafeInteger(caps.logicalCalls)||caps.logicalCalls<1||!Number.isSafeInteger(caps.httpAttempts)||caps.httpAttempts<0||caps.httpAttempts>caps.logicalCalls)throw new Error('V2_INVALID_BATCH_CAPS');
 }
 reserve(kind:'logical'|'http',taskId:string,method:string){
  if(this.cancelled())throw new Error('V2_BATCH_STOPPED');
  const spent=kind==='logical'?this.logical:this.http,cap=kind==='logical'?this.caps.logicalCalls:this.caps.httpAttempts;
  if(spent>=cap)throw new Error(`V2_${kind.toUpperCase()}_HARD_CAP`);
  if(kind==='http'&&this.http>=this.logical)throw new Error('V2_HTTP_WITHOUT_LOGICAL_RESERVATION');
  durableAppendV2(this.path,{kind,index:spent+1,taskId,method,at:new Date().toISOString(),refund:false});
  if(kind==='logical')this.logical++;else this.http++;
 }
 observeUnit(failed:boolean){this.consecutiveFailures=failed?this.consecutiveFailures+1:0;return this.consecutiveFailures>=3?'Three consecutive transport-failed work units across batch':null;}
}
export function checkpointEligibilityV2(p:PrefixEnvelopeV2,helpers:readonly string[]){
 validatePrefixEnvelope(p);const cp=p.checkpoint;
 return decideGap({action:cp.action?.action??'continue_self',gap:cp.gap??undefined,accesses:cp.bindings,requests:0,
  targets:[...new Set(cp.bindings.map(b=>b.targetId))],helpers,
  remaining:{calls:20-p.usage.modelCalls,ms:600000-p.elapsedMs,tools:96-p.usage.toolCalls,dispatches:10-p.dispatches}});
}
/** Exactly one execution per stage. No score import or private-label read in this module. */
async function executeBatchV2(bundlePath:string,stageKey:'D'|'E',fixture:boolean,liveOptIn?:string){
 const plans=validateLiveBundleV2(bundlePath),bundleSha256=hashFileV2(bundlePath);
 if(plans.bundle.fixture!==fixture)throw new Error('V2_EXPLICIT_BATCH_MODE_REQUIRED');
 if(!fixture&&liveOptIn!==bundleSha256)throw new Error('V2_NEW_EXPLICIT_BUNDLE_OPT_IN_REQUIRED');
 const root=dirname(bundlePath),stage=plans[stageKey],directory=join(root,stageKey);
 if(!fixture){const eOnly=stageKey==='E'&&existsSync(join(root,'operator-authorization-E.json'));
 const authorization=readFrozenJson(join(root,eOnly?'operator-authorization-E.json':'operator-authorization.json')) as any;
 if(authorization.version!=='need-evidence-user-authorization-v2'||authorization.bundleSha256!==bundleSha256||authorization.approvedBy!=='user'||
  !authorization.explicitUserText?.trim()||!authorization.stages.includes(stageKey)||authorization.priorBalanceTransferred!==false||
  authorization.logicalCalls!==authorizedCallsV2(authorization.stages)||authorization.httpAttempts!==authorization.logicalCalls||
  eOnly&&authorization.parentAuthorizationSha256!==hashFileV2(join(root,'operator-authorization.json')))throw new Error('V2_EXPLICIT_QUOTA_AUTHORIZATION_MISSING');}
 if(stageKey==='E'){
  (await import('./need-evidence-summary.js')).validateEContinuationV2(bundlePath);
 }
 const { mkdirSync }=await import('node:fs');mkdirSync(directory,{recursive:true});
 exclusiveText(join(directory,'execution-started.json'),JSON.stringify({bundleSha256,stageSha256:plans.bundle.stages[stageKey].sha256,startedAt:new Date().toISOString()})+'\n');
 const controller=new AbortController(),onInterrupt=()=>controller.abort();process.once('SIGINT',onInterrupt);process.once('SIGTERM',onInterrupt);
 let eligibleCount=0,stopReason:string|null=null;
 const rows:any[]=[],opportunities:any[]=[],started=performance.now();
 const meter=new BatchMeterV2(join(directory,'request-reservations.jsonl'),stage.budget,()=>controller.signal.aborted);
 try{
  if(!fixture&&existsSync('.env'))process.loadEnvFile('.env');
  const {config,publicConfig}=configV2(!fixture,stage.configPath);
  if(canonical(publicConfig)!==canonical(stage.publicConfig)||(config.runtime.provider==='mock')!==fixture)throw new Error('V2_DEPLOYMENT_IDENTITY');
  const fixtureModule=fixture?await import('./fixtures/need-evidence-scripted.js'):null;
  const attempt=async(e:any,method:'prefix'|'C'|'V'|'S'|'W',checkpoint?:PrefixEnvelopeV2)=>{
   const assignedAt=performance.now();
   if(stopReason||controller.signal.aborted)throw new Error(stopReason??'V2_CANCELLED');
   validateLiveBundleV2(bundlePath);
   const path=join(directory,'attempts',`${e.taskId}-${method}`),row:any={taskId:e.taskId,family:e.family,method,directory:path,status:'started'};
   rows.push(row);durableAppendV2(join(directory,'attempt-index.jsonl'),row);
   const {output}=await runEvidenceAttemptV2({...loadTextTask(e.taskPath,e.corpusPath),config,method,checkpoint,directory:path,assignedAt,signal:controller.signal,
    fixture:fixtureModule?.needEvidenceFixture(method==='C'?'both-wrong':method==='V'?'partial-wrong':'deliver',method==='V'?25:0),
    beforeModelCall:()=>{
     try{validateLiveBundleV2(bundlePath);}catch(error){stopReason=(error as Error).message;controller.abort();throw error;}
     meter.reserve('logical',e.taskId,method);
    },beforeHttpAttempt:()=>{if(fixture)throw new Error('V2_FIXTURE_HTTP_FORBIDDEN');meter.reserve('http',e.taskId,method);},
    onWorkUnitEnd:failed=>meter.observeUnit(failed)});
   verifyAttempt(path);row.status='sealed';row.usage=output.usage;row.elapsedMs=output.elapsedMs;
   if(output.batchStopReason){stopReason=output.batchStopReason;controller.abort();}
   if(output.report.results.some(r=>/usage is unknown|exceeded.*budget/.test(r.error??''))){stopReason='V2_UNKNOWN_ACCOUNTING_OR_OVERRUN';controller.abort();}
   return {output,path};
  };
  for(let i=0;i<stage.entries.length;i++){
   const e=stage.entries[i];if(stopReason||controller.signal.aborted)break;
   if(stageKey==='D'){
    const prefix=await attempt(e,'prefix');if(stopReason)break;
    const checkpoint=readFrozenJson(join(prefix.path,'checkpoint.json')) as PrefixEnvelopeV2;
    const eligibility=checkpointEligibilityV2(checkpoint,config.agents.filter(a=>a.id!=='A'&&a.capabilities.includes('evidence-search')).map(a=>a.id));
    const selected=eligibility.dispatch&&eligibleCount<4;if(selected)eligibleCount++;
    const methods=selected?(i%2?['V','C'] as const:['C','V'] as const):['C'] as const;
    const opportunity={taskId:e.taskId,family:e.family,checkpointSha256:checkpoint.sha256,eligible:eligibility.dispatch,selected,reason:eligibility.reason,methods};
    opportunities.push(opportunity);durableAppendV2(join(directory,'checkpoint-selection.jsonl'),opportunity);
    for(const method of methods){if(stopReason)break;await attempt(e,method,checkpoint);}
   }else{
    for(const method of i%2?['W','S'] as const:['S','W'] as const){if(stopReason)break;await attempt(e,method);}
   }
  }
  validateLiveBundleV2(bundlePath);
 }catch(e){stopReason=(e as Error).message;
 }finally{
  process.removeListener('SIGINT',onInterrupt);process.removeListener('SIGTERM',onInterrupt);
  if(controller.signal.aborted&&!stopReason)stopReason='V2_USER_OR_PROCESS_CANCELLED';
  const plannedRoots=stageKey==='D'?[...stage.entries.map((e:any)=>({taskId:e.taskId,family:e.family,method:'C'})),
   ...opportunities.filter(p=>p.selected).map(p=>({taskId:p.taskId,family:p.family,method:'V'}))]:stage.entries.flatMap((e:any)=>['S','W'].map(method=>({taskId:e.taskId,family:e.family,method})));
  freezeJson(join(directory,'execution-ended.json'),{bundleSha256,stage:stageKey,endedAt:new Date().toISOString(),batchWallMs:performance.now()-started,
   logicalReservations:meter.logical,httpReservations:meter.http,stopReason,rows,opportunities,plannedRoots,
   unrun:plannedRoots.filter((e:any)=>!rows.some(r=>r.taskId===e.taskId&&r.method===e.method&&r.status==='sealed')),
   noResume:true,grading:'not performed; outputs sealed before any scoring'});
 }
 return readFrozenJson(join(directory,'execution-ended.json'));
}
export function runLiveStageV2(bundlePath:string,stageKey:'D'|'E',liveOptIn:string){return executeBatchV2(bundlePath,stageKey,false,liveOptIn);}
export function runBatchFixtureV2(bundlePath:string,stageKey:'D'|'E'){return executeBatchV2(bundlePath,stageKey,true);}
