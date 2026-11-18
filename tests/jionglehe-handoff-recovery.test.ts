import {createAssistantMessageEventStream, type AssistantMessage} from '@mariozechner/pi-ai';
import type {StreamFn} from '@mariozechner/pi-agent-core';
import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runHandoffDeliveryRecovery} from '../src/strategies/jionglehe/teacher-full/handoff-recovery.js';
import type {AcceptedHandoffCheckpoint} from '../src/strategies/jionglehe/teacher-full/handoff-checkpoint.js';
import type {DockerSandboxManager} from '../src/strategies/jionglehe/teacher-full/sandbox.js';
import {createTeacherFullRuntime} from '../src/strategies/jionglehe/teacher-full/runtime.js';

test('MOCK recovery restores only approved bytes; text-only agent cannot create queue evidence',async t=>{
 const root=mkdtempSync(join(tmpdir(),'handoff-recovery-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const content='MOCK approved B';const artifact={path:'src/b.mjs',bytes:Buffer.byteLength(content),sha256:createHash('sha256').update(content).digest('hex'),owner:'dev' as const,version:2,publicationId:'actual-mock-publication'};
 const checkpoint={priorAttemptId:'prior',priorAttemptDigest:'a'.repeat(64),stateRoot:'unused',stageId:'task-1',orderId:'w1-1',acceptedArtifacts:[artifact],content,historicalReceiptIds:[],acceptedTaskId:'old',acceptedSequence:2,runDirectory:'unused'} satisfies AcceptedHandoffCheckpoint;
 let destroyed=false;let imported:unknown;
 const manager={createAgent:async(id:string)=>{assert.equal(id,'dev');return {importFiles:async(files:unknown)=>{imported=files;return [artifact];}};},destroy:async()=>{destroyed=true;}} as unknown as DockerSandboxManager;
 const createRuntime= ((_config: import('../src/core/contracts.js').RuntimeConfig,dependencies: import('../src/strategies/jionglehe/teacher-full/runtime.js').TeacherRuntimeTools)=>{
  assert.deepEqual([...dependencies.sandboxes.keys()],['dev']);
  return {execute:async(agent: {id:string},task:{prompt:string})=>{assert.equal(agent.id,'dev');assert.match(task.prompt,/acceptedDelivery/);return {status:'success',answer:'I will queue soon',usage:{modelCalls:1}};}};
 }) as unknown as typeof createTeacherFullRuntime;
 const result=await runHandoffDeliveryRecovery({checkpoint,config:{provider:'mock',model:'mock',maxTurns:6,maxOutputTokens:10,timeoutMs:1000,temperature:0,contextWindow:8192},attemptId:'recover',stateRoot:root,maxCalls:6},{createManager:()=>manager,createRuntime});
 assert.deepEqual(imported,[{path:artifact.path,content}]);assert.equal(destroyed,true);
 assert.equal(result.modelCalls,1);assert.deepEqual(result.requestPaths,[]);assert.deepEqual(result.receipts,[]);
 assert.equal(JSON.parse(readFileSync(join(root,'mechanical-restore.json'),'utf8')).kind,'mechanical-restore-not-agent-work');
});



test('MOCK recovery actual native tool passes real broker validation and preserves receipt scope',async t=>{
 const root=mkdtempSync(join(tmpdir(),'recovery-real-broker-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const content='MOCK approved B'; const file={path:'src/b.mjs',bytes:Buffer.byteLength(content),sha256:createHash('sha256').update(content).digest('hex'),owner:'dev' as const,version:2,publicationId:'B'};
 const checkpoint={priorAttemptId:'prior',priorAttemptDigest:'a'.repeat(64),stateRoot:'unused',stageId:'task-1',orderId:'w1-1',acceptedArtifacts:[file],content,historicalReceiptIds:[],acceptedTaskId:'old',acceptedSequence:2,runDirectory:'unused'} satisfies AcceptedHandoffCheckpoint;
 const sandbox={importFiles:async()=>[file],exportFiles:async()=>[{...file,content}],gitCommit:async()=>({exitCode:0,timedOut:false}),execute:async(args:string[])=>({exitCode:0,timedOut:false,stdout:args[1]==='rev-parse'?'1'.repeat(40):''})};
 const manager={createAgent:async()=>sandbox,destroy:async()=>{}} as unknown as DockerSandboxManager;
 let turn=0;const stream:StreamFn=(model)=>{
  const content:AssistantMessage['content']=++turn===1?[{type:'toolCall',id:'actual-native-queue',name:'request_github_delivery',arguments:{paths:[file.path],message:'MOCK actual agent message'}}]:[{type:'text',text:'MOCK queue observed'}];
  const message:AssistantMessage={role:'assistant',content,api:model.api,provider:model.provider,model:model.id,stopReason:turn===1?'toolUse':'stop',timestamp:Date.now(),usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
  const out=createAssistantMessageEventStream();out.push({type:'start',partial:message});out.push({type:'done',reason:message.stopReason as 'toolUse'|'stop',message});out.end();return out;
 };
 const result=await runHandoffDeliveryRecovery({checkpoint,config:{provider:'mock',model:'mock',maxTurns:6,maxOutputTokens:100,timeoutMs:3000,temperature:0,contextWindow:8192},attemptId:'recovery-native',stateRoot:root,maxCalls:6},{createManager:()=>manager,createRuntime:(config,deps)=>createTeacherFullRuntime(config,deps,stream)});
 assert.equal(result.error,undefined);assert.equal(result.requestPaths.length,1);
 const request=JSON.parse(readFileSync(result.requestPaths[0]!,'utf8'));
 assert.equal(request.scope.taskId,'task-1-1');assert.equal(request.attemptId,'recovery-native');assert.equal(request.invocationId,'actual-native-queue');
 const receipt=result.receipts.find(r=>r.toolName==='request_github_delivery'&&!r.error)!;
 assert.equal(receipt.taskId,request.scope.taskId);assert.equal(receipt.toolCallId,request.invocationId);
 assert.deepEqual(request.artifacts,[{path:file.path,bytes:file.bytes,sha256:file.sha256}]);
 assert.equal(JSON.parse(readFileSync(join(root,'session-state.json'),'utf8')).taskId,'task-1-1');
});
