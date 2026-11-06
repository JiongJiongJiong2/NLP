import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadEnvFile } from 'node:process';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { redact, type RunConfig } from '../src/index.js';
import { repairConfig, publicRepairConfig } from './foundation-repair-calibration.js';
import { toolUnit } from './hkgai-execution-calibration.js';
import { sourceIdentity } from './run-suite.js';
import { freezeJson, readFrozenJson, sha256 } from './io.js';

const root='runs/hkgai-execution-configuration-2026-11-06';
function evidence(fixture:boolean){
 if(fixture)return{priorCalls:0,capacity:{declaredContextTokens:262144,operationalOutputCeiling:258048},files:{}};
 const first=join(root,'hkgai-execution-live-2026-11-06/execution.json'),second=join(root,'hkgai-execution-backend-validation-2026-11-06/execution.json'),caps=join(root,'hkgai-execution-backend-validation-2026-11-06/derived-capabilities.json');
 const a=readFrozenJson(first) as any,b=readFrozenJson(second) as any,c=readFrozenJson(caps) as any;
 if(a.reservedCalls!==1||a.httpAttempts!==1||b.reservedCalls!==5||b.httpAttempts!==5||a.planSha256!=='ec024290aece3e7edffe011bef6b858d73087f137f44c740df69ea294ce973dc'||b.planSha256!=='dcc241e94323c4e95f89c0842aef89e684882bd51401e135e2e4044e4ef5dc2b')throw new Error('Prior calibration accounting mismatch');
 return{priorCalls:6,capacity:c,files:Object.fromEntries([first,second,caps].map(p=>[p,sha256(readFileSync(p))]))};
}
function operational(config:RunConfig,proof:ReturnType<typeof evidence>):RunConfig{return{...config,runtime:{...config.runtime,contextWindow:proof.capacity.declaredContextTokens,maxOutputTokens:proof.capacity.operationalOutputCeiling,contextReserveTokens:1024,outputTokenPolicy:'explicit',timeoutMs:300000}};}
export function prepareToolPlan(config:RunConfig,out:string,id:string,fixture=false){
 if(!/^[A-Za-z0-9_-]+$/.test(id))throw new Error('Invalid plan id');const source=sourceIdentity();if(!fixture&&source.dirty)throw new Error('Clean committed source required');if(fixture!==(config.runtime.provider==='mock'))throw new Error('Fixture/provider mismatch');
 const proof=evidence(fixture),cfg=operational(config,proof);mkdirSync(resolve(out),{recursive:true});const directory=join(resolve(out),id);mkdirSync(directory);
 freezeJson(join(directory,'plan.json'),{version:1,source,fixture,proof,config:publicRepairConfig(cfg),maxNewCalls:3,maxCombinedCalls:proof.priorCalls+3,timeoutMs:300000,
  purpose:'Independent complete tool-parameter calibration only. Retain A3 timeout; do not retry it or run G1/G2.',authorization:'Remaining three of the user-authorized bounded nine-call calibration.'});return directory;
}
function validate(directory:string,config:RunConfig){const p=readFrozenJson(join(directory,'plan.json')) as any;const proof=evidence(p.fixture),cfg=operational(config,proof);
 if(!isDeepStrictEqual(p.source,sourceIdentity())||!isDeepStrictEqual(p.proof,proof)||!isDeepStrictEqual(p.config,publicRepairConfig(cfg))||p.maxNewCalls!==3||p.maxCombinedCalls!==proof.priorCalls+3)throw new Error('TOOL_CALIBRATION_FROZEN_MISMATCH');return{plan:p,config:cfg};}
export async function executeToolPlan(directory:string,config:RunConfig,opt:{fixture?:boolean;liveOptIn?:string;signal?:AbortSignal}={}){
 const {plan,config:cfg}=validate(directory,config),hash=sha256(readFileSync(join(directory,'plan.json')));if(plan.fixture!==!!opt.fixture||!plan.fixture&&opt.liveOptIn!==hash)throw new Error('EXPLICIT_PLAN_BOUND_LIVE_OPT_IN_REQUIRED');
 freezeJson(join(directory,'execution-started.json'),{at:new Date().toISOString(),planSha256:hash});let reserved=0,unit:any=null,reason:string|null=null;
 const before=()=>{validate(directory,config);if(reserved>=3)throw new Error('GLOBAL_CALIBRATION_CALL_LIMIT');freezeJson(join(directory,`request-${++reserved}-reserved.json`),{call:reserved,priorCalls:plan.proof.priorCalls});};
 try{unit=await toolUnit(cfg,directory,before,plan.fixture,opt.signal);if(!unit.passed)reason='Tool task ended without a real root receipt';}catch(e){reason=String(redact((e as Error).message,cfg.runtime.apiKey?[cfg.runtime.apiKey]:[]));}
 const events=unit?readFileSync(join(unit.directory,'events.jsonl'),'utf8').split('\n').filter(Boolean).map(l=>JSON.parse(l)):[];
 const result={version:1,planSha256:hash,fixture:plan.fixture,passed:reason===null,reason,reservedCalls:reserved,priorCalls:plan.proof.priorCalls,combinedCalls:plan.proof.priorCalls+reserved,httpAttempts:events.filter(e=>e.type==='pi.http_request.started').length,unit,
  requests:events.filter(e=>e.type==='pi.request_parameters').map(e=>e.data),responses:events.filter(e=>e.type==='pi.wire_response').map(e=>e.data),toolArguments:events.filter(e=>e.type==='pi.tool_arguments').map(e=>e.data),at:new Date().toISOString()};freezeJson(join(directory,'execution.json'),result);return result;
}
async function main(){const{values}=parseArgs({options:{action:{type:'string'},plan:{type:'string'},out:{type:'string',default:root},id:{type:'string'},fixture:{type:'boolean',default:false},'live-opt-in':{type:'string'}}});
 if(!['plan','dry-run','run'].includes(values.action??''))throw new Error('Use plan/dry-run/run');const live=values.action==='run'&&!values.fixture;if(live&&!values['live-opt-in'])throw new Error('EXPLICIT_PLAN_BOUND_LIVE_OPT_IN_REQUIRED');if(live&&existsSync('.env'))loadEnvFile('.env');const config=repairConfig(values.fixture?'configs/bounty/code-mock.json':'configs/bounty/foundation-repair.json',live);
 if(values.action==='plan'){if(!values.id)throw new Error('Specify --id');console.log(prepareToolPlan(config,values.out!,values.id,values.fixture));return;}if(!values.plan)throw new Error('Specify --plan');const directory=resolve(values.plan);
 if(values.action==='dry-run'){validate(directory,config);console.log(JSON.stringify({providerRequests:0,maxNewCalls:3}));return;}
 const controller=new AbortController(),cancel=()=>controller.abort();process.once('SIGINT',cancel);process.once('SIGTERM',cancel);try{const r=await executeToolPlan(directory,config,{fixture:values.fixture,liveOptIn:values['live-opt-in'],signal:controller.signal});console.log(JSON.stringify({directory,passed:r.passed,reason:r.reason,reservedCalls:r.reservedCalls,httpAttempts:r.httpAttempts,combinedCalls:r.combinedCalls}));}finally{process.removeListener('SIGINT',cancel);process.removeListener('SIGTERM',cancel);}}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(redact(e.message,[process.env.UST_API_KEY??'']));process.exitCode=1;});
