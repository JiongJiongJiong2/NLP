// Versioned v2 wrapper; v1 runtime remains unchanged.
import type { AgentDefinition, AgentRuntime, ResourceAccount, RuntimeConfig, RuntimeContext, Task, TaskResult } from '../../../core/contracts.js';
import { PiRuntime, type PiRuntimeOptions } from '../../../runtime/pi-runtime.js';
import { EvidenceSessionV2 } from './session-v2.js';
import type { MemoryStore } from '../../../extensions/contracts.js';
import { textToolsV2 } from './tools-v2.js';
import { profile,digest,canonical } from './contracts.js';
export type Phase={kind:'research'|'helper'|'final'|'decision';calls:number;wallMs:number;systemPrompt:string};
/** No transport of its own, no artifact/code service, no nested execute in tools. */
export class EvidenceRuntimeV2 implements AgentRuntime {
 readonly planned=new Map<string,Phase>();
 readonly records:Record<string,unknown>[]=[];
 readonly packets:Record<string,unknown>[]=[];
 constructor(readonly config:RuntimeConfig,readonly session:EvidenceSessionV2,readonly options:Pick<PiRuntimeOptions,'createMockStream'|'beforeModelCall'> & {memory?:MemoryStore;memoryQuery?:string}={}){}
 async execute(agent:AgentDefinition,task:Task,context:RuntimeContext):Promise<TaskResult>{
  const phase=this.planned.get(task.id);if(!phase||!context.budget)throw new Error('UNPLANNED_TEXT_UNIT');
  const before=context.budget.snapshot(),calls=Math.min(phase.calls,before.remainingCalls),wallMs=Math.max(1,Math.min(phase.wallMs,before.remainingMs));
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),wallMs),start=performance.now();
  let result:TaskResult|undefined,proposedTools=0,admittedTools=0;
  // Pi alone invokes this admission boundary. Do not charge tools a second time.
  // Proposals beyond the finite allocation are separately visible, never execute,
  // and cannot drain the root's reserved finalization tools in one large response.
  const account=context.budget;
  const phaseAccount:ResourceAccount={snapshot:()=>account.snapshot(),consumeModelCall:()=>account.consumeModelCall(),
   recordTokens:(i,o,t)=>account.recordTokens(i,o,t),consumeTool:()=>{
    proposedTools++;
    if(account.snapshot().remainingTools<=(phase.kind==='final'?0:profile.reserveTools)){
     context.emit('member.bounty.text_evidence.tool_admission_denied',{taskId:task.id,proposedTools,admittedTools,resources:account.snapshot()});
     throw new Error('TEXT_PHASE_TOOL_ALLOCATION_EXHAUSTED');
    }
    account.consumeTool();admittedTools++;
   }};
  try{
  const memory=this.options.memory?await this.options.memory.search(this.options.memoryQuery??this.session.task.prompt,agent.id):[];
  const bounded=memory.slice(0,3).filter(m=>m.scope==='private'&&m.ownerAgentId===agent.id&&Array.isArray(m.metadata?.sourceEventIds)&&m.metadata!.sourceEventIds.length>0);
  if(bounded.some(m=>m.content.length>1600))throw new Error('MEMORY_CONTENT_LIMIT');
  const inputPacket=JSON.parse(task.prompt.split('TEXT_EVIDENCE_PACKET\n')[1]!);inputPacket.memory=bounded;
  const actualTask={...task,prompt:`TEXT_EVIDENCE_PACKET\n${JSON.stringify(inputPacket)}`};
  context.emit('member.bounty.text_evidence.memory_injected',{actor:agent.id,workUnitId:task.id,retrieved:memory.length,injected:bounded.map(m=>({id:m.id,sourceTaskIds:m.sourceTaskIds})),behaviorChange:'not inferred from retrieval'}, {taskId:task.id,agentId:agent.id});
  const tools=textToolsV2(this.session,agent.id,task.id,phase.kind);
  const packet={taskId:task.id,actor:agent.id,phase:phase.kind,prompt:actualTask.prompt,systemPrompt:phase.systemPrompt,tools:tools.map(t=>({name:t.name,description:t.description,parameters:t.parameters})),before,calls,wallMs,
   phaseProjectionSha256:digest(canonical({prompt:actualTask.prompt,systemPrompt:phase.systemPrompt,tools:tools.map(t=>({name:t.name,description:t.description,parameters:t.parameters}))})),
   toolAllocation:Math.max(0,before.remainingTools-(phase.kind==='final'?0:profile.reserveTools))};
  this.packets.push(packet);context.emit('member.bounty.text_evidence.request_packet',packet,{taskId:task.id,agentId:agent.id});
  const runtime=new PiRuntime({...this.config,maxTurns:calls,timeoutMs:wallMs},{...this.options,includeBuiltInTools:false,resourceMessages:true,
   onWireRequest:({logicalCall,body})=>context.emit('member.bounty.text_evidence_v2.wire_projection',{actor:agent.id,workUnitId:task.id,logicalCall,body,bodySha256:digest(body)}, {taskId:task.id,agentId:agent.id}),
   createTools:()=>tools,workUnitAuthority:this.session,getWorkUnitCompletion:()=>this.session.completionFor(agent.id,task.id)});
  return result=await runtime.execute({...agent,systemPrompt:phase.systemPrompt},actualTask,{...context,budget:phaseAccount,maxModelCalls:calls,
   signal:context.signal?AbortSignal.any([context.signal,controller.signal]):controller.signal});}
  finally{clearTimeout(timer);this.session.cancel(task.id,result?.error??'Work unit ended');
   const row={taskId:task.id,actor:agent.id,kind:phase.kind,calls,wallMs,before,after:context.budget.snapshot(),elapsedMs:performance.now()-start,
    status:result?.status??'failed',error:result?.error??null,usage:result?.usage??null,proposedTools,admittedTools,unadmittedTools:proposedTools-admittedTools,phaseTimedOut:controller.signal.aborted,receipt:result?.workUnit??null};
   this.records.push(row);context.emit('member.bounty.text_evidence.phase_ended',row,{taskId:task.id,agentId:agent.id});}
 }
}
