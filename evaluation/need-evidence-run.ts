import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { RunConfig,EmitEvent } from '../src/core/contracts.js';
import { runExperiment } from '../src/core/runner.js';
import { TraceRecorder,redact } from '../src/trace.js';
import { renderAnswer } from '../src/strategies/bounty/text-evidence/session.js';
import { EvidenceSessionV2,type CheckpointV2 } from '../src/strategies/bounty/text-evidence/session-v2.js';
import { EvidenceRuntimeV2 } from '../src/strategies/bounty/text-evidence/runtime-v2.js';
import { createStrategyV2,type ModeV2 } from '../src/strategies/bounty/text-evidence/strategy-v2.js';
import { canonical,digest } from '../src/strategies/bounty/text-evidence/contracts.js';
import type { Usage } from '../src/core/contracts.js';
import { profile, type TextEvidenceTask } from '../src/strategies/bounty/text-evidence/contracts.js';
import type { CorpusStore } from '../src/strategies/bounty/text-evidence/corpus.js';
import type { PiRuntimeOptions } from '../src/runtime/pi-runtime.js';
import { freezeJson } from './io.js';
import { sealAttempt,exclusiveText } from './text-evidence-io.js';
import { providerUsageCompleteV2 } from './need-evidence-usage.js';
/** One isolated attempt, one shared root ledger; imports no scorer or private labels. */
export async function runEvidenceAttemptV2(o:{config:RunConfig;task:TextEvidenceTask;corpus:CorpusStore;method:ModeV2;checkpoint?:PrefixEnvelopeV2;directory:string;
 memory?:import('../src/extensions/contracts.js').MemoryStore;memoryQuery?:string;fixture?:PiRuntimeOptions['createMockStream'];beforeModelCall?:()=>void;
 beforeHttpAttempt?:()=>void;onWorkUnitEnd?:(transportFailure:boolean)=>string|null;assignedAt?:number;signal?:AbortSignal;
 protocol?:{id:string;researchPrompt:string;gapGate:typeof import('../src/strategies/bounty/text-evidence/policy-v2.js').decideGap;wholeRootContinuation?:boolean;followContinueWithinPrefix?:boolean}}){
 const started=o.assignedAt??performance.now();
 if(!Number.isFinite(started)||started>performance.now())throw new Error('V2_ASSIGNMENT_CLOCK');
 mkdirSync(o.directory,{recursive:true});exclusiveText(join(o.directory,'attempt-started.json'),JSON.stringify({at:new Date().toISOString(),taskId:o.task.id,method:o.method})+'\n');
 const trace=new TraceRecorder(randomUUID(),join(o.directory,'trace'),[o.config.runtime.apiKey??'']);
 const events:{type:string;data:any;taskId?:string}[]=[];let consecutiveTransportFailures=0,batchStopReason:string|null=null;
 const emit:EmitEvent=(type,data,scope)=>{
  if(type==='pi.http_request.started')o.beforeHttpAttempt?.();
  events.push({type,data,taskId:scope?.taskId});trace.emit(type,data,scope);
  if(type==='pi.http_response'&&[401,403].includes(data.status as number)){batchStopReason='Authentication/permission failure';controller.abort();}
  if(type==='pi.deployment_error'){batchStopReason='Explicit model deployment error';controller.abort();}
  if(type==='pi.wire_response'&&typeof (data.providerUsage as any)?.completion_tokens==='number'&&(data.providerUsage as any).completion_tokens>o.config.runtime.maxOutputTokens){batchStopReason='Provider-reported output exceeds configured request ceiling';controller.abort();}
  if(type==='member.bounty.text_evidence.phase_ended'){
   const unit=events.filter(e=>e.taskId===scope?.taskId),httpStarted=unit.some(e=>e.type==='pi.http_request.started');
   const transportFailed=unit.some(e=>e.type==='pi.http_response'&&(e.data.status>=500||e.data.status===429)||httpStarted&&e.type==='pi.model_request.completed'&&e.data.stopReason==='error');
   consecutiveTransportFailures=transportFailed?consecutiveTransportFailures+1:0;
   const globalStop=o.onWorkUnitEnd?.(transportFailed);if(globalStop){batchStopReason=globalStop;controller.abort();}
   if(consecutiveTransportFailures>=3){batchStopReason='Three consecutive transport/service-failed units';controller.abort();}
  }};
 const session=new EvidenceSessionV2(o.task,o.corpus,'A',o.config.agents.map(a=>a.id),emit,join(o.directory,'private-session'));
 const runtime=new EvidenceRuntimeV2(o.config.runtime,session,{createMockStream:o.fixture,beforeModelCall:o.beforeModelCall,memory:o.memory,memoryQuery:o.memoryQuery});
 let captured:CheckpointV2|undefined;
 if(o.checkpoint){validatePrefixEnvelope(o.checkpoint);if(o.checkpoint.protocolId!==o.protocol?.id)throw new Error('PREFIX_PROTOCOL_MISMATCH');}
 const continuation=o.checkpoint?session.restoreCheckpoint(o.checkpoint.checkpoint):undefined;
 const prefixSpent=o.checkpoint?.elapsedMs??0;
 const continuationWall=o.protocol?.wholeRootContinuation?o.task.limits.wallTimeMs-prefixSpent:Math.min(480000,o.task.limits.wallTimeMs-prefixSpent);
 const allocation=o.method==='prefix'?120000:o.checkpoint?continuationWall:o.task.limits.wallTimeMs;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),Math.max(1,allocation-(performance.now()-started)));
 try{
  const config={...o.config,maxModelCalls:o.checkpoint&&!o.protocol?.wholeRootContinuation?Math.min(o.task.limits.logicalCalls,o.checkpoint.usage.modelCalls+16):o.task.limits.logicalCalls,maxTasks:profile.dispatches};
  freezeJson(join(o.directory,'manifest.json'),{version:'need-evidence-attempt-v2',task:o.task,corpusSha256:o.corpus.sha256,method:o.method,config:redact(config),policy:o.protocol?.id??'need-evidence-policy-v2',protocol:o.protocol?{id:o.protocol.id,researchPrompt:o.protocol.researchPrompt,wholeRootContinuation:o.protocol.wholeRootContinuation??false}:null,checkpointSha256:o.checkpoint?.sha256??null,
   runId:trace.runId,privateState:'audit-visible to researcher; model tools restrict actor visibility',memoryInitial:o.memory?'explicit frozen history store, engineering only':'empty; no cross-task reuse',cache:'none',parallel:false});
  const report=await runExperiment(config,[{id:o.task.id,prompt:o.task.prompt,agentId:'A',outputKind:'text'}],runtime,emit,{runId:trace.runId,strategy:createStrategyV2(o.method,runtime,session,{continuation,onCheckpoint:checkpoint=>{captured=checkpoint;},researchPrompt:o.protocol?.researchPrompt,gapGate:o.protocol?.gapGate,followContinueWithinPrefix:o.protocol?.followContinueWithinPrefix}),
   workUnits:session,signal:o.signal?AbortSignal.any([o.signal,controller.signal]):controller.signal,resources:{deadline:started+(o.checkpoint?continuationWall:o.task.limits.wallTimeMs),maxTools:profile.tools,
    initialUsage:o.checkpoint?.usage,initialTools:o.checkpoint?.usage.toolCalls,initialDispatches:o.checkpoint?.dispatches}});
  if(o.method==='prefix'&&captured){
   const body={version:'need-evidence-prefix-v2' as const,...(o.protocol?{protocolId:o.protocol.id}:{}),checkpoint:captured,usage:report.usage,elapsedMs:performance.now()-started,dispatches:runtime.records.length,
    tokenAvailability:o.config.runtime.provider==='mock'?'synthetic-zero':events.filter(e=>e.type==='pi.wire_response').every(e=>e.data.usageAvailability==='available'&&providerUsageCompleteV2(e.data.providerUsage))&&events.filter(e=>e.type==='pi.wire_response').length===events.filter(e=>e.type==='pi.http_request.started').length?'complete':'unavailable',
    actualHttpAttempts:events.filter(e=>e.type==='pi.http_request.started').length};
   freezeJson(join(o.directory,'checkpoint.json'),{...body,sha256:digest(canonical(body))});
  }
  const result=report.results[0]!,raw=result.answer;exclusiveText(join(o.directory,'root-raw.txt'),raw);
  let parsed:unknown=null,answer:unknown=null,parseError:string|null=null;
  try{parsed=JSON.parse(raw);if(result.status!=='success'||result.taskId!==o.task.id||result.workUnit||!runtime.records.some(r=>r.taskId===o.task.id&&r.kind==='final'))throw new Error('NO_SUCCESSFUL_ACTUAL_ROOT_RUNTIME');
   answer=session.validate(parsed);
  }catch(e){parseError=(e as Error).message;}
  freezeJson(join(o.directory,'root-validation.json'),{runtimeStatus:result.status,jsonParsed:parsed!==null,provenanceValid:answer!==null,error:parseError,semanticVerdict:'not_evaluated'});
  if(answer){freezeJson(join(o.directory,'answer.json'),answer);exclusiveText(join(o.directory,'answer.md'),renderAnswer(answer as any));}
  const http=events.filter(e=>e.type==='pi.http_request.started').length;
  const authFailure=events.some(e=>e.type==='pi.http_response'&&[401,403].includes(e.data.status));
  const output={version:'need-evidence-output-v2',taskId:o.task.id,method:o.method,report,raw,parsed,answer,parseError,
   audit:session.auditV2(),phases:runtime.records,packets:runtime.packets,usage:{logicalCalls:report.usage.modelCalls,httpAttempts:http+(o.checkpoint?.actualHttpAttempts??0),actualLogicalCalls:report.usage.modelCalls-(o.checkpoint?.usage.modelCalls??0),actualHttpAttempts:http,tokens:report.usage,
    tokenAvailability:o.config.runtime.provider==='mock'?'synthetic-zero':((!o.checkpoint||o.checkpoint.tokenAvailability==='complete')&&events.filter(e=>e.type==='pi.wire_response').length===http&&http>0&&events.filter(e=>e.type==='pi.wire_response').every(e=>e.data.usageAvailability==='available'&&providerUsageCompleteV2(e.data.providerUsage))?'complete':'unavailable')},
   elapsedMs:performance.now()-started+prefixSpent,suffixElapsedMs:performance.now()-started,authFailure,batchStopReason,transportFailures:events.filter(e=>e.type==='pi.model_request.interrupted').length};
  freezeJson(join(o.directory,'output.json'),redact(output,[o.config.runtime.apiKey??'']));
  freezeJson(join(o.directory,'phases.json'),runtime.records);freezeJson(join(o.directory,'request-packets.json'),runtime.packets);
  sealAttempt(o.directory);return{directory:o.directory,output};
 }catch(e){
  session.close();freezeJson(join(o.directory,'fatal.json'),redact({taskId:o.task.id,method:o.method,error:(e as Error).message,elapsedMs:performance.now()-started,phases:runtime.records,audit:session.auditV2()},[o.config.runtime.apiKey??'']));
  sealAttempt(o.directory);throw e;
 }finally{clearTimeout(timer);}
}

export type PrefixEnvelopeV2={version:'need-evidence-prefix-v2';protocolId?:string;checkpoint:CheckpointV2;usage:Usage;elapsedMs:number;dispatches:number;actualHttpAttempts:number;tokenAvailability:string;sha256:string};
export function validatePrefixEnvelope(p:PrefixEnvelopeV2){
 const {sha256,...body}=p;
 const dispatchValid=p.protocolId==='gap-pilot-protocol-v3'?Number.isSafeInteger(p.dispatches)&&p.dispatches>=1&&p.dispatches<=Math.max(1,p.usage.modelCalls)&&p.dispatches<=4:p.dispatches===1;
 if(p.version!=='need-evidence-prefix-v2'||sha256!==digest(canonical(body))||p.usage.modelCalls>4||p.elapsedMs>120000||!dispatchValid||p.actualHttpAttempts>p.usage.modelCalls)throw new Error('V2_PREFIX_ENVELOPE');
 for(const v of Object.values(p.usage))if(!Number.isSafeInteger(v)||v<0)throw new Error('V2_PREFIX_USAGE');
 if(!Number.isFinite(p.elapsedMs)||p.elapsedMs<0)throw new Error('V2_PREFIX_TIME');
}
