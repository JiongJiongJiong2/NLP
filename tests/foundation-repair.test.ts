import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer, type ServerResponse } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PiRuntime } from '../src/runtime/pi-runtime.js';
import { parseConfig, readJson, emptyUsage } from '../src/index.js';
import { WorkspaceStore, contentHash } from '../src/services/workspaces.js';
import { ArtifactService } from '../src/services/artifacts.js';
import { ResourceLedger } from '../src/core/resources.js';
const agent={id:'A',systemPrompt:'Use tools',capabilities:['text','analysis']};
const config=()=>parseConfig(readJson('configs/bounty/code-mock.json'),{});
function temp(t:any){const d=mkdtempSync(join(tmpdir(),'foundation-repair-'));t.after(()=>rmSync(d,{recursive:true,force:true}));return d;}
async function setup(t:any,seed='export function solve(x){return x}'){
 const files=new WorkspaceStore(temp(t),['A','B','C'],seed,[{input:1,expected:1}]);const events:any[]=[];
 const emit=(type:string,data:any)=>events.push({type,data});const service=new ArtifactService('root',files,['A','B','C'],emit);await service.initialize();t.after(()=>files.close());
 return {files,service,events,emit};
}
function frame(res:ServerResponse,value:any){res.write(`data: ${typeof value==='string'?value:JSON.stringify(value)}\n\n`);}
async function sse(t:any,choose:(n:number,body:any)=>{name:string;args:any;raw?:string}){
 const requests:any[]=[];const http=createServer((req,res)=>{let raw='';req.on('data',b=>raw+=b);req.on('end',()=>{
 const body=JSON.parse(raw);requests.push(body);const call=choose(requests.length,body);res.writeHead(200,{'content-type':'text/event-stream'});
 frame(res,{choices:[{delta:{tool_calls:[{index:0,id:`call-${requests.length}`,function:{name:call.name,arguments:call.raw??JSON.stringify(call.args)}}]},finish_reason:'tool_calls'}]});
 frame(res,{choices:[],usage:{prompt_tokens:10,completion_tokens:5,total_tokens:15}});frame(res,'[DONE]');res.end();});});
 await new Promise<void>(r=>http.listen(0,'127.0.0.1',r));t.after(()=>{http.closeAllConnections();http.close();});return {requests,url:`http://127.0.0.1:${(http.address() as any).port}/v1`};
}
async function runLocal(t:any,choose:(n:number)=>any){
 const env=await setup(t);const base=contentHash(env.files.read('A'));env.service.grant({actor:'A',workUnitId:'root',scope:'root',goalId:'root',baseHash:base});
 const http=await sse(t,choose);const ledger=new ResourceLedger({calls:20,tools:64,dispatches:20,deadline:performance.now()+10000});
 const runtime=new PiRuntime({...config().runtime,provider:'ust',apiKey:'local-only',baseUrl:http.url,maxTurns:20,timeoutMs:10000},{includeBuiltInTools:false,
 createTools:()=>env.service.tools('A','root',ledger),artifactAuthority:env.service,getCompletion:()=>env.service.receiptFor('root'),
 getArtifactVersion:()=>contentHash(env.files.read('A')),onToolDiagnostic:d=>env.service.recordToolDiagnostic('A',d)});
 const result=await runtime.execute(agent,{id:'root',prompt:'Fix code',outputKind:'artifact'},{shared:{},emit:env.emit,budget:ledger});return {...env,...http,result,ledger,base};
}
test('T1-T3 local HTTP + Pi: wire placeholder differs from empty schema; actual next request carries recovery, then valid edit and submission',async t=>{
 const seed='export function solve(x){return x}',code=seed+'\n//short edit';
 const r=await runLocal(t,n=> n===1?{name:'edit_file',raw:'{"baseHash":',args:{}}:n<=3?{name:'edit_file',args:{}}:n===4?{name:'edit_file',args:{baseHash:contentHash(seed),operationId:'short',mode:'append',text:'\n//short edit'}}:{name:'check_submit',args:{expectedHash:contentHash(code)}});
 assert.equal(r.result.status,'success');assert.equal(r.requests.length,5);assert.equal(r.result.usage.modelCalls,5);assert.equal(r.result.usage.outputTokens,25);assert.equal(r.files.read('A'),code);
 const ds=r.events.filter(e=>e.type==='pi.tool_diagnostic').map(e=>e.data);assert.equal(ds.length,5);assert.equal(ds[0].code,'WIRE_ARGUMENTS_INVALID');assert.equal(ds[0].schemaValid,null);
 assert.equal(ds[1].code,'TOOL_SCHEMA_INVALID');assert.deepEqual(ds[1].missingFields,['baseHash','mode','operationId','text']);assert.equal(ds[1].logicalCall,2);assert.equal(ds[1].executed,false);
 const payload=JSON.stringify(r.requests[3].messages);assert.match(payload,/Structured tool recovery/);assert.match(payload,/One further repeat/);assert.match(payload,/baseHash/);
 assert.equal(r.events.filter(e=>e.type==='artifact.edited').length,1);
});
test('T4 local Pi repeated empty edits stop at three invalid requests; reads, call IDs and changed operation IDs cannot reset',async t=>{
 const r=await runLocal(t,n=>n%2===0?{name:'get_state',args:{}}:{name:'edit_file',args:n===1?{}:{operationId:`changed-${n}`}});
 assert.equal(r.result.status,'failed');assert.match(r.result.error!,/tool_recovery_exhausted/);assert.equal(r.requests.length,5);assert.equal(r.result.usage.modelCalls,5);assert.equal(r.ledger.usage.modelCalls,5);
 assert.equal(r.files.read('A'),'export function solve(x){return x}');assert.equal(r.events.filter(e=>e.type==='artifact.edited').length,0);
 const ds=r.events.filter(e=>e.type==='pi.tool_diagnostic'&&e.data.code==='TOOL_SCHEMA_INVALID');assert.deepEqual(ds.map(e=>e.data.repeatCount),[1,2,3]);assert.ok(r.requests[3].messages.some((m:any)=>JSON.stringify(m).includes('One further repeat')));
});

import { buildIntegrationInput, integrationPrompt, parseArtifactIntegration } from '../src/strategies/bounty/artifact-integration.js';
import { artifactCheckDefaults } from '../src/services/artifacts.js';
import { runFoundation } from '../evaluation/foundation.js';
import { artifactFixture } from '../evaluation/fixtures/scripted-artifact.js';
import { parseTaskPackages } from '../evaluation/contracts.js';
import { readFrozenJson } from '../evaluation/io.js';

test('T6-T8 integration binds service facts, separates old invalid owner source, and rejects fake/stale/expired receipts and wrong decision hashes',async t=>{
 const {files,service}=await setup(t,'export function solve(x){');const owner=files.read('A'),base=contentHash(owner);let active=true;
 await service.edit('B',{baseHash:base,operationId:'fix',mode:'replace',text:'export function solve(x){return x}'});
 service.grant({actor:'B',workUnitId:'helper',scope:'work',goalId:'contract',baseHash:base,authorize:()=>{if(!active)throw new Error('expired')}});
 const receipt=(await service.submit('B','helper',contentHash(files.read('B')))).receipt!;
 const resources=new ResourceLedger({calls:10,tools:20,dispatches:10,deadline:performance.now()+10000}).snapshot();const expected={actor:'B',goalId:'contract',baseHash:base};
 const input=buildIntegrationInput(service,'A',receipt,'Original task',resources,expected);const serialized=integrationPrompt(input);
 assert.equal(input.currentOwner.syntax.status,'invalid');assert.equal(input.proposedCandidate.syntax.status,'valid');assert.equal(input.proposedCandidate.publicCheck.artifactHash,receipt.artifactHash);
 assert.equal(input.proposedCandidate.hash,contentHash(input.proposedCandidate.source));assert.equal(input.currentOwner.role,'current_owner_draft');assert.equal(input.proposedCandidate.role,'proposed_helper_delivery');
 assert.doesNotMatch(serialized,/pending|Repair draft syntax|Explicit current\/recovery state/);
 const reject={action:'reject',candidateHash:receipt.artifactHash,reasonCategory:'semantics',reason:'Concern about unspecified cases'};
 assert.equal(parseArtifactIntegration(JSON.stringify(reject),input).action,'reject');assert.equal(files.read('A'),owner);
 assert.throws(()=>parseArtifactIntegration(JSON.stringify({...reject,candidateHash:base}),input),/CANDIDATE_MISMATCH/);
 assert.throws(()=>parseArtifactIntegration(JSON.stringify({...reject,reasonCategory:'candidate_syntax'}),input),/SYNTAX_CONTRADICTION/);
 assert.throws(()=>buildIntegrationInput(service,'A',{...receipt,signature:'fake'},'task',resources,expected),/RECEIPT_INVALID/);
 assert.throws(()=>buildIntegrationInput(service,'A',receipt,'task',resources,{...expected,goalId:'wrong'}),/TARGET_MISMATCH/);
 active=false;assert.throws(()=>buildIntegrationInput(service,'A',receipt,'task',resources,expected),/RECEIPT_INVALID/);active=true;
 const abort=new AbortController();abort.abort();assert.throws(()=>buildIntegrationInput(service,'A',receipt,'task',resources,expected,abort.signal),/CANCELLED/);
 await service.edit('B',{baseHash:receipt.artifactHash,operationId:'later',mode:'append',text:'\n//new'});
 assert.throws(()=>buildIntegrationInput(service,'A',receipt,'task',resources,expected),/RECEIPT_INVALID/);assert.equal(files.read('A'),owner);
});

test('T5/T9/T11 run_checks observes null/absent expectations, never publishes, permits further edits; inputs and other actors stay unchanged',async t=>{
 const {files,service}=await setup(t);let hash=contentHash(files.read('A'));service.grant({actor:'A',workUnitId:'w',scope:'root',goalId:'root',baseHash:hash});
 const inputs=JSON.parse('[{"input":null,"expected":null},{"input":{"__proto__":{"x":1}}}]');const before=JSON.stringify(inputs),pub=JSON.stringify(files.publicCases),other=files.read('B');
 const checked=await service.runChecks('A','w',{expectedHash:hash,mode:'custom',cases:inputs});
 assert.equal(checked.expectationSource,'agent_supplied_expectation');assert.equal(checked.cases[0]!.matched,true);assert.equal(checked.cases[1]!.matched,null);assert.equal(checked.passed,null);
 assert.equal(service.receiptFor('w'),undefined);assert.equal(files.list().length,0);assert.equal(JSON.stringify(inputs),before);assert.equal(JSON.stringify(files.publicCases),pub);assert.equal(files.read('B'),other);
 const fail=await service.runChecks('A','w',{expectedHash:hash,mode:'custom',cases:[{input:1,expected:2}]});assert.equal(fail.passed,false);
 const pass=await service.runChecks('A','w',{expectedHash:hash,mode:'public'});assert.equal(pass.passed,true);assert.equal(pass.expectationSource,'immutable_public_spec_examples');
 await service.edit('A',{baseHash:hash,operationId:'continue',mode:'append',text:'\n//after checks'});hash=contentHash(files.read('A'));
 assert.equal(service.state('A').recentChecks[0]!.current,false);assert.equal(service.receiptFor('w'),undefined);
 assert.ok((await service.submit('A','w',hash)).receipt);
});

test('T10 check hash, cancellation, bounded execution/input and shared actor/work-unit quota retain consumption and current-version binding',async t=>{
 const {files,service}=await setup(t);const hash=contentHash(files.read('A'));
 for(const a of ['A','B'])service.grant({actor:a,workUnitId:a,scope:'work',goalId:'root',baseHash:hash});
 await assert.rejects(service.runChecks('A','A',{expectedHash:'0'.repeat(64),mode:'public'}),/STALE_HASH/);
 const abort=new AbortController();abort.abort();await assert.rejects(service.runChecks('A','A',{expectedHash:hash,mode:'custom',cases:[{input:1}]},abort.signal),/CANCELLED/);
 await assert.rejects(service.runChecks('A','A',{expectedHash:hash,mode:'custom',cases:[{input:'x'.repeat(1048577)}]}),/TOO_LARGE/);
 const input=Array.from({length:8},()=>({input:1,expected:1}));
 for(let i=0;i<8;i++)await service.runChecks(i%2?'A':'B',i%2?'A':'B',{expectedHash:hash,mode:'custom',cases:input});
 assert.equal(service.state('A').customCases.remaining,0);assert.equal(service.state('B').customCases.reserved,64);
 service.grant({actor:'A',workUnitId:'resumed',scope:'work',goalId:'root',baseHash:hash});
 await assert.rejects(service.runChecks('A','resumed',{expectedHash:hash,mode:'custom',cases:[{input:1}]}),/CASE_LIMIT/);assert.equal(service.state('A').customCases.reserved,64);
 const env=await setup(t,'export function solve(x){while(true){}}');const h=contentHash(env.files.read('A'));env.service.grant({actor:'A',workUnitId:'loop',scope:'work',goalId:'root',baseHash:h});
 const budget=new ResourceLedger({calls:10,tools:20,dispatches:10,deadline:performance.now()+5});
 const timeout=await env.service.runChecks('A','loop',{expectedHash:h,mode:'custom',cases:[{input:1}]},undefined,budget);
 assert.ok(['timeout','cancelled'].includes(timeout.status));assert.equal(env.service.state('A').customCases.reserved,1);assert.equal(env.service.receiptFor('loop'),undefined);
 const pending=service.runChecks('B','B',{expectedHash:hash,mode:'public'});await service.edit('B',{baseHash:hash,operationId:'during-check',mode:'append',text:'\n// changed'});assert.equal((await pending).current,false);
});

test('T5/T9 local Pi checks do not end a unit or count as invalid loops, a later valid edit clears edit recovery',async t=>{
 const seed='export function solve(x){return x}',code=seed+'\n//done';
 const r=await runLocal(t,n=>n<=2?{name:'edit_file',args:{}}:n<=6?{name:'run_checks',args:n===3?{expectedHash:contentHash(seed),mode:'public'}:{expectedHash:contentHash(seed),mode:'custom',cases:[{input:n,expected:n+1}]}}:n===7?{name:'edit_file',args:{baseHash:contentHash(seed),operationId:'real',mode:'append',text:'\n//done'}}:n===8?{name:'edit_file',args:{}}:{name:'check_submit',args:{expectedHash:contentHash(code)}});
 assert.equal(r.result.status,'success');assert.equal(r.requests.length,9);assert.equal(r.events.filter(e=>e.type==='artifact.checks_ran').length,4,JSON.stringify(r.events.filter(e=>e.type==='pi.tool_diagnostic')));
 assert.deepEqual(r.events.filter(e=>e.type==='pi.tool_diagnostic'&&e.data.code==='TOOL_SCHEMA_INVALID').map(e=>e.data.repeatCount),[1,2,1]);
});

test('T12 all three real evaluation entry paths expose identical new checks, recovery config and bound integration schema; snapshot reject/wrong hash cannot import',async t=>{
 const task=parseTaskPackages(readJson('evaluation/fixtures/cooperation-dev-v2/tasks.json'))[1]!;task.limits={logicalCalls:64,wallTimeMs:30000};
 const schemas:string[]=[];
 for(const method of ['single','fixed','bounty'] as const){
  const base=artifactFixture(method==='bounty'?'recovery':'normal');const observed:any[]=[];
  const run=await runFoundation({config:config(),task,method,outputDir:temp(t),fixture:(a,w)=>{const fn=base(a,w);return (m,c,o)=>{if(w.outputKind==='artifact')observed.push(c.tools);return fn(m,c,o)};}});
  assert.equal(run.artifactTerminal,true,method);assert.ok(observed.flat().some(t=>t.name==='run_checks'));schemas.push(JSON.stringify(observed[0]));
  const out=readFrozenJson(join(run.directory,'output.json')) as any;assert.ok(out.phases.some((p:any)=>p.kind==='code'&&p.recovery.recentChecks.length));
 }
 assert.equal(schemas[0],schemas[1]);assert.equal(schemas[1],schemas[2]);
});

import { createAssistantMessageEventStream } from '@mariozechner/pi-ai';
import { prepareRepairPlan, validateRepairPlan, executeRepairPlan, dryRunRepairPlan, repairDecisionProfile } from '../evaluation/foundation-repair-calibration.js';
import { freezeJson, sha256 } from '../evaluation/io.js';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { developmentRepairs } from '../evaluation/fixtures/scripted-bounty-v2.js';
function textStream(model:any,text:string){const stream=createAssistantMessageEventStream();const message:any={role:'assistant',api:model.api,provider:model.provider,model:model.id,timestamp:Date.now(),content:[{type:'text',text}],stopReason:'stop',usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};stream.push({type:'done',reason:'stop',message});stream.end();return stream;}
function syntheticRepairInputs(){const task=parseTaskPackages(readJson('evaluation/fixtures/cooperation-dev-v2/tasks.json'))[2]!;const source=developmentRepairs[task.id]!,ownerSource='export function solve(x){';const ownerHash=contentHash(ownerSource);
 return {materials:[8,11].map(order=>({version:1,order,source,hash:contentHash(source),ownerSource,ownerHash,task,provenance:{directory:'explicit-synthetic-fixture',completionSha256:'0'.repeat(64),manifestSha256:'0'.repeat(64),receiptId:'synthetic'}})),
 snapshot:{version:1,sourceOrder:23,source:ownerSource,baseHash:ownerHash,contract:{id:'solve-1',description:'Repair original public task'},task,priorUsage:{...emptyUsage(),modelCalls:8},elapsedBeforeMs:60000,dispatchesBefore:6,toolUnitsBefore:8}};
}
test('T7/T8/T12 snapshot integration: legal rejection, wrong hash and cancellation cannot import or mint root; valid choice binds root to new hash',async t=>{
 const inputs=syntheticRepairInputs();
 for(const mode of ['integrate','reject','wrong-hash','cancel'] as const){const base=artifactFixture();const abort=new AbortController();
 const run=await runFoundation({config:config(),task:{...inputs.snapshot.task,limits:{logicalCalls:32,wallTimeMs:300000}},snapshot:inputs.snapshot,outputDir:temp(t),signal:abort.signal,
 fixture:(a,w)=>{const fn=base(a,w);if(!w.prompt.includes('Integration input (artifact-integration-v1): '))return fn;
 const input=JSON.parse(w.prompt.split('Integration input (artifact-integration-v1): ')[1]!);return model=>{if(mode==='cancel')abort.abort();return textStream(model,JSON.stringify({action:mode==='reject'?'reject':'integrate',candidateHash:mode==='wrong-hash'?input.currentOwner.hash:input.proposedCandidate.hash,reasonCategory:mode==='reject'?'semantics':'accept_public_candidate',reason:'Explicit offline choice'}));};}});
 assert.equal(run.artifactTerminal,mode==='integrate',mode);const final=readFrozenJson(join(run.directory,'final-artifact.json')) as any;
 assert.equal(final.sha256,mode==='integrate'?contentHash(inputs.materials[0]!.source):inputs.snapshot.baseHash,mode);
 if(mode==='integrate')assert.equal(run.report.results[0]!.artifact!.artifactHash,final.sha256);
 if(mode==='wrong-hash')assert.match(readFileSync(join(run.directory,'events.jsonl'),'utf8'),/INTEGRATION_CANDIDATE_MISMATCH/);
 }
});

test('T10/T11 bounded checks share evidence only explicitly and remain isolated from host capabilities',async t=>{
 const env=await setup(t);const hash=contentHash(env.files.read('B'));env.service.grant({actor:'B',workUnitId:'b',scope:'work',goalId:'root',baseHash:hash});
 await env.service.runChecks('B','b',{expectedHash:hash,mode:'custom',cases:[{input:null,expected:null}]});
 const receipt=(await env.service.submit('B','b',hash)).receipt!;assert.equal(env.service.verifiedDelivery(receipt,{actor:'B',goalId:'root',baseHash:hash}).sharedChecks.length,0);
 await env.service.runChecks('B','b',{expectedHash:hash,mode:'custom',cases:[{input:null,expected:null}],shareEvidence:true});
 const shared=env.service.verifiedDelivery(receipt,{actor:'B',goalId:'root',baseHash:hash}).sharedChecks;assert.equal(shared.length,1);assert.equal(shared[0].artifactHash,hash);assert.equal(shared[0].expectationSource,'agent_supplied_expectation');
 await env.service.edit('A',{baseHash:hash,operationId:'host-probe',mode:'replace',text:'export function solve(x){return [typeof process,typeof require,typeof fetch,typeof Deno,typeof Bun]}' });
 const h=contentHash(env.files.read('A'));env.service.grant({actor:'A',workUnitId:'a',scope:'work',goalId:'root',baseHash:hash});
 const result=await env.service.runChecks('A','a',{expectedHash:h,mode:'custom',cases:[{input:0,expected:['undefined','undefined','undefined','undefined','undefined']}]});assert.equal(result.passed,true);
 const aborted=new AbortController();const checking=env.service.runChecks('A','a',{expectedHash:h,mode:'custom',cases:[{input:0}]},aborted.signal);aborted.abort();
 assert.equal((await checking).status,'cancelled');assert.ok(env.service.state('A').customCases.reserved>=2);
});

test('T14 independent six-unit plan: no live opt-in, changed source/config/seal or duplicate execution can request a model; mock dry-run needs no credentials',async t=>{
 const cfg=config(),inputs=syntheticRepairInputs();const dir=prepareRepairPlan(cfg,temp(t),{fixture:true,...inputs});
 assert.equal((await dryRunRepairPlan(dir,cfg)).providerRequests,0);assert.equal(existsSync(join(dir,'execution-started.json')),false);
 await assert.rejects(executeRepairPlan(dir,{...cfg,runtime:{...cfg.runtime,provider:'ust',apiKey:'never-used'}},{}),/EXPLICIT_PLAN_BOUND/);
 assert.throws(()=>validateRepairPlan(dir,{...cfg,name:'different'}),/SOURCE_CONFIG_MISMATCH/);
 const plan=readFrozenJson(join(dir,'plan.json')) as any;function putPlan(p:any){const bytes=JSON.stringify(p)+'\n';writeFileSync(join(dir,'plan.json'),bytes);writeFileSync(join(dir,'plan.json.sha256'),sha256(bytes)+'\n');}
 putPlan({...plan,source:{...plan.source,commit:'different'}});assert.throws(()=>validateRepairPlan(dir,cfg),/SOURCE_CONFIG_MISMATCH/);putPlan(plan);
 const file=join(dir,'candidate-8.json'),raw=readFileSync(file);writeFileSync(file,Buffer.concat([raw,Buffer.from(' ')]));assert.throws(()=>validateRepairPlan(dir,cfg),/INPUT_SEAL/);writeFileSync(file,raw);
 const result:any=await executeRepairPlan(dir,cfg,{fixture:true});assert.equal(result.actualUnits,6);assert.ok(result.newCalls<=49);assert.ok(result.reservedCalls<=49);assert.equal(result.reason,null);
 await assert.rejects(executeRepairPlan(dir,cfg,{fixture:true}),/ALREADY_COMPLETED/);
 const bad=prepareRepairPlan(cfg,temp(t),{fixture:true,...inputs});const stopped:any=await executeRepairPlan(bad,cfg,{fixture:true,scenario:'wrong-hash'});assert.equal(stopped.reason,'a_new_version_protocol_gate_failed');assert.equal(stopped.actualUnits,2);assert.equal(stopped.unrun.length,4);
});

import { auditRepair, historicalFoundationDirectory } from '../evaluation/audit-foundation-repair.js';
test('T13 sealed historical public regressions and genuinely empty-JSON requests are reproducible without hidden tests',{skip:!existsSync(historicalFoundationDirectory)},async()=>{
 const audit=await auditRepair();assert.equal(audit.providerRequests,0);assert.equal(audit.emptyEditRequests,25);assert.equal(audit.control.passed,true);
 assert.ok(audit.rows.every(r=>r.publicPassed&&r.checks[2].passed===false));
});
test('R1 distinct tool identities, stale versions and operation conflicts have stable diagnostic stages',async t=>{
 const seed='export function solve(x){return x}',code=seed+'\n//edit';
 const r=await runLocal(t,n=>n===1?{name:'unknown',args:{}}:n===2?{name:'edit_file',args:{baseHash:'0'.repeat(64),operationId:'stale',mode:'append',text:'x'}}:n===3?{name:'edit_file',args:{baseHash:contentHash(seed),operationId:'same',mode:'append',text:'\n//edit'}}:n===4?{name:'edit_file',args:{baseHash:contentHash(code),operationId:'same',mode:'append',text:'different'}}:{name:'check_submit',args:{expectedHash:contentHash(code)}});
 assert.equal(r.result.status,'success');assert.deepEqual(r.events.filter(e=>e.type==='pi.tool_diagnostic').map(e=>e.data.code),['TOOL_UNKNOWN','STALE_BASE_HASH','OK','OPERATION_ID_CONFLICT','OK']);
 assert.equal(r.files.read('A'),code);
});

test('T14 human A-review gate is plan/output-bound, cannot resume twice, and can stop B without model calls',async t=>{
 const cfg=config(),inputs=syntheticRepairInputs();
 for(const reject of [false,true]){
  const dir=prepareRepairPlan(cfg,temp(t),{fixture:true,...inputs});const paused:any=await executeRepairPlan(dir,cfg,{fixture:true,pauseAfterA:true});assert.equal(paused.stage,'awaiting_human_a_review');
  await assert.rejects(executeRepairPlan(dir,cfg,{fixture:true,resume:true}),/EXPLICIT_A_REVIEW_REQUIRED/);
  const stage=readFrozenJson(join(dir,'awaiting-review.json')) as any;const review={planSha256:sha256(readFileSync(join(dir,'plan.json'))),reviewer:'synthetic_fixture',reviewedNewUnits:['A2','A3'],decisionOutputHashes:[stage.attempts[1],stage.attempts[2]].map(a=>sha256(readFileSync(join(a.directory,'output.json')))),oldSyntaxMisattributed:reject,reason:'Explicit synthetic gate, not human authorization'};
  const result:any=await executeRepairPlan(dir,cfg,{fixture:true,resume:true,review});assert.equal(result.actualUnits,reject?4:6);assert.equal(result.reservedCalls,reject?4:13);assert.equal(result.reason,reject?'a_human_version_gate_failed':null);
  await assert.rejects(executeRepairPlan(dir,cfg,{fixture:true,resume:true,review}),/ALREADY_COMPLETED/);
 }
});

test('T10 recovered service cannot reset previously reserved custom cases',async t=>{
 const files=new WorkspaceStore(temp(t),['A'],'export function solve(x){return x}',[{input:1,expected:1}]);t.after(()=>files.close());
 const recovered={requested:64,reserved:64,completed:60,rejectedCalls:0,rejectedCases:0,unknownExecutionBatches:1,elapsedMs:12,remaining:0,limits:artifactCheckDefaults};
 const service=new ArtifactService('resumed-root',files,['A'],()=>{},artifactCheckDefaults,recovered);await service.initialize();
 const hash=contentHash(files.read('A'));service.grant({actor:'A',workUnitId:'resumed',scope:'work',goalId:'root',baseHash:hash});
 await assert.rejects(service.runChecks('A','resumed',{mode:'custom',expectedHash:hash,cases:[{input:1}]}),/CASE_LIMIT/);assert.equal(service.state('A').customCases.reserved,64);
});

import { classifyRepairFailure } from '../evaluation/foundation-repair-calibration.js';
test('G1 service failures use transport/runtime evidence, not words inside a model review',()=>{
 const review={execution:{status:'success',answer:'unauthorized object mutation'},decision:{reason:'unauthorized object mutation'}};
 assert.equal(classifyRepairFailure([],review,{results:[]}).auth,false);
 assert.equal(classifyRepairFailure([{type:'pi.http_response',data:{status:429}}],review,{results:[]}).service,true);
 assert.equal(classifyRepairFailure([{type:'pi.http_response',data:{status:401}}],review,{results:[]}).auth,true);
});

test('G1 revised output cap is frozen in a new plan and reaches every A decision and B integration through Pi',async t=>{
 const cfg=config(),dir=prepareRepairPlan(cfg,temp(t),{fixture:true,...syntheticRepairInputs(),decisionTokens:4096});
 const plan=readFrozenJson(join(dir,'plan.json')) as any;
 assert.equal(plan.version,4);assert.equal(plan.decisionOutputTokens,4096);assert.equal(plan.profile.decisionTokens,4096);
 assert.deepEqual(plan.entries.slice(0,4).map((e:any)=>e.outputTokens),[4096,4096,4096,4096]);
 assert.deepEqual(plan.entries.slice(4).map((e:any)=>e.outputTokens),[8192,8192]);assert.equal(plan.maxNewCalls,49);
 const dry=await dryRunRepairPlan(dir,cfg);assert.equal(dry.providerRequests,0);assert.ok(dry.previews.every(p=>p.outputTokens===4096));
 const result:any=await executeRepairPlan(dir,cfg,{fixture:true});assert.equal(result.actualUnits,6);assert.equal(result.reason,null);
 for(const row of result.attempts){
  const events=readFileSync(join(row.directory,'events.jsonl'),'utf8').trim().split('\n').map(l=>JSON.parse(l));
  const requests=events.filter(e=>e.type==='pi.model_request.started');
  if(row.id.startsWith('A'))assert.deepEqual(requests.map(e=>e.data.maxOutputTokens),[4096]);
  else {
   const out=readFrozenJson(join(row.directory,'output.json')) as any;
   assert.ok(out.phases.filter((p:any)=>p.kind==='code').every((p:any)=>p.outputTokens===8192));
   if(row.id==='B2')assert.deepEqual(out.phases.filter((p:any)=>p.kind==='decision').map((p:any)=>p.outputTokens),[4096]);
  }
 }
 await assert.rejects(executeRepairPlan(dir,cfg,{fixture:true}),/ALREADY_COMPLETED/);
 // A seal alone does not make internally inconsistent, edited limits a valid plan.
 const changed={...plan,decisionOutputTokens:2048};const bytes=JSON.stringify(changed)+'\n';writeFileSync(join(dir,'plan.json'),bytes);writeFileSync(join(dir,'plan.json.sha256'),sha256(bytes)+'\n');
 assert.throws(()=>validateRepairPlan(dir,cfg),/SOURCE_CONFIG_MISMATCH/);
});

test('G1 output cap rejects invalid limits before creating an execution and preserves the legacy default',t=>{
 for(const n of [0,-1,1.5,32769,NaN,Infinity])assert.throws(()=>repairDecisionProfile(n,32768),/Decision output tokens/);
 assert.equal(repairDecisionProfile(65536,1048576).decisionTokens,65536);
 assert.throws(()=>repairDecisionProfile(4096,2048),/Decision output tokens/);
 const cfg=config(),dir=prepareRepairPlan(cfg,temp(t),{fixture:true,...syntheticRepairInputs()});
 const legacy=validateRepairPlan(dir,cfg);assert.equal(legacy.version,3);assert.equal(legacy.profile.decisionTokens,1024);
 assert.equal(existsSync(join(dir,'execution-started.json')),false);
});
