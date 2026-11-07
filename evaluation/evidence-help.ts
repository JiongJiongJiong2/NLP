import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadEnvFile } from 'node:process';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { redact, type RunConfig } from '../src/index.js';
import { verificationProfile } from '../src/strategies/bounty/verification-protocol.js';
import { evidenceConfig as repairConfig, publicEvidenceConfig as publicRepairConfig } from './evidence-help-config.js';
import { evidenceTasks } from './adapters/evidence-help.js';
import { prepareEvidenceCheckpoint } from './evidence-checkpoint.js';
import { runEvidenceHelp } from './foundation.js';
import { evidenceFixture } from './fixtures/evidence-help-scripted.js';
import { verifyEvidenceAttempt } from './evidence-help-io.js';
import { freezeJson, readFrozenJson, sha256 } from './io.js';
import { sourceIdentity } from './run-suite.js';
import type { TaskPackage } from './contracts.js';

export const evidenceDataFiles=['evaluation/fixtures/evidence-help-v1/public.json'];
export function evidenceScorerIdentity(){return 'evidence-help-score-v1:'+sha256(['evaluation/scorers/evidence-help.ts','evaluation/scorers/evidence-help-private.json','src/services/code-executor.ts'].map(p=>sha256(readFileSync(p))).join(':'));}
function matrix(kind:'normal'|'paired',tasks:TaskPackage[]){return kind==='normal'?[{id:'normal-01',order:1,taskId:tasks[0]!.id,mode:'normal',maxNewCalls:24,wallMs:600000}]:tasks.flatMap((task,index)=>(index%2===0?['evaluation-self','evaluation-peer']:['evaluation-peer','evaluation-self']).map((mode,j)=>({id:`pair-${index+1}-${mode}`,order:index*2+j+1,taskId:task.id,mode,maxNewCalls:12,wallMs:300000,checkpoint:`${task.id}.json`})) );}
export function prepareEvidencePlan(config:RunConfig,out:string,id:string,options:{fixture?:boolean;kind?:'normal'|'paired';scenario?:string;designated?:boolean;taskId?:string}={}){
 const fixture=!!options.fixture,kind=options.kind??'paired',source=sourceIdentity();
 if(!fixture&&(source.dirty||config.runtime.provider!=='ust')||fixture&&config.runtime.provider!=='mock')throw new Error('Clean source and matching provider required');
 if(options.designated&&!fixture&&kind==='normal')throw new Error('Normal live routing uses voluntary bidding');
 if(!/^[A-Za-z0-9_-]+$/.test(id)||!['normal','paired'].includes(kind))throw new Error('Invalid plan kind/id');
 const tasks=evidenceTasks(),directory=join(resolve(out),id);mkdirSync(resolve(out),{recursive:true});mkdirSync(directory);
 const inputs:Record<string,string>={};
 if(kind==='paired')for(const task of tasks)inputs[`${task.id}.json`]=freezeJson(join(directory,`${task.id}.json`),prepareEvidenceCheckpoint(task));
 const task=tasks.find(t=>t.id===(options.taskId??tasks[0]!.id));if(!task)throw new Error('Unknown normal task');
 const entries=matrix(kind,kind==='normal'?[task]:tasks);
 freezeJson(join(directory,'plan.json'),{version:1,id,createdAt:new Date().toISOString(),source,fixture,kind,config:publicRepairConfig(config),profile:verificationProfile,inputs,entries,
  tasks:kind==='normal'?[task]:tasks,maxNewCalls:kind==='normal'?24:144,maxAttempts:entries.length,scenario:fixture?(options.scenario??'bug'):null,designated:kind==='paired'||!!options.designated,
  dataHashes:Object.fromEntries(evidenceDataFiles.map(p=>[p,sha256(readFileSync(p))])),scorer:evidenceScorerIdentity(),wholeAttemptRetries:0,httpAttemptsPerLogicalCall:1,
  scoringTiming:'Only after all entries ended or explicit stop; no grading feedback to any model',
  prefix:'Six author-provided partial-draft checkpoints, not measured real-model prefixes. Prior usage/custom consumption explicitly zero; no paid prefix generation. Both arms receive identical question, source and public history.',
  dailyExecution:'Normal root executes only its chosen path. Two branches exist only in the paired evaluator.',
  semantics:'Inspection completed, counterexample valid, and root independently correct are separate. No automatic bounty correctness reward.',
  stopping:['source/config/input/scorer/seal mismatch','authentication failure','untrusted receipts or actual resource overrun','three consecutive explicit transport/service failures','operator cancellation'],
  restrictions:['No A3 or old-plan replay','No real requests before plan-bound authorization','No score-driven retries, extra snapshots, prompt changes or best-draft selection']});return directory;
}
export function validateEvidencePlan(directory:string,config:RunConfig){
 const p=readFrozenJson(join(directory,'plan.json')) as any;
 if(p.version!==1||!isDeepStrictEqual(p.source,sourceIdentity())||!isDeepStrictEqual(p.config,publicRepairConfig(config))||!isDeepStrictEqual(p.profile,verificationProfile)||p.scorer!==evidenceScorerIdentity()||p.fixture!==(config.runtime.provider==='mock'))throw new Error('EVIDENCE_PLAN_SOURCE_CONFIG_MISMATCH');
 if(!['normal','paired'].includes(p.kind)||p.maxNewCalls!==(p.kind==='normal'?24:144)||p.maxAttempts!==(p.kind==='normal'?1:12)||p.entries.length!==p.maxAttempts)throw new Error('EVIDENCE_PLAN_BUDGET_MISMATCH');
 if(!isDeepStrictEqual(p.tasks,p.kind==='normal'?evidenceTasks().filter(t=>t.id===p.tasks[0]?.id):evidenceTasks()))throw new Error('EVIDENCE_TASKS_MISMATCH');
 if(!isDeepStrictEqual(p.entries,matrix(p.kind,p.tasks)))throw new Error('EVIDENCE_MATRIX_MISMATCH');
 if(!isDeepStrictEqual(Object.keys(p.inputs).sort(),p.kind==='paired'?p.tasks.map((t:any)=>`${t.id}.json`).sort():[])||!isDeepStrictEqual(Object.keys(p.dataHashes).sort(),[...evidenceDataFiles].sort()))throw new Error('EVIDENCE_INPUT_MATRIX_MISMATCH');
 for(const[name,h]of Object.entries(p.inputs)){if(!/^ehelp-[a-z]+-01\.json$/.test(name)||sha256(readFileSync(join(directory,name)))!==h)throw new Error('EVIDENCE_CHECKPOINT_SEAL_MISMATCH');readFrozenJson(join(directory,name));}
 for(const[name,h]of Object.entries(p.dataHashes))if(sha256(readFileSync(name))!==h)throw new Error('EVIDENCE_DATA_MISMATCH');return p;
}
export async function executeEvidencePlan(directory:string,config:RunConfig,opt:{fixture?:boolean;liveOptIn?:string;signal?:AbortSignal}={}){
 const p=validateEvidencePlan(directory,config),hash=sha256(readFileSync(join(directory,'plan.json')));
 if(p.fixture!==!!opt.fixture||!p.fixture&&opt.liveOptIn!==hash)throw new Error('EXPLICIT_NEW_EVIDENCE_PLAN_AUTHORIZATION_REQUIRED');
 freezeJson(join(directory,'execution-started.json'),{at:new Date().toISOString(),planSha256:hash});let reserved=0,reason:string|null=null,consecutive=0,current:any=null;
 const attempts:any[]=[];const unchanged=()=>{validateEvidencePlan(directory,config);if(sha256(readFileSync(join(directory,'plan.json')))!==hash)throw new Error('EVIDENCE_PLAN_CHANGED_DURING_RUN');};
 const reserve=()=>{unchanged();if(reserved>=p.maxNewCalls)throw new Error('EVIDENCE_GLOBAL_CALL_LIMIT');freezeJson(join(directory,`request-${String(++reserved).padStart(3,'0')}.json`),{call:reserved,entry:current.id});};
 try{for(const entry of p.entries){
  if(opt.signal?.aborted){reason='operator_cancelled';break;}unchanged();for(const a of attempts)if(a.frozen)verifyEvidenceAttempt(a.directory);
  current=entry;freezeJson(join(directory,`unit-${entry.id}-started.json`),{...entry,at:new Date().toISOString()});
  const task=p.tasks.find((t:any)=>t.id===entry.taskId),checkpoint=entry.checkpoint?readFrozenJson(join(directory,entry.checkpoint)) as any:undefined;
  const run=await runEvidenceHelp({config,task,out:directory,mode:entry.mode,checkpoint,maxNewCalls:entry.maxNewCalls,wallMs:entry.wallMs,
   designatedHelper:p.designated?'B':undefined,fixture:p.fixture?evidenceFixture(p.scenario):undefined,beforeModelCall:reserve,signal:opt.signal,metadata:{planSha256:hash,...entry}});
  const checked=verifyEvidenceAttempt(run.directory),statuses=checked.events.filter(e=>e.type==='pi.http_response').map(e=>e.data.status);
  const serviceFailure=statuses.some(s=>s===429||s>=500)||checked.output.phases.some((x:any)=>/fetch failed|ECONNRESET|ENOTFOUND/.test(x.error??''));
  const row={...entry,directory:run.directory,runId:run.runId,frozen:true,newCalls:run.newCalls,httpAttempts:checked.events.filter(e=>e.type==='pi.http_request.started').length,rootSubmitted:!!checked.output.rootReceipt,serviceFailure};
  attempts.push(row);freezeJson(join(directory,`unit-${entry.id}-ended.json`),row);current=null;consecutive=serviceFailure?consecutive+1:0;
  if(statuses.some(s=>s===401||s===403)){reason='authentication_failure';break;}if(consecutive>=3){reason='three_consecutive_service_failures';break;}
  if(checked.output.combinedRootUsage.modelCalls>entry.maxNewCalls+(checkpoint?.priorUsage.modelCalls??0)||checked.output.combinedRootUsage.toolCalls>p.profile.maxTools){reason='resource_overrun';break;}
 }}catch(e){reason='orchestration_or_integrity_failure';freezeJson(join(directory,'orchestration-error.json'),{entry:current,error:redact((e as Error).message,config.runtime.apiKey?[config.runtime.apiKey]:[]),reservedCalls:reserved});}
 const execution={version:1,planSha256:hash,fixture:p.fixture,kind:p.kind,reason,reservedCalls:reserved,actualLogicalCalls:attempts.reduce((n,r)=>n+r.newCalls,0),actualHttpAttempts:attempts.reduce((n,r)=>n+r.httpAttempts,0),
  attempts,unrun:p.entries.filter((e:any)=>!existsSync(join(directory,`unit-${e.id}-started.json`))),unfinished:current?[current]:[],at:new Date().toISOString()};freezeJson(join(directory,'execution.json'),execution);return execution;
}
export async function scoreEvidencePlan(directory:string){
 const p=readFrozenJson(join(directory,'plan.json')) as any,e=readFrozenJson(join(directory,'execution.json')) as any;
 if(p.scorer!==evidenceScorerIdentity())throw new Error('SCORER_VERSION_CHANGED');if(existsSync(join(directory,'grading.json')))throw new Error('GRADES_ALREADY_EXIST');
 if(e.planSha256!==sha256(readFileSync(join(directory,'plan.json'))))throw new Error('EXECUTION_PLAN_HASH_MISMATCH');
 const {gradeEvidenceAttempt}=await import('./scorers/evidence-help.js');const rows:any[]=[];
 for(const a of e.attempts)rows.push({...a,grade:await gradeEvidenceAttempt(a.directory)});
 for(const a of e.unfinished)rows.push({...a,frozen:false,grade:{rootSubmitted:false,rootPassed:false,failure:'unfinished_orchestration_attempt',usage:'unavailable; reserved calls retained in execution.json'}});
 const pairs:any[]=p.kind==='paired'?p.tasks.map((t:any)=>{const arms=rows.filter(r=>r.taskId===t.id);const self=arms.find(r=>r.mode==='evaluation-self'),peer=arms.find(r=>r.mode==='evaluation-peer');return{taskId:t.id,self:self?.grade??null,peer:peer?.grade??null,outcome:!self||!peer?'incomplete':self.grade.rootPassed?(peer.grade.rootPassed?'both_correct':'self_only'):(peer.grade.rootPassed?'peer_only':'both_failed')};}):[];
 const result={version:1,fixture:p.fixture,scope:p.fixture?'Engineering fixture outcomes only, not model scores':'Six development checkpoint pairs; no general superiority claim',planned:p.entries.length,attempted:rows.length,unrun:e.unrun,unfinished:e.unfinished,rows,pairs,counts:Object.fromEntries(['both_correct','self_only','peer_only','both_failed','incomplete'].map(k=>[k,pairs.filter(x=>x.outcome===k).length]))};freezeJson(join(directory,'grading.json'),result);return result;
}
export function replayEvidence(directory:string){
 const v=verifyEvidenceAttempt(directory);return{directory,rootSubmitted:!!v.output.rootReceipt,finalHash:JSON.parse(readFileSync(join(directory,'final-artifact.json'),'utf8')).hash,
  trace:v.events.filter(e=>e.type.startsWith('member.bounty.verification.')||['artifact.edited','artifact.checks_ran','artifact.submitted'].includes(e.type)).map(e=>({sequence:e.sequence,type:e.type,data:e.data})),networkRequests:0,modelCalls:0};
}
async function main(){
 const{values}=parseArgs({options:{action:{type:'string'},config:{type:'string'},plan:{type:'string'},out:{type:'string',default:'runs/evidence-help-plans'},id:{type:'string'},kind:{type:'string',default:'paired'},task:{type:'string'},fixture:{type:'boolean',default:false},scenario:{type:'string',default:'bug'},designated:{type:'boolean',default:false},'live-opt-in':{type:'string'},directory:{type:'string'}}});
 if(values.action==='replay'){if(!values.directory)throw new Error('Specify --directory');console.log(JSON.stringify(replayEvidence(resolve(values.directory))));return;}
 const live=values.action==='run'&&!values.fixture;if(live&&!values['live-opt-in'])throw new Error('EXPLICIT_NEW_EVIDENCE_PLAN_AUTHORIZATION_REQUIRED');
 if(live&&existsSync('.env'))loadEnvFile('.env');const config=repairConfig(values.config??(values.fixture?'configs/bounty/evidence-help-mock.json':'configs/bounty/evidence-help.json'),live);
 if(values.action==='plan'){if(!values.id)throw new Error('Specify a new --id');console.log(prepareEvidencePlan(config,values.out!,values.id,{fixture:values.fixture,kind:values.kind as any,scenario:values.scenario,designated:values.designated,taskId:values.task}));return;}
 if(!values.plan)throw new Error('Specify --plan');const directory=resolve(values.plan);
 if(values.action==='dry-run'){const p=validateEvidencePlan(directory,config);console.log(JSON.stringify({providerRequests:0,kind:p.kind,attempts:p.maxAttempts,maxNewCalls:p.maxNewCalls,planSha256:sha256(readFileSync(join(directory,'plan.json')))}));return;}
 if(values.action==='score'){console.log(JSON.stringify(await scoreEvidencePlan(directory)));return;}
 if(values.action!=='run')throw new Error('Use plan/dry-run/run/score/replay');const controller=new AbortController(),cancel=()=>controller.abort();process.once('SIGINT',cancel);process.once('SIGTERM',cancel);
 try{const r=await executeEvidencePlan(directory,config,{fixture:values.fixture,liveOptIn:values['live-opt-in'],signal:controller.signal});console.log(JSON.stringify({directory,reason:r.reason,attempts:r.attempts.length,newCalls:r.actualLogicalCalls,http:r.actualHttpAttempts}));}finally{process.removeListener('SIGINT',cancel);process.removeListener('SIGTERM',cancel);}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(redact(e.message,[process.env.UST_API_KEY??'']));process.exitCode=1;});
