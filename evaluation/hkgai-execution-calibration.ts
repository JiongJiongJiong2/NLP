import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadEnvFile } from 'node:process';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { randomUUID } from 'node:crypto';
import { createAssistantMessageEventStream } from '@mariozechner/pi-ai';
import { PiRuntime } from '../src/runtime/pi-runtime.js';
import { ArtifactRuntime } from '../src/runtime/artifact-runtime.js';
import { ArtifactService } from '../src/services/artifacts.js';
import { WorkspaceStore, contentHash } from '../src/services/workspaces.js';
import { TraceRecorder, runExperiment, redact, type RunConfig, type TaskResult } from '../src/index.js';
import { artifactProfile } from '../src/strategies/bounty/artifact-strategies.js';
import { repairConfig, publicRepairConfig, runReview } from './foundation-repair-calibration.js';
import { historicalDelivery, historicalFoundationDirectory } from './audit-foundation-repair.js';
import { sourceIdentity } from './run-suite.js';
import { freezeJson, readFrozenJson, sha256 } from './io.js';
import { parseTaskPackages } from './contracts.js';
import { developmentRepairs } from './fixtures/scripted-bounty-v2.js';
import { failureStream } from '../src/runtime/mock-stream.js';

export const executionCalibrationPolicy={version:2,maxNewCalls:8,priorProbeCalls:1,maxCombinedNewCalls:9,httpAttemptsPerLogicalCall:1,retries:0,
 stages:['capacity-probe','output-validation','provider-default','A2-bound','A3-bound','tool-parameters'],
 capacityProbe:1048576,capacityProbeMs:60000,probeMs:120000,decisionMs:180000,toolMs:300000,
 contextReserveTokens:1024,toolCalls:3,
 interpretation:'Transport/configuration calibration only. No G1 B units, strategy comparison, hidden grading, or capability benchmark.'};

/** Parse only explicit server declarations, never a model's prose or deployment-name suffix. */
export function capacityEvidence(error:string){
 const contextPatterns=[/maximum context length is\s*(\d+)/i,/max_model_len\s*(?:=|:|is)\s*(\d+)/i,/maximum context (?:length|size)\s*(?:=|:)\s*(\d+)/i];
 const outputPatterns=[/max_tokens[^\n]{0,100}must be (?:less than or equal to|at most)\s*(\d+)/i,/max_tokens[^\n]{0,100}must be in\s*\(0,\s*(\d+)\]/i,/max_tokens[^\n]{0,100}maximum (?:allowed )?(?:value|is)\s*(?:=|:)?\s*(\d+)/i];
 const find=(patterns:RegExp[])=>{for(const re of patterns){const m=error.match(re);if(m){const n=Number(m[1]);if(Number.isSafeInteger(n)&&n>0)return n;}}return null;};
 return {declaredContextTokens:find(contextPatterns),declaredMaxOutputTokens:find(outputPatterns)};
}
export function defaultObservation(result:TaskResult,responses:{wireFinishReason?:string|null}[]){
 if(result.status==='success'){
  try{if(isDeepStrictEqual(JSON.parse(result.answer),{ok:true}))return{completed:true,observedOutputTokens:result.usage.outputTokens};}catch{}
  throw new Error('Default-parameter response is not the requested complete JSON');
 }
 if(responses.some(r=>r.wireFinishReason==='length'))return{completed:false,observedOutputTokens:result.usage.outputTokens,finishReason:'length',interpretation:'This default request truncated; explicit calibrated ceilings remain eligible. No global default maximum inferred.'};
 throw new Error('Unexplained default-parameter request failure');
}
function fixtureMaterial(order:number){
 const task=parseTaskPackages(JSON.parse(readFileSync('evaluation/fixtures/cooperation-dev-v2/tasks.json','utf8')))[2]!;
 const source=developmentRepairs[task.id]!,ownerSource='export function solve(x){';
 return {order,task,source,hash:contentHash(source),ownerSource,ownerHash:contentHash(ownerSource),provenance:{kind:'explicit-public-engineering-fixture'}};
}
export function prepareExecutionCalibration(config:RunConfig,out:string,id:string,fixture=false){
 const source=sourceIdentity();if(!fixture&&source.dirty)throw new Error('Calibration requires clean committed source');
 if(fixture!==(config.runtime.provider==='mock'))throw new Error('Fixture/provider mismatch');
 if(!/^[A-Za-z0-9_-]+$/.test(id))throw new Error('Invalid plan id');
 mkdirSync(resolve(out),{recursive:true});const directory=join(resolve(out),id);mkdirSync(directory);
 const inputs:Record<string,string>={};
 for(const order of [8,11]){const material=fixture?fixtureMaterial(order):historicalDelivery(historicalFoundationDirectory,order);const {oldReceipt:_,...publicMaterial}=material as any;inputs[`candidate-${order}.json`]=freezeJson(join(directory,`candidate-${order}.json`),publicMaterial);}
 let priorProbe=null;
 if(!fixture){const path='runs/hkgai-execution-configuration-2026-11-06/hkgai-execution-live-2026-11-06/execution.json';const previous=readFrozenJson(path) as any;if(previous.reservedCalls!==1||previous.httpAttempts!==1||previous.planSha256!=='ec024290aece3e7edffe011bef6b858d73087f137f44c740df69ea294ce973dc')throw new Error('Prior gateway-probe accounting mismatch');priorProbe={path,sha256:sha256(readFileSync(path)),calls:1};}
 freezeJson(join(directory,'plan.json'),{version:1,id,createdAt:new Date().toISOString(),source,fixture,config:publicRepairConfig(config),policy:executionCalibrationPolicy,inputs,priorProbe,
  authorization:'User requested one bounded small live calibration. One gateway probe is spent; max 8 further calls, combined max 9. No G1 replay or G2.',
  operationalOutputRule:'Use a server-declared output maximum, or one successfully accepted generous ceiling within the server-declared context. Fit each request using serialized UTF-8 input estimate plus margin. Unknown native limits remain unknown.',
  stopping:['authentication, network or unexplained service failure','no explicit capacity evidence','failed generous output validation','unexplained default failure (observed default length is recorded)','decision JSON/schema/hash failure','tool task lacks real root receipt','source/input/seal mismatch','operator cancellation'],
  thinking:'No server thinking control is sent. Observe defaults; do not equate Pi thinkingLevel=off with server thinking disabled.'});
 return directory;
}
export function validateExecutionCalibration(directory:string,config:RunConfig){
 const plan=readFrozenJson(join(directory,'plan.json')) as any;
 if(plan.version!==1||!isDeepStrictEqual(plan.source,sourceIdentity())||!isDeepStrictEqual(plan.config,publicRepairConfig(config))||!isDeepStrictEqual(plan.policy,executionCalibrationPolicy)||plan.fixture!==(config.runtime.provider==='mock'))throw new Error('CALIBRATION_SOURCE_CONFIG_MISMATCH');
 for(const [name,hash] of Object.entries(plan.inputs)){if(!/^candidate-(8|11)\.json$/.test(name)||sha256(readFileSync(join(directory,name)))!==hash)throw new Error('CALIBRATION_INPUT_MISMATCH');readFrozenJson(join(directory,name));}
 if(!plan.fixture&&(!plan.priorProbe||sha256(readFileSync(plan.priorProbe.path))!==plan.priorProbe.sha256))throw new Error('Prior probe evidence changed');
 return plan;
}
function seal(directory:string){
 const files:Record<string,string>={};const visit=(base='')=>{for(const e of readdirSync(join(directory,base),{withFileTypes:true})){const name=join(base,e.name);if(e.isDirectory())visit(name);else files[name]=sha256(readFileSync(join(directory,name)));}};visit();freezeJson(join(directory,'completion.json'),{version:1,files});
}
function stream(model:any,text:string,tool?:{name:string;arguments:any}){
 const s=createAssistantMessageEventStream();const m:any={role:'assistant',api:model.api,provider:model.provider,model:model.id,timestamp:Date.now(),content:tool?[{type:'toolCall',id:randomUUID(),...tool}]:[{type:'text',text}],stopReason:tool?'toolUse':'stop',usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};s.push({type:'done',reason:m.stopReason,message:m});s.end();return s;
}
async function rawUnit(config:RunConfig,parent:string,id:string,before:()=>void,fixture:boolean,signal?:AbortSignal){
 const trace=new TraceRecorder(`${id}-${randomUUID()}`,parent,config.runtime.apiKey?[config.runtime.apiKey]:[]);
 const runtime=new PiRuntime({...config.runtime,maxTurns:1},{includeBuiltInTools:false,beforeModelCall:before,
  ...(fixture?{createMockStream:()=>model=>id==='capacity-probe'?failureStream(model,"HTTP 400: This model's maximum context length is 262144 tokens"):stream(model,'{"ok":true}')}:{})});
 const result=await runtime.execute(config.agents[0]!,{id,prompt:'Return ONLY the JSON object {"ok":true}. Keep the response short; a generous ceiling is permission, not a requested length.'},{shared:{},emit:trace.emit,signal,maxModelCalls:1});
 freezeJson(join(trace.directory,'output.json'),{id,result});seal(trace.directory);return {id,directory:trace.directory,frozen:true,result};
}
export async function toolUnit(config:RunConfig,parent:string,before:()=>void,fixture:boolean,signal?:AbortSignal){
 const trace=new TraceRecorder(`tool-parameters-${randomUUID()}`,parent,config.runtime.apiKey?[config.runtime.apiKey]:[]);
 const initial='export function solve(x){return null}',fixed='export function solve(x){return x}';
 const files=new WorkspaceStore(join(trace.directory,'workspaces'),['A'],initial,[{input:{value:'公开🙂'},expected:{value:'公开🙂'}}]);
 const service=new ArtifactService('tool-calibration',files,['A'],trace.emit);const start=performance.now(),deadline=start+executionCalibrationPolicy.toolMs;
 const controller=new AbortController(),cancel=()=>controller.abort();signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();const timer=setTimeout(cancel,Math.max(1,deadline-performance.now()));
 let step=0;
 const runtime=new ArtifactRuntime(config.runtime,service,{beforeModelCall:before,...(fixture?{createMockStream:()=>model=>{const tool=step++===0?{name:'edit_file',arguments:{baseHash:contentHash(initial),operationId:'complete-edit',mode:'replace',text:fixed}}:step===2?{name:'run_checks',arguments:{mode:'public',expectedHash:contentHash(fixed)}}:{name:'check_submit',arguments:{expectedHash:contentHash(fixed)}};return stream(model,'',tool);}}:{})},artifactProfile.toolRecovery);
 runtime.planned.set('tool-calibration',{kind:'code',calls:executionCalibrationPolicy.toolCalls,wallMs:executionCalibrationPolicy.toolMs,outputTokens:config.runtime.maxOutputTokens});
 try{
  await service.initialize(controller.signal);service.grant({actor:'A',workUnitId:'tool-calibration',scope:'root',goalId:'tool-calibration',baseHash:contentHash(initial)});
  const root={id:'tool-calibration',outputKind:'artifact' as const,prompt:`This is a tiny public transport calibration. Replace the supplied source with a complete JS identity function solve(x) returning x. Use edit_file with complete JSON parameters, then run_checks public and check_submit. No prose is needed after successful submission. Initial hash ${contentHash(initial)}. Initial source: ${initial}. Tools share one budget. Keep reasoning and tool arguments concise; a large ceiling is not a request to fill it.`};
  const report=await runExperiment({...config,maxTasks:1,maxModelCalls:executionCalibrationPolicy.toolCalls},[root],runtime,trace.emit,{signal:controller.signal,runId:trace.runId,artifacts:service,resources:{deadline,maxTools:16},strategy:{id:'public-tool-calibration',run:async c=>[await c.execute(root,c.agents[0]!)]}});
  trace.writeJson('report.json',report);freezeJson(join(trace.directory,'output.json'),{id:'tool-parameters',report,receipt:report.results[0]!.artifact??null,finalHash:contentHash(files.read('A')),phases:runtime.records});
  await files.close();seal(trace.directory);return {id:'tool-parameters',directory:trace.directory,frozen:true,passed:!!report.results[0]!.artifact,result:report.results[0]};
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);await files.close();}
}
export async function executeExecutionCalibration(directory:string,config:RunConfig,opt:{fixture?:boolean;liveOptIn?:string;signal?:AbortSignal}={}){
 const plan=validateExecutionCalibration(directory,config);const hash=sha256(readFileSync(join(directory,'plan.json')));
 if(!plan.fixture&&opt.liveOptIn!==hash)throw new Error('EXPLICIT_PLAN_BOUND_LIVE_OPT_IN_REQUIRED');
 if(plan.fixture!==!!opt.fixture)throw new Error('Fixture/provider mismatch');
 freezeJson(join(directory,'execution-started.json'),{at:new Date().toISOString(),planSha256:hash});
 let reserved=0,reason:string|null=null;const units:any[]=[];let current:string|null=null;let capabilities:any=null;
 const before=()=>{validateExecutionCalibration(directory,config);if(opt.signal?.aborted)throw new Error('Operator cancelled');if(reserved>=executionCalibrationPolicy.maxNewCalls)throw new Error('GLOBAL_CALIBRATION_CALL_LIMIT');freezeJson(join(directory,`request-${String(++reserved).padStart(2,'0')}-reserved.json`),{at:new Date().toISOString(),unit:current,call:reserved});};
 const add=(row:any)=>{units.push(row);freezeJson(join(directory,`unit-${row.id}.json`),row);};
 try{
  current='capacity-probe';const probe=await rawUnit({...config,runtime:{...config.runtime,contextWindow:executionCalibrationPolicy.capacityProbe,maxOutputTokens:executionCalibrationPolicy.capacityProbe,contextReserveTokens:undefined,outputTokenPolicy:'explicit',timeoutMs:60000}},directory,current,before,plan.fixture,opt.signal);add(probe);
  const events=readFileSync(join(probe.directory,'events.jsonl'),'utf8').split('\n').filter(Boolean).map(l=>JSON.parse(l));const status=events.filter(e=>e.type==='pi.http_response').at(-1)?.data.status;
  if(!plan.fixture&&status!==400&&status!==422&&!(status===500&&capacityEvidence(probe.result.error??'').declaredContextTokens&&/invalid_request/.test(probe.result.error??'')))throw new Error('Capacity probe did not return an explicit validation rejection; no native maximum inferred');
  capabilities={...capacityEvidence(probe.result.error??''),evidenceUnit:current,contextSource:'explicit server validation error',nativeMaxOutputSource:'unknown unless explicitly declared by server'};
  if(!capabilities.declaredContextTokens)throw new Error('Server did not disclose its context capacity; operational comparison remains blocked');
  const ctx=capabilities.declaredContextTokens;
  let output=capabilities.declaredMaxOutputTokens??ctx-4096;
  if(output<1)throw new Error('Insufficient declared context');
  current='output-validation';const validation=await rawUnit({...config,runtime:{...config.runtime,contextWindow:ctx,maxOutputTokens:output,contextReserveTokens:1024,outputTokenPolicy:'explicit',timeoutMs:120000}},directory,current,before,plan.fixture,opt.signal);add(validation);
  if(validation.result.status!=='success'){
   const more=capacityEvidence(validation.result.error??'');if(!more.declaredMaxOutputTokens)throw new Error('Generous output validation failed without a declared output limit');
   capabilities={...capabilities,declaredMaxOutputTokens:more.declaredMaxOutputTokens,nativeMaxOutputSource:'explicit second server validation error'};output=Math.min(output,more.declaredMaxOutputTokens);
  }else if(!capabilities.declaredMaxOutputTokens)capabilities.acceptedOperationalOutputCeiling=output;
  const operational={...config,runtime:{...config.runtime,contextWindow:ctx,maxOutputTokens:output,contextReserveTokens:1024,outputTokenPolicy:'explicit' as const}};
  freezeJson(join(directory,'derived-capabilities.json'),{planSha256:hash,...capabilities,operationalOutputCeiling:output,policy:'per-request context fit; acceptance is not proof of native maximum'});
  current='provider-default';const defaults=await rawUnit({...operational,runtime:{...operational.runtime,outputTokenPolicy:'provider-default',timeoutMs:120000}},directory,current,before,plan.fixture,opt.signal);add(defaults);
  const defaultEvents=readFileSync(join(defaults.directory,'events.jsonl'),'utf8').split('\n').filter(Boolean).map(l=>JSON.parse(l));
  freezeJson(join(directory,'default-observation.json'),defaultObservation(defaults.result,defaultEvents.filter(e=>e.type==='pi.wire_response').map(e=>e.data)));
  for(const [id,order] of [['A2-bound',8],['A3-bound',11]] as const){
   current=id;const material=readFrozenJson(join(directory,`candidate-${order}.json`)) as any;
   const row=await runReview({id,kind:'integration',layout:'bound',sourceOrder:order,calls:1,wallMs:180000,outputTokens:output},material,operational,directory,before,plan.fixture,'normal',opt.signal);add(row);
   if(row.protocolError||row.execution.status!=='success')throw new Error('Decision JSON/schema/hash validation failed');
  }
  current='tool-parameters';const tool=await toolUnit({...operational,runtime:{...operational.runtime,timeoutMs:300000}},directory,before,plan.fixture,opt.signal);add(tool);
  if(!tool.passed)throw new Error('Tool calibration ended without a real service-issued root receipt');
 }catch(e){reason=String(redact((e as Error).message,config.runtime.apiKey?[config.runtime.apiKey]:[]));}
 const telemetry=units.map(u=>{const es=readFileSync(join(u.directory,'events.jsonl'),'utf8').split('\n').filter(Boolean).map(l=>JSON.parse(l));return{id:u.id,directory:u.directory,httpAttempts:es.filter(e=>e.type==='pi.http_request.started').length,requests:es.filter(e=>e.type==='pi.request_parameters').map(e=>e.data),responses:es.filter(e=>e.type==='pi.wire_response').map(e=>e.data)};});
 const result={version:1,planSha256:hash,fixture:plan.fixture,reason,passed:reason===null,reservedCalls:reserved,maxNewCalls:executionCalibrationPolicy.maxNewCalls,priorProbeCalls:plan.fixture?0:1,combinedCalibrationCalls:reserved+(plan.fixture?0:1),capabilities,units,telemetry,httpAttempts:telemetry.reduce((n,r)=>n+r.httpAttempts,0),unrun:executionCalibrationPolicy.stages.filter(id=>!units.some(u=>u.id===id)),at:new Date().toISOString()};freezeJson(join(directory,'execution.json'),result);return result;
}
async function main(){
 const {values}=parseArgs({options:{action:{type:'string'},config:{type:'string'},plan:{type:'string'},out:{type:'string',default:'runs/hkgai-execution-configuration-2026-11-06'},id:{type:'string'},fixture:{type:'boolean',default:false},'live-opt-in':{type:'string'}}});
 if(!['plan','dry-run','run'].includes(values.action??''))throw new Error('Use plan/dry-run/run');
 const live=values.action==='run'&&!values.fixture;if(live&&!values['live-opt-in'])throw new Error('EXPLICIT_PLAN_BOUND_LIVE_OPT_IN_REQUIRED');
 if(live&&existsSync('.env'))loadEnvFile('.env');const config=repairConfig(values.config??(values.fixture?'configs/bounty/code-mock.json':'configs/bounty/foundation-repair.json'),live);
 if(values.action==='plan'){if(!values.id)throw new Error('Specify --id');console.log(prepareExecutionCalibration(config,values.out!,values.id,values.fixture));return;}
 if(!values.plan)throw new Error('Specify --plan');const directory=resolve(values.plan);
 if(values.action==='dry-run'){validateExecutionCalibration(directory,config);console.log(JSON.stringify({providerRequests:0,maxNewCalls:executionCalibrationPolicy.maxNewCalls,planSha256:sha256(readFileSync(join(directory,'plan.json')))}));return;}
 const controller=new AbortController(),cancel=()=>controller.abort();process.once('SIGINT',cancel);process.once('SIGTERM',cancel);
 try{const r=await executeExecutionCalibration(directory,config,{fixture:values.fixture,liveOptIn:values['live-opt-in'],signal:controller.signal});console.log(JSON.stringify({directory,passed:r.passed,reason:r.reason,reservedCalls:r.reservedCalls,httpAttempts:r.httpAttempts}));}
 finally{process.removeListener('SIGINT',cancel);process.removeListener('SIGTERM',cancel);}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(redact(e.message,[process.env.UST_API_KEY??'']));process.exitCode=1;});
