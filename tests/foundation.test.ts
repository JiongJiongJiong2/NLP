import assert from 'node:assert/strict';
import { createServer, type ServerResponse } from 'node:http';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Type } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { emptyUsage, parseConfig, readJson, runExperiment, type RuntimeConfig } from '../src/index.js';
import { PiRuntime } from '../src/runtime/pi-runtime.js';
import { ResourceLedger } from '../src/core/resources.js';
import { checkSyntax } from '../src/services/code-executor.js';
import { WorkspaceStore, contentHash } from '../src/services/workspaces.js';
import { ArtifactService, verifyArtifactSignature } from '../src/services/artifacts.js';
import { runFoundation } from '../evaluation/foundation.js';
import { scoreFoundation } from '../evaluation/foundation-score.js';
import { artifactFixture } from '../evaluation/fixtures/scripted-artifact.js';
import { prepareFoundationPlan, executeFoundationPlan } from '../evaluation/foundation-calibration.js';
import { parseTaskPackages } from '../evaluation/contracts.js';
import { readFrozenJson, freezeJson } from '../evaluation/io.js';

const config=()=>parseConfig(readJson('configs/bounty/code-mock.json'),{});
const tasks=()=>parseTaskPackages(readJson('evaluation/fixtures/cooperation-dev-v2/tasks.json'));
const agent={id:'A',systemPrompt:'Use tools',capabilities:['text','analysis']};
function temp(t:{after(fn:()=>void):void}){const dir=mkdtempSync(join(tmpdir(),'foundation-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir;}
async function setup(t:{after(fn:()=>void):void},seed='export function solve(x){return x}') {
  const files=new WorkspaceStore(temp(t),['A','B','C'],seed,[{input:1,expected:1}]);
  const service=new ArtifactService('root',files,['A','B','C'],()=>{});await service.initialize();t.after(()=>files.close());return {files,service};
}
async function server(t:{after(fn:()=>void):void},handler:(res:ServerResponse,body:any,n:number)=>void){
  let count=0;const http=createServer((req,res)=>{let raw='';req.on('data',b=>raw+=String(b));req.on('end',()=>handler(res,JSON.parse(raw),++count));});
  await new Promise<void>(resolve=>http.listen(0,'127.0.0.1',resolve));t.after(()=>{http.closeAllConnections();http.close();});
  return `http://127.0.0.1:${(http.address() as any).port}/v1`;
}
function frame(res:ServerResponse,value:any){res.write(`data: ${typeof value==='string'?value:JSON.stringify(value)}\n\n`);}
function endText(res:ServerResponse){frame(res,{choices:[{delta:{content:'ended'},finish_reason:'stop'}]});frame(res,'[DONE]');res.end();}
const live=(baseUrl:string):RuntimeConfig=>({...config().runtime,provider:'ust',baseUrl,apiKey:'local-synthetic-key',timeoutMs:2000,maxTurns:2});

test('wire integrity blocks truncated JSON, output length, missing finish reason and interrupted side effects',async t=>{
  for(const mode of ['normal','json-cut','length','missing-end','cancel'] as const){
    let writes=0;const observed:any[]=[];
    const base=await server(t,(res,_body,n)=>{
      res.writeHead(200,{'content-type':'text/event-stream'});if(n>1){endText(res);return;}
      const raw=JSON.stringify({text:'complete'});
      frame(res,{choices:[{delta:{tool_calls:[{index:0,id:'write',function:{name:'write',arguments:mode==='json-cut'?raw.slice(0,-2):raw}}]},finish_reason:mode==='missing-end'||mode==='cancel'?null:mode==='length'?'length':'tool_calls'}]});
      if(mode==='cancel'){frame(res,{choices:[],usage:{prompt_tokens:11,completion_tokens:4,total_tokens:15}});return;}
      frame(res,'[DONE]');res.end();
    });
    const result=await new PiRuntime({...live(base),timeoutMs:mode==='cancel'?100:2000},{includeBuiltInTools:false,createTools:()=>[{name:'write',label:'write',description:'mutate',parameters:Type.Object({text:Type.String()}),execute:async()=>{writes++;return{content:[{type:'text',text:'written'}],details:{}};}}]})
      .execute(agent,{id:'wire',prompt:'write'},{shared:{},emit:(type,data)=>observed.push({type,data})});
    assert.equal(writes,mode==='normal'?1:0,mode);assert.ok(result.usage.modelCalls>=1);
    if(mode==='cancel'){assert.equal(result.usage.inputTokens,11);assert.equal(result.usage.outputTokens,4);assert.equal(result.usage.modelCalls,1);}
    if(mode!=='cancel')assert.ok(observed.some(e=>e.type==='pi.tool_arguments'&&e.data.allowed===(mode==='normal')));
  }
});

test('interleaved raw tool fragments are reconstructed per index, and output caps reach HTTP payloads',async t=>{
  const seen:any[]=[];let writes=0;
  const base=await server(t,(res,body,n)=>{
    seen.push(body);res.writeHead(200,{'content-type':'text/event-stream'});if(n>1){endText(res);return;}
    const x=JSON.stringify({text:'hello'}),y=JSON.stringify({text:'世界'});
    frame(res,{choices:[{delta:{tool_calls:[{index:0,id:'x',function:{name:'write',arguments:x.slice(0,8)}},{index:1,id:'y',function:{name:'write',arguments:y.slice(0,7)}}]},finish_reason:null}]});
    frame(res,{choices:[{delta:{tool_calls:[{index:1,function:{arguments:y.slice(7)}},{index:0,function:{arguments:x.slice(8)}}]},finish_reason:'tool_calls'}]});frame(res,'[DONE]');res.end();
  });
  await new PiRuntime({...live(base),maxOutputTokens:8192},{includeBuiltInTools:false,createTools:()=>[{name:'write',label:'write',description:'mutate',parameters:Type.Object({text:Type.String()}),execute:async()=>{writes++;return{content:[{type:'text',text:'ok'}],details:{}};}}]}).execute(agent,{id:'root',prompt:'write'},{shared:{},emit:()=>{}});
  assert.equal(writes,2);assert.equal(seen[0].max_tokens,8192);
});

test('compile-only syntax checking never executes candidate body; draft JSON code is diagnosed separately',async t=>{
  assert.equal((await checkSyntax('while(true){}; export function solve(x){return x}')).status,'valid');
  const {service,files}=await setup(t);const old=contentHash(files.read('A'));
  const edited=await service.edit('A',{baseHash:old,operationId:'draft',mode:'replace',text:'export function solve(x){'});
  assert.equal((edited as any).state,'draft');assert.equal((edited as any).syntax.status,'invalid');assert.equal((edited as any).lastCompleteHash,old);
  service.grant({actor:'A',workUnitId:'w',scope:'root',goalId:'root',baseHash:old});
  assert.equal((await service.submit('A','w',contentHash(files.read('A')))).submitted,false);
});

test('incremental hash-bound edits recover a long draft, reject stale bases and deduplicate append',async t=>{
  const {service,files}=await setup(t);const original=contentHash(files.read('A'));
  await service.edit('A',{baseHash:original,operationId:'one',mode:'replace',text:'export function solve(x){\n'});
  for(let i=0;i<8;i++)await service.edit('A',{baseHash:contentHash(files.read('A')),operationId:`chunk-${i}`,mode:'append',text:'/*'+'a'.repeat(1000)+'*/\n'});
  const baseHash=contentHash(files.read('A'));const op={baseHash,operationId:'two',mode:'append' as const,text:'return x; }'};
  await service.edit('A',op);const code=files.read('A');await service.edit('A',op);assert.equal(files.read('A'),code);
  await service.edit('A',{text:op.text,mode:op.mode,operationId:op.operationId,baseHash:op.baseHash});assert.equal(files.read('A'),code);
  await assert.rejects(service.edit('A',{...op,text:'different'}),/Operation ID/);
  await assert.rejects(service.edit('A',{baseHash:original,operationId:'three',mode:'append',text:'wrong'}),/Stale base/);
  assert.equal((await checkSyntax(code)).status,'valid');
  await service.edit('A',{baseHash:contentHash(code),operationId:'exact',mode:'replace_exact',oldText:'return x;',text:'return x + 0;'});
  await service.restore('A',original,contentHash(files.read('A')),'Explicitly revert draft experiment');assert.equal(contentHash(files.read('A')),original);
});

test('cancelled edits preserve the whole prior version and do not affect another actor',async t=>{
  const {service,files}=await setup(t);const before=files.read('A'),baseHash=contentHash(before);const abort=new AbortController();abort.abort();
  await assert.rejects(service.edit('A',{baseHash,operationId:'cancel',mode:'replace',text:'broken'},abort.signal),/cancelled/);
  assert.equal(files.read('A'),before);assert.equal(files.read('B'),before);
});

test('service receipts bind actor, goal, version and actual checks; replay is idempotent and forgeries fail',async t=>{
  const {service,files}=await setup(t);const hash=contentHash(files.read('A'));let active=true;
  service.grant({actor:'A',workUnitId:'work',scope:'root',goalId:'root',baseHash:hash,authorize:()=>{if(!active)throw new Error('expired');}});
  const submitted=await service.submit('A','work',hash);assert.ok(submitted.receipt);
  assert.equal(service.verify(submitted.receipt!,{rootTaskId:'root',actor:'A'}),true);
  assert.equal(verifyArtifactSignature({...submitted.receipt!,actor:'B'},service.publicKey),false);
  assert.equal((await service.submit('A','work',hash)).receipt!.id,submitted.receipt!.id);
  await service.edit('A',{baseHash:hash,operationId:'new',mode:'append',text:'\n//new'});assert.equal(service.verify(submitted.receipt!,{rootTaskId:'root'}),false);
  active=false;await assert.rejects(service.submit('A','work',contentHash(files.read('A'))),/expired/);
});

test('single/fixed/bounty use the same service terminal and new independent artifact criterion',async t=>{
  for(const method of ['single','fixed','bounty'] as const){
    const task=tasks()[1]!;task.limits={logicalCalls:64,wallTimeMs:30000};
    const run=await runFoundation({config:config(),task,method,outputDir:temp(t),fixture:artifactFixture(method==='bounty'?'recovery':'normal')});
    assert.equal(run.artifactTerminal,true,method);assert.equal(run.syntax.status,'valid');assert.equal((await scoreFoundation(run.directory)).passed,true);
    assert.ok(run.report.usage.modelCalls<=64);
    if(method==='bounty'){
      const out=readFrozenJson(join(run.directory,'output.json')) as any;assert.ok(out.phases.length>12);
      const events=readFileSync(join(run.directory,'events.jsonl'),'utf8').trim().split('\n').map(l=>JSON.parse(l));
      assert.ok(events.some(e=>e.type.includes('delivery_failed')));assert.ok(events.some(e=>e.agentId==='C'&&e.type==='task.started'));
    }
  }
});

test('a service terminal needs no final text; files alone and forged strategy successes are rejected',async t=>{
  const task=tasks()[0]!;const run=await runFoundation({config:config(),task,outputDir:temp(t),fixture:artifactFixture()});
  assert.equal(run.report.usage.modelCalls,3);assert.equal(run.report.results[0]!.answer,'');assert.equal(run.report.results[0]!.completedBy,'artifact_service');
  const cfg=config();const report=await runExperiment(cfg,[{id:'fake',prompt:'fake',outputKind:'artifact'}],{execute:async()=>{throw new Error('unused');}},()=>{},
    {strategy:{id:'fake',async run(){return[{taskId:'fake',agentId:'A',status:'success',answer:'',usage:emptyUsage(),elapsedMs:0}];}}});
  assert.equal(report.status,'failed');assert.match(report.results[0]!.error!,/unsupported success/);
});

test('recovered accounts retain prior consumption and reject unmetered runtimes',async()=>{
  const ledger=new ResourceLedger({calls:3,tools:4,dispatches:20,deadline:performance.now()+1000},{usage:{...emptyUsage(),modelCalls:2},dispatches:12});
  assert.equal(ledger.snapshot().remainingDispatches,8);ledger.consumeModelCall();assert.throws(()=>ledger.consumeModelCall(),/budget/);
  const cfg=config();const report=await runExperiment(cfg,[{id:'x',prompt:'x'}],{async execute(a,t){return{taskId:t.id,agentId:a.id,status:'success',answer:'fake',elapsedMs:0,usage:{...emptyUsage(),modelCalls:1}}}},()=>{},
    {resources:{deadline:performance.now()+1000,maxTools:20}});
  assert.equal(report.status,'failed');assert.match(report.results[0]!.error!,/bypassed/);
});

test('one root tool allowance blocks later batched side effects and retains denied attempts',async()=>{
  const {createAssistantMessageEventStream}=await import('@mariozechner/pi-ai');let responses=0,writes=0;
  const ledger=new ResourceLedger({calls:3,tools:1,dispatches:3,deadline:performance.now()+5000});
  const runtime=new PiRuntime(config().runtime,{includeBuiltInTools:false,
    createMockStream:()=>model=>{responses++;const stream=createAssistantMessageEventStream();const message:any={role:'assistant',api:model.api,provider:model.provider,model:model.id,timestamp:Date.now(),
      content:responses===1?['first','second'].map(id=>({type:'toolCall',id,name:'write',arguments:{text:id}})):[{type:'text',text:'end'}],stopReason:responses===1?'toolUse':'stop',
      usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
      stream.push({type:'start',partial:message});stream.push({type:'done',reason:message.stopReason,message});stream.end();return stream;},
    createTools:()=>[{name:'write',label:'write',description:'write',parameters:Type.Object({text:Type.String()}),execute:async()=>{writes++;return{content:[{type:'text',text:'ok'}],details:{}};}}]});
  const result=await runtime.execute(agent,{id:'tools',prompt:'tools'},{shared:{},emit:()=>{},budget:ledger});
  assert.equal(writes,1);assert.equal(result.usage.toolCalls,2);assert.equal(ledger.snapshot().spentTools,2);assert.equal(ledger.snapshot().remainingTools,0);
});

test('bounded calibration executes twelve offline attempts with prior usage, or stops at the 8192 gate',async t=>{
  const audit=temp(t);const task=tasks()[2]!;
  const problem=(readJson('evaluation/fixtures/cooperation-dev-v2/problems.json') as any[]).find(p=>p.id===task.id);
  for(const sourceOrder of [23,27,28])freezeJson(join(audit,`snapshot-${sourceOrder}.json`),{
    version:1,sourceOrder,baseHash:contentHash(problem.seed),source:problem.seed,contract:{id:'solve-1',description:'Offline snapshot fixture'},task,
    priorUsage:{...emptyUsage(),modelCalls:5},elapsedBeforeMs:1000,dispatchesBefore:6,toolUnitsBefore:4});
  for(const scenario of ['normal','gate-fail'] as const){
    const dir=prepareFoundationPlan(config(),audit,temp(t),true);
    const result=await executeFoundationPlan(dir,config(),undefined,artifactFixture(scenario));
    assert.equal(result.attempted,scenario==='normal'?12:6);assert.equal(result.gate,scenario==='normal');
    const execution=readFrozenJson(join(dir,'execution.json')) as any;assert.equal(execution.unrun.length,scenario==='normal'?0:6);
    for(const row of execution.attempts)assert.ok(row.totalRootUsage.modelCalls<=32);
    for(const row of execution.attempts.filter((r:any)=>r.kind==='snapshot'))assert.ok(row.totalRootUsage.modelCalls>row.newCalls);
    await assert.rejects(executeFoundationPlan(dir,config(),undefined,artifactFixture(scenario)),/EEXIST/);
  }
});

test('pinned SDK tolerant JSON repair is a synthetic acceptance path, not proof of historical truncation cause',async()=>{
  const parser=await import(new URL('utils/json-parse.js',import.meta.resolve('@mariozechner/pi-ai')).href);
  const raw=JSON.stringify({text:'export function solve(x){ return x;'}).slice(0,-2);
  assert.throws(()=>JSON.parse(raw));const repaired=parser.parseStreamingJson(raw);
  assert.equal(Value.Check(Type.Object({text:Type.String()}),repaired),true);
  assert.equal((await checkSyntax(repaired.text)).status,'invalid');
});

test('a receipt committed before cancellation survives without another model call',async t=>{
  const abort=new AbortController();const files=new WorkspaceStore(temp(t),['A'],'export function solve(x){return x}',[{input:1,expected:1}]);
  const service=new ArtifactService('root',files,['A'],(type)=>{if(type==='artifact.submitted')abort.abort();});await service.initialize();
  service.grant({actor:'A',workUnitId:'root',scope:'root',goalId:'root',baseHash:contentHash(files.read('A'))});
  const prompt=`Explicit current/recovery state: ${JSON.stringify({...service.state('A'),source:files.read('A')})}`;
  const ledger=new ResourceLedger({calls:3,tools:4,dispatches:4,deadline:performance.now()+5000});
  const runtime=new PiRuntime(config().runtime,{includeBuiltInTools:false,createMockStream:artifactFixture(),createTools:()=>service.tools('A','root',ledger),artifactAuthority:service,getCompletion:()=>service.receiptFor('root')});
  const result=await runtime.execute(agent,{id:'root',rootTaskId:'root',outputKind:'artifact',prompt},{shared:{},emit:()=>{},signal:abort.signal,budget:ledger});
  assert.equal(result.status,'success');assert.equal(result.completedBy,'artifact_service');assert.equal(result.execution!.status,'cancelled');assert.equal(result.usage.modelCalls,3);
  assert.equal(ledger.snapshot().spentCalls,3);await files.close();
});

test('a committed receipt blocks later tools in the same response and any extra model request',async t=>{
  const {service,files}=await setup(t);const hash=contentHash(files.read('A'));service.grant({actor:'A',workUnitId:'root',scope:'root',goalId:'root',baseHash:hash});
  const {createAssistantMessageEventStream}=await import('@mariozechner/pi-ai');let requests=0;
  const runtime=new PiRuntime(config().runtime,{includeBuiltInTools:false,artifactAuthority:service,getCompletion:()=>service.receiptFor('root'),createTools:()=>service.tools('A','root'),
    createMockStream:()=>model=>{requests++;const stream=createAssistantMessageEventStream();const message:any={role:'assistant',api:model.api,provider:model.provider,model:model.id,timestamp:Date.now(),stopReason:'toolUse',
      content:[{type:'toolCall',id:'submit',name:'check_submit',arguments:{expectedHash:hash}},{type:'toolCall',id:'late-write',name:'edit_file',arguments:{baseHash:hash,operationId:'late',mode:'replace',text:'broken'}}],
      usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
      stream.push({type:'start',partial:message});stream.push({type:'done',reason:'toolUse',message});stream.end();return stream;}});
  const result=await runtime.execute(agent,{id:'root',prompt:'submit',outputKind:'artifact'},{shared:{},emit:()=>{}});
  assert.equal(result.status,'success');assert.equal(contentHash(files.read('A')),hash);assert.equal(requests,1);assert.ok(result.artifact);
});

test('public submission remains separate from hidden correctness under the new artifact grader',async t=>{
  const task=tasks()[1]!;const problem=(readJson('evaluation/fixtures/cooperation-dev-v2/problems.json') as any[]).find(p=>p.id===task.id);
  const overfit=`export function solve(x){const pairs=${JSON.stringify(problem.publicCases.map((c:any)=>[c.input,c.expected]))};return pairs.find(p=>p[0]===x)?.[1]??null;}`;
  const baseFixture=artifactFixture();
  const fixture:NonNullable<import('../src/runtime/pi-runtime.js').PiRuntimeOptions['createMockStream']>=(a,t)=>{
    const stream=baseFixture(a,t);
    return async(...args)=>{
      const original=await stream(...args);
      const {createAssistantMessageEventStream}=await import('@mariozechner/pi-ai');const output=createAssistantMessageEventStream();
      void(async()=>{for await(const event of original){
        const message=event.type==='done'?event.message:undefined;
        if(message)for(const block of message.content)if(block.type==='toolCall'){
          if(block.name==='edit_file')(block.arguments as any).text=overfit;
          if(block.name==='check_submit')(block.arguments as any).expectedHash=contentHash(overfit);
        }
        output.push(event);
      }output.end();})();return output;
    };
  };
  const run=await runFoundation({config:config(),task,outputDir:temp(t),fixture});
  assert.equal(run.artifactTerminal,true);assert.equal((await scoreFoundation(run.directory)).passed,false);
});
