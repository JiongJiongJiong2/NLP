import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test, { type TestContext } from 'node:test';
import { Worker } from 'node:worker_threads';
import { TeacherFullBudgetLedger, TEACHER_FULL_AUTHORIZATION_REF, type TeacherFullFreeze } from '../src/strategies/jionglehe/teacher-full/budget.js';

const freeze:TeacherFullFreeze={candidateCommit:'a'.repeat(40),executionSha256:'b'.repeat(64),configurationSha256:'c'.repeat(64),
  taskPackSha256:'d'.repeat(64),modelConfigurationSha256:'e'.repeat(64),acceptanceSha256:'f'.repeat(64)};
function fixture(t:TestContext){
  const root=mkdtempSync(join(tmpdir(),'teacher-full-budget-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const file=join(root,'budget.json');
  return {root,file,ledger:TeacherFullBudgetLedger.initialize(file,TEACHER_FULL_AUTHORIZATION_REF)};
}
test('full goal requires distinct explicit1024 authorization and preserves prior ledger paths',t=>{
  const {root,file,ledger}=fixture(t);
  assert.equal(ledger.snapshot().totalLimit,1024);
  assert.equal(ledger.remaining(),1024);
  assert.equal(ledger.available('dev'),640);
  assert.throws(()=>TeacherFullBudgetLedger.initialize(file,TEACHER_FULL_AUTHORIZATION_REF),/already exists/);
  assert.throws(()=>TeacherFullBudgetLedger.initialize(join(root,'other.json'),'implicit'),/authorization/);
  assert.throws(()=>new TeacherFullBudgetLedger(join(root,'missing.json')),/initialization/);
  assert.throws(()=>TeacherFullBudgetLedger.initialize(join(root,'jionglehe-v22','live-budget.json'),TEACHER_FULL_AUTHORIZATION_REF),/read-only/);
});
test('development preserves full final reserve and only complete usage releases unused calls',t=>{
  const {ledger}=fixture(t);
  ledger.reserve({attemptId:'dev-1',phase:'dev',scenarioId:'software',maxCalls:500});
  assert.equal(ledger.available('dev'),140);
  assert.throws(()=>ledger.reserve({attemptId:'concurrent',phase:'dev',maxCalls:1}),/Pending/);
  ledger.settle('dev-1',{modelCalls:450,usageComplete:true,passed:false});
  assert.equal(ledger.available('dev'),190);
  assert.throws(()=>ledger.reserve({attemptId:'over',phase:'dev',maxCalls:191}),/preserve/);
  assert.equal(ledger.snapshot().attempts.length,1);
  assert.throws(()=>ledger.settle('dev-1',{modelCalls:0,usageComplete:true}),/already settled/);
});
test('unknown usage retains full charge, original observations and stops all new admission',t=>{
  const {ledger}=fixture(t);
  ledger.reserve({attemptId:'unknown',phase:'probe',maxCalls:20});
  ledger.settle('unknown',{modelCalls:2,usageComplete:false,passed:true});
  assert.equal(ledger.remaining(),1004);
  assert.equal(ledger.snapshot().attempts[0]!.passed,false);
  assert.equal(ledger.snapshot().attempts[0]!.modelCalls,2);
  assert.throws(()=>ledger.reserve({attemptId:'retry',phase:'dev',maxCalls:1}),/unknown/);
  assert.throws(()=>ledger.beginFinalSuite({suiteId:'final',freeze}),/unknown/);
  assert.throws(()=>ledger.configureFinalReservation({software:100,newsroom:100,fund:100},'tested'),/unknown/);
});

test('distinct named development scenarios reserve full caps in parallel and preserve the full final reserve',t=>{
  const {file,ledger}=fixture(t);
  for(const scenarioId of ['software','newsroom','fund'] as const) {
    ledger.reserve({attemptId:scenarioId,phase:'dev',scenarioId,maxCalls:200});
  }
  assert.equal(ledger.remaining(),424);assert.equal(ledger.available('dev'),40);
  assert.throws(()=>ledger.reserve({attemptId:'software-again',phase:'dev',scenarioId:'software',maxCalls:1}),/duplicate scenario/);
  assert.throws(()=>ledger.reserve({attemptId:'newsroom',phase:'dev',scenarioId:'fund',maxCalls:1}),/unique safe attemptId/);
  const text=readFileSync(file,'utf8');const identity=JSON.parse(readFileSync(file+'.identity','utf8'));
  assert.equal(identity.stateSha256,createHash('sha256').update(text).digest('hex'));
  assert.equal(JSON.parse(text).schemaVersion,1);
  new TeacherFullBudgetLedger(file).snapshot();
  assert.equal(readFileSync(file,'utf8'),text,'opening the existing schema must not rewrite or migrate its identity');
});

test('probes and unspecified scenarios remain exclusive while invalid scenario and phase are rejected',t=>{
  const {ledger}=fixture(t);
  ledger.reserve({attemptId:'software',phase:'dev',scenarioId:'software',maxCalls:10});
  assert.throws(()=>ledger.reserve({attemptId:'probe',phase:'probe',scenarioId:'fund',maxCalls:1}),/Pending/);
  assert.throws(()=>ledger.reserve({attemptId:'unspecified',phase:'dev',maxCalls:1}),/Pending/);
  assert.throws(()=>ledger.reserve({attemptId:'invalid',phase:'dev',scenarioId:'other' as 'fund',maxCalls:1}),/Unknown teacher scenario/);
  assert.throws(()=>ledger.reserve({attemptId:'bad-phase',phase:'other' as 'dev',scenarioId:'fund',maxCalls:1}),/Unknown budget phase/);
  ledger.settle('software',{modelCalls:1,usageComplete:true,passed:false});
  ledger.reserve({attemptId:'probe',phase:'probe',scenarioId:'fund',maxCalls:10});
  assert.throws(()=>ledger.reserve({attemptId:'news',phase:'dev',scenarioId:'newsroom',maxCalls:1}),/Pending probe/);
  assert.equal(ledger.snapshot().attempts.length,2);
});

test('parallel final scenarios preserve each cap and retain strict suite lifecycle admission',t=>{
  const {ledger}=fixture(t);ledger.beginFinalSuite({suiteId:'final',freeze});
  for(const scenarioId of ['software','newsroom','fund'] as const) {
    ledger.reserve({attemptId:scenarioId,phase:'final',scenarioId,suiteId:'final',freeze,maxCalls:128});
    assert.equal(ledger.suiteAvailable('final',scenarioId),0);
  }
  assert.equal(ledger.remaining(),640);
  assert.throws(()=>ledger.closeFinalSuite('final','cannot close while running'),/Pending/);
  assert.throws(()=>ledger.beginFinalSuite({suiteId:'another',freeze}),/Pending/);
  assert.throws(()=>ledger.configureFinalReservation({software:1,newsroom:1,fund:1},'cannot change while running'),/Pending/);
  for(const scenarioId of ['software','newsroom','fund'] as const) ledger.settle(scenarioId,{modelCalls:128,usageComplete:true,passed:true});
  assert.equal(ledger.remaining(),640);assert.equal(ledger.available('dev'),256);
});

test('same scenario cannot overlap across development and final work even with different attempt identities',t=>{
  const {ledger}=fixture(t);ledger.beginFinalSuite({suiteId:'final',freeze});
  ledger.reserve({attemptId:'dev-news',phase:'dev',scenarioId:'newsroom',maxCalls:10});
  assert.throws(()=>ledger.reserve({attemptId:'final-news',phase:'final',scenarioId:'newsroom',suiteId:'final',freeze,maxCalls:128}),/duplicate scenario/);
  ledger.reserve({attemptId:'final-fund',phase:'final',scenarioId:'fund',suiteId:'final',freeze,maxCalls:128});
  assert.equal(ledger.remaining(),886);
});

test('parallel known failure releases only observed unused calls while unknown usage keeps its entire cap and blocks new work',t=>{
  const {ledger}=fixture(t);
  ledger.reserve({attemptId:'known',phase:'dev',scenarioId:'software',maxCalls:100});
  ledger.reserve({attemptId:'unknown',phase:'dev',scenarioId:'newsroom',maxCalls:100});
  assert.equal(ledger.remaining(),824);
  ledger.settle('known',{modelCalls:5,usageComplete:true,passed:false});
  assert.equal(ledger.remaining(),919);
  ledger.settle('unknown',{modelCalls:2,usageComplete:false,passed:true});
  assert.equal(ledger.remaining(),919);assert.equal(ledger.snapshot().attempts[1]!.passed,false);
  assert.equal(ledger.snapshot().attempts[1]!.modelCalls,2);
  assert.throws(()=>ledger.reserve({attemptId:'fund',phase:'dev',scenarioId:'fund',maxCalls:1}),/unknown usage/);
  assert.throws(()=>ledger.reserve({attemptId:'probe',phase:'probe',maxCalls:1}),/unknown usage/);
});

test('short independent-process lock contention retries without removing or overriding another owner',async t=>{
  const {file,ledger}=fixture(t);
  writeFileSync(file+'.lock','held');
  const worker=new Worker(`const {workerData}=require('node:worker_threads');const {unlinkSync}=require('node:fs');setTimeout(()=>unlinkSync(workerData),100);`,
    {eval:true,workerData:file+'.lock'});
  const exited=once(worker,'exit');await once(worker,'online');
  ledger.reserve({attemptId:'after-contention',phase:'dev',scenarioId:'software',maxCalls:1});
  await exited;
  assert.equal(ledger.snapshot().attempts[0]!.attemptId,'after-contention');
  assert.equal(existsSync(file+'.lock'),false);
});
test('final reservation can be adjusted with audited reason before each new frozen suite',t=>{
  const {ledger}=fixture(t);
  assert.throws(()=>ledger.configureFinalReservation({software:96,newsroom:80,fund:96},''),/reason/);
  ledger.configureFinalReservation({software:96,newsroom:80,fund:96},'Actual tested scenario envelopes');
  assert.equal(ledger.available('dev'),752);
  assert.equal(ledger.snapshot().reservationChanges[0]!.previous.fund,128);
  const suite=ledger.beginFinalSuite({suiteId:'suite-1',freeze});
  assert.equal(suite.scenarioCalls.newsroom,80);
  assert.throws(()=>ledger.configureFinalReservation({software:128,newsroom:128,fund:128},'later'),/Close active/);
  suite.scenarioCalls.newsroom=1;
  assert.equal(ledger.suiteAvailable('suite-1','newsroom'),80);
  ledger.closeFinalSuite('suite-1','Discovered environment issue before model execution');
  ledger.configureFinalReservation({software:128,newsroom:128,fund:128},'Corrected tested environment');
  assert.equal(ledger.available('dev'),640);
  assert.equal(ledger.snapshot().reservationChanges.length,2);
});
test('one suite locks freeze across all scenarios and protects unrun scenarios',t=>{
  const {ledger}=fixture(t);
  ledger.beginFinalSuite({suiteId:'suite-1',freeze});
  assert.throws(()=>ledger.reserve({attemptId:'wrong-code',phase:'final',scenarioId:'software',suiteId:'suite-1',maxCalls:128,
    freeze:{...freeze,executionSha256:'1'.repeat(64)}}),/freeze/);
  ledger.reserve({attemptId:'software-1',phase:'final',scenarioId:'software',suiteId:'suite-1',freeze,maxCalls:128});
  ledger.settle('software-1',{modelCalls:120,usageComplete:true,passed:false});
  assert.equal(ledger.suiteAvailable('suite-1','software'),8);
  assert.equal(ledger.suiteAvailable('suite-1','newsroom'),128);
  assert.throws(()=>ledger.reserve({attemptId:'software-too-big',phase:'final',scenarioId:'software',suiteId:'suite-1',freeze,maxCalls:9}),/exhausted/);
  assert.throws(()=>ledger.beginFinalSuite({suiteId:'suite-1',freeze}),/already exists/);
});
test('failed suite can close, platform repair can continue and a new same-budget suite preserves costs',t=>{
  const {ledger}=fixture(t);
  for(let n=0;n<4;n++){
    ledger.reserve({attemptId:'dev-'+n,phase:'dev',maxCalls:10});
    ledger.settle('dev-'+n,{modelCalls:5,usageComplete:true,passed:n%2===0});
  }
  ledger.beginFinalSuite({suiteId:'failed-suite',freeze});
  ledger.reserve({attemptId:'failed-final',phase:'final',scenarioId:'fund',suiteId:'failed-suite',freeze,maxCalls:128});
  ledger.settle('failed-final',{modelCalls:40,usageComplete:true,passed:false});
  ledger.closeFinalSuite('failed-suite','Fix requires new platform code');
  ledger.reserve({attemptId:'repair',phase:'dev',maxCalls:40});
  ledger.settle('repair',{modelCalls:10,usageComplete:true,passed:true});
  const fixed={...freeze,candidateCommit:'2'.repeat(40),executionSha256:'3'.repeat(64)};
  ledger.beginFinalSuite({suiteId:'fixed-suite',freeze:fixed});
  assert.equal(ledger.snapshot().attempts.length,6);
  assert.equal(ledger.remaining(),954);
  assert.equal(ledger.snapshot().attempts[4]!.passed,false);
});
test('total cap1024 applies across development and all three final scenarios',t=>{
  const {ledger}=fixture(t);
  ledger.reserve({attemptId:'development',phase:'dev',maxCalls:640});
  ledger.settle('development',{modelCalls:640,usageComplete:true,passed:true});
  ledger.beginFinalSuite({suiteId:'final',freeze});
  for(const scenarioId of ['software','newsroom','fund'] as const){
    ledger.reserve({attemptId:scenarioId,phase:'final',scenarioId,suiteId:'final',freeze,maxCalls:128});
    ledger.settle(scenarioId,{modelCalls:128,usageComplete:true,passed:true});
  }
  assert.equal(ledger.remaining(),0);
  assert.equal(ledger.available('dev'),0);
  assert.throws(()=>ledger.reserve({attemptId:'extra',phase:'probe',maxCalls:1}),/preserve/);
  assert.throws(()=>ledger.beginFinalSuite({suiteId:'extra-suite',freeze}),/reserve/);
});
test('durable identity and locks reject tampering, deletion and prolonged lock contention',t=>{
  const {file,ledger}=fixture(t);
  writeFileSync(file+'.lock','held');
  const started=performance.now();
  assert.throws(()=>ledger.reserve({attemptId:'blocked',phase:'dev',maxCalls:1}),/lock remained busy after bounded retry/);
  assert(performance.now()-started<3000);assert.equal(readFileSync(file+'.lock','utf8'),'held');
  unlinkSync(file+'.lock');
  const original=readFileSync(file,'utf8');
  writeFileSync(file,original.replace('"totalLimit": 1024','"totalLimit": 2048'));
  assert.throws(()=>new TeacherFullBudgetLedger(file),/identity mismatch/);
  writeFileSync(file,original);
  unlinkSync(file+'.identity');
  assert.throws(()=>new TeacherFullBudgetLedger(file),/initialization/);
  assert.equal(existsSync(file),true);
});
