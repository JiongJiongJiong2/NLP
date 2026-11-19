import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Type} from '@sinclair/typebox';
import {AgentToolEvidence,createTeacherFullRuntime,type TeacherRuntimeTools} from '../src/strategies/jionglehe/teacher-full/runtime.js';
import type {RuntimeConfig} from '../src/core/contracts.js';
import type {AgentSandbox} from '../src/strategies/jionglehe/teacher-full/sandbox.js';
import type {ResearchBroker} from '../src/strategies/jionglehe/teacher-full/research.js';
import type {BrowserBroker} from '../src/strategies/jionglehe/teacher-full/browser.js';

// No provider traffic: the native OpenAI-compatible transport receives local SSE only.
test('native bounded owner queue terminates on observed success and retries at most once',async t=>{
 for(const owner of ['dev','release','qa','lead']) for(const variant of ['success','corrected','failed','legacy']) await t.test(owner+' '+variant,async()=>{
  const directory=mkdtempSync(join(tmpdir(),'native-queue-'));
  const originalFetch=globalThis.fetch;
  let outbound=0,attempts=0,queued=0;
  const artifact={path:'owned.txt',bytes:2,sha256:'a'.repeat(64),owner,version:1,publicationId:'pub-owned'};
  const evidence=new AgentToolEvidence(directory);
  globalThis.fetch=async(_input,init)=>{
   outbound++;
   const body=JSON.parse(String(init?.body));
   if(variant==='legacy'){
    const response={id:'offline',object:'chat.completion.chunk',created:1,model:'offline',choices:[{index:0,delta:{role:'assistant',content:'Offline legacy response'},finish_reason:'stop'}]};
    return new Response('data: '+JSON.stringify(response)+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
   }
   assert.equal(body.tool_choice.function.name,'request_github_delivery');
   assert.deepEqual(body.tools.map((tool:{function:{name:string}})=>tool.function.name),variant==='legacy'?['request_github_delivery','submit_work']:['request_github_delivery']);
   const args={paths:variant==='corrected'&&outbound===1?['wrong.txt']:['owned.txt'],message:'Agent authored queue message'};
   const chunk={id:'offline-'+outbound,object:'chat.completion.chunk',created:1,model:'offline',choices:[{index:0,delta:{role:'assistant',tool_calls:[{index:0,id:'call-'+outbound,type:'function',function:{name:'request_github_delivery',arguments:JSON.stringify(args)}}]},finish_reason:null}]};
   const end={...chunk,choices:[{index:0,delta:{},finish_reason:'tool_calls'}]};
   return new Response('data: '+JSON.stringify(chunk)+'\n\ndata: '+JSON.stringify(end)+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
  };
  try{
   const dependencies:TeacherRuntimeTools={sandboxes:new Map([[owner,{listFiles:async()=>[artifact]} as unknown as AgentSandbox]]),evidence,
    requirePeerAcceptedDelivery:true,research:{tools:()=>[]} as unknown as ResearchBroker,browser:{tools:()=>[]} as unknown as BrowserBroker,
    collaboration:{view:()=>({artifacts:[artifact]}),tools:()=>[]},delivery:{tools:()=>[{name:'request_github_delivery',label:'Offline queue',description:'Local queue stub',parameters:Type.Object({paths:Type.Array(Type.String()),message:Type.String()}),execute:async()=>{attempts++;if(variant==='failed')throw new Error('Observed local enqueue failure');queued++;return {content:[],details:{status:'pending-not-pushed'}};}}]}};
   const config:RuntimeConfig={provider:'ust',apiKey:'offline-placeholder',baseUrl:'https://api.deepseek.com',model:'offline',thinkingMode:'disabled',maxTurns:6,maxOutputTokens:512,timeoutMs:3000,temperature:0,contextWindow:8192};
   const runtime=createTeacherFullRuntime(config,dependencies);
   const request={mode:'work',stageId:'task-1',developmentProfile:'bounded-handoff-v1',...(variant==='legacy'?{}:{workContract:{}}),order:{id:'owned-order',owner},acceptedDelivery:{orderId:'owned-order',acceptanceId:'acceptance',originalTaskId:'accepted-task',artifacts:[artifact]}};
   const events:{type:string;data:Record<string,unknown>}[]=[];
   const result=await runtime.execute({id:owner,capabilities:[],systemPrompt:'Offline tool plumbing only'},{id:'queue-task',prompt:'TEACHER_FULL_REQUEST\n'+JSON.stringify(request)+'\nEND_TEACHER_FULL_REQUEST'},{shared:{},emit:(type,data)=>events.push({type,data})});
   const policy=events.find(e=>e.type==='pi.policy.applied')!.data;
   if(variant==='legacy'){assert.equal(policy.terminalToolName,'submit_work');assert.equal(policy.maxModelCalls,6);assert.equal(queued,0);assert.equal(result.status,'success',result.error);return;}
   assert.equal(outbound,variant==='success'?1:2);
   assert.equal(queued,variant==='failed'?0:1);
   assert.equal(attempts,variant==='failed'?2:1);
   assert.equal(result.status,variant==='failed'?'failed':'success',result.error);
   assert.equal(events.filter(e=>e.type==='pi.policy.terminal_handoff').length,variant==='failed'?0:1);
   assert.equal(evidence.records().filter(r=>r.toolName==='request_github_delivery'&&!r.error).length,variant==='failed'?0:1);
  }finally{globalThis.fetch=originalFetch;rmSync(directory,{recursive:true,force:true});}
 });
});
