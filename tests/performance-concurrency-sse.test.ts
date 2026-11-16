import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type ServerResponse } from 'node:http';
import { runExperiment } from '../src/core/runner.js';
import { PiRuntime } from '../src/runtime/pi-runtime.js';
import type { CollaborationStrategy, RunConfig } from '../src/core/contracts.js';

/** A response barrier proves overlapping actual Pi HTTP requests without sleep assertions. */
test('concurrent Pi gateway overlaps two real loopback streams and queues the third', { timeout: 10000 }, async () => {
  let arrivals = 0, active = 0, peak = 0;
  const waiting: ServerResponse[] = [];
  const finish = (res: ServerResponse) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ id: 'local', object: 'chat.completion.chunk', model: 'loopback', created: 1,
      choices: [{ index: 0, delta: { role: 'assistant', content: 'actual root response' }, finish_reason: null }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ id: 'local', object: 'chat.completion.chunk', model: 'loopback', created: 1,
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 } })}\n\n`);
    res.end('data: [DONE]\n\n'); active--;
  };
  const server = createServer((req, res) => {
    req.resume(); arrivals++; active++; peak = Math.max(peak, active);
    if (arrivals <= 2) { waiting.push(res); if (arrivals === 2) { finish(waiting[1]!); finish(waiting[0]!); } }
    else finish(res);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address(); assert.ok(address && typeof address === 'object');
    const config: RunConfig = { name: 'loopback-concurrency', strategy: 'single', maxTasks: 3, maxModelCalls: 3, outputDir: 'unused',
      agents: ['owner', 'researcher', 'verifier'].map(id => ({ id, systemPrompt: id, capabilities: [] })),
      runtime: { provider: 'ust', model: 'loopback', apiKey: 'synthetic-loopback-only', baseUrl: `http://127.0.0.1:${address.port}/v1`,
        maxTurns: 1, maxOutputTokens: 128, timeoutMs: 4000, contextWindow: 8192, temperature: 0, supportsUsageInStreaming: true } };
    const strategy: CollaborationStrategy = { id: 'loopback-only', run: c => Promise.all(c.tasks.map((task, i) => c.execute(task, c.agents[i]!))) };
    let http = 0; const wires: Record<string, unknown>[] = [];
    const report = await runExperiment(config, [1, 2, 3].map(i => ({ id: `root-${i}`, prompt: 'Return one short response.' })),
      new PiRuntime(config.runtime, { includeBuiltInTools: false }), (type,data) => { if (type === 'pi.http_request.started') http++; if(type==='pi.wire_response')wires.push(data); },
      { strategy, maxInFlight: 2, resources: { deadline: performance.now() + 8000, maxTools: 10 } });
    assert.equal(report.status, 'success'); assert.equal(peak, 2); assert.equal(arrivals, 3); assert.equal(http, 3);
    assert.equal(wires.length,3); assert.ok(wires.every(w=>JSON.stringify(w.responseModels)==='["loopback"]'&&typeof w.httpHeadersMs==='number'&&typeof w.firstBodyMs==='number'&&w.firstBodyMs>=w.httpHeadersMs));
    assert.equal(report.usage.modelCalls, 3); assert.equal(report.usage.totalTokens, 15);
    assert.ok(report.results.every(r => r.answer === 'actual root response' && r.usage.totalTokens === 5));
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});

test('pipeline stops new dispatch on first authentication or deployment error', { timeout: 10000 }, async () => {
  const { runPipeline, roleDefinitions } = await import('../src/strategies/bounty/performance-pipeline/pipeline.js');
  const { fixtureTask, fixtureCorpus } = await import('../evaluation/performance-pipeline/fixture.js');
  for (const failure of ['authentication', 'http-model', 'sse-model'] as const) {
    let requests = 0;
    const server = createServer((req, res) => {
      req.resume(); requests++;
      if (failure === 'authentication') { res.writeHead(401); res.end(JSON.stringify({ error: { message: 'invalid key' } })); }
      else if (failure === 'http-model') { res.writeHead(404, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { code: 'model_not_found', message: 'The model loopback does not exist' } })); }
      else { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ error: { code: 'model_not_found', message: 'The model loopback does not exist' } })}\n\n`); }
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address(); assert.ok(address && typeof address === 'object');
      const config: RunConfig = { name: 'local-stop', strategy: 'single', maxTasks: 12, maxModelCalls: 24, outputDir: 'unused', agents: roleDefinitions,
        runtime: { provider: 'ust', model: 'loopback', apiKey: 'synthetic-only-key', baseUrl: `http://127.0.0.1:${address.port}/v1`, maxTurns: 24, maxOutputTokens: 128, timeoutMs: 2000, contextWindow: 16384, temperature: 0 } };
      const result = await runPipeline({ config, task: fixtureTask('wide'), corpus: fixtureCorpus(), method: 'E3-fixed', width: 2, emit: () => {} });
      assert.equal(requests, 1, failure);
      assert.equal(result.serviceStop, failure === 'authentication' ? 'authentication_or_permission' : 'deployment_error');
      assert.equal(result.report.usage.modelCalls, 1); assert.equal(result.final, null);
      assert.equal(result.methodCompliance, false);
    } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  }
});

test('SSE transport refuses HTTP redirects instead of silently spending a second request', { timeout: 5000 }, async () => {
  let requests=0,followed=0;
  const server=createServer((req,res)=>{req.resume();requests++;if(req.url?.includes('followed'))followed++;res.writeHead(302,{Location:'/followed'});res.end('redirect not authorized');});
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{const address=server.address();assert.ok(address&&typeof address==='object');
   const result=await new PiRuntime({provider:'ust',model:'loopback',apiKey:'local-only',baseUrl:`http://127.0.0.1:${address.port}/v1`,maxTurns:1,maxOutputTokens:128,timeoutMs:2000,contextWindow:8192,temperature:0},{includeBuiltInTools:false}).execute({id:'owner',systemPrompt:'Return short text.',capabilities:[]},{id:'redirect-root',prompt:'Hello'},{shared:{},emit:()=>{}});
   assert.equal(result.status,'failed');assert.equal(requests,1);assert.equal(followed,0);assert.equal(result.usage.modelCalls,1);
  }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

test('probe HTTP reservations are durable and block later POSTs before transmission', { timeout: 10000 }, async () => {
  const {RequestJournal}=await import('../evaluation/performance-pipeline/journal.js');const {runProbe}=await import('../evaluation/performance-pipeline/probe.js');
  const {mkdtempSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');const {digest}=await import('../src/strategies/bounty/text-evidence/contracts.js');
  let posts=0;
  const server=createServer(async(req,res)=>{posts++;let text='';for await(const chunk of req)text+=chunk;const request=JSON.parse(text),content=request.messages.find((m:any)=>m.role==='user').content;const user=typeof content==='string'?content:content.filter((b:any)=>b.type==='text').map((b:any)=>b.text).join('\n');
    const answer=user.match(/\{"code":"G[^" ]+","count":\d+,"label":"[^"]+"\}/)?.[0]??'{}';
    res.writeHead(200,{'content-type':'text/event-stream'});res.end(`data: ${JSON.stringify({id:'local',object:'chat.completion.chunk',model:'loopback',created:1,choices:[{index:0,delta:{role:'assistant',content:answer},finish_reason:'stop'}],usage:{prompt_tokens:1,completion_tokens:1,total_tokens:2}})}\n\ndata: [DONE]\n\n`);
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const journal=new RequestJournal(mkdtempSync(join(tmpdir(),'probe-journal-')),{planSha256:digest('fixture-probe'),mode:'fixture',logicalLimit:3,httpLimit:1,stageLimits:{G:3},attempts:{probe:{stage:'G',maxCalls:3,outputTokens:512}},model:'loopback',baseUrl:'unused'});
  try{const address=server.address();assert.ok(address&&typeof address==='object');journal.openStage('G',digest('offline'));journal.beginAttempt('probe');
    const config:RunConfig={name:'probe-journal',strategy:'single',agents:[],maxTasks:3,maxModelCalls:3,outputDir:'unused',runtime:{provider:'ust',model:'loopback',apiKey:'synthetic-only',baseUrl:`http://127.0.0.1:${address.port}/v1`,maxTurns:1,maxOutputTokens:512,timeoutMs:5000,contextWindow:8192,temperature:0,supportsUsageInStreaming:true}};
    const result=await runProbe({config,block:1,width:1,emit:()=>{},signal:AbortSignal.timeout(5000),requestGate:journal.gate('probe')});
    assert.equal(posts,1);assert.equal(result.httpAttempts,1);assert.equal(journal.snapshot().httpReservations,1);assert.equal(journal.snapshot().logicalReservations,3);assert.equal(result.complete,false);
  }finally{journal.close();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

test('strict pipeline metering stops after one syntactically valid response with missing usage', {timeout:5000},async()=>{
 const{runPipeline,roleDefinitions}=await import('../src/strategies/bounty/performance-pipeline/pipeline.js');const{fixtureTask,fixtureCorpus}=await import('../evaluation/performance-pipeline/fixture.js');let requests=0;
 const server=createServer((req,res)=>{req.resume();requests++;res.writeHead(200,{'content-type':'text/event-stream'});const content=JSON.stringify({targetIds:['t1'],scopeNote:'Inspect version B.'});res.end(`data: ${JSON.stringify({choices:[{index:0,delta:{role:'assistant',content},finish_reason:null}]})}\n\ndata: ${JSON.stringify({choices:[{index:0,delta:{},finish_reason:'stop'}]})}\n\ndata: [DONE]\n\n`);});
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));try{
 const address=server.address();assert.ok(address&&typeof address==='object');const config:RunConfig={name:'metering-stop',strategy:'single',maxTasks:12,maxModelCalls:24,outputDir:'unused',agents:roleDefinitions,runtime:{provider:'ust',model:'loopback',apiKey:'synthetic-key',baseUrl:`http://127.0.0.1:${address.port}/v1`,maxTurns:24,maxOutputTokens:128,timeoutMs:2000,contextWindow:16384,temperature:0}};
 const result=await runPipeline({config,task:fixtureTask('easy'),corpus:fixtureCorpus(),method:'E3-fixed',width:2,requireCompleteUsage:true,emit:()=>{}});assert.equal(requests,1);assert.equal(result.serviceStop,'metering_unavailable');assert.equal(result.telemetry.tokenUsage,'unavailable');assert.equal(result.final,null);
 }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
