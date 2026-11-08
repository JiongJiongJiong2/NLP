import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { RunConfig,EmitEvent } from '../src/core/contracts.js';
import { runExperiment } from '../src/core/runner.js';
import { TraceRecorder,redact } from '../src/trace.js';
import { TextEvidenceSession,renderAnswer } from '../src/strategies/bounty/text-evidence/session.js';
import { TextEvidenceRuntime } from '../src/strategies/bounty/text-evidence/runtime.js';
import { createTextStrategy,type Method } from '../src/strategies/bounty/text-evidence/strategies.js';
import { profile, type TextEvidenceTask } from '../src/strategies/bounty/text-evidence/contracts.js';
import type { CorpusStore } from '../src/strategies/bounty/text-evidence/corpus.js';
import type { PiRuntimeOptions } from '../src/runtime/pi-runtime.js';
import { freezeJson } from './io.js';
import { sealAttempt,exclusiveText } from './text-evidence-io.js';
/** One isolated attempt, one shared root ledger; imports no scorer or private labels. */
export async function runTextAttempt(o:{config:RunConfig;task:TextEvidenceTask;corpus:CorpusStore;method:Method;directory:string;
 memory?:import('../src/extensions/contracts.js').MemoryStore;memoryQuery?:string;fixture?:PiRuntimeOptions['createMockStream'];beforeModelCall?:()=>void;signal?:AbortSignal}){
 mkdirSync(o.directory,{recursive:true});exclusiveText(join(o.directory,'attempt-started.json'),JSON.stringify({at:new Date().toISOString(),taskId:o.task.id,method:o.method})+'\n');
 const trace=new TraceRecorder(randomUUID(),join(o.directory,'trace'),[o.config.runtime.apiKey??'']);
 const events:{type:string;data:any;taskId?:string}[]=[];let consecutiveTransportFailures=0,batchStopReason:string|null=null;
 const emit:EmitEvent=(type,data,scope)=>{events.push({type,data,taskId:scope?.taskId});trace.emit(type,data,scope);
  if(type==='pi.http_response'&&[401,403].includes(data.status as number)){batchStopReason='Authentication/permission failure';controller.abort();}
  if(type==='member.bounty.text_evidence.phase_ended'){
   const unit=events.filter(e=>e.taskId===scope?.taskId),httpStarted=unit.some(e=>e.type==='pi.http_request.started');
   const transportFailed=unit.some(e=>e.type==='pi.http_response'&&(e.data.status>=500||e.data.status===429)||httpStarted&&e.type==='pi.model_request.completed'&&e.data.stopReason==='error');
   consecutiveTransportFailures=transportFailed?consecutiveTransportFailures+1:0;
   if(consecutiveTransportFailures>=3){batchStopReason='Three consecutive transport/service-failed units';controller.abort();}
  }};
 const session=new TextEvidenceSession(o.task,o.corpus,'A',o.config.agents.map(a=>a.id),emit,join(o.directory,'private-session'));
 const runtime=new TextEvidenceRuntime(o.config.runtime,session,{createMockStream:o.fixture,beforeModelCall:o.beforeModelCall,memory:o.memory,memoryQuery:o.memoryQuery});
 const started=performance.now(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),o.task.limits.wallTimeMs);
 try{
  const config={...o.config,maxModelCalls:o.task.limits.logicalCalls,maxTasks:profile.dispatches};
  freezeJson(join(o.directory,'manifest.json'),{version:'text-evidence-attempt-v1',task:o.task,corpusSha256:o.corpus.sha256,method:o.method,config:redact(config),policy:profile,
   runId:trace.runId,privateState:'audit-visible to researcher; model tools restrict actor visibility',memoryInitial:o.memory?'explicit frozen history store, engineering only':'empty; no cross-task reuse',cache:'none',parallel:false});
  const report=await runExperiment(config,[{id:o.task.id,prompt:o.task.prompt,agentId:'A',outputKind:'text'}],runtime,emit,{runId:trace.runId,strategy:createTextStrategy(o.method,runtime,session),
   workUnits:session,signal:o.signal?AbortSignal.any([o.signal,controller.signal]):controller.signal,resources:{deadline:started+o.task.limits.wallTimeMs,maxTools:profile.tools}});
  const result=report.results[0]!,raw=result.answer;exclusiveText(join(o.directory,'root-raw.txt'),raw);
  let parsed:unknown=null,answer:unknown=null,parseError:string|null=null;
  try{parsed=JSON.parse(raw);if(result.status!=='success'||result.taskId!==o.task.id||result.workUnit||!runtime.records.some(r=>r.taskId===o.task.id&&r.kind==='final'))throw new Error('NO_SUCCESSFUL_ACTUAL_ROOT_RUNTIME');
   answer=session.validate(parsed);
  }catch(e){parseError=(e as Error).message;}
  freezeJson(join(o.directory,'root-validation.json'),{runtimeStatus:result.status,jsonParsed:parsed!==null,provenanceValid:answer!==null,error:parseError,semanticVerdict:'not_evaluated'});
  if(answer){freezeJson(join(o.directory,'answer.json'),answer);exclusiveText(join(o.directory,'answer.md'),renderAnswer(answer as any));}
  const http=events.filter(e=>e.type==='pi.http_request.started').length;
  const authFailure=events.some(e=>e.type==='pi.http_response'&&[401,403].includes(e.data.status));
  const output={version:'text-evidence-output-v1',taskId:o.task.id,method:o.method,report,raw,parsed,answer,parseError,
   audit:session.audit(),phases:runtime.records,packets:runtime.packets,usage:{logicalCalls:report.usage.modelCalls,httpAttempts:http,tokens:report.usage,
    tokenAvailability:o.config.runtime.provider==='mock'?'synthetic-zero':(events.filter(e=>e.type==='pi.wire_response').length===http&&http>0&&events.filter(e=>e.type==='pi.wire_response').every(e=>e.data.usageAvailability==='available'&&typeof e.data.providerUsage?.total_tokens==='number')?'complete':'unavailable')},
   elapsedMs:performance.now()-started,authFailure,batchStopReason,transportFailures:events.filter(e=>e.type==='pi.model_request.interrupted').length};
  freezeJson(join(o.directory,'output.json'),redact(output,[o.config.runtime.apiKey??'']));
  freezeJson(join(o.directory,'phases.json'),runtime.records);freezeJson(join(o.directory,'request-packets.json'),runtime.packets);
  sealAttempt(o.directory);return{directory:o.directory,output};
 }catch(e){
  session.close();freezeJson(join(o.directory,'fatal.json'),redact({taskId:o.task.id,method:o.method,error:(e as Error).message,elapsedMs:performance.now()-started,phases:runtime.records,audit:session.audit()},[o.config.runtime.apiKey??'']));
  sealAttempt(o.directory);throw e;
 }finally{clearTimeout(timer);}
}
