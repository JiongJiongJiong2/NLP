import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createAssistantMessageEventStream } from '@mariozechner/pi-ai';
import { parseConfig, readJson, emptyUsage, runExperiment } from '../src/index.js';
import { WorkspaceStore, contentHash } from '../src/services/workspaces.js';
import { ArtifactService } from '../src/services/artifacts.js';
import { ResourceLedger } from '../src/core/resources.js';
import { PiRuntime } from '../src/runtime/pi-runtime.js';
import { VerificationSession } from '../src/strategies/bounty/verification-session.js';
import { verificationGate } from '../src/strategies/bounty/evidence-strategy.js';
import { verificationProfile } from '../src/strategies/bounty/verification-protocol.js';
import { evidenceTasks, loadEvidenceProblem } from '../evaluation/adapters/evidence-help.js';
import { prepareEvidenceCheckpoint, validateEvidenceCheckpoint } from '../evaluation/evidence-checkpoint.js';
import { runEvidenceHelp } from '../evaluation/evidence-help-run.js';
import { evidenceFixture } from '../evaluation/fixtures/evidence-help-scripted.js';
import { verifyEvidenceAttempt } from '../evaluation/evidence-help-io.js';
import { gradeEvidenceAttempt } from '../evaluation/scorers/evidence-help.js';

const config=()=>parseConfig(readJson('configs/bounty/evidence-help-mock.json'),{});
function temp(t:any){const p=mkdtempSync(join(tmpdir(),'evidence-help-'));t.after(()=>rmSync(p,{recursive:true,force:true}));return p;}
async function setup(t:any){
 const directory=temp(t),p=loadEvidenceProblem(evidenceTasks()[0]!);
 const files=new WorkspaceStore(join(directory,'workspaces'),['A','B','C'],p.checkpointSource,p.publicCases);
 const events:any[]=[],emit=(type:string,data:any)=>events.push({type,data});
 const service=new ArtifactService(p.id,files,['A','B','C'],emit);await service.initialize();t.after(()=>files.close());
 let now=1000;const session=new VerificationSession('A',['A','B','C'],service,emit,directory,p.rules.map(r=>r.id),()=>now);
 const target=contentHash(files.read('A')),contract=session.post(p.question,target);await session.assign(contract.id,'B','inspect',p.question,100);
 const observation=(ids:string[])=>({contractId:contract.id,expectedHash:target,status:'suspected_counterexample',checkIds:ids,ruleId:p.question.ruleId,ruleBasis:'A present null value must be copied',summary:'Check the recorded actual result'});
 return{directory,p,files,service,events,session,target,contract,observation,advance:()=>now+=200};
}
test('normal strategy resumes its own draft after authentic observation; no helper program integration',async t=>{
 for(const scenario of ['bug','clean','wrong-expected'] as const){
  const run=await runEvidenceHelp({config:config(),task:evidenceTasks()[0]!,out:temp(t),designatedHelper:'B',fixture:evidenceFixture(scenario)});
  const v=verifyEvidenceAttempt(run.directory),g=await gradeEvidenceAttempt(run.directory),d=v.output.deliveries[0];
  assert.equal(g.rootPassed,true);assert.equal(g.correctDraftHarmed,false);assert.equal(v.output.rootReceipt.actor,'A');
  assert.equal(d.checks[0].actor,'B');assert.equal(d.checks[0].artifactHash,d.targetHash);
  const delivered=v.events.find(e=>e.type==='member.bounty.verification.delivered')!;
  assert.equal(delivered.data.ownerChanged,false);assert.equal(delivered.data.rootCompleted,false);
  assert.equal(v.events.filter(e=>e.type==='artifact.submitted').length,1);
  assert.equal(v.output.responses[0].action,scenario==='bug'?'adopt':'retain');
  assert.equal(g.evidence[0]!.counterexampleValid,scenario==='bug');
  assert.equal(g.evidence[0]!.falsePositive,scenario==='wrong-expected');
  if(scenario!=='bug')assert.equal(g.finalHash,d.targetHash);
  assert.ok(!v.events.some(e=>/integrat/.test(e.type)));
  assert.ok(v.events.find(e=>e.type==='member.bounty.verification.claimed')?.data.targetHash===d.targetHash);
 }
});
test('normal voluntary bidding, declines, missing observations, resource denial and zero-help remain distinct',async t=>{
 for(const scenario of ['bug','decline','no-delivery','no-help'] as const){
  const run=await runEvidenceHelp({config:config(),task:evidenceTasks()[0]!,out:temp(t),fixture:evidenceFixture(scenario)}),v=verifyEvidenceAttempt(run.directory);
  assert.equal(v.output.rootReceipt.actor,'A');
  if(scenario==='bug')assert.equal(v.events.filter(e=>e.type==='member.bounty.verification.bid').length,2);
  if(scenario==='decline')assert.ok(v.events.some(e=>e.type==='member.bounty.verification.no_helper'));
  if(scenario==='no-delivery'){assert.equal(v.output.deliveries.length,0);assert.ok(v.events.some(e=>e.type==='member.bounty.verification.cancelled'));}
  if(scenario==='no-help'){assert.equal(v.output.deliveries.length,0);assert.ok(!v.events.some(e=>e.type==='member.bounty.verification.posted'));assert.ok(v.output.phases.every((p:any)=>p.actor==='A'));}
 }
 const gate=verificationGate(new ResourceLedger({calls:2,tools:2,dispatches:2,deadline:performance.now()+1000}),2);
 assert.deepEqual(gate.reasons,['calls','dispatches','tools','time']);
 const run=await runEvidenceHelp({config:config(),task:evidenceTasks()[0]!,out:temp(t),maxNewCalls:6,fixture:evidenceFixture('bug')});
 const v=verifyEvidenceAttempt(run.directory);assert.ok(v.events.some(e=>e.type==='member.bounty.verification.scheduling'&&!e.data.gate.allowed));assert.ok(v.output.newCalls<=6);assert.equal(v.output.deliveries.length,0);
});
test('inspection timeout returns the remaining account to owner without a successful delivery',async t=>{
 const base=evidenceFixture('bug');
 const run=await runEvidenceHelp({config:config(),task:evidenceTasks()[0]!,out:temp(t),designatedHelper:'B',profile:{...verificationProfile,inspectionMs:25},
  fixture:(a,w)=>w.prompt.includes('INSPECTION_PACKET: ')?()=>createAssistantMessageEventStream():base(a,w)});
 const v=verifyEvidenceAttempt(run.directory);assert.equal(v.output.deliveries.length,0);assert.equal(v.output.rootReceipt.actor,'A');
 assert.ok(v.output.phases.some((p:any)=>p.kind==='inspection'&&p.phaseTimedOut));assert.ok(v.events.some(e=>e.type==='member.bounty.verification.owner_resumes'&&e.data.lastOutcome.kind==='no_delivery'));
});
test('private, other-actor, other-work-unit, stale-version and fabricated check records cannot become delivery',async t=>{
 const r=await setup(t),args={expectedHash:r.target,mode:'custom' as const,cases:[{input:{document:{a:null},from:'a',to:'b'},expected:{ok:true,document:{a:null,b:null}}}]};
 const privateCheck=await r.service.runChecks('B','inspect',args);
 assert.throws(()=>r.session.deliver('B','inspect',r.observation([privateCheck.id])),/SCOPE_DENIED/);
 r.service.grant({actor:'C',workUnitId:'other',scope:'work',goalId:'other',baseHash:r.target});
 const other=await r.service.runChecks('C','other',{...args,shareEvidence:true});
 assert.throws(()=>r.session.deliver('B','inspect',r.observation([other.id])),/SCOPE_DENIED/);
 r.service.grant({actor:'B',workUnitId:'old-work',scope:'work',goalId:'old',baseHash:r.target});
 const old=await r.service.runChecks('B','old-work',{...args,shareEvidence:true});
 assert.throws(()=>r.session.deliver('B','inspect',r.observation([old.id])),/SCOPE_DENIED/);
 assert.throws(()=>r.session.deliver('B','inspect',r.observation(['invented'])),/SCOPE_DENIED/);
 const good=await r.service.runChecks('B','inspect',{...args,shareEvidence:true});
 assert.throws(()=>r.session.deliver('B','inspect',{...r.observation([good.id]),expectedHash:'0'.repeat(64)}),/SCOPE_DENIED/);
 assert.throws(()=>r.session.deliver('B','inspect',{...r.observation([good.id]),actual:'fabricated'}),/SCHEMA/);
 assert.deepEqual(r.session.inspectionTools('B','inspect',new ResourceLedger({calls:1,tools:5,dispatches:1,deadline:performance.now()+1000})).map(t=>t.name).sort(),['get_state','return_observation','run_checks']);
 const first=r.session.deliver('B','inspect',r.observation([good.id]));
 assert.equal(r.session.deliver('B','inspect',r.observation([good.id])).receipt.id,first.receipt.id);
 assert.equal(r.session.deliveries.length,1);assert.equal(r.session.ledger.get(r.contract.id).status,'delivered');
 assert.deepEqual(r.session.ledger.credits(),{});assert.equal(r.service.receiptFor('inspect'),undefined);assert.throws(()=>r.session.requireOwnerResponses(),/RESPONSE_REQUIRED/);
 assert.equal(r.session.verifyWorkUnit(first.receipt,{actor:'B',workUnitId:'inspect',rootTaskId:r.p.id}),true);
 assert.equal(r.session.verifyWorkUnit({...first.receipt,actor:'A'},{actor:'A',workUnitId:'inspect',rootTaskId:r.p.id}),false);
});
test('cancelled and expired inspection cannot deliver; stale observation needs a matching current recheck',async t=>{
 for(const expired of [true,false]){const r=await setup(t);if(expired)r.advance();else r.session.cancel('inspect','operator');assert.throws(()=>r.session.deliver('B','inspect',{...r.observation([]),status:'insufficient_information'}),/EXPIRED_OR_CANCELLED/);assert.equal(r.session.deliveries.length,0);}
 const r=await setup(t),input={document:{a:null},from:'a',to:'b'};
 const check=await r.service.runChecks('B','inspect',{expectedHash:r.target,mode:'custom',shareEvidence:true,cases:[{input}]});
 r.session.deliver('B','inspect',r.observation([check.id]));
 await r.service.edit('A',{baseHash:r.target,operationId:'version-change',mode:'append',text:'\n// later owner version'});
 const hash=contentHash(r.files.read('A'));assert.equal(r.session.evidenceForOwner()[0]!.current,false);
 r.service.grant({actor:'A',workUnitId:'resume',scope:'root',goalId:r.p.id,baseHash:r.target});
 const response={deliveryId:r.session.deliveries[0]!.id,expectedHash:hash,action:'adopt',reason:'Reproduce on current version'};
 assert.throws(()=>r.session.respond('A','resume',response),/REQUIRES_CURRENT_RECHECK/);
 const different=await r.service.runChecks('A','resume',{expectedHash:hash,mode:'custom',shareEvidence:true,cases:[{input:1}]});
 assert.throws(()=>r.session.respond('A','resume',{...response,recheckIds:[different.id]}),/REQUIRES_CURRENT_RECHECK/);
 const same=await r.service.runChecks('A','resume',{expectedHash:hash,mode:'custom',shareEvidence:true,cases:[{input}]});
 assert.equal(r.session.respond('A','resume',{...response,recheckIds:[same.id]}).current,false);
});
test('neutral snapshots preserve every resource counter; both branches get identical source and history',async t=>{
 const task=evidenceTasks()[0]!,s=prepareEvidenceCheckpoint(task);
 s.priorUsage={...emptyUsage(),modelCalls:2,toolCalls:3,inputTokens:40,outputTokens:20,totalTokens:60};s.dispatchesBefore=1;s.toolUnitsBefore=3;s.elapsedBeforeMs=500;
 s.customCaseUsage={requested:4,reserved:3,completed:2,rejectedCalls:1,rejectedCases:1,unknownExecutionBatches:1,elapsedMs:20};
 validateEvidenceCheckpoint(s,task);const broken=structuredClone(s);delete (broken.customCaseUsage as any).unknownExecutionBatches;assert.throws(()=>validateEvidenceCheckpoint(broken,task),/INCOMPLETE/);
 const outputs:any[]=[];
 for(const mode of ['evaluation-self','evaluation-peer'] as const){
  const run=await runEvidenceHelp({config:config(),task,out:temp(t),mode,checkpoint:s,designatedHelper:'B',maxNewCalls:12,fixture:evidenceFixture('bug')});const v=verifyEvidenceAttempt(run.directory);outputs.push(v);
  assert.deepEqual(v.output.seededUsage,s.priorUsage);assert.equal(v.output.combinedRootUsage.modelCalls,v.output.newCalls+2);assert.ok(v.output.newCalls<=12);
  assert.ok(v.output.phases[0].recovery.customCases.reserved>=s.customCaseUsage.reserved);assert.equal(v.manifest.checkpoint.sourceHash,s.sourceHash);
 }
 assert.deepEqual(outputs[0].manifest.checkpoint,outputs[1].manifest.checkpoint);
 assert.deepEqual(outputs[0].manifest.limits,outputs[1].manifest.limits);
});
test('actual offline CLI freezes, dry-runs, runs all 12 branches, then scores and replays sealed records',async t=>{
 const out=temp(t),cli=resolve('evaluation/evidence-help.ts');
 const invoke=(...args:string[])=>execFileSync(process.execPath,['--import','tsx',cli,...args],{encoding:'utf8',env:{...process.env,UST_API_KEY:''},timeout:60000,maxBuffer:5e6}).trim();
 const plan=invoke('--action','plan','--fixture','--id','paired','--out',out);
 assert.throws(()=>invoke('--action','score','--fixture','--plan',plan));
 const dry=JSON.parse(invoke('--action','dry-run','--fixture','--plan',plan));assert.equal(dry.maxNewCalls,144);assert.equal(dry.attempts,12);
 const executed=JSON.parse(invoke('--action','run','--fixture','--plan',plan));assert.equal(executed.reason,null);assert.equal(executed.attempts,12);assert.equal(executed.http,0);
 const scored=JSON.parse(invoke('--action','score','--fixture','--plan',plan));assert.equal(scored.rows.length,12);assert.equal(scored.counts.both_correct,6);assert.equal(scored.unfinished.length,0);assert.equal(scored.rows.filter((x:any)=>!x.grade.initialContentPassed).length,8);
 const p=JSON.parse(readFileSync(join(plan,'plan.json'),'utf8'));assert.ok(!JSON.stringify(p.tasks).includes('initialDefect'));
 const first=scored.rows[0].directory,replay=JSON.parse(invoke('--action','replay','--directory',first));assert.equal(replay.networkRequests,0);assert.equal(replay.rootSubmitted,true);
 const file=join(first,'final-artifact.json');writeFileSync(file,readFileSync(file,'utf8')+' ');assert.throws(()=>verifyEvidenceAttempt(first),/SEAL_MISMATCH/);
});
test('local SSE + Pi finishes yield without another HTTP request; remaining tool mutation is blocked',async t=>{
 const r=await setup(t),hash=r.target,requests:any[]=[];
 const server=createServer((req,res)=>{let raw='';req.on('data',b=>raw+=b);req.on('end',()=>{
  requests.push(JSON.parse(raw));res.writeHead(200,{'content-type':'text/event-stream'});
  const tools=[{name:'yield_work',arguments:JSON.stringify({expectedHash:hash,intent:'request_check',question:r.p.question})},{name:'edit_file',arguments:JSON.stringify({baseHash:hash,operationId:'forbidden',mode:'append',text:'\n// must not run'})}];
  res.write(`data: ${JSON.stringify({choices:[{delta:{tool_calls:tools.map((fn,index)=>({index,id:`call-${index}`,function:fn}))},finish_reason:'tool_calls'}]})}\n\n`);res.end('data: [DONE]\n\n');
 });});await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>{server.closeAllConnections();server.close();});
 r.service.grant({actor:'A',workUnitId:'owner-work',scope:'root',goalId:r.p.id,baseHash:hash});
 const runtime=new PiRuntime({...config().runtime,provider:'ust',apiKey:'loopback-only',baseUrl:`http://127.0.0.1:${(server.address() as any).port}/v1`},{includeBuiltInTools:false,createTools:()=>[...r.service.tools('A','owner-work'),...r.session.ownerTools('A','owner-work')],workUnitAuthority:r.session,getWorkUnitCompletion:()=>r.session.completionFor('A','owner-work')});
 const result=await runtime.execute(config().agents[0]!,{id:'owner-work',rootTaskId:r.p.id,prompt:'Yield the draft',outputKind:'text'},{shared:{},emit:r.service.emit});
 assert.equal(result.completedBy,'work_unit_service');assert.equal(requests.length,1);assert.equal(r.files.read('A'),r.p.checkpointSource);assert.equal(result.artifact,undefined);
 const fakeRuntime={execute:async()=>({...result,taskId:'artifact-root'})};
 const report=await runExperiment(config(),[{id:'artifact-root',rootTaskId:r.p.id,prompt:'Root',outputKind:'artifact'}],fakeRuntime,()=>{},{workUnits:r.session,artifacts:r.service});
 assert.equal(report.results[0]!.status,'failed');
});
