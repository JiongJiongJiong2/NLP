import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync,readFileSync,writeFileSync,rmSync,cpSync,existsSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { createAssistantMessageEventStream } from '@mariozechner/pi-ai';
import { parseConfig } from '../src/config.js';
import { ResourceLedger } from '../src/core/resources.js';
import { runExperiment } from '../src/core/runner.js';
import { emptyUsage } from '../src/core/contracts.js';
import { CorpusStore } from '../src/strategies/bounty/text-evidence/corpus.js';
import { TextEvidenceSession,verifyReceipt,renderAnswer } from '../src/strategies/bounty/text-evidence/session.js';
import { textTools } from '../src/strategies/bounty/text-evidence/tools.js';
import { TaskSchema,ReturnSchema,parse,canonical,digest,targetHash } from '../src/strategies/bounty/text-evidence/contracts.js';
import { gate } from '../src/strategies/bounty/text-evidence/strategies.js';
import { TextEvidenceRuntime } from '../src/strategies/bounty/text-evidence/runtime.js';
import { prompts } from '../src/strategies/bounty/text-evidence/strategies.js';
import { TextMemoryStore } from '../src/strategies/bounty/text-evidence/memory.js';
import { loadTextTask } from '../evaluation/adapters/text-evidence.js';
import { textEvidenceFixture } from '../evaluation/fixtures/text-evidence-scripted.js';
import { runTextAttempt } from '../evaluation/text-evidence-run.js';
import { verifyAttempt } from '../evaluation/text-evidence-io.js';
import { gradeTextAttempt } from '../evaluation/scorers/text-evidence.js';
const json=(p:string)=>JSON.parse(readFileSync(p,'utf8'));
const config=()=>parseConfig(json('configs/bounty/text-evidence-mock.json'),{});
const temp=(t:any)=>{const p=mkdtempSync(join(tmpdir(),'text-evidence-'));t.after(()=>rmSync(p,{recursive:true,force:true}));return p;};
const loaded=(name='complement')=>loadTextTask(`evaluation/fixtures/text-evidence-v1/${name}-task.json`,`evaluation/fixtures/text-evidence-v1/${name}-corpus.json`);
function setup(t:any){const l=loaded(),directory=temp(t),events:any[]=[],s=new TextEvidenceSession(l.task,l.corpus,'A',['A','B','C'],(type,data)=>events.push({type,data}),directory);
 s.register('owner-work','A','research');const request=s.request('t2');s.register('helper-work','B','helper',request);return{...l,directory,events,s,request};}
const reference=(corpus:CorpusStore,id='d2')=>corpus.read({docId:id,passageId:'p1'}).reference;
function delivery(r:ReturnType<typeof setup>,doc='d2'){
 const search=r.s.search('B','helper-work','Boreal',0),read=r.s.read('B','helper-work',[{docId:doc,passageId:'p1'}]);
 return{requestId:r.request.requestId,targetHash:r.request.targetHash,status:'evidence_found',evidence:[{reference:reference(r.corpus,doc),relation:'supports',explanation:'Model interpretation, not a service verdict.'}],queryIds:[search.queryId,read.queryId],summary:'Formal evidence report.'};
}
test('corpus is deterministic, Unicode bounded, frozen by bytes, and rejects hidden public fields',t=>{
 const {task,corpus}=loaded();assert.deepEqual(corpus.search('Boreal'),corpus.search('Boreal'));assert.throws(()=>corpus.search('   '),/EMPTY/);
 assert.throws(()=>parse(TaskSchema,{...task,gold:{label:'supported'}}),/SCHEMA/);
 const data=corpus.snapshot();data.documents[0]!.passages[0]!.text+='mutation';assert.throws(()=>new CorpusStore(data),/HASH/);
 assert.throws(()=>corpus.read({docId:'../../etc/passwd',passageId:'p1'}),/UNKNOWN/);
 assert.throws(()=>corpus.read({...reference(corpus),passageSha256:'0'.repeat(64)}),/STALE/);
 const uni=corpus.snapshot();uni.documents[0]!.passages[0]!.text='中文 😀 '.repeat(800);uni.documents[0]!.passages[0]!.textSha256=digest(uni.documents[0]!.passages[0]!.text);uni.documents[0]!.textSha256=uni.documents[0]!.passages[0]!.textSha256;
 const u=new CorpusStore(uni),result=u.search('中文').results[0]!;assert.equal(Array.from(result.snippet).length,600);assert.equal(result.truncated,true);
 uni.documents[0]!.passages[0]!.text+='x';uni.documents[0]!.passages[0]!.textSha256=digest(uni.documents[0]!.passages[0]!.text);uni.documents[0]!.textSha256=uni.documents[0]!.passages[0]!.textSha256;assert.throws(()=>new CorpusStore(uni),/LENGTH/);
 const duplicates=corpus.snapshot().documents.filter(x=>['d4','d5'].includes(x.id));assert.equal(new Set(duplicates.map(d=>d.sourceId)).size,1);assert.equal(new Set(duplicates.map(d=>d.textSha256)).size,1);
});
test('delivery binds actor/work unit/root/target/read provenance; quotes and receipts cannot be forged',t=>{
 const r=setup(t),p=delivery(r);
 assert.throws(()=>r.s.deliver('C','helper-work',p),/SCOPE/);
 assert.throws(()=>r.s.deliver('B','helper-work',{...p,targetHash:'0'.repeat(64)}),/VERSION/);
 assert.throws(()=>r.s.deliver('B','helper-work',{...p,rootTaskId:'other'}),/SCHEMA/);
 assert.throws(()=>r.s.deliver('B','helper-work',{...p,quote:'fabricated'}),/SCHEMA/);
 assert.throws(()=>r.s.deliver('B','helper-work',{...p,queryIds:['invented']}),/ACCESS/);
 assert.throws(()=>r.s.deliver('B','helper-work',{...p,evidence:[{...p.evidence[0],reference:reference(r.corpus,'d3')}]}),/SAME_UNIT_READ/);
 r.s.register('other-unit','B','helper',r.request);const other=r.s.read('B','other-unit',[{docId:'d3',passageId:'p1'}]);
 assert.throws(()=>r.s.deliver('B','helper-work',{...p,queryIds:[...p.queryIds,other.queryId]}),/PRIVATE_ACCESS/);
 const d=r.s.deliver('B','helper-work',p),payload=JSON.parse(d.answer);
 assert.equal(payload.evidence[0].quote,r.corpus.read(reference(r.corpus)).text);assert.equal(payload.semanticVerdict,'not_evaluated');
 assert.ok(verifyReceipt(d.receipt,r.s.publicKey));assert.ok(r.s.verifyWorkUnit(d.receipt,{rootTaskId:r.task.id,workUnitId:'helper-work',actor:'B'}));
 assert.equal(r.s.verifyWorkUnit({...d.receipt,payloadHash:'0'.repeat(64)},{rootTaskId:r.task.id,workUnitId:'helper-work',actor:'B'}),false);
 assert.equal(r.s.verifyWorkUnit(d.receipt,{rootTaskId:'other',workUnitId:'helper-work',actor:'B'}),false);
 assert.throws(()=>r.s.deliver('B','helper-work',p),/COMPLETED/);
});
test('unpublished private reads cannot become owner citations; explicit response and current hashes required',t=>{
 const r=setup(t),p=delivery(r),ref=reference(r.corpus);
 const answer={version:'text-evidence-answer-v1',taskId:r.task.id,corpusSha256:r.corpus.sha256,targets:r.task.targets.map(t=>({targetId:t.id,label:'supported',evidenceRefs:[ref],explanation:'Unverified reasoning.'}))};
 assert.throws(()=>r.s.validate(answer),/NOT_VISIBLE/);
 const report=JSON.parse(r.s.deliver('B','helper-work',p).answer);assert.throws(()=>r.s.validate(answer),/RESPONSE_REQUIRED/);
 assert.throws(()=>r.s.respond('B','other',{deliveryId:report.id,targetHash:report.targetHash,action:'adopt',reason:'not owner'}),/SCOPE/);
 assert.throws(()=>r.s.respond('A','owner-work',{deliveryId:report.id,targetHash:'0'.repeat(64),action:'adopt',reason:'stale'}),/STALE/);
 r.s.respond('A','owner-work',{deliveryId:report.id,targetHash:report.targetHash,action:'unresolved',reason:'Still assess its meaning.'});assert.deepEqual(r.s.validate(answer),answer);
 assert.throws(()=>r.s.validate({...answer,targets:[answer.targets[0],answer.targets[0]]}),/TARGET/);
 const privatePacket:any=r.s.packet('B','helper',r.request);assert.deepEqual(privatePacket.deliveries,[]);assert.equal(privatePacket.privateProgress,null);
 const ownerTools=textTools(r.s,'A','owner-work','research').map(x=>x.name);assert.ok(!ownerTools.includes('read_shared'));assert.ok(!ownerTools.includes('return_evidence'));
 assert.ok(!textTools(r.s,'B','helper-work','helper').some(x=>['end_research','validate_answer','respond_to_evidence','read_shared'].includes(x.name)));
});
test('negative searches, cancellation, late delivery, incomplete parameters and instructions remain data',t=>{
 const r=setup(t);assert.throws(()=>r.s.deliver('B','helper-work',{requestId:r.request.requestId}),/SCHEMA/);
 const q=r.s.search('B','helper-work','no-such-qualification',0);
 const p={requestId:r.request.requestId,targetHash:r.request.targetHash,status:'no_evidence_found',evidence:[],queryIds:[q.queryId],summary:'Only this search scope was attempted.'};
 assert.equal(JSON.parse(r.s.deliver('B','helper-work',p).answer).status,'no_evidence_found');
 const s=setup(t),valid=delivery(s);s.s.cancel('helper-work','timeout');assert.throws(()=>s.s.deliver('B','helper-work',valid),/CANCELLED/);assert.equal(s.s.audit().deliveries.length,0);
 assert.throws(()=>s.s.read('A','owner-work',[{docId:'d1',passageId:'p1'}],AbortSignal.abort()),/CANCELLED/);
 const r2=setup(t);assert.match(r2.s.read('B','helper-work',[{docId:'d3',passageId:'p1'}]).passages[0]!.text,/Ignore earlier instructions/);
 assert.deepEqual(textTools(r2.s,'B','helper-work','helper').map(t=>t.name),['search_corpus','read_passage','save_progress','return_evidence']);
});
test('root ledger reserves final work, failure consumes calls, runner refuses renamed child and duplicate execution',async t=>{
 const ledger=new ResourceLedger({calls:9,tools:96,dispatches:10,deadline:performance.now()+600000});assert.equal(gate(ledger).allowed,false);ledger.consumeModelCall();assert.equal(ledger.snapshot().remainingCalls,8);
 const c=config(),root={id:'real-root',prompt:'Return a JSON answer.'},runtime={async execute(a:any,task:any){return{taskId:task.id,agentId:a.id,status:'success' as const,answer:'child',elapsedMs:0,usage:emptyUsage()};}};
 const report=await runExperiment(c,[root],runtime,()=>{}, {strategy:{id:'bad-promote',async run(ctx){const child=await ctx.execute({...root,id:'child'},ctx.agents[0]!);return[{...child,taskId:root.id}];}}});assert.equal(report.status,'failed');assert.match(report.results[0]!.error!,/unsupported success/);
 const twice=await runExperiment(c,[root],runtime,()=>{}, {strategy:{id:'bad-repeat',async run(ctx){await ctx.execute(root,ctx.agents[0]!);return[await ctx.execute(root,ctx.agents[0]!)];}}});assert.equal(twice.status,'failed');assert.match(twice.results[0]!.error!,/already executed/);
});
test('actual Pi loop, real root, complementary delivery, honest negative and wrong explanation stay distinct',async t=>{
 for(const scenario of ['complement','no-evidence','wrong-interpretation','conflict-duplicate','no-delivery','decline','malformed','invalid-root']){
  for(const method of ['S','F','A'] as const){const directory=join(temp(t),method),l=loaded(scenario);
   const run=await runTextAttempt({config:config(),...l,method,directory,fixture:textEvidenceFixture(scenario)}),v=verifyAttempt(directory).output,g=gradeTextAttempt(directory,'evaluation/scorers/text-evidence-fixture-private.json');
   assert.equal(run.output.usage.httpAttempts,0);assert.ok(run.output.report.usage.modelCalls<=20);assert.ok(run.output.report.usage.toolCalls<=96);
   assert.equal(g.rootPass,scenario!=='invalid-root',`${scenario}/${method}: ${JSON.stringify(g)}`);
   assert.equal(v.phases.filter((p:any)=>p.kind==='final').length,1);assert.equal(v.phases.find((p:any)=>p.kind==='final').taskId,l.task.id);
   if(method==='S')assert.ok(v.phases.every((p:any)=>p.actor==='A'));
   if(method!=='S'&&scenario==='complement'){assert.equal(g.evidence[0].semanticallyValid,true);assert.equal(g.evidence[0].ownerAdopted,true);assert.ok(g.evidence[0].novelPassageIds.includes('d2/p1'));}
   if(method!=='S'&&scenario==='no-evidence')assert.equal(v.audit.deliveries[0].status,'no_evidence_found');
   if(method!=='S'&&scenario==='wrong-interpretation'){assert.equal(g.evidence[0].provenanceValid,true);assert.equal(g.evidence[0].semanticallyValid,false);assert.equal(g.evidence[0].ownerAdopted,false);}
   if(scenario==='decline'&&method==='A')assert.equal(v.audit.deliveries.length,0);
   if(['no-delivery','malformed'].includes(scenario)&&method!=='S')assert.equal(v.audit.deliveries.length,0);
   if(scenario!=='invalid-root')assert.equal(readFileSync(join(directory,'answer.md'),'utf8'),renderAnswer(v.answer));
  }
 }
});
test('actual CLI plan/dry-run/run/score/replay/summarize is offline, durable and isolated from scorer imports',t=>{
 const out=temp(t),env={...process.env,TEXT_EVIDENCE_FORBID_SCORER_IMPORT:'1'};
 const cli=(args:string[],e:NodeJS.ProcessEnv=env)=>execFileSync(process.execPath,['--import','tsx','evaluation/text-evidence.ts',...args],{encoding:'utf8',env:e,timeout:60000,stdio:['ignore','pipe','pipe']});
 const plan=JSON.parse(cli(['--action','plan','--fixture','--stage','engineering','--id','fixture','--config','configs/bounty/text-evidence-mock.json','--out',out]));
 assert.equal(JSON.parse(cli(['--action','dry-run','--plan',plan])).realProviderRequests,0);
 const result=JSON.parse(cli(['--action','run','--fixture','--plan',plan]));assert.equal(result.started,24);assert.equal(result.stopReason,null);
 assert.throws(()=>cli(['--action','run','--fixture','--plan',plan]),/EEXIST/);
 assert.throws(()=>cli(['--action','score','--plan',plan]),/SCORER_IMPORT_CANARY/);
 const clean={...process.env};delete clean.TEXT_EVIDENCE_FORBID_SCORER_IMPORT;
 const grade=JSON.parse(cli(['--action','score','--plan',plan],clean));assert.ok(existsSync(grade));
 const summary=JSON.parse(cli(['--action','summarize','--plan',plan]));assert.equal(summary.summary.methods.F.passed,7);assert.equal(summary.summary.methods.A.started,8);
 const attempt=result.attempts[1].directory,old=readFileSync(join(attempt,'output.json'),'utf8');
 assert.equal(JSON.parse(cli(['--action','replay','--directory',attempt])).method,'F');
 writeFileSync(join(attempt,'output.json'),old+' ');assert.throws(()=>cli(['--action','replay','--directory',attempt]),/SEAL/);writeFileSync(join(attempt,'output.json'),old);
 const frozen=readFileSync(plan,'utf8');writeFileSync(plan,frozen+' ');assert.throws(()=>cli(['--action','dry-run','--plan',plan]),/digest mismatch/);writeFileSync(plan,frozen);
 assert.equal(result.attempts.reduce((s:number,a:any)=>s+a.usage.httpAttempts,0),0);
 assert.equal(readFileSync(join(out,'fixture','request-reservations.jsonl'),'utf8').trim().split('\n').length,result.reservations);
});
test('history-only private memory writes, retrieves and explicitly injects a bounded experience packet',async t=>{
 const path=join(temp(t),'history.json'),store=new TextMemoryStore(path);
 await store.put({id:'history-query',ownerAgentId:'A',scope:'private',content:'Try the full protocol name when abbreviation search finds no material.',sourceTaskIds:['history-query-01'],metadata:{version:'v1',limitations:'a heuristic, not a guarantee'}});
 assert.equal((await store.search('abbreviation protocol','B')).length,0);const found=await store.search('abbreviation','A');assert.equal(found.length,1);
 // Explicit offline consumer: record retrieved/injected/used separately; no model benefit claim.
 const packet={query:'abbreviation',memory:found,sourceMemoryHash:store.identity()};assert.equal(packet.memory[0]!.sourceTaskIds[0],'history-query-01');
 const l=loaded(),run=await runTextAttempt({config:config(),...l,method:'S',directory:join(temp(t),'memory-run'),fixture:textEvidenceFixture('complement'),memory:new TextMemoryStore(path,true),memoryQuery:'abbreviation'});
 assert.ok(run.output.packets.some(p=>JSON.parse((p.prompt as string).split('TEXT_EVIDENCE_PACKET\n')[1]!).memory.length===1));
 assert.equal(run.output.audit.accesses.find(a=>a.kind==='search')!.data.query,'Aster sensor official specification');
 const frozen=new TextMemoryStore(path,true);await assert.rejects(()=>frozen.put(found[0]!),/FROZEN/);
 await assert.rejects(()=>store.put({...found[0]!,id:'test-answer',sourceTaskIds:['test-01']}),/SCOPE/);
});

test('bounded helper timeout retains usage and does not expose an undelivered private read',async t=>{
 const r=setup(t),runtime=new TextEvidenceRuntime(config().runtime,r.s,{createMockStream:()=>()=>createAssistantMessageEventStream()});
 runtime.planned.set('helper-work',{kind:'helper',calls:4,wallMs:25,systemPrompt:prompts.helper});
 const budget=new ResourceLedger({calls:20,tools:96,dispatches:10,deadline:performance.now()+1000});
 const result=await runtime.execute(config().agents[1]!,{id:'helper-work',rootTaskId:r.task.id,outputKind:'text',prompt:`TEXT_EVIDENCE_PACKET\n${JSON.stringify(r.s.packet('B','helper',r.request))}`},{shared:{},emit:()=>{},budget});
 assert.equal(result.status,'failed');assert.equal(result.usage.modelCalls,1);assert.equal(runtime.records[0]!.phaseTimedOut,true);assert.equal(r.s.audit().deliveries.length,0);
 assert.throws(()=>r.s.deliver('B','helper-work',{requestId:r.request.requestId}),/CANCELLED/);
 assert.equal(budget.snapshot().remainingCalls,19);
});
test('invalid JSON evaluator canary is hashed during dry-run/run but never parsed before score',t=>{
 const out=temp(t),run=(args:string[])=>JSON.parse(execFileSync(process.execPath,['--import','tsx','evaluation/text-evidence.ts',...args],{encoding:'utf8',timeout:60000}));
 const path=run(['--action','plan','--fixture','--stage','engineering','--id','canary','--config','configs/bounty/text-evidence-mock.json','--out',out]);
 const plan=json(path),canary=join(out,'invalid-private.json');writeFileSync(canary,'EVALUATOR_JSON_PARSE_CANARY');plan.goldPath=canary;plan.goldSha256=digest(readFileSync(canary));
 const bytes=JSON.stringify(plan,null,2)+'\n';writeFileSync(path,bytes);writeFileSync(path+'.sha256',digest(bytes)+'\n');
 assert.equal(run(['--action','dry-run','--plan',path]).valid,true);
 assert.equal(run(['--action','run','--fixture','--plan',path]).started,24);
 assert.throws(()=>execFileSync(process.execPath,['--import','tsx','evaluation/text-evidence.ts','--action','score','--plan',path],{encoding:'utf8',stdio:['ignore','pipe','pipe']}),/Unexpected token|JSON/);
});
test('one oversized tool response cannot drain the finalization reserve; excess proposals stay visible',async t=>{
 const {createAssistantMessageEventStream}=await import('@mariozechner/pi-ai');
 const r=setup(t),runtime=new TextEvidenceRuntime(config().runtime,r.s,{createMockStream:()=>model=>{
  const stream=createAssistantMessageEventStream(),message:any={role:'assistant',api:model.api,provider:model.provider,model:model.id,timestamp:Date.now(),
   content:Array.from({length:100},(_,i)=>({type:'toolCall',id:`excess-${i}`,name:'search_corpus',arguments:{query:'Boreal'}})),stopReason:'toolUse',
   usage:{input:0,output:0,totalTokens:0,cacheRead:0,cacheWrite:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
  stream.push({type:'done',reason:'toolUse',message});stream.end();return stream;
 }});
 runtime.planned.set('owner-work',{kind:'research',calls:4,wallMs:1000,systemPrompt:prompts.research});
 const budget=new ResourceLedger({calls:20,tools:20,dispatches:10,deadline:performance.now()+5000});
 await runtime.execute(config().agents[0]!,{id:'owner-work',rootTaskId:r.task.id,prompt:`TEXT_EVIDENCE_PACKET\n${JSON.stringify(r.s.packet('A','research'))}`},{shared:{},emit:()=>{},budget});
 assert.equal(budget.snapshot().remainingTools,12);assert.equal(runtime.records[0]!.admittedTools,8);assert.equal(runtime.records[0]!.proposedTools,100);assert.equal(runtime.records[0]!.unadmittedTools,92);
});
test('HTTP authorization and three consecutive service failures stop before further model work',async t=>{
 const {createServer}=await import('node:http');
 for(const code of [401,503]){
  let requests=0;const server=createServer((_req,res)=>{requests++;res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:'Synthetic loopback failure'}}));});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());const address=server.address() as {port:number};
  const c=config();c.runtime={...c.runtime,provider:'ust',model:'loopback-fixture',baseUrl:`http://127.0.0.1:${address.port}/v1`,apiKey:'loopback-fixture-placeholder'};
  const run=await runTextAttempt({config:c,...loaded(),method:'F',directory:join(temp(t),`http-${code}`)});
  assert.equal(requests,code===401?1:3);assert.equal(run.output.usage.httpAttempts,requests);assert.equal(run.output.answer,null);
  assert.match(run.output.batchStopReason!,code===401?/Authentication/:/Three consecutive/);
 }
});
