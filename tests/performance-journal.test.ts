import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RequestJournal,type JournalPolicy } from '../evaluation/performance-pipeline/journal.js';
import { digest } from '../src/strategies/bounty/text-evidence/contracts.js';
import { runPipeline,roleDefinitions } from '../src/strategies/bounty/performance-pipeline/pipeline.js';
import {fixtureTask,fixtureCorpus,scriptedPipelineStream}from '../evaluation/performance-pipeline/fixture.js';
const policy:JournalPolicy={planSha256:digest('fixture-plan'),mode:'fixture',logicalLimit:1,httpLimit:1,stageLimits:{D:1},attempts:{one:{stage:'D',maxCalls:24,outputTokens:4096},two:{stage:'D',maxCalls:24,outputTokens:4096}},model:'mock',baseUrl:'https://example.invalid'};
const request={unitId:'unit',actor:'owner' as const,provider:'mock' as const,model:'mock'};
test('atomic final reservation, persistent no-replay and interrupted accounting survive reopening',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'journal-')),journal=new RequestJournal(dir,policy);assert.throws(()=>new RequestJournal(dir,policy));
 assert.throws(()=>journal.beginAttempt('one'),/GATED/);journal.openStage('D',digest('offline-evidence'));journal.beginAttempt('one');
 const gate=journal.gate('one'),r=await Promise.allSettled([1,2].map(async()=>gate.reserveLogical(request)));assert.equal(r.filter(x=>x.status==='fulfilled').length,1);
 const id=(r.find(x=>x.status==='fulfilled') as PromiseFulfilledResult<string>).value;
 gate.reserveHttp({...request,reservationId:id,logicalCall:1,bodySha256:digest('body'),bodyModel:'mock',maxTokens:100,temperature:0});
 assert.throws(()=>gate.reserveHttp({...request,reservationId:id,logicalCall:1,bodySha256:digest('body'),bodyModel:'mock',maxTokens:100,temperature:0}),/MATCHING/);
 journal.close();const resumed=new RequestJournal(dir,policy);assert.equal(resumed.snapshot().logicalReservations,1);assert.equal(resumed.snapshot().httpReservations,1);
 assert.equal(resumed.snapshot().attempts.one!.status,'interrupted');assert.throws(()=>resumed.beginAttempt('one'),/REPLAY/);resumed.close();
 const file=join(dir,'requests.jsonl');writeFileSync(file,readFileSync(file,'utf8')+'{');assert.throws(()=>new RequestJournal(dir,policy),/TORN/);
});
test('fixture authority cannot reach an external model and parameters cannot exceed approved ceilings',()=>{
 const journal=new RequestJournal(mkdtempSync(join(tmpdir(),'journal-')),policy);try{
 journal.openStage('D',digest('offline'));journal.beginAttempt('one');const gate=journal.gate('one');
 assert.throws(()=>gate.reserveLogical({...request,provider:'ust',baseUrl:'https://api1.hkgai.net/v1'}),/FIXTURE_NETWORK_FORBIDDEN/);
 const id=gate.reserveLogical(request);assert.throws(()=>gate.reserveHttp({...request,reservationId:id,logicalCall:1,bodySha256:digest('body'),bodyModel:'mock',maxTokens:5000,temperature:0}),/PARAMETER/);
 assert.equal(journal.snapshot().httpReservations,0);
 }finally{journal.close();}
});
test('the same Pi pipeline obeys durable request authorization before the next model call',async()=>{
 const journal=new RequestJournal(mkdtempSync(join(tmpdir(),'journal-')),policy);try{
 journal.openStage('D',digest('offline'));journal.beginAttempt('one');
 const result=await runPipeline({config:{name:'journal-loop',strategy:'single',agents:roleDefinitions,maxTasks:12,maxModelCalls:24,outputDir:'unused',runtime:{provider:'mock',model:'mock',maxTurns:24,maxOutputTokens:4096,timeoutMs:10000,contextWindow:32768,temperature:0}},task:fixtureTask('easy'),corpus:fixtureCorpus(),method:'S',width:1,emit:()=>{},requestGate:journal.gate('one'),runtimeOptions:{createMockStream:scriptedPipelineStream}});
 assert.equal(result.report.usage.modelCalls,1);assert.equal(result.report.status,'failed');assert.equal(journal.snapshot().logicalReservations,1);assert.equal(journal.snapshot().httpReservations,0);
 journal.endAttempt('one','failed',digest(JSON.stringify(result)));assert.equal(journal.snapshot().attempts.one!.status,'failed');
 }finally{journal.close();}
});

test('only an authoritatively stopped writer can be recovered, preserving reservation debt and replay fences',async()=>{
 const {execFileSync}=await import('node:child_process');
 const dir=mkdtempSync(join(tmpdir(),'journal-recovery-')),journal=new RequestJournal(dir,policy);
 journal.openStage('D',digest('offline'));journal.beginAttempt('one');journal.gate('one').reserveLogical(request);
 assert.throws(()=>RequestJournal.recoverStoppedWriter(dir,policy.planSha256),/STILL_ALIVE/);journal.close();
 execFileSync(process.execPath,['-e',"require('node:fs').writeFileSync(process.argv[1],JSON.stringify({pid:process.pid,nonce:'stopped-test-child',planSha256:process.argv[2]}))",join(dir,'writer.lock.json'),policy.planSha256]);
 assert.equal(RequestJournal.recoverStoppedWriter(dir,policy.planSha256),true);
 const resumed=new RequestJournal(dir,policy);try{assert.equal(resumed.snapshot().logicalReservations,1);assert.equal(resumed.snapshot().attempts.one!.status,'interrupted');assert.throws(()=>resumed.beginAttempt('one'),/REPLAY/);}finally{resumed.close();}
});

test('optional undefined request metadata hashes exactly the persisted JSON and survives a writer restart',()=>{
 const directory=mkdtempSync(join(tmpdir(),'journal-optional-'));
 const policy:JournalPolicy={planSha256:'a'.repeat(64),mode:'fixture',logicalLimit:1,httpLimit:1,stageLimits:{D:1},attempts:{root:{stage:'D',maxCalls:1,outputTokens:4096}},model:'mock',baseUrl:'mock'};
 const first=new RequestJournal(directory,policy);first.openStage('D','b'.repeat(64));first.beginAttempt('root');first.gate('root').reserveLogical({unitId:'root',actor:'owner',provider:'mock',model:'mock',baseUrl:undefined});first.close();
 const second=new RequestJournal(directory,policy);try{assert.equal(second.snapshot().logicalReservations,1);assert.equal(second.snapshot().attempts.root!.status,'interrupted');assert.throws(()=>second.beginAttempt('root'),/REPLAY/);}finally{second.close();}
});
