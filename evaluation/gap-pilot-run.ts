import {existsSync,mkdirSync,readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {configV2,hashFileV2} from './need-evidence-plan.js';
import {validatePilotV3,requirePilotAuthorizationV3} from './gap-pilot-plan.js';
import {exclusiveText,verifyAttempt} from './text-evidence-io.js';
import {freezeJson,readFrozenJson} from './io.js';
import {BatchMeterV2,durableAppendV2} from './need-evidence-live.js';
import {runEvidenceAttemptV2,validatePrefixEnvelope,type PrefixEnvelopeV2} from './need-evidence-run.js';
import {loadTextTask} from './adapters/text-evidence.js';
import {inspectAttemptV2} from './need-evidence-audit.js';
import {pilotProtocolV3,pilotGapV3} from '../src/strategies/bounty/text-evidence/pilot-v3.js';
import {canonical,digest} from '../src/strategies/bounty/text-evidence/contracts.js';
import {redact} from '../src/trace.js';

export function prefixEligibilityV3(p:PrefixEnvelopeV2,helpers:readonly string[],publicTargets:readonly string[]){
 validatePrefixEnvelope(p);const c=p.checkpoint;
 return pilotGapV3({action:c.action?.action??'continue_self',gap:c.gap??undefined,accesses:c.bindings,requests:0,
  targets:publicTargets,helpers,remaining:{calls:20-p.usage.modelCalls,ms:600000-p.elapsedMs,tools:96-p.usage.toolCalls,dispatches:10-p.dispatches}});
}
export function suffixOrderV3(key:'P'|'Q',index:number,selected:boolean):('C'|'V')[]{return !selected?['C']:(index%2===0)===(key==='P')?['C','V']:['V','C'];}
export async function runPilotV3(path:string,key:'P'|'Q',fixture=false,optIn=''){
 const plans=fixture?validatePilotV3(path):requirePilotAuthorizationV3(path,key,optIn);
 if(plans.bundle.fixture!==fixture)throw Error('PILOT_EXPLICIT_MODE_REQUIRED');
 if(key==='Q')(await import('./gap-pilot-review.js')).validateConfirmationV3(path);
 const stage=plans[key],dir=join(dirname(path),key);mkdirSync(dir,{recursive:true});
 exclusiveText(join(dir,'execution-started.json'),JSON.stringify({bundleSha256:hashFileV2(path),stageSha256:plans.bundle.stages[key].sha256,at:new Date().toISOString()})+'\n');
 const start=performance.now(),controller=new AbortController(),cancel=()=>controller.abort();
 const timer=setTimeout(()=>controller.abort(),stage.budget.stageWallMs);process.once('SIGINT',cancel);process.once('SIGTERM',cancel);
 const meter=new BatchMeterV2(join(dir,'request-reservations.jsonl'),stage.budget,()=>controller.signal.aborted||performance.now()-start>=stage.budget.stageWallMs);
 const selectedFamilies=new Set<string>(),opportunities:any[]=[],rows:any[]=[];let stopReason:string|null=null,secret='';
 const stop=(reason:string)=>{stopReason??=reason;controller.abort();};
 try{
  if(!fixture&&existsSync('.env'))process.loadEnvFile('.env');
  const {config,publicConfig}=configV2(!fixture,stage.configPath);
  secret=config.runtime.apiKey??'';
  if(canonical(publicConfig)!==canonical(stage.publicConfig)||(config.runtime.provider==='mock')!==fixture)throw Error('PILOT_DEPLOYMENT_DRIFT');
  const scripted=fixture?(await import('./fixtures/need-evidence-scripted.js')).needEvidenceFixture:null;
  const attempt=async(entry:any,method:'prefix'|'C'|'V',checkpoint?:PrefixEnvelopeV2)=>{
   if(controller.signal.aborted)throw Error(stopReason??'PILOT_CANCELLED_OR_DEADLINE');
   const assignedAt=performance.now();validatePilotV3(path);
   const remainingWall=method==='prefix'?120000:600000-(checkpoint?.elapsedMs??0);
   const ensureAttemptOpen=()=>{if(controller.signal.aborted||performance.now()-assignedAt>=remainingWall){stop('PILOT_ROOT_WALL_OR_CANCEL');throw Error('PILOT_ROOT_WALL_OR_CANCEL');}};
   const directory=join(dir,'attempts',entry.taskId+'-'+method),row:any={taskId:entry.taskId,family:entry.family,method,directory,status:'started'};
   rows.push(row);durableAppendV2(join(dir,'attempt-index.jsonl'),row);
   const scenario=method==='prefix'?entry.fixtureScenario:method==='C'&&['deliver','reinterpret-known'].includes(entry.fixtureScenario)?'both-wrong':method==='V'?(entry.fixtureScenario==='reinterpret-known'&&entry.fixtureReport==='deliver'?'reinterpret-known':entry.fixtureReport??'deliver'):'deliver';
   const {output}=await runEvidenceAttemptV2({...loadTextTask(entry.taskPath,entry.corpusPath),config,method,checkpoint,directory,assignedAt,signal:controller.signal,protocol:pilotProtocolV3,
    fixture:scripted?.(scenario,method==='C'?10:0),
    beforeModelCall:()=>{try{validatePilotV3(path);ensureAttemptOpen();meter.reserve('logical',entry.taskId,method);}catch(e){stop((e as Error).message);throw e;}},
    beforeHttpAttempt:()=>{if(fixture)throw Error('PILOT_FIXTURE_HTTP_FORBIDDEN');try{validatePilotV3(path);ensureAttemptOpen();meter.reserve('http',entry.taskId,method);}catch(e){stop((e as Error).message);throw e;}},
    onWorkUnitEnd:failed=>meter.observeUnit(failed)});
   verifyAttempt(directory);row.status='sealed';row.runtimeRecordedElapsedMs=output.elapsedMs;row.usage=output.usage;
   const audit=inspectAttemptV2(directory);if(!audit.valid)stop('PILOT_SOURCE_OR_PROJECTION_INTEGRITY: '+audit.issues.join(', '));
   if(output.batchStopReason)stop(output.batchStopReason);
   if(output.authFailure)stop('PILOT_AUTH_FAILURE');
   row.actualElapsedMs=performance.now()-assignedAt;row.elapsedMs=row.actualElapsedMs+(checkpoint?.elapsedMs??0);
   if(row.elapsedMs>(method==='prefix'?120000:600000)||output.usage.logicalCalls>20||output.report.usage.toolCalls>96)stop('PILOT_ROOT_CAP_OR_ACCOUNTING');
   if(!fixture&&output.usage.tokenAvailability!=='complete')stop('PILOT_INCOMPLETE_USAGE');
   return {output,directory,row};
  };
  for(let index=0;index<stage.entries.length;index++){
   if(controller.signal.aborted)break;
   const entry=stage.entries[index],p=await attempt(entry,'prefix');if(stopReason)break;
   const rawCheckpoint=readFrozenJson(join(p.directory,'checkpoint.json')) as PrefixEnvelopeV2;
   const {sha256:rawHash,...rawBody}=rawCheckpoint,body={...rawBody,elapsedMs:p.row.actualElapsedMs};
   const checkpoint:PrefixEnvelopeV2={...body,sha256:digest(canonical(body))};
   const pairings=join(dir,'prefix-pairings');mkdirSync(pairings,{recursive:true});
   freezeJson(join(pairings,entry.taskId+'.json'),{rawCheckpointFileSha256:hashFileV2(join(p.directory,'checkpoint.json')),rawCheckpointEnvelopeSha256:rawHash,prefixAttemptSealSha256:hashFileV2(join(p.directory,'completion-seal.json')),checkpoint,
    timing:'Same original observations/usage; elapsed replaced by complete assigned-to-sealed/audited prefix time. C/V each charged it once; actual bill pays it once.'});
   const eligible=prefixEligibilityV3(checkpoint,config.agents.filter(a=>a.id!=='A'&&a.capabilities.includes('evidence-search')).map(a=>a.id),p.output.audit.task.targets.map(t=>t.id));
   const selected=eligible.dispatch&&!selectedFamilies.has(entry.family);if(selected)selectedFamilies.add(entry.family);
   const methods=suffixOrderV3(key,index,selected),action=checkpoint.checkpoint.action?.action??null;
   const opportunity={taskId:entry.taskId,family:entry.family,checkpointSha256:checkpoint.sha256,decision:action??'no_usable_decision',eligible:eligible.dispatch,selected,reason:eligible.reason,methods};
   opportunities.push(opportunity);durableAppendV2(join(dir,'checkpoint-selection.jsonl'),opportunity);
   for(const method of methods){if(controller.signal.aborted)break;await attempt(entry,method,checkpoint);}
  }
  validatePilotV3(path);
 }catch(e){stopReason??=redact((e as Error).message,[secret]) as string;
 }finally{
  clearTimeout(timer);process.removeListener('SIGINT',cancel);process.removeListener('SIGTERM',cancel);
  if(controller.signal.aborted&&!stopReason)stopReason=performance.now()-start>=stage.budget.stageWallMs?'PILOT_STAGE_WALL_CAP':'PILOT_CANCELLED';
  const plannedRoots=[...stage.entries.map((e:any)=>({taskId:e.taskId,family:e.family,method:'C'})),...opportunities.filter(o=>o.selected).map(o=>({taskId:o.taskId,family:o.family,method:'V'}))];
  freezeJson(join(dir,'execution-ended.json'),{version:'gap-pilot-execution-v3',bundleSha256:hashFileV2(path),stage:key,endedAt:new Date().toISOString(),batchWallMs:performance.now()-start,
   logicalReservations:meter.logical,httpReservations:meter.http,stopReason,rows,opportunities,plannedRoots,
   unrun:plannedRoots.filter((r:any)=>!rows.some(row=>row.taskId===r.taskId&&row.method===r.method&&row.status==='sealed')),
   noResume:true,scoring:'not done; prefix review before anonymous answer review; no task replacement'});
 }
 return readFrozenJson(join(dir,'execution-ended.json'));
}
