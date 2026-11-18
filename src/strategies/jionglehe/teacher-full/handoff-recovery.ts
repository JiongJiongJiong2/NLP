import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, readdirSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RuntimeConfig } from '../../../core/contracts.js';
import { ArtifactWorkspace } from '../../../scenarios/workspace.js';
import { handoffScenario } from './handoff-fixture.js';
import { DockerSandboxManager } from './sandbox.js';
import { createGitDeliveryBroker } from './delivery.js';
import { AgentToolEvidence, createTeacherFullRuntime, type TeacherRuntimeTools } from './runtime.js';
import { redact } from '../../../trace.js';
import type { AcceptedHandoffCheckpoint } from './handoff-checkpoint.js';

export async function runHandoffDeliveryRecovery(options:{checkpoint:AcceptedHandoffCheckpoint;config:RuntimeConfig;attemptId:string;stateRoot:string;maxCalls:number;signal?:AbortSignal}, dependencies:{createManager?:()=>DockerSandboxManager;createRuntime?:typeof createTeacherFullRuntime}={}){
  if(options.config.provider!=='mock'&&(dependencies.createManager||dependencies.createRuntime))throw new Error('Recovery dependency injection requires explicit mock provider');
  const {checkpoint:c}=options;
  const taskId=c.stageId+'-1';
  const save=(name:string,value:unknown)=>writeFileSync(join(options.stateRoot,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
  mkdirSync(options.stateRoot,{recursive:true});
  save('lineage.json',{priorAttemptId:c.priorAttemptId,priorAttemptDigest:c.priorAttemptDigest,recoveryAttemptId:options.attemptId});
  save('session-state.json',{attemptId:options.attemptId,kind:'delivery-only-recovery',taskId});
  const manager=dependencies.createManager?.()??new DockerSandboxManager({runId:options.attemptId});
  const evidence=new AgentToolEvidence(join(options.stateRoot,'evidence'),[process.env.UST_API_KEY??'']);
  let modelCalls=0;let dispatched=false;let usageComplete=true;let error:string|undefined;
  try{
    options.signal?.throwIfAborted();
    const sandbox=await manager.createAgent('dev');
    const workspace=new ArtifactWorkspace(join(options.stateRoot,'restored-artifacts'));
    const files=c.acceptedArtifacts.map(file=>{
      if(file.owner!=='dev'||file.bytes!==Buffer.byteLength(c.content)||file.sha256!==createHash('sha256').update(c.content).digest('hex'))throw new Error('Approved restore bytes mismatch');
      workspace.write(file.path,c.content);return {path:file.path,content:c.content};
    });
    const restored=await sandbox.importFiles(files,options.signal);
    save('mechanical-restore.json',{kind:'mechanical-restore-not-agent-work',sourceAttempt:c.priorAttemptId,approved:c.acceptedArtifacts,restored});
    const delivery=createGitDeliveryBroker({root:join(options.stateRoot,'delivery'),workspace,manager,agentIds:handoffScenario().agents.map(a=>a.id),scenarioId:'software',attemptId:options.attemptId,phase:'dev',secrets:[process.env.UST_API_KEY??'']});
    const runtime=(dependencies.createRuntime??createTeacherFullRuntime)({...options.config,maxTurns:Math.min(options.maxCalls,options.config.maxTurns)}, {
      sandboxes:new Map([['dev',sandbox]]),evidence,delivery,requirePeerAcceptedDelivery:true,
      research:{tools:()=>[]} as unknown as TeacherRuntimeTools['research'],browser:{tools:()=>[]} as unknown as TeacherRuntimeTools['browser'],
      collaboration:{tools:()=>[],view:()=>({artifacts:c.acceptedArtifacts})},drainErrorFile:join(options.stateRoot,'evidence','tool-drain-error.json')
    });
    const request={mode:'work',stageId:c.stageId,developmentProfile:'bounded-handoff-v1',order:{id:c.orderId,owner:'dev'},acceptedDelivery:{orderId:c.orderId,artifacts:c.acceptedArtifacts}};
    const prompt='Delivery-only recovery: your exact peer-approved draft was mechanically restored unchanged to your private sandbox. Do not author, test, publish, or rerun QA. Invoke request_github_delivery NOW with the approved paths and your real commit message; then submit_work done citing approved paths. This queues pending-not-pushed only.\nTEACHER_FULL_REQUEST\n'+JSON.stringify(request)+'\nEND_TEACHER_FULL_REQUEST';
    const agent=handoffScenario().agents.find(a=>a.id==='dev')!;
    dispatched=true;
    const result=await runtime.execute(agent,{id:taskId,prompt},{shared:{},emit:(type,data)=>{appendFileSync(join(options.stateRoot,'runtime-events.jsonl'),JSON.stringify(redact({type,data},[process.env.UST_API_KEY??'']))+'\n');},signal:options.signal,maxModelCalls:options.maxCalls});
    modelCalls=result.usage.modelCalls;usageComplete=Number.isSafeInteger(modelCalls)&&modelCalls<=options.maxCalls;
    save('runtime-result.json',result);
    if(result.status!=='success')error=result.error??'Recovery invocation failed';
  }catch(cause){usageComplete=!dispatched;error=String(cause);}
  finally{try{await manager.destroy();}catch(cause){usageComplete=!dispatched;error=String(cause);}}
  const requests=join(options.stateRoot,'delivery','requests');
  let requestPaths:string[]=[];try{requestPaths=readdirSync(requests).filter(p=>p.endsWith('.json')).map(p=>join(requests,p));}catch{}
  return {modelCalls,usageComplete,requestPaths,receipts:evidence.records(),...(error?{error}:{})};
}
