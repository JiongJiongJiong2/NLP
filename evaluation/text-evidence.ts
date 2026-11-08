import { existsSync,readFileSync,mkdirSync,writeFileSync,openSync,fsyncSync,closeSync } from 'node:fs';
import { resolve,join,dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { parseConfig } from '../src/config.js';
import { profile,canonical } from '../src/strategies/bounty/text-evidence/contracts.js';
import { retrievalVersion } from '../src/strategies/bounty/text-evidence/corpus.js';
import { prompts,type Method } from '../src/strategies/bounty/text-evidence/strategies.js';
import { freezeJson,readFrozenJson,sha256 } from './io.js';
import { loadTextTask } from './adapters/text-evidence.js';
import { sourceIdentity,exclusiveText,verifyAttempt } from './text-evidence-io.js';
import { runTextAttempt } from './text-evidence-run.js';

type Entry={taskPath:string;corpusPath:string;taskSha256:string;corpusFileSha256:string;taskId:string;family:string;method:Method;scenario?:string};
export type TextPlan={version:'text-evidence-plan-v1';id:string;stage:'engineering'|'r1';fixture:boolean;createdAt:string;source:ReturnType<typeof sourceIdentity>;configPath:string;configSha256:string;
 publicConfig:ReturnType<typeof publicConfig>;entries:Entry[];goldPath:string;goldSha256:string;scorerPath:string;scorerSha256:string;dataIdentity:Record<string,string>;
 policy:typeof profile;retrievalVersion:string;prompts:typeof prompts;global:{attempts:number;logicalCalls:number;httpAttempts:number};rules:Record<string,unknown>};
const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
const fileHash=(path:string)=>sha256(readFileSync(path));
function config(path:string,credentials=false){
 const raw=read(path);return parseConfig(raw,raw.runtime.provider==='mock'?{}:{UST_MODEL:credentials?process.env.UST_MODEL:raw.calibrationTarget.model,UST_BASE_URL:credentials?process.env.UST_BASE_URL:raw.calibrationTarget.baseUrl,UST_API_KEY:credentials?process.env.UST_API_KEY:'offline-placeholder'});
}
function publicConfig(c:ReturnType<typeof config>){const copy=structuredClone(c);delete copy.runtime.apiKey;return copy;}
function assertConfig(c:ReturnType<typeof config>){
 if(c.maxModelCalls!==20||c.maxTasks!==10||c.runtime.temperature!==0||c.runtime.maxOutputTokens!==16384||canonical(c.agents.map(a=>a.id))!==canonical(['A','B','C']))throw new Error('TEXT_POLICY_CONFIG_MISMATCH');
}
export function prepareTextPlan(o:{id:string;stage:'engineering'|'r1';fixture:boolean;configPath:string;out:string;datasetPath?:string}){
 if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(o.id)||!['v22.','v24.'].some(p=>process.version.startsWith(p)))throw new Error('PLAN_ID_OR_NODE');
 if(o.fixture!==(o.stage==='engineering'))throw new Error('FIXTURE_STAGE_MISMATCH');
 const c=config(o.configPath);assertConfig(c);
 if((c.runtime.provider==='mock')!==o.fixture)throw new Error('PROVIDER_FIXTURE_MISMATCH');
 const source=sourceIdentity();if(o.stage==='r1'&&source.dirty)throw new Error('R1_REQUIRES_CLEAN_COMMIT');
 const dataIdentity:Record<string,string>={};let publicEntries:{taskPath:string;corpusPath:string;scenario?:string}[],goldPath:string;
 if(o.fixture){
  const names=['complement','no-evidence','wrong-interpretation','conflict-duplicate','no-delivery','decline','malformed','invalid-root'];
  publicEntries=names.map(s=>({taskPath:resolve(`evaluation/fixtures/text-evidence-v1/${s}-task.json`),corpusPath:resolve(`evaluation/fixtures/text-evidence-v1/${s}-corpus.json`),scenario:s}));
  goldPath=resolve('evaluation/scorers/text-evidence-fixture-private.json');
 }else{
  const path=resolve(o.datasetPath??'evaluation/data/text-evidence-v1/dataset.json'),dataset=read(path);
  if(dataset.version!=='text-evidence-dataset-v1'||dataset.dev.length!==12||dataset.heldout.length!==12||dataset.review!=='developer-verified')throw new Error('R1_DATA_NOT_READY');
  publicEntries=dataset.dev.map((e:any)=>({taskPath:resolve(e.taskPath),corpusPath:resolve(e.corpusPath)}));goldPath=resolve(dataset.devGoldPath);
  dataIdentity[path]=fileHash(path);
  // Holdout registry and complete packages bound by bytes only; no hidden expectations are parsed.
  for(const entry of dataset.heldout)for(const p of [entry.taskPath,entry.corpusPath])dataIdentity[resolve(p)]=fileHash(p);
  dataIdentity[resolve(dataset.heldoutGoldPath)]=fileHash(dataset.heldoutGoldPath);
  const devFamilies=new Set(dataset.dev.map((e:any)=>e.family)),testFamilies=new Set(dataset.heldout.map((e:any)=>e.family));
  if(devFamilies.size!==6||testFamilies.size!==6||[...devFamilies].some(f=>testFamilies.has(f)))throw new Error('FAMILY_SPLIT');
 }
 const entries:Entry[]=[];
 publicEntries.forEach((e,i)=>{
  const loaded=loadTextTask(e.taskPath,e.corpusPath);
  for(const method of o.fixture?['S','F','A'] as Method[]:i%2?['F','S'] as Method[]:['S','F'] as Method[])
   entries.push({...e,taskId:loaded.task.id,family:loaded.task.family,method,taskSha256:fileHash(e.taskPath),corpusFileSha256:fileHash(e.corpusPath)});
 });
 const scorerPath=resolve('evaluation/scorers/text-evidence.ts');
 const plan:TextPlan={version:'text-evidence-plan-v1',id:o.id,stage:o.stage,fixture:o.fixture,createdAt:new Date().toISOString(),source,configPath:resolve(o.configPath),configSha256:fileHash(o.configPath),
  publicConfig:publicConfig(c),entries,goldPath,goldSha256:fileHash(goldPath),scorerPath,scorerSha256:fileHash(scorerPath),dataIdentity,policy:profile,retrievalVersion,prompts,
  global:{attempts:entries.length,logicalCalls:entries.length*20,httpAttempts:o.fixture?0:entries.length*20},rules:{
   noRetries:true,noResume:true,globalReservation:'fsync append before every logical request; failed and unknown attempts never refunded',seed:'unsupported',deploymentRevision:'unavailable',
   transport:'compatible-sse-v2; one fetch per admitted logical request, no retry loop',scope:o.fixture?'scripted engineering, no performance claims':'local developer-verified exploratory pilot, no benchmark or universal benefit claim',
   order:'explicit entries; alternate S/F between tasks; engineering S/F/A',reset:'new session, new corpus store, no cache, empty memory per attempt',
   grading:'after batch ended or explicitly stopped; frozen bundles only; novel evidence listed for later blind review, no live gold expansion',
   continuation:{legalDeliveries:10,peerOnlyCorrect:2,distinctFamilies:2,peerOnlyMustExceedSelfOnly:true,timeRatioMax:1.5,tokenRatioMax:1.5,completePairsRequired:12,missingUsage:'cannot pass',unresolvedIntegrity:'stop'},
   stop:['identity or seal mismatch','private-state/gold leak or resource overrun','HTTP 401/403','three consecutive transport/service-failed work units','unknown usage, crash or cancellation'],
   packet:'one private progress record, last 12 actual own accesses, all formal deliveries; helper no owner draft; memory []',
   limits:'20 calls/600s/96 admitted tool request units/10 dispatches; nonroot max4/120s; reserve6/180s/12tools/2dispatches; root gets ALL remaining budget. Invalid requests within the allocation are charged, never refunded. Over-allocation proposals are separately counted and denied before execution; no double charge in member tools.',
   unsupported:['open-web search','HoVer adapter','parallel speedup','learned specialization','strict equal tokens','causal evidence ablation','R2/R3 automatic execution']}};
 const directory=resolve(o.out,o.id);mkdirSync(directory,{recursive:true});const path=join(directory,'plan.json');freezeJson(path,plan);return path;
}
export function validateTextPlan(path:string){
 const plan=readFrozenJson(path) as TextPlan;if(plan.version!=='text-evidence-plan-v1')throw new Error('PLAN_VERSION');
 if(canonical(plan.policy)!==canonical(profile)||plan.retrievalVersion!==retrievalVersion||canonical(plan.prompts)!==canonical(prompts))throw new Error('POLICY_IDENTITY');
 const actual=sourceIdentity();
 if(actual.commit!==plan.source.commit||actual.treeSha256!==plan.source.treeSha256||actual.node!==plan.source.node||actual.lockSha256!==plan.source.lockSha256||actual.dirty!==plan.source.dirty)throw new Error('SOURCE_IDENTITY');
 if(fileHash(plan.configPath)!==plan.configSha256||fileHash(plan.goldPath)!==plan.goldSha256||fileHash(plan.scorerPath)!==plan.scorerSha256)throw new Error('CONFIG_OR_EVALUATOR_IDENTITY');
 for(const [p,h] of Object.entries(plan.dataIdentity))if(fileHash(p)!==h)throw new Error('DATA_IDENTITY');
 const c=config(plan.configPath);assertConfig(c);if(canonical(publicConfig(c))!==canonical(plan.publicConfig))throw new Error('CONFIG_CONTENT');
 const seen=new Set<string>();for(const e of plan.entries){
  if(fileHash(e.taskPath)!==e.taskSha256||fileHash(e.corpusPath)!==e.corpusFileSha256)throw new Error('TASK_CORPUS_FILE_IDENTITY');
  const {task}=loadTextTask(e.taskPath,e.corpusPath);if(task.id!==e.taskId||task.family!==e.family||task.limits.logicalCalls!==20||task.limits.wallTimeMs!==600000||seen.has(`${e.taskId}/${e.method}`))throw new Error('PLAN_ENTRY');
  seen.add(`${e.taskId}/${e.method}`);
 }
 if(plan.global.attempts!==plan.entries.length||plan.global.logicalCalls!==plan.entries.length*20||plan.global.httpAttempts!==(plan.fixture?0:plan.entries.length*20))throw new Error('PLAN_BUDGET');
 return plan;
}
export async function executeTextPlan(path:string,fixture:boolean,liveOptIn?:string){
 const plan=validateTextPlan(path);if(fixture!==plan.fixture)throw new Error('EXPLICIT_FIXTURE_FLAG_MISMATCH');
 if(!fixture&&liveOptIn!==fileHash(path))throw new Error('LIVE_PLAN_OPT_IN_REQUIRED');
 const dir=dirname(path);exclusiveText(join(dir,'execution-started.json'),JSON.stringify({startedAt:new Date().toISOString(),planSha256:fileHash(path),global:plan.global})+'\n');
 let c=config(plan.configPath);
 let reservations=0,consecutiveTransportFailures=0;const completed:any[]=[];let stopReason:string|null=null;
 const fixtureFactory=fixture?(await import('./fixtures/text-evidence-scripted.js')).textEvidenceFixture:undefined;
 const controller=new AbortController(),onInterrupt=()=>controller.abort();process.once('SIGINT',onInterrupt);process.once('SIGTERM',onInterrupt);
 try{
  if(!fixture){if(existsSync('.env'))process.loadEnvFile('.env');c=config(plan.configPath,true);
   if(canonical(publicConfig(c))!==canonical(plan.publicConfig))throw new Error('LIVE_DEPLOYMENT_CHANGED');}
  for(let index=0;index<plan.entries.length;index++){
   if(controller.signal.aborted){stopReason='User/process cancellation';break;}
   const entry=plan.entries[index]!,directory=join(dir,'attempts',`${String(index+1).padStart(3,'0')}-${entry.taskId}-${entry.method}`);
   try{
    validateTextPlan(path);const loaded=loadTextTask(entry.taskPath,entry.corpusPath);
    const r=await runTextAttempt({config:c,...loaded,method:entry.method,directory,signal:controller.signal,fixture:fixtureFactory?.(entry.scenario!),
     beforeModelCall:()=>{
      if(reservations>=plan.global.logicalCalls)throw new Error('GLOBAL_REQUEST_BUDGET');
      const record=JSON.stringify({index:reservations+1,attempt:index+1,taskId:entry.taskId,method:entry.method,at:new Date().toISOString(),reserved:true,refund:false})+'\n';
      const fd=openSync(join(dir,'request-reservations.jsonl'),'a');try{writeFileSync(fd,record);fsyncSync(fd);}finally{closeSync(fd);}reservations++;
     }});
    completed.push({index:index+1,...entry,directory,status:'completed',usage:r.output.usage});
    if(r.output.batchStopReason){stopReason=r.output.batchStopReason;break;}
    for(const phase of r.output.phases){
     const id=phase.taskId;const events=readFileSync(join(directory,'trace',r.output.report.runId,'events.jsonl'),'utf8').trim().split('\n').map(x=>JSON.parse(x));
     const transport=events.some(e=>e.taskId===id&&(e.type==='pi.http_response'&&e.data.status>=500||e.type==='pi.model_request.completed'&&e.data.stopReason==='error'&&events.some(h=>h.taskId===id&&h.type==='pi.http_request.started')));
     consecutiveTransportFailures=transport?consecutiveTransportFailures+1:0;
     if(consecutiveTransportFailures>=3){stopReason='Three consecutive transport/service-failed units';break;}
    }
    if(r.output.report.results.some(r=>/usage is unknown|exceeded.*budget/.test(r.error??'')))stopReason='Unknown usage or resource overrun';
    if(stopReason)break;
   }catch(e){completed.push({index:index+1,...entry,directory,status:'failed-or-unfinished',error:(e as Error).message});stopReason=(e as Error).message;break;}
  }
 }catch(e){stopReason=(e as Error).message;
 }finally{
  process.removeListener('SIGINT',onInterrupt);process.removeListener('SIGTERM',onInterrupt);
  freezeJson(join(dir,'execution-ended.json'),{endedAt:new Date().toISOString(),planned:plan.entries.length,started:completed.length,completed:completed.filter(x=>x.status==='completed').length,
   unrun:plan.entries.slice(completed.length),reservations,knownLogicalCalls:completed.reduce((s,x)=>s+(x.usage?.logicalCalls??0),0),unknownUsage:completed.some(x=>!x.usage),stopReason,attempts:completed});
 }
 return readFrozenJson(join(dir,'execution-ended.json'));
}
export async function scoreTextPlan(path:string){
 const plan=validateTextPlan(path),dir=dirname(path),execution=readFrozenJson(join(dir,'execution-ended.json')) as any;
 const scorer=await import('./scorers/text-evidence.js');
 const grades=execution.attempts.map((a:any)=>a.status==='completed'?{directory:a.directory,...scorer.gradeTextAttempt(a.directory,plan.goldPath)}:
  {directory:a.directory,taskId:a.taskId,method:a.method,rootPass:false,error:a.error,unfinished:true});
 const file=join(dir,'grading.json');freezeJson(file,{planSha256:fileHash(path),scorerSha256:plan.scorerSha256,goldSha256:plan.goldSha256,grades});return file;
}
export function summarizeTextPlan(path:string){
 const plan=validateTextPlan(path),dir=dirname(path),execution=readFrozenJson(join(dir,'execution-ended.json')) as any,grading=readFrozenJson(join(dir,'grading.json')) as any;
 if(grading.planSha256!==fileHash(path)||grading.scorerSha256!==plan.scorerSha256||grading.goldSha256!==plan.goldSha256)throw new Error('GRADING_IDENTITY');
 for(const row of execution.attempts)if(row.status==='completed')verifyAttempt(row.directory);
 const grades=grading.grades,methods=Object.fromEntries(['S','F','A'].map(method=>{const g=grades.filter((g:any)=>g.method===method);return[method,{planned:plan.entries.filter(e=>e.method===method).length,started:g.length,
  passed:g.filter((g:any)=>g.rootPass).length,logicalCalls:g.reduce((s:number,g:any)=>s+(g.usage?.logicalCalls??0),0),totalTokens:g.reduce((s:number,g:any)=>s+(g.usage?.tokens?.totalTokens??0),0),elapsedMs:g.reduce((s:number,g:any)=>s+(g.elapsedMs??0),0),
  delivered:g.flatMap((g:any)=>g.evidence??[]).length,semanticallyValid:g.flatMap((g:any)=>g.evidence??[]).filter((e:any)=>e.semanticallyValid).length}];}));
 const pairs=[...new Set(plan.entries.map(e=>e.taskId))].map(taskId=>{const s=grades.find((g:any)=>g.taskId===taskId&&g.method==='S'),f=grades.find((g:any)=>g.taskId===taskId&&g.method==='F');
  return{taskId,family:plan.entries.find(e=>e.taskId===taskId)!.family,outcome:!s||!f||s.unfinished||f.unfinished?'incomplete':s.rootPass&&f.rootPass?'both':s.rootPass?'S-only':f.rootPass?'F-only':'neither'};});
 const peerOnly=pairs.filter(p=>p.outcome==='F-only'),selfOnly=pairs.filter(p=>p.outcome==='S-only');
 const usageAvailable=!plan.fixture&&grades.every((g:any)=>g.usage?.tokenAvailability!=='unavailable'&&g.usage?.tokens?.totalTokens>0);
 const tokenRatio=usageAvailable?methods.F!.totalTokens/Math.max(1,methods.S!.totalTokens):null;
 const summary={version:'text-evidence-summary-v1',scope:plan.rules.scope,planned:plan.entries.length,started:execution.started,unrun:execution.unrun.length,stopReason:execution.stopReason,
  methods,pairs,peerOnly:peerOnly.length,selfOnly:selfOnly.length,usageAvailable,continuationDecision:plan.fixture?'not_applicable_scripted_engineering':'STOP: no automatic R2; all predeclared gates and evidence-participation audit require review',
  gates:{completePairs:pairs.every(p=>p.outcome!=='incomplete')&&pairs.length===12,legalDeliveries:methods.F!.delivered>=10,peerOnly:peerOnly.length>=2&&peerOnly.length>selfOnly.length&&new Set(peerOnly.map(p=>p.family)).size>=2,
   timeRatio:methods.F!.elapsedMs/Math.max(1,methods.S!.elapsedMs),tokenRatio,tokenGate:tokenRatio===null?'cannot pass':tokenRatio<=1.5?'passes numeric bound; inspect usage availability':'fails numeric bound'},
  limits:'Scripted fixtures do not measure model ability. Bundle grading checks labels and prerequisite coverage, not unrestricted prose entailment. No parallel or causal claim.'};
 const out=join(dir,'derived',randomUUID());mkdirSync(out,{recursive:true});freezeJson(join(out,'summary.json'),summary);
 exclusiveText(join(out,'summary.md'),`# Text evidence ${plan.id}\n\nScope: ${summary.scope}\n\nPlanned ${summary.planned}; started ${summary.started}; unrun ${summary.unrun}.\n\n| Method | Passed/started | Planned | Calls | Deliveries |\n|---|---|---|---|---|\n${Object.entries(methods).map(([m,v])=>`| ${m} | ${v.passed}/${v.started} | ${v.planned} | ${v.logicalCalls} | ${v.delivered} |`).join('\n')}\n\n${summary.continuationDecision}\n\n${summary.limits}\n`);return{directory:out,summary};
}
export async function textEvidenceMain(args=process.argv.slice(2)){
 const {values:v}=parseArgs({args,options:{action:{type:'string'},id:{type:'string'},stage:{type:'string'},fixture:{type:'boolean',default:false},config:{type:'string'},out:{type:'string'},plan:{type:'string'},directory:{type:'string'},dataset:{type:'string'},'live-opt-in':{type:'string'}}});
 if(v.action==='plan')return prepareTextPlan({id:v.id!,stage:v.stage as 'engineering'|'r1',fixture:v.fixture,configPath:v.config!,out:v.out??'runs/text-evidence-plans',datasetPath:v.dataset});
 if(v.action==='replay'){const {output}=verifyAttempt(resolve(v.directory!));return{taskId:output.taskId,method:output.method,usage:output.usage,answer:output.answer,phases:output.phases,audit:output.audit};}
 const path=resolve(v.plan!);
 if(v.action==='dry-run'){const p=validateTextPlan(path);return{valid:true,attempts:p.entries.length,global:p.global,realProviderRequests:0,credentialsLoaded:false};}
 if(v.action==='run')return executeTextPlan(path,v.fixture,v['live-opt-in']);
 if(v.action==='score')return scoreTextPlan(path);
 if(v.action==='summarize')return summarizeTextPlan(path);
 throw new Error('Use --action plan|dry-run|run|score|replay|summarize');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){textEvidenceMain().then(x=>console.log(JSON.stringify(x,null,2))).catch(e=>{console.error(e.message);process.exitCode=1;});}
