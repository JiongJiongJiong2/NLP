import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadEnvFile } from 'node:process';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { randomUUID } from 'node:crypto';
import { parseConfig, readJson, TraceRecorder, runExperiment, redact, type RunConfig } from '../src/index.js';
import { ArtifactService } from '../src/services/artifacts.js';
import { WorkspaceStore, contentHash } from '../src/services/workspaces.js';
import { ArtifactRuntime } from '../src/runtime/artifact-runtime.js';
import { artifactProfile } from '../src/strategies/bounty/artifact-strategies.js';
import { buildIntegrationInput, integrationPrompt, parseArtifactIntegration } from '../src/strategies/bounty/artifact-integration.js';
import { createAssistantMessageEventStream } from '@mariozechner/pi-ai';
import { artifactFixture } from './fixtures/scripted-artifact.js';
import { historicalDelivery, historicalFoundationDirectory, verifyFrozenAttempt } from './audit-foundation-repair.js';
import { sourceIdentity } from './run-suite.js';
import { runFoundation, foundationScorerIdentity, type RecoverySnapshot } from './foundation.js';
import { scoreFoundation } from './foundation-score.js';
import { freezeJson, readFrozenJson, sha256, jsonBytes } from './io.js';
import { parseTaskPackages, type TaskPackage } from './contracts.js';

type Material=Pick<ReturnType<typeof historicalDelivery>,'order'|'source'|'hash'|'ownerSource'|'ownerHash'|'task'|'provenance'>;
export const repairMatrix=[
 {order:1,id:'A1',kind:'integration',sourceOrder:8,layout:'mixed',calls:1,wallMs:30000,outputTokens:1024},
 {order:2,id:'A2',kind:'integration',sourceOrder:8,layout:'bound',calls:1,wallMs:30000,outputTokens:1024},
 {order:3,id:'A3',kind:'integration',sourceOrder:11,layout:'bound',calls:1,wallMs:30000,outputTokens:1024},
 {order:4,id:'A4',kind:'integration',sourceOrder:11,layout:'mixed',calls:1,wallMs:30000,outputTokens:1024},
 {order:5,id:'B1',kind:'single',taskId:'dev-patch-01',calls:32,wallMs:600000,outputTokens:8192},
 {order:6,id:'B2',kind:'snapshot',sourceOrder:23,calls:13,wallMs:600000,helperCalls:12,helperMs:180000,decisionCalls:1,decisionMs:30000,outputTokens:8192},
];
/** A changed output cap is a NEW frozen plan, never an override during execution. */
export function repairDecisionProfile(tokens:number,contextWindow:number) {
 if(!Number.isSafeInteger(tokens)||tokens<1||tokens>contextWindow)throw new Error('Decision output tokens must be a positive integer within the configured context budget; this is not a model capacity declaration');
 return {...artifactProfile,decisionTokens:tokens};
}
function repairEntries(tokens:number) {return repairMatrix.map(entry=>entry.kind==='integration'?{...entry,outputTokens:tokens}:{...entry});}
export function publicRepairConfig(config:RunConfig) { const value=structuredClone(config);delete value.runtime.apiKey;return value; }
export function repairConfig(path:string,credentials=false):RunConfig {
 const raw=readJson(path) as any;
 return parseConfig(raw,raw.runtime.provider==='mock'?{}:{UST_MODEL:credentials?process.env.UST_MODEL:raw.calibrationTarget?.model,
  UST_BASE_URL:credentials?process.env.UST_BASE_URL:raw.calibrationTarget?.baseUrl,UST_API_KEY:credentials?process.env.UST_API_KEY:'offline-plan-placeholder'});
}
export function prepareRepairPlan(config:RunConfig,out:string,options:{fixture?:boolean;history?:string;snapshot?:RecoverySnapshot;materials?:Material[];id?:string;decisionTokens?:number}={}) {
 const fixture=options.fixture===true,source=sourceIdentity();
 const profile=repairDecisionProfile(options.decisionTokens??artifactProfile.decisionTokens,config.runtime.contextWindow);
 if(config.runtime.temperature!==0 || (fixture?config.runtime.provider!=='mock':config.runtime.provider!=='ust') || !fixture&&source.dirty)throw new Error('Repair plan requires frozen clean source and matching provider');
 if(!fixture&&(options.snapshot||options.materials))throw new Error('Live material must come from sealed historical records');
 const base=options.history??historicalFoundationDirectory;
 const materials=options.materials??[8,11].map(o=>{const {oldReceipt:_,...material}=historicalDelivery(base,o);return material;});
 const snapshot=options.snapshot??readFrozenJson('runs/foundation-audit-2026-11-04/snapshot-23.json') as RecoverySnapshot;
 if(snapshot.sourceOrder!==23||contentHash(snapshot.source)!==snapshot.baseHash)throw new Error('Snapshot23 binding failed');
 const tasks=parseTaskPackages(readJson('evaluation/fixtures/cooperation-dev-v2/tasks.json'));const task=tasks.find(t=>t.id==='dev-patch-01')!;
 if(materials.length!==2||materials.some((m,i)=>m.order!==[8,11][i]||contentHash(m.source)!==m.hash||contentHash(m.ownerSource)!==m.ownerHash||!isDeepStrictEqual({...m.task,limits:task.limits},task)))throw new Error('A material task/source mismatch');
 const id=options.id??`foundation-repair-${randomUUID()}`;
 if(!/^[A-Za-z0-9_-]+$/.test(id))throw new Error('Invalid repair plan id');
 mkdirSync(resolve(out),{recursive:true});const directory=join(resolve(out),id);mkdirSync(directory,{recursive:false});
 const inputs:Record<string,string>={};
 for(const material of materials)inputs[`candidate-${material.order}.json`]=freezeJson(join(directory,`candidate-${material.order}.json`),material);
 inputs['snapshot-23.json']=freezeJson(join(directory,'snapshot-23.json'),snapshot);
 freezeJson(join(directory,'plan.json'),{version:options.decisionTokens===undefined?3:4,...(options.decisionTokens===undefined?{}:{decisionOutputTokens:profile.decisionTokens}),id,source,kind:fixture?'scripted-tool-fixture':'awaiting-explicit-live-authorization',createdAt:new Date().toISOString(),
  config:publicRepairConfig(config),profile,task,inputs,entries:repairEntries(profile.decisionTokens),maxUnits:6,maxNewCalls:49,
  dataHashes:Object.fromEntries(['evaluation/fixtures/cooperation-dev-v2/tasks.json','evaluation/fixtures/cooperation-dev-v2/problems.json','evaluation/fixtures/foundation-repair-public-regressions.json'].map(p=>[p,sha256(readFileSync(p))])),
  scoring:foundationScorerIdentity(),regressionVisibility:'Four public development probes are OFFLINE ONLY; not injected into these model inputs',
  rootLimits:{calls:32,wallMs:600000},wholeAttemptRetries:0,httpAttemptsPerLogicalCall:1,
  aGate:'After all A decisions, new-layout protocol/typed syntax contradictions stop B. Otherwise pause for human review of BOTH new-layout reasons for references to old syntax; no hidden scores. Explicit bound review must approve before B. Fixture review is synthetic only.',
  stopping:['authentication immediately','source/config/input/seal mismatch immediately','untrusted receipt, unauthorized side effect or resource overrun immediately','three consecutive explicit service failures','new A version/protocol contradiction stops before B','operator cancellation'],
  seed:'unsupported',interpretation:'A is candidate-review input organization, not new solving. B1/B2 have different starts and cannot measure single vs bounty advantage.'});
 return directory;
}
export function validateRepairPlan(directory:string,config:RunConfig) {
 const plan=readFrozenJson(join(directory,'plan.json')) as any;
 const decisionTokens=plan.version===4?plan.decisionOutputTokens:artifactProfile.decisionTokens;
 const profile=repairDecisionProfile(decisionTokens,config.runtime.contextWindow);
 if(!['scripted-tool-fixture','awaiting-explicit-live-authorization'].includes(plan.kind)||plan.kind!=='scripted-tool-fixture'&&plan.source.dirty
 ||![3,4].includes(plan.version)||plan.maxUnits!==6||plan.maxNewCalls!==49||!isDeepStrictEqual(plan.entries,repairEntries(decisionTokens))||!isDeepStrictEqual(plan.profile,profile)
 || !isDeepStrictEqual(plan.source,sourceIdentity())||!isDeepStrictEqual(plan.config,publicRepairConfig(config))||plan.scoring!==foundationScorerIdentity())throw new Error('REPAIR_SOURCE_CONFIG_MISMATCH');
 for(const [name,expected] of Object.entries(plan.inputs)){if(name.includes('..')||name.startsWith('/')||sha256(readFileSync(join(directory,name)))!==expected)throw new Error('REPAIR_INPUT_SEAL_MISMATCH');readFrozenJson(join(directory,name));}
 for(const [name,expected] of Object.entries(plan.dataHashes))if(sha256(readFileSync(name))!==expected)throw new Error('REPAIR_DATA_MISMATCH');
 if(!isDeepStrictEqual(plan.task,parseTaskPackages(readJson('evaluation/fixtures/cooperation-dev-v2/tasks.json')).find(t=>t.id==='dev-patch-01')))throw new Error('REPAIR_TASK_MISMATCH');
 return plan;
}
async function revalidate(material:Material,directory:string,rootId:string) {
 const files=new WorkspaceStore(join(directory,'workspaces'),['A','B','C'],material.ownerSource,
  (await import('./adapters/cooperation-dev.js')).loadCooperationDev(material.task).publicCases);
 const service=new ArtifactService(rootId,files,['A','B','C'],()=>{},artifactProfile.checks);await service.initialize();
 await service.edit('B',{baseHash:material.ownerHash,operationId:'public-revalidation',mode:'replace',text:material.source});
 service.grant({actor:'B',workUnitId:'public-revalidation',scope:'work',goalId:'public-diagnostic-delivery',baseHash:material.ownerHash});
 const receipt=(await service.submit('B','public-revalidation',material.hash)).receipt;if(!receipt)throw new Error('PUBLIC_CANDIDATE_REVALIDATION_FAILED');
 return {files,service,receipt};
}
async function sealUnit(directory:string) {
 const names:string[]=[];function visit(base=''){for(const entry of readdirSync(join(directory,base),{withFileTypes:true})){const name=join(base,entry.name);if(entry.isDirectory())visit(name);else names.push(name);}}visit();
 freezeJson(join(directory,'completion.json'),{version:3,files:Object.fromEntries(names.map(n=>[n,sha256(readFileSync(join(directory,n)))]))});
}
export async function runReview(entry:any,material:Material,config:RunConfig,parent:string,beforeModelCall:()=>void,fixture:boolean,scenario:string,signal?:AbortSignal) {
 const trace=new TraceRecorder(`${entry.id}-${randomUUID()}`,parent,config.runtime.apiKey?[config.runtime.apiKey]:[]);const directory=trace.directory;
 const {files,service,receipt}=await revalidate(material,directory,entry.id);let output:any;
 try {
  const deadline=performance.now()+entry.wallMs;const resources={spentCalls:0,spentTools:0,spentDispatches:0,remainingCalls:1,remainingTools:256,remainingDispatches:48,remainingMs:entry.wallMs};
  const input=buildIntegrationInput(service,'A',receipt,material.task.prompt,resources,{actor:'B',goalId:receipt.goalId,baseHash:material.ownerHash},signal);
  const prompt=integrationPrompt(input,entry.layout);freezeJson(join(directory,'integration-input.json'),input);freezeJson(join(directory,'prompt.json'),{prompt});
  freezeJson(join(directory,'manifest.json'),{version:3,source:sourceIdentity(),entry,config:publicRepairConfig(config),profile:repairDecisionProfile(entry.outputTokens,config.runtime.contextWindow),publicKey:service.publicKey,receipt});
  const createMockStream=fixture?()=>((model:any)=>{const stream=createAssistantMessageEventStream();const message:any={role:'assistant',api:model.api,provider:model.provider,model:model.id,timestamp:Date.now(),
   content:[{type:'text',text:JSON.stringify({action:'reject',candidateHash:scenario==='wrong-hash'&&entry.layout==='bound'?material.ownerHash:material.hash,
    reasonCategory:scenario==='syntax-contradiction'&&entry.layout==='bound'?'candidate_syntax':'semantics',reason:'Synthetic semantic rejection; public examples are not a complete proof'})}],stopReason:'stop',
   usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};stream.push({type:'done',reason:'stop',message});stream.end();return stream;}):undefined;
  const runtime=new ArtifactRuntime(config.runtime,service,{createMockStream,beforeModelCall},artifactProfile.toolRecovery);runtime.planned.set(entry.id,{kind:'decision',calls:1,wallMs:entry.wallMs,outputTokens:entry.outputTokens});
  const runConfig={...config,maxTasks:48,maxModelCalls:1};const report=await runExperiment(runConfig,[{id:entry.id,prompt}],runtime,trace.emit,{signal,resources:{deadline,maxTools:256},runId:trace.runId});
  trace.writeJson('report.json',report);let decision=null,protocolError=null;
  try {decision=parseArtifactIntegration(report.results[0]!.answer,input);}catch(e){protocolError=(e as Error).message;}
  output={entry,kind:'candidate-review-not-solving',newCalls:report.usage.modelCalls,usage:report.usage,decision,protocolError,execution:report.results[0],candidateHash:material.hash};
  freezeJson(join(directory,'output.json'),output);
 } finally {await files.close();}
 await sealUnit(directory);return {...entry,directory,frozen:true,...output};
}
export function classifyRepairFailure(events:any[],output:any,report:any) {
 const status=events.filter(e=>e.type==='pi.http_response').map(e=>e.data.status);
 const errors=[output.execution?.error,output.execution?.reason,...(output.phases??[]).map((p:any)=>p.error),...(report.results??[]).map((r:any)=>r.error)].filter(Boolean).join('\n');
 const auth=status.some(s=>s===401||s===403)||/invalid.api.key|unauthorized/i.test(errors);
 const service=auth||status.some(s=>s===429||s>=500)||/fetch failed|ECONNRESET|ENOTFOUND/i.test(errors);
 return {auth,service,security:events.some(e=>e.type==='member.bounty.artifact.protocol_error'&&/RECEIPT|TARGET_MISMATCH|CHECK_MISMATCH|OWNER_VERSION_CHANGED/.test(e.data.code??'')),
  resource:events.some(e=>e.type==='pi.tool_diagnostic'&&e.data.code==='TOOL_BUDGET_DENIED')};
}
function failureReason(directory:string) {
 const events=readFileSync(join(directory,'events.jsonl'),'utf8').trim().split('\n').filter(Boolean).map(l=>JSON.parse(l));
 return classifyRepairFailure(events,readFrozenJson(join(directory,'output.json')),JSON.parse(readFileSync(join(directory,'report.json'),'utf8')));
}
export async function dryRunRepairPlan(directory:string,config:RunConfig){
 const plan=validateRepairPlan(directory,config);const previews=[];
 for(const entry of plan.entries.filter((e:any)=>e.kind==='integration')) {
  const material=readFrozenJson(join(directory,`candidate-${entry.sourceOrder}.json`)) as Material;
  previews.push({id:entry.id,candidateHash:material.hash,ownerHash:material.ownerHash,layout:entry.layout,outputTokens:entry.outputTokens,wallMs:entry.wallMs,modelCalls:0});
 }
 return {version:3,providerRequests:0,modelCalls:0,maxUnits:plan.maxUnits,maxNewCalls:plan.maxNewCalls,previews,authorization:'not granted by dry-run'};
}
export async function executeRepairPlan(directory:string,config:RunConfig,options:{fixture?:boolean;scenario?:string;liveOptIn?:string;resume?:boolean;review?:any;signal?:AbortSignal;pauseAfterA?:boolean}={}){
 if(!options.fixture&&!options.liveOptIn)throw new Error('EXPLICIT_PLAN_BOUND_LIVE_OPT_IN_REQUIRED');
 const plan=validateRepairPlan(directory,config),fixture=options.fixture===true,planHash=sha256(readFileSync(join(directory,'plan.json')));
 if(fixture!==(plan.kind==='scripted-tool-fixture')||fixture&&config.runtime.provider!=='mock')throw new Error('REPAIR_PROVIDER_FIXTURE_MISMATCH');
 if(!fixture&&options.liveOptIn!==planHash)throw new Error('EXPLICIT_PLAN_BOUND_LIVE_OPT_IN_REQUIRED');
 if(existsSync(join(directory,'execution.json')))throw new Error('REPAIR_PLAN_ALREADY_COMPLETED');
 let attempts:any[]=[],reserved=0,reason:string|null=null,consecutive=0,currentEntry:any=null,currentReserved=0;
 if(options.resume) {
  const stage=readFrozenJson(join(directory,'awaiting-review.json')) as any;attempts=stage.attempts;reserved=stage.reservedCalls;
  if(attempts.length!==4)throw new Error('A stage incomplete');for(const a of attempts)verifyFrozenAttempt(a.directory);
  const review=options.review;
  if(!review||review.planSha256!==planHash||review.reviewer!==(fixture?'synthetic_fixture':'human')||review.reviewedNewUnits?.join(',')!=='A2,A3'||review.decisionOutputHashes?.join(',')!==[attempts[1],attempts[2]].map(a=>sha256(readFileSync(join(a.directory,'output.json')))).join(',')||typeof review.oldSyntaxMisattributed!=='boolean'||!review.reason?.trim())throw new Error('EXPLICIT_A_REVIEW_REQUIRED');
  freezeJson(join(directory,'resume-started.json'),{at:new Date().toISOString(),planSha256:planHash});freezeJson(join(directory,'review-a.json'),review);
  if(review.oldSyntaxMisattributed)reason='a_human_version_gate_failed';
 } else freezeJson(join(directory,'execution-started.json'),{at:new Date().toISOString(),planSha256:planHash});
 const reserve=()=>{if(reserved>=49)throw new Error('CALIBRATION_GLOBAL_CALL_LIMIT');reserved++;};
 try {
  for(const entry of plan.entries.slice(attempts.length)) {
   if(reason)break;if(options.signal?.aborted){reason='operator_cancelled';break;}validateRepairPlan(directory,config);
   for(const previous of attempts)if(previous.frozen)verifyFrozenAttempt(previous.directory);
   if(entry.order===5&&!options.resume&&(!fixture||options.pauseAfterA)) {
    freezeJson(join(directory,'awaiting-review.json'),{version:3,attempts,reservedCalls:reserved,requiredNewUnits:['A2','A3'],planSha256:planHash});return {stage:'awaiting_human_a_review',attempts:4,reservedCalls:reserved};
   }
   freezeJson(join(directory,`unit-${entry.id}-started.json`),{...entry,at:new Date().toISOString()});currentEntry=entry;currentReserved=reserved;let row:any;
   if(entry.kind==='integration')row=await runReview(entry,readFrozenJson(join(directory,`candidate-${entry.sourceOrder}.json`)) as Material,config,directory,reserve,fixture,options.scenario??'normal',options.signal);
   else {
    const snapshot=entry.kind==='snapshot'?readFrozenJson(join(directory,'snapshot-23.json')) as RecoverySnapshot:undefined;
    const task=structuredClone(plan.task);task.limits={logicalCalls:32,wallTimeMs:600000};
    const run=await runFoundation({config,task,method:entry.kind==='single'?'single':'bounty',snapshot,outputDir:directory,codeTokens:8192,decisionTokens:plan.profile.decisionTokens,metadata:{repairPlanId:plan.id,...entry},signal:options.signal,fixture:fixture?artifactFixture():undefined,beforeModelCall:reserve});
    row={...entry,directory:run.directory,frozen:true,runId:run.runId,newCalls:run.report.usage.modelCalls-(snapshot?.priorUsage.modelCalls??0),artifactTerminal:run.artifactTerminal,syntax:run.syntax,usage:run.report.usage};
   }
   verifyFrozenAttempt(row.directory);const failure=failureReason(row.directory);row.serviceFailure=failure.service;row.authenticationFailure=failure.auth;
   attempts.push(row);freezeJson(join(directory,`unit-${entry.id}-ended.json`),row);currentEntry=null;
   consecutive=failure.service?consecutive+1:0;
   if(failure.auth)reason='authentication_failure';else if(failure.security)reason='security_boundary_failure';else if(failure.resource)reason='resource_boundary_stopped';else if(consecutive>=3)reason='three_consecutive_service_failures';
   else if(entry.layout==='bound'&&row.protocolError&&!failure.service)reason=row.execution?.status==='success'?'a_new_version_protocol_gate_failed':'a_new_execution_gate_failed';
   if(reason)break;
  }
 }catch(error){reason='orchestration_or_frozen_integrity_failure';const message=redact((error as Error).message,config.runtime.apiKey?[config.runtime.apiKey]:[]);
  if(currentEntry){const failed={...currentEntry,frozen:false,error:message,newCalls:reserved-currentReserved,usageAvailability:'unavailable',callCountBasis:'conservative reservations'};attempts.push(failed);freezeJson(join(directory,`unit-${currentEntry.id}-ended.json`),failed);}
  freezeJson(join(directory,'orchestration-error.json'),{reason,error:message});}
 const result={version:3,actualUnits:attempts.length,startedUnits:readdirSync(directory).filter(n=>/^unit-.*-started.json$/.test(n)).length,maxUnits:6,maxNewCalls:49,reservedCalls:reserved,newCalls:attempts.reduce((n,a)=>n+a.newCalls,0),reason,attempts,unrun:plan.entries.filter((e:any)=>!existsSync(join(directory,`unit-${e.id}-started.json`))),at:new Date().toISOString(),fixture};
 freezeJson(join(directory,'execution.json'),result);return result;
}
export async function gradeRepairPlan(directory:string){
 const execution=readFrozenJson(join(directory,'execution.json')) as any;if(existsSync(join(directory,'grading.json')))throw new Error('Grades already exist');
 const grades=[];for(const row of execution.attempts){if(row.frozen)verifyFrozenAttempt(row.directory);if(row.id.startsWith('B'))grades.push(row.frozen?await scoreFoundation(row.directory):{taskId:'dev-patch-01',passed:false,reason:'unfrozen_orchestration_failure'});}
 freezeJson(join(directory,'grading.json'),{version:3,scope:'Frozen B artifacts only; A is version-bound review, not solving',grades});return grades;
}
async function main(){
 const {values}=parseArgs({options:{action:{type:'string'},config:{type:'string'},plan:{type:'string'},out:{type:'string',default:'runs/foundation-repair-plans'},id:{type:'string'},fixture:{type:'boolean',default:false},'live-opt-in':{type:'string'},'a-review':{type:'string'},'decision-tokens':{type:'string'},scenario:{type:'string',default:'normal'}}});
 if(values['decision-tokens']!==undefined&&values.action!=='plan')throw new Error('Decision output limit can only be set when creating a NEW plan');
 const path=values.config??(values.fixture?'configs/bounty/code-mock.json':'configs/bounty/foundation-repair.json');
 const live=(values.action==='run'||values.action==='resume')&&!values.fixture;
 if(live&&!values['live-opt-in'])throw new Error('EXPLICIT_PLAN_BOUND_LIVE_OPT_IN_REQUIRED');
 if(live&&existsSync('.env'))loadEnvFile('.env');const config=repairConfig(path,live);
 if(values.action==='plan'){console.log(`Frozen repair plan: ${prepareRepairPlan(config,values.out!,{fixture:values.fixture,id:values.id,decisionTokens:values['decision-tokens']===undefined?undefined:Number(values['decision-tokens'])})}`);return;}
 if(!values.plan)throw new Error('Specify --plan');const directory=resolve(values.plan);
 if(values.action==='dry-run'){console.log(JSON.stringify(await dryRunRepairPlan(directory,config)));return;}
 if(values.action==='score'){console.log(JSON.stringify(await gradeRepairPlan(directory)));return;}
 if(!['run','resume'].includes(values.action??''))throw new Error('Use plan/dry-run/run/resume/score');
 const abort=new AbortController(),cancel=()=>abort.abort();process.once('SIGINT',cancel);process.once('SIGTERM',cancel);
 try {console.log(JSON.stringify(await executeRepairPlan(directory,config,{fixture:values.fixture,scenario:values.scenario,liveOptIn:values['live-opt-in'],resume:values.action==='resume',review:values['a-review']?JSON.parse(readFileSync(values['a-review'],'utf8')):undefined,signal:abort.signal})));}
 finally{process.removeListener('SIGINT',cancel);process.removeListener('SIGTERM',cancel);}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(redact(e.message,[process.env.UST_API_KEY??'']));process.exitCode=1;});
