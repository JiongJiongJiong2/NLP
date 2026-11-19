import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer, type ServerResponse } from 'node:http';
import { Type } from '@sinclair/typebox';
import { PiRuntime } from '../src/runtime/pi-runtime.js';
import { compactCourseMessages } from '../src/strategies/bounty/course-natural/review-context.js';
import { isResponseStreamDisconnect, RESPONSE_STREAM_DISCONNECTED } from '../src/runtime/wire-stream.js';
import type { RuntimeConfig } from '../src/core/contracts.js';
import { capacityEvidence, defaultObservation } from '../evaluation/hkgai-execution-calibration.js';
import { emptyUsage } from '../src/core/contracts.js';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const agent={id:'A',systemPrompt:'Use the registered tool, then return JSON.',capabilities:['text']};
function frame(res:ServerResponse,x:unknown){res.write(`data: ${typeof x==='string'?x:JSON.stringify(x)}\n\n`);}
async function server(t:any,reply:(res:ServerResponse,body:any,n:number)=>void){
 let n=0;const requests:any[]=[];const http=createServer((req,res)=>{let raw='';req.on('data',b=>raw+=b);req.on('end',()=>{const body=JSON.parse(raw);requests.push(body);reply(res,body,++n);});});
 await new Promise<void>(r=>http.listen(0,'127.0.0.1',r));t.after(()=>{http.closeAllConnections();http.close();});
 return {requests,url:`http://127.0.0.1:${(http.address() as any).port}/v1`};
}
function config(url:string):RuntimeConfig{return{provider:'ust',model:'local-channel-test',baseUrl:url,apiKey:'local-test-only',maxTurns:2,maxOutputTokens:131072,contextWindow:262144,timeoutMs:3000,temperature:0,supportsUsageInStreaming:true};}
function end(res:ServerResponse,reason='stop',reasoningTokens?:number){
 frame(res,{choices:[{delta:{},finish_reason:reason}],usage:{prompt_tokens:100,completion_tokens:20,total_tokens:120,...(reasoningTokens===undefined?{}:{completion_tokens_details:{reasoning_tokens:reasoningTokens}})}});frame(res,'[DONE]');res.end();
}
test('a socket loss after SSE headers is classified without treating cancellation as a disconnect', async t => {
 const evidence = {code:'UND_ERR_SOCKET',at:'after_headers',aborted:false,requestTimeout:false};
 assert.equal(isResponseStreamDisconnect(evidence),true);
 assert.equal(isResponseStreamDisconnect({...evidence,aborted:true}),false);
 assert.equal(isResponseStreamDisconnect({...evidence,requestTimeout:true}),false);
 const s=await server(t,res=>{
  res.writeHead(200,{'content-type':'text/event-stream'});
  frame(res,{choices:[{delta:{content:'partial'},finish_reason:null}]});
  setTimeout(()=>res.destroy(),20);
 });
 const result=await new PiRuntime(config(s.url),{includeBuiltInTools:false})
  .execute(agent,{id:'disconnect',prompt:'Return JSON'},{shared:{},emit:()=>{}});
 assert.equal(result.status,'failed');
 assert.equal(result.error,RESPONSE_STREAM_DISCONNECTED);
});
test('software context compaction preserves recent tool pairs and older read provenance', () => {
 const messages: Parameters<typeof compactCourseMessages>[0] = [{role:'user',content:'Original teacher task',timestamp:1}];
 for(let index=0;index<24;index++){
  const id='read-'+index;
  messages.push({
   role:'assistant',api:'openai-completions',provider:'ust',model:'fixture',timestamp:index+2,stopReason:'toolUse',
   content:[{type:'toolCall',id,name:'read_artifact',arguments:{path:'app.js',offset:index*2400}}],
   usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}},
  },{
   role:'toolResult',toolCallId:id,toolName:'read_artifact',isError:false,timestamp:index+2,
   content:[{type:'text',text:JSON.stringify({path:'app.js',offset:index*2400,endOffset:(index+1)*2400,
    sha256:'a'.repeat(64),content:'x'.repeat(2400)})}],
  });
 }
 const reduced=compactCourseMessages(messages);
 assert.equal(reduced[0],messages[0]);
 assert.equal(reduced.at(-1),messages.at(-1));
 assert.equal(reduced.at(-2),messages.at(-2));
 assert.match(JSON.stringify(reduced[1]),/Earlier tool observations.*app\.js.*aaaaaaaaaaaa/);
 assert.ok(Buffer.byteLength(JSON.stringify(reduced))<Buffer.byteLength(JSON.stringify(messages)));
 for(let i=2;i<reduced.length;i+=2){
  const call=reduced[i], result=reduced[i+1];
  assert.ok(call?.role==='assistant' && result?.role==='toolResult');
  const block=call.content[0];
  assert.ok(block?.type==='toolCall');
  assert.equal(block.id,result.toolCallId);
 }
});
test('real SSE/Pi keeps reasoning separate, preserves it on the tool continuation, and meters all three channels',async t=>{
 let writes=0;const events:any[]=[];const reason='分析工具参数🙂',args=JSON.stringify({text:'世界'});
 const s=await server(t,(res,_body,n)=>{
  res.writeHead(200,{'content-type':'text/event-stream'});
  if(n===1){
   frame(res,{choices:[{delta:{reasoning_content:reason.slice(0,4),content:'Calling tool.',tool_calls:[{index:0,id:'one',function:{name:'write',arguments:args.slice(0,8)}}]},finish_reason:null}]});
   frame(res,{choices:[{delta:{reasoning_content:reason.slice(4),tool_calls:[{index:0,function:{arguments:args.slice(8)}}]},finish_reason:null}]});end(res,'tool_calls',11);
  }else{frame(res,{choices:[{delta:{reasoning_content:'检查结束',content:'{"ok":true}'},finish_reason:null}]});end(res,'stop',9);}
 });
 const result=await new PiRuntime(config(s.url),{includeBuiltInTools:false,createTools:()=>[{name:'write',label:'write',description:'Record a complete argument',parameters:Type.Object({text:Type.String()}),execute:async(_id,p)=>{writes++;assert.equal((p as any).text,'世界');return{content:[{type:'text',text:'ok'}],details:{}};}}]})
  .execute(agent,{id:'channels',prompt:'Call write once.'},{shared:{},emit:(type,data)=>events.push({type,data})});
 assert.equal(result.status,'success');assert.equal(result.answer,'{"ok":true}');assert.equal(writes,1);assert.equal(result.usage.outputTokens,40);
 const assistant=s.requests[1].messages.find((m:any)=>m.role==='assistant');assert.equal(assistant.reasoning_content,reason);
 const wire=events.filter(e=>e.type==='pi.wire_response');assert.equal(wire.length,2);
 assert.equal(wire[0].data.channels.reasoning_content.utf16Units,reason.length);assert.equal(wire[0].data.channels.tool_arguments.utf8Bytes,Buffer.byteLength(args));
 assert.equal(wire[0].data.providerUsage.completion_tokens_details.reasoning_tokens,11);assert.equal(wire[0].data.logicalCall,1);
 assert.equal(wire[1].data.logicalCall,2);assert.ok(s.requests.every(r=>r.max_tokens===131072));
 assert.ok(!JSON.stringify(events).includes(reason));assert.ok(!JSON.stringify(events).includes('local-test-only'));
});
test('reasoning-only length and incomplete tool arguments retain usage without a side effect',async t=>{
 let writes=0;const events:any[]=[];const s=await server(t,(res)=>{res.writeHead(200,{'content-type':'text/event-stream'});
  frame(res,{choices:[{delta:{reasoning_content:'reasoning budget used',tool_calls:[{index:0,id:'cut',function:{name:'write',arguments:'{"text":'}}]},finish_reason:null}]});end(res,'length');});
 const result=await new PiRuntime({...config(s.url),maxTurns:1},{includeBuiltInTools:false,createTools:()=>[{name:'write',label:'write',description:'write',parameters:Type.Object({text:Type.String()}),execute:async()=>{writes++;return{content:[],details:{}};}}]})
  .execute(agent,{id:'cut',prompt:'Write'},{shared:{},emit:(type,data)=>events.push({type,data})});
 assert.equal(result.status,'failed');assert.equal(result.answer,'');assert.equal(writes,0);assert.equal(s.requests.length,1);assert.equal(result.usage.outputTokens,20);
 assert.ok(events.some(e=>e.type==='pi.tool_arguments'&&!e.data.allowed&&!e.data.jsonComplete));
 const wire=events.find(e=>e.type==='pi.wire_response').data;assert.equal(wire.channels.content.utf8Bytes,0);assert.ok(wire.channels.reasoning_content.utf8Bytes>0);assert.equal(wire.wireFinishReason,'length');assert.match(wire.tokenAttribution,/unavailable/);
});
test('provider-default omits max_tokens; explicit context fitting has no 8192 ceiling and rejects insufficient room before HTTP',async t=>{
 const s=await server(t,res=>{res.writeHead(200,{'content-type':'text/event-stream'});frame(res,{choices:[{delta:{content:'{"ok":true}'},finish_reason:null}]});end(res);});
 const events:any[]=[];
 const run=(extra:Partial<RuntimeConfig>)=>new PiRuntime({...config(s.url),...extra},{includeBuiltInTools:false}).execute(agent,{id:'policy',prompt:'Short JSON'},{shared:{},emit:(type,data)=>events.push({type,data})});
 assert.equal((await run({outputTokenPolicy:'provider-default'})).status,'success');assert.equal(Object.hasOwn(s.requests[0],'max_tokens'),false);
 assert.equal((await run({contextWindow:150000,contextReserveTokens:1024})).status,'success');assert.ok(s.requests[1].max_tokens>8192);assert.ok(s.requests[1].max_tokens<=131072);
 const count=s.requests.length;const failed=await run({contextWindow:1,contextReserveTokens:1024});assert.equal(failed.status,'failed');assert.equal(s.requests.length,count);assert.match(failed.error!,/CONTEXT_BUDGET_INSUFFICIENT/);
 assert.ok(events.some(e=>e.type==='pi.request_parameters'&&e.data.sentMaxTokens===null));
});
test('capacity parsing distinguishes server-declared context, output limit, and unknown deployment-name hints',()=>{
 assert.deepEqual(capacityEvidence("HTTP 400: This model's maximum context length is 1048576 tokens. You requested 2147483647"),{declaredContextTokens:1048576,declaredMaxOutputTokens:null});
 assert.deepEqual(capacityEvidence('HTTP 400 max_tokens must be in (0, 131072]'),{declaredContextTokens:null,declaredMaxOutputTokens:131072});
 assert.deepEqual(capacityEvidence('t2_hkgai-v3_fp8_1m_e7 max_tokens=8192'),{declaredContextTokens:null,declaredMaxOutputTokens:null});
 const failed={taskId:'default',agentId:'A',status:'failed' as const,answer:'',error:'limit',elapsedMs:1,usage:{...emptyUsage(),outputTokens:16}};
 assert.equal(defaultObservation(failed,[{wireFinishReason:'length'}]).completed,false);
 assert.throws(()=>defaultObservation(failed,[]),/Unexplained default/);
});
test('opt-in wire audit observes exactly the body received locally and never includes authentication headers',async t=>{
 const observed:{logicalCall:number;body:string}[]=[];
 const s=await server(t,res=>{res.writeHead(200,{'content-type':'text/event-stream'});frame(res,{model:'fixture-backend',system_fingerprint:'fingerprint-local-test-only',choices:[{delta:{content:'ok'},finish_reason:null}]});end(res);});
 const events: Record<string, unknown>[] = [];
 const result=await new PiRuntime(config(s.url),{includeBuiltInTools:false,onWireRequest:r=>observed.push(r)})
  .execute(agent,{id:'wire-audit',prompt:'Return ok.'},{shared:{},emit:(type,data)=>{ if(type==='pi.wire_response') events.push(data); }});
 assert.equal(result.status,'success');assert.equal(observed.length,1);assert.equal(observed[0]!.logicalCall,1);
 assert.deepEqual(events[0]?.responseModels, ['fixture-backend']);assert.deepEqual(events[0]?.systemFingerprints,['fingerprint-[REDACTED]']);
 assert.deepEqual(JSON.parse(observed[0]!.body),s.requests[0]);assert.ok(!observed[0]!.body.includes('local-test-only'));assert.ok(!observed[0]!.body.includes('Authorization'));
});
test('actual calibration CLI runs mock capacity discovery, public decisions and signed tool submission without HTTP, and refuses replay',t=>{
 const out=mkdtempSync(join(tmpdir(),'hkgai-calibration-'));t.after(()=>rmSync(out,{recursive:true,force:true}));const plan=join(out,'fixture');
 const cli=(args:string[])=>execFileSync(process.execPath,['--import','tsx','evaluation/hkgai-execution-calibration.ts',...args],{encoding:'utf8',timeout:30000});
 cli(['--action','plan','--fixture','--out',out,'--id','fixture']);
 const dry=JSON.parse(cli(['--action','dry-run','--fixture','--plan',plan]));assert.equal(dry.providerRequests,0);assert.equal(dry.maxNewCalls,8);
 const done=JSON.parse(cli(['--action','run','--fixture','--plan',plan]));assert.equal(done.passed,true,done.reason);assert.equal(done.httpAttempts,0);assert.equal(done.reservedCalls,8);
 const execution=JSON.parse(readFileSync(join(plan,'execution.json'),'utf8'));assert.deepEqual(execution.unrun,[]);assert.equal(execution.units.at(-1).passed,true);
 assert.ok(execution.units.at(-1).result.artifact.signature);assert.equal(execution.capabilities.declaredContextTokens,262144);
 assert.throws(()=>cli(['--action','run','--fixture','--plan',plan]),/execution-started|EEXIST/);
});
test('independent tool CLI freezes three calls and submits complete parameters without replaying decision failures',t=>{
 const out=mkdtempSync(join(tmpdir(),'hkgai-tools-'));t.after(()=>rmSync(out,{recursive:true,force:true}));const plan=join(out,'fixture');
 const cli=(args:string[])=>execFileSync(process.execPath,['--import','tsx','evaluation/hkgai-tool-calibration.ts',...args],{encoding:'utf8',timeout:30000});
 cli(['--action','plan','--fixture','--out',out,'--id','fixture']);assert.equal(JSON.parse(cli(['--action','dry-run','--fixture','--plan',plan])).maxNewCalls,3);
 const result=JSON.parse(cli(['--action','run','--fixture','--plan',plan]));assert.equal(result.passed,true);assert.equal(result.reservedCalls,3);assert.equal(result.httpAttempts,0);
 const row=JSON.parse(readFileSync(join(plan,'execution.json'),'utf8'));assert.ok(row.unit.result.artifact.signature);assert.equal(row.unit.result.artifact.scope,'root');
 assert.throws(()=>cli(['--action','run','--fixture','--plan',plan]),/execution-started|EEXIST/);
});

test('long tool continuation is rejected locally and a fresh unit can use a bounded evidence excerpt', async t => {
 const s = await server(t, (res, _body, n) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  if (n === 1) {
   frame(res, { choices: [{ delta: { tool_calls: [{ index: 0, id: 'long', function: { name: 'read', arguments: '{}' } }] }, finish_reason: null }] });
   end(res, 'tool_calls');
  } else {
   frame(res, { choices: [{ delta: { content: 'Evidence confirmed.' }, finish_reason: null }] });
   end(res);
  }
 });
 const events: { type: string; data: any }[] = [];
 const scope = { shared: {}, emit: (type: string, data: any) => events.push({ type, data }) };
 const settings = { ...config(s.url), contextWindow: 7000, contextReserveTokens: 1000 };
 const runtime = new PiRuntime(settings, { includeBuiltInTools: false, createTools: () => [{
  name: 'read', label: 'Read', description: 'Read original research', parameters: Type.Object({}),
  execute: async () => ({ content: [{ type: 'text', text: '<html>'.repeat(5000) + 'key evidence' }], details: {} }),
 }] });
 const rejected = await runtime.execute(agent, { id: 'large', prompt: 'Read the evidence' }, scope);
 assert.match(rejected.error ?? '', /CONTEXT_BUDGET_INSUFFICIENT/);
 assert.equal(s.requests.length, 1);
 const event = events.find(e => e.type === 'pi.context_rejected')!;
 assert.equal(event.data.httpSent, false);
 assert.ok(event.data.inputBytes > event.data.limitBytes);
 const recovered = await runtime.execute(agent, { id: 'bounded', prompt: 'Verify key evidence in source.html at the preserved final offset.' }, scope);
 assert.equal(recovered.status, 'success');
 assert.equal(s.requests.length, 2);
});

test('a stalled HTTP body times out before the role budget and a new unit can proceed', async t => {
 const s = await server(t, (res, _body, n) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  frame(res, { choices: [{ delta: { content: n === 1 ? 'Partial' : 'Recovered' }, finish_reason: null }] });
  if (n > 1) end(res);
 });
 const events: { type: string; data: any }[] = [];
 const scope = { shared: {}, emit: (type: string, data: any) => events.push({ type, data }) };
 const runtime = new PiRuntime(config(s.url), { includeBuiltInTools: false, requestTimeoutMs: 150 });
 const timedOut = await runtime.execute(agent, { id: 'stalled', prompt: 'Return a result.' }, scope);
 assert.equal(timedOut.status, 'failed');
 assert.match(timedOut.error ?? '', /HTTP request timed out/);
 assert.ok(events.some(e => e.type === 'pi.http_error' && e.data.at === 'after_headers' && e.data.requestTimeout));
 const recovered = await runtime.execute(agent, { id: 'after-stall', prompt: 'Finish the retained work.' }, scope);
 assert.equal(recovered.status, 'success');
 assert.equal(recovered.answer, 'Recovered');
 assert.equal(s.requests.length, 2);
});

test('a saved work receipt survives a role timeout while the tool response is pending', async t => {
 const { createHash } = await import('node:crypto');
 const s = await server(t, res => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  frame(res, { choices: [{ delta: { tool_calls: [{ index: 0, id: 'commit', function: { name: 'submit', arguments: '{}' } }] }, finish_reason: null }] });
  end(res, 'tool_calls');
 });
 const answer = 'Published retained evidence';
 let completion: { receipt: import('../src/core/contracts.js').WorkUnitReceipt; answer: string } | undefined;
 let submissions = 0;
 const runtime = new PiRuntime({ ...config(s.url), timeoutMs: 350 }, {
  includeBuiltInTools: false,
  getWorkUnitCompletion: () => completion,
  workUnitAuthority: { verifyWorkUnit: (receipt, scope) => receipt === completion?.receipt &&
   scope.actor === receipt.actor && scope.rootTaskId === receipt.rootTaskId && scope.workUnitId === receipt.workUnitId },
  createTools: () => [{ name: 'submit', label: 'Submit', description: 'Store a receipt', parameters: Type.Object({}),
   execute: async (_call, _args, signal) => {
    submissions++;
    completion = { answer, receipt: { version: 1, id: 'receipt', rootTaskId: 'publish', workUnitId: 'publish',
     actor: agent.id, kind: 'test-submission', payloadHash: createHash('sha256').update(answer).digest('hex'),
     issuedAt: new Date().toISOString(), signature: 'fixture' } };
    await new Promise<void>(resolve => {
     if (signal?.aborted) resolve();
     else signal?.addEventListener('abort', () => resolve(), { once: true });
    });
    return { content: [], details: {} };
   } }],
 });
 const result = await runtime.execute(agent, { id: 'publish', prompt: 'Publish evidence.' }, { shared: {}, emit() {} });
 assert.equal(result.status, 'success');
 assert.equal(result.completedBy, 'work_unit_service');
 assert.equal(result.answer, answer);
 assert.equal(submissions, 1);
 assert.equal(s.requests.length, 1);
});

test('teacher shared balances reach the wire beyond the former role caps and stop at each reserve', async t => {
 const { stageCallsAvailable } = await import('../src/strategies/bounty/course-natural/stage-budget.js');
 const { createHash } = await import('node:crypto');
 let submittedAt = 0;
 const s = await server(t, (res, _body, n) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const name = n === submittedAt ? 'submit' : 'inspect';
  frame(res, { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call-' + n,
   function: { name, arguments: '{}' } }] }, finish_reason: null }] });
  end(res, 'tool_calls');
 });
 let used = 3;
 async function unit(id: string, reserved: number, stopAt: number) {
  submittedAt = stopAt;
  let completion: { receipt: import('../src/core/contracts.js').WorkUnitReceipt; answer: string } | undefined;
  const available = () => stageCallsAvailable(56, used, reserved, 112, used);
  const result = { content: [], details: {} };
  const runtime = new PiRuntime({ ...config(s.url), maxTurns: 56 }, {
   includeBuiltInTools: false,
   beforeModelCall: () => {
    if (!available()) throw Error('stage reserve');
    used++;
   },
   requestResourceMessage: () => 'After charge, available: ' + available(),
   getWorkUnitCompletion: () => completion,
   workUnitAuthority: { verifyWorkUnit: receipt => receipt === completion?.receipt },
   createTools: () => [
    { name: 'inspect', label: 'Inspect', description: 'Inspect', parameters: Type.Object({}), execute: async () => result },
    { name: 'submit', label: 'Submit', description: 'Submit', parameters: Type.Object({}), execute: async () => {
     const answer = 'Verified work';
     completion = { answer, receipt: { version: 1, id: 'receipt-' + id, workUnitId: id, rootTaskId: id,
      actor: agent.id, kind: 'fixture', payloadHash: createHash('sha256').update(answer).digest('hex'),
      issuedAt: new Date().toISOString(), signature: 'fixture' } };
     return result;
    } },
   ],
  });
  return runtime.execute(agent, { id, prompt: 'Inspect and submit.' }, { shared: {}, emit() {} });
 }
 assert.equal((await unit('dev', 22, 9)).completedBy, 'work_unit_service');
 assert.equal((await unit('qa', 6, 19)).completedBy, 'work_unit_service');
 assert.match(JSON.stringify(s.requests[8].messages), /After charge, available: 22/);
 assert.match(JSON.stringify(s.requests[18].messages), /After charge, available: 28/);
 used = 33;
 assert.equal((await unit('production-boundary', 22, 0)).status, 'failed');
 assert.equal(used, 34);
 used = 49;
 assert.equal((await unit('closure-boundary', 6, 0)).status, 'failed');
 assert.equal(used, 50);
 used = 55;
 assert.equal((await unit('owner-boundary', 0, 0)).status, 'failed');
 assert.equal(used, 56);
 assert.equal(s.requests.length, 22);
});
