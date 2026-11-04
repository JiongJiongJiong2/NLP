import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadEnvFile } from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { parseConfig, readJson, redact, type RunConfig } from '../src/index.js';
import { parseTaskPackages } from './contracts.js';
import { sourceIdentity } from './run-suite.js';
import { freezeJson, readFrozenJson, sha256 } from './io.js';
import { runFoundation, foundationScorerIdentity, type RecoverySnapshot } from './foundation.js';
import { artifactProfile } from '../src/strategies/bounty/artifact-strategies.js';
import { verifyArtifactSignature } from '../src/services/artifacts.js';
import type { PiRuntimeOptions } from '../src/runtime/pi-runtime.js';
import { artifactFixture } from './fixtures/scripted-artifact.js';

const tasks = () => parseTaskPackages(readJson(fileURLToPath(new URL('./fixtures/cooperation-dev-v2/tasks.json', import.meta.url))));
function publicConfig(config: RunConfig) { return redact(config, config.runtime.apiKey ? [config.runtime.apiKey] : []); }
export function prepareFoundationPlan(config: RunConfig, auditDirectory: string, output: string, fixture = false) {
  if ((fixture ? config.runtime.provider !== 'mock' : config.runtime.provider !== 'ust') || config.runtime.temperature !== 0) throw new Error('Calibration provider/fixture mismatch or temperature differs');
  const source = sourceIdentity(); if (!fixture && source.dirty) throw new Error('Commit implementation/tests/plan before preparing live calibration');
  const id = `foundation-calibration-${randomUUID()}`, directory = join(resolve(output), id); mkdirSync(directory, { recursive: true });
  const snapshots: Record<string,string> = {};
  for (const order of [23,27,28]) {
    const value = readFrozenJson(join(auditDirectory,`snapshot-${order}.json`)) as RecoverySnapshot;
    snapshots[String(order)] = freezeJson(join(directory,`snapshot-${order}.json`),value);
  }
  const singles = tasks().flatMap((task,index) => (index===1?[8192,2048]:[2048,8192]).map((codeTokens)=>({ taskId:task.id,codeTokens })));
  const entries = [...singles.map((entry,index)=>({order:index+1,kind:'single',...entry})),
    ...[1,2].flatMap((repeat)=>[23,27,28].map((sourceOrder,index)=>({order:7+(repeat-1)*3+index,kind:'snapshot',sourceOrder,repeat,codeTokens:8192})))];
  freezeJson(join(directory,'plan.json'),{ version:2,id,source,kind:fixture?'scripted-tool-fixture':'exploratory',createdAt:new Date().toISOString(),config:publicConfig(config),profile:artifactProfile,
    tasks:tasks(),snapshots,entries,maxAttempts:12,singleLimits:{logicalCalls:32,wallTimeMs:600000},
    helperLimits:{modelCalls:12,wallTimeMs:180000,rootCalls:32,rootMs:600000},
    gate:'All three 8192 single attempts have a valid service-confirmed terminal root artifact and valid syntax; no hidden-score condition',
    scorerVersion:foundationScorerIdentity(),seed:'unsupported',retries:'No whole-attempt retry; one HTTP attempt per logical call',
    stopping:'Authentication failure immediately; three consecutive explicit HTTP/network service failures; gate failure stops stage two' });
  return directory;
}
export async function executeFoundationPlan(directory: string, config: RunConfig, signal?: AbortSignal, fixture?: PiRuntimeOptions['createMockStream']) {
  const plan=readFrozenJson(join(directory,'plan.json')) as any;
  if(plan.version!==2||plan.maxAttempts!==12||plan.entries.length!==12||!isDeepStrictEqual(plan.source,sourceIdentity())||plan.kind!=='scripted-tool-fixture'&&plan.source.dirty
    ||!isDeepStrictEqual(plan.config,publicConfig(config))||plan.scorerVersion!==foundationScorerIdentity())throw new Error('Calibration frozen source/configuration mismatch');
  if(!!fixture!==(plan.kind==='scripted-tool-fixture')||fixture&&config.runtime.provider!=='mock')throw new Error('Fixture cannot replace real calibration');
  for(const [order,digest] of Object.entries(plan.snapshots))if(sha256(readFileSync(join(directory,`snapshot-${order}.json`)))!==digest)throw new Error('Recovery snapshot differs from plan');
  if(!isDeepStrictEqual(plan.tasks,tasks())||!isDeepStrictEqual(plan.profile,artifactProfile)
    ||plan.entries.some((entry:any,index:number)=>entry.order!==index+1||index<6&&entry.kind!=='single'||index>=6&&entry.kind!=='snapshot')
    ||plan.entries.filter((entry:any)=>entry.kind==='single'&&entry.codeTokens===8192).length!==3)throw new Error('Calibration conditions differ from fixed plan');
  freezeJson(join(directory,'execution-started.json'),{at:new Date().toISOString(),planSha256:sha256(readFileSync(join(directory,'plan.json')))});
  const attempts:any[]=[];let reason:string|null=null;let externalBlock:string|null=null;let consecutive=0;let gate:boolean|null=null;
  try {
    for(const entry of plan.entries) {
      if(signal?.aborted){reason='operator_cancelled';break;}
      if(!isDeepStrictEqual(plan.source,sourceIdentity())){reason='source_changed';break;}
      if(entry.order===7) {
        const eligible=attempts.filter(a=>a.kind==='single'&&a.codeTokens===8192);
        gate=eligible.length===3&&eligible.every(a=>a.artifactTerminal&&a.syntax.status==='valid');
        freezeJson(join(directory,'stage-two-gate.json'),{passed:gate,criteria:plan.gate,orders:eligible.map(a=>a.order)});
        if(!gate){reason='8192_terminal_gate_failed';break;}
      }
      freezeJson(join(directory,`attempt-${entry.order}-started.json`),{...entry,at:new Date().toISOString()});
      console.log(`[${entry.order}/12] ${entry.kind} ${entry.taskId??entry.sourceOrder} output=${entry.codeTokens} started`);
      try {
        const snapshot=entry.kind==='snapshot'?readFrozenJson(join(directory,`snapshot-${entry.sourceOrder}.json`)) as RecoverySnapshot:undefined;
        const task=structuredClone(snapshot?.task??plan.tasks.find((t:any)=>t.id===entry.taskId));task.limits={logicalCalls:32,wallTimeMs:600000};
        const run=await runFoundation({config,task,outputDir:directory,codeTokens:entry.codeTokens,snapshot,metadata:entry,signal,fixture});
        const manifest=readFrozenJson(join(run.directory,'manifest.json')) as any,output=readFrozenJson(join(run.directory,'output.json')) as any;
        const confirmed=!!output.receipt&&verifyArtifactSignature(output.receipt,manifest.publicKey)&&output.receipt.scope==='root';
        const errors=readFileSync(join(run.directory,'events.jsonl'),'utf8').split('\n').filter(Boolean).map(l=>JSON.parse(l)).map(e=>e.data?.error??'').join('\n');
        const auth=/\b(401|403)\b|invalid.api.key|unauthorized/i.test(errors);
        const service=auth||/\b(429|500|502|503|504)\b|fetch failed|ECONNRESET|ENOTFOUND|terminated/i.test(errors);consecutive=service?consecutive+1:0;
        const record={...entry,directory:run.directory,runId:run.runId,artifactTerminal:confirmed,syntax:run.syntax,rootStatus:run.report.results[0]!.status,
          totalRootUsage:run.report.usage,newCalls:run.report.usage.modelCalls-(snapshot?.priorUsage.modelCalls??0),frozen:true,at:new Date().toISOString(),serviceFailure:service};
        attempts.push(record);freezeJson(join(directory,`attempt-${entry.order}-ended.json`),record);
        console.log(`[${entry.order}/12] root=${record.rootStatus}; terminal=${confirmed}; syntax=${run.syntax.status}; newCalls=${record.newCalls}; correctness=pending`);
        if(auth||consecutive>=3){externalBlock=auth?'authentication_failure':'three_consecutive_service_failures';reason=externalBlock;break;}
      }catch(error){const record={...entry,frozen:false,error:redact(error instanceof Error?error.message:String(error),config.runtime.apiKey?[config.runtime.apiKey]:[])};
        attempts.push(record);freezeJson(join(directory,`attempt-${entry.order}-ended.json`),record);reason='orchestration_error';break;}
    }
  }finally {
    freezeJson(join(directory,'execution.json'),{version:2,plannedMaximum:12,actualAttempts:attempts.length,frozenAttempts:attempts.filter(a=>a.frozen).length,
      reason,externalBlock,gate,unrun:plan.entries.slice(attempts.length),attempts,at:new Date().toISOString()});
  }
  return {attempted:attempts.length,reason,externalBlock,gate};
}
async function main() {
  if(existsSync('.env'))loadEnvFile('.env');
  const {values}=parseArgs({options:{action:{type:'string'},config:{type:'string',default:'configs/bounty/hkgai-v2.json'},
    audit:{type:'string',default:'runs/foundation-audit-2026-11-04'},out:{type:'string',default:'runs/foundation-live'},plan:{type:'string'},
    fixture:{type:'boolean',default:false},'fixture-scenario':{type:'string',default:'normal'}}});
  const config=parseConfig(readJson(values.config!));
  if(!['normal','gate-fail'].includes(values['fixture-scenario']!))throw new Error('Unknown calibration fixture');
  if(values.action==='plan'){console.log(`Frozen calibration: ${prepareFoundationPlan(config,resolve(values.audit!),values.out!,values.fixture)}`);return;}
  if(values.action!=='run'||!values.plan)throw new Error('Use --action plan, then --action run --plan DIRECTORY');
  const abort=new AbortController(),cancel=()=>abort.abort();process.once('SIGINT',cancel);process.once('SIGTERM',cancel);
  try{console.log(JSON.stringify(await executeFoundationPlan(resolve(values.plan),config,abort.signal,values.fixture?artifactFixture(values['fixture-scenario'] as 'normal'|'gate-fail'):undefined)));}finally{process.removeListener('SIGINT',cancel);process.removeListener('SIGTERM',cancel);}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(redact(e.message,[process.env.UST_API_KEY??'']));process.exitCode=1;});
