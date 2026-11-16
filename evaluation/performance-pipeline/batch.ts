/** Public execution only. No gold, scorer or .env import is permitted in this module. */
import { mkdirSync, writeFileSync, readFileSync, openSync, fsyncSync, closeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { runPipeline } from '../../src/strategies/bounty/performance-pipeline/pipeline.js';
import type { Method } from '../../src/strategies/bounty/performance-pipeline/contracts.js';
import type { RunConfig } from '../../src/core/contracts.js';
import type { PiRuntimeOptions } from '../../src/runtime/pi-runtime.js';
import { TraceRecorder, redact } from '../../src/trace.js';
import { digest } from '../../src/strategies/bounty/text-evidence/contracts.js';
import { loadPublic } from './data.js';
import { sealScoreInput } from './seal.js';
import type { RequestJournal } from './journal.js';
export interface PublicAttempt { attemptId:string;taskId:string;taskPath:string;corpusPath:string;method:Method;memoryCondition?:'history'|'warm'|'cold' }
export interface BatchRow extends PublicAttempt {
 status:'not_run'|'submitted'|'failed';reason:string|null;startedAt?:string;persistedElapsedMs?:number;
 outputPath?:string;outputSha256?:string;sealSha256?:string;logicalCalls?:number;httpAttempts?:number;
 transportFailed?:boolean;
}
export interface PublicBatchIndex {version:'performance-batch-v1';stage:string;kind:'fixture'|'live';startedAt:string;terminalAt:string;
 stopReason:string|null;warning:string;rows:BatchRow[];journal:ReturnType<RequestJournal['snapshot']>}
function persist(path:string,value:unknown){writeFileSync(path,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});const fd=openSync(path,'r');try{fsyncSync(fd);}finally{closeSync(fd);}}
/** The controller must validate the plan/authorization and open the stage before entering here.
 * Every planned root stays in the terminal denominator. Started roots are never retried. */
export async function executePublicBatch(o:{stage:string;directory:string;attempts:PublicAttempt[];config:RunConfig;width:1|2|3;
 journal:RequestJournal;organization?:'E3-fixed'|'E3-DAG';signal?:AbortSignal;runtimeOptions?:PiRuntimeOptions;
 stageDeadlineMs:number;fileIdentity?:Record<string,string>;memoryMode?:'empty'|'history'|'paired';memorySnapshot?:Parameters<typeof runPipeline>[0]['memorySnapshot'];beforeRoot?:(attempt:PublicAttempt)=>void}){
 if(!o.attempts.length||new Set(o.attempts.map(a=>a.attemptId)).size!==o.attempts.length||!Number.isFinite(o.stageDeadlineMs))throw Error('BATCH_PLAN');
 for(const a of o.attempts){const p=o.journal.policy.attempts[a.attemptId];if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(a.attemptId)||!p||p.stage!==o.stage||p.maxCalls!==24||p.outputTokens!==4096)throw Error('BATCH_ATTEMPT_SCOPE');}
 if(o.journal.policy.mode==='live'&&(o.config.runtime.provider!=='ust'||o.config.runtime.model!==o.journal.policy.model||o.config.runtime.baseUrl!==o.journal.policy.baseUrl||o.runtimeOptions?.createMockStream))throw Error('BATCH_DEPLOYMENT');
 if(o.journal.policy.mode==='fixture'&&o.config.runtime.provider==='ust'&&!['localhost','127.0.0.1','[::1]'].includes(new URL(o.config.runtime.baseUrl!).hostname))throw Error('FIXTURE_NETWORK_FORBIDDEN');
 const memoryMode=o.memoryMode??'empty';
 if(o.attempts.some(a=>memoryMode==='empty'?a.memoryCondition!==undefined:memoryMode==='history'?a.memoryCondition!=='history':!['warm','cold'].includes(a.memoryCondition??''))||memoryMode==='paired'&&!o.memorySnapshot)throw Error('BATCH_MEMORY_SCOPE');
 let memorySnapshot=o.memorySnapshot;
 const directory=resolve(o.directory);mkdirSync(directory,{recursive:true});
 persist(join(directory,'batch-start.json'),{stage:o.stage,attempts:o.attempts,startedAt:new Date().toISOString()});
 const rows:BatchRow[]=o.attempts.map(a=>({...a,status:'not_run',reason:'not_started'}));let stopReason:string|null=null,consecutiveTransport=0;
 const startedAt=new Date().toISOString();
 for(const row of rows){
  if(o.signal?.aborted)stopReason??='cancelled';if(performance.now()>=o.stageDeadlineMs)stopReason??='stage_deadline';
  if(stopReason){row.reason=stopReason;continue;}
  const assigned=performance.now(),rootDir=join(directory,row.attemptId);row.startedAt=new Date().toISOString();
  // Reserve identity before public input loading or transport creation; errors consume the attempt.
  o.journal.beginAttempt(row.attemptId);mkdirSync(rootDir,{recursive:false});
  persist(join(rootDir,'started.json'),{attemptId:row.attemptId,startedAt:row.startedAt});
  const trace=new TraceRecorder(randomUUID(),join(rootDir,'trace'),o.config.runtime.apiKey?[o.config.runtime.apiKey]:[]);
  let serviceStop:string|null=null,transportFailed=false;
  const emit:typeof trace.emit=(type,data,scope)=>{trace.emit(type,data,scope);if(type==='pi.deployment_error'||type==='pi.http_response'&&[401,403].includes(Number(data.status)))serviceStop='service_authorization_or_deployment';
   if(type==='pi.http_response'&&Number(data.status)>=400||['pi.integrity_transport_error','pi.model_request.interrupted'].includes(type))transportFailed=true;};
  try{
   for(const[file,expected]of Object.entries(o.fileIdentity??{}))if(digest(readFileSync(file))!==expected)throw Error('BATCH_FROZEN_FILE_CHANGED');
   o.beforeRoot?.(row);
   const{task,corpus}=loadPublic(row.taskPath,row.corpusPath);if(task.id!==row.taskId)throw Error('BATCH_TASK_ID');
   const output=await runPipeline({config:o.config,task,corpus,method:row.method,width:o.width,organization:o.organization,emit,signal:o.signal,
    requireCompleteUsage:true,deadlineMs:Math.min(assigned+600000,o.stageDeadlineMs),stateDirectory:join(rootDir,'state'),memoryUpdates:memoryMode==='history',memorySnapshot:memoryMode==='history'?memorySnapshot:row.memoryCondition==='warm'?o.memorySnapshot:undefined,requestGate:o.journal.gate(row.attemptId),runtimeOptions:o.runtimeOptions});
   if(memoryMode==='history')memorySnapshot=output.memoryFinal;
   const outputPath=join(rootDir,'output.json');persist(outputPath,redact(output,o.config.runtime.apiKey?[o.config.runtime.apiKey]:[]));sealScoreInput(outputPath,task,corpus);
   if(output.final)writeFileSync(join(rootDir,'answer.md'),(output.final as{markdown:string}).markdown,{flag:'wx'});
   row.outputPath=outputPath;row.outputSha256=digest(readFileSync(outputPath));row.sealSha256=digest(readFileSync(`${outputPath}.seal.json`));
   row.logicalCalls=output.report.usage.modelCalls;row.httpAttempts=output.telemetry.httpAttempts;
   row.status=output.validationError===null&&output.methodCompliance&&output.report.status==='success'?'submitted':'failed';
   row.reason=row.status==='submitted'?null:output.validationError??'runtime_or_method_failure';
   serviceStop??=output.serviceStop;
   if(o.config.runtime.provider!=='mock'&&output.telemetry.tokenUsage!=='complete')serviceStop??='metering_unavailable';
   if(/AUTHORIZED_.*BUDGET|PROVENANCE|BUDGET_INTEGRITY/.test(JSON.stringify(output.report)))serviceStop??='budget_or_provenance_boundary';
   // Usage completeness is checked by the transport/pipeline; do not invent missing token counts here.
  }catch(error){row.status='failed';row.reason=String(redact(error instanceof Error?error.message:String(error),o.config.runtime.apiKey?[o.config.runtime.apiKey]:[]));
   if(row.reason==='BATCH_FROZEN_FILE_CHANGED')serviceStop='frozen_source_or_data_changed';
   persist(join(rootDir,'execution-error.json'),{reason:row.reason});
  }
  row.persistedElapsedMs=performance.now()-assigned;row.transportFailed=transportFailed;
  if(row.persistedElapsedMs>600000){row.status='failed';row.reason='outer_root_deadline_exceeded';}
  persist(join(rootDir,'terminal.json'),row);
  o.journal.endAttempt(row.attemptId,row.status==='submitted'?'submitted':'failed',row.outputSha256??digest(readFileSync(join(rootDir,'execution-error.json'))));
  consecutiveTransport=transportFailed?consecutiveTransport+1:0;
  if(serviceStop)stopReason=serviceStop;
  else if(o.journal.poisoned)stopReason='journal_integrity';
  else if(consecutiveTransport>=2)stopReason='two_consecutive_transport_failures';
  else if(/AUTHORIZED_.*BUDGET|PROVENANCE|BUDGET_INTEGRITY/.test(row.reason??''))stopReason='budget_or_provenance_boundary';
 }
 const index:PublicBatchIndex={version:'performance-batch-v1',stage:o.stage,kind:o.journal.policy.mode,startedAt,terminalAt:new Date().toISOString(),stopReason,
 warning:o.journal.policy.mode==='fixture'?'Engineering fixture only; no model capability or performance inference.':'Model execution, correctness pending independent sealed scoring.',rows,journal:o.journal.snapshot()};
 if(memoryMode==='history')persist(join(directory,'memory-snapshot.json'),memorySnapshot??{});
 const path=join(directory,'batch-terminal.json');persist(path,index);writeFileSync(`${path}.sha256`,digest(readFileSync(path))+'\n',{flag:'wx'});return{path,index};
}
