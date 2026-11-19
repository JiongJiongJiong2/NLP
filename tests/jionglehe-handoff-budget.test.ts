import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { HANDOFF_REPAIR_VALIDATION_SOURCE, handoffOneShotProfile, HandoffDevelopmentBudgetLedger as Ledger, HANDOFF_QA_PUBLICATION_TRIAL_AUTHORIZATION_REF as trialSource, HANDOFF_WORK_CONTRACTS_ADDITIONAL_48_AUTHORIZATION_REF as workAdditional, HANDOFF_WORK_CONTRACTS_64_AUTHORIZATION_REF as workSource, HANDOFF_VNEXT_48_AUTHORIZATION_REF as vnextSource, HANDOFF_DEVELOPMENT_AUTHORIZATION_REF as source, HANDOFF_ADDITIONAL_48_AUTHORIZATION_REF as additional } from '../src/strategies/jionglehe/teacher-full/handoff-budget.js';
test('independent 64 allowance preserves cap across attempts and unknown usage',()=>{
 const root=mkdtempSync(join(process.cwd(),'.handoff-budget-test-'));
 try {
 const file=join(root,'handoff-development-64.json');const ledger=Ledger.initialize(file,source);
 assert.throws(()=>Ledger.initialize(file,source));
 ledger.reserve({attemptId:'first',phase:'dev',scenarioId:'software',maxCalls:40});
 assert.throws(()=>new Ledger(file).reserve({attemptId:'parallel',phase:'dev',scenarioId:'software',maxCalls:1}));
 ledger.settle('first',{modelCalls:30,usageComplete:true});assert.equal(new Ledger(file).remaining(),34);
 assert.throws(()=>ledger.reserve({attemptId:'overflow',phase:'dev',scenarioId:'software',maxCalls:35}));
 ledger.reserve({attemptId:'second',phase:'dev',scenarioId:'software',maxCalls:34});
 ledger.settle('second',{modelCalls:1,usageComplete:false});assert.equal(ledger.remaining(),0);
 assert.throws(()=>ledger.reserve({attemptId:'retry',phase:'dev',scenarioId:'software',maxCalls:1}));
 assert.throws(()=>Ledger.initialize(join(root,'teacher-full.json'),source));
 } finally {rmSync(root,{recursive:true,force:true});}
});

test('one-time explicit 48 grant preserves original attempts and cannot refund or repeat',()=>{
 const root=mkdtempSync(join(process.cwd(),'.handoff-budget-test-'));
 try {
 const file=join(root,'handoff-development-64.json'); const ledger=Ledger.initialize(file,source);
 assert.throws(()=>ledger.authorizeAdditional48(additional));
 ledger.reserve({attemptId:'original',phase:'dev',scenarioId:'software',maxCalls:64});
 assert.throws(()=>ledger.authorizeAdditional48(additional));
 ledger.settle('original',{modelCalls:64,usageComplete:true});
 const before=ledger.snapshot(); assert.equal(ledger.remaining(),0);
 assert.throws(()=>ledger.authorizeAdditional48('wrong'));
 ledger.authorizeAdditional48(additional); const after=ledger.snapshot();
 assert.equal(after.instanceId,before.instanceId);assert.deepEqual(after.attempts,before.attempts);assert.deepEqual(after.authorization,before.authorization);
 assert.equal(after.totalLimit,112); assert.equal(ledger.remaining(),48);
 assert.deepEqual(ledger.authorizeAdditional48(additional),after.additionalGrant);
 ledger.reserve({attemptId:'fresh',phase:'dev',scenarioId:'software',maxCalls:48});
 ledger.settle('fresh',{modelCalls:48,usageComplete:true});
 ledger.authorizeAdditional48(additional); assert.equal(new Ledger(file).remaining(),0);
 assert.throws(()=>ledger.reserve({attemptId:'excess',phase:'dev',scenarioId:'software',maxCalls:1}));
 } finally {rmSync(root,{recursive:true,force:true});}
});

test('recovery source admission is serialized and safe known no-queue attempts can retry',()=>{
 const root=mkdtempSync(join(process.cwd(),'.handoff-budget-test-'));
 try {
 const file=join(root,'handoff-development-64.json'); const ledger=Ledger.initialize(file,source);
 ledger.reserve({attemptId:'source',phase:'dev',scenarioId:'software',maxCalls:1});
 ledger.settle('source',{modelCalls:1,usageComplete:true,runDirectory:join(root,'source-run')});
 const reserve=(attemptId:string)=>ledger.reserve({attemptId,phase:'dev',scenarioId:'software',maxCalls:2,recoverySourceAttemptId:'source'});
 reserve('recovery1'); assert.throws(()=>reserve('parallel'));
 ledger.settle('recovery1',{modelCalls:1,usageComplete:true,deliveryQueued:false});
 reserve('recovery2'); ledger.settle('recovery2',{modelCalls:1,usageComplete:true,deliveryQueued:true});
 assert.throws(()=>reserve('duplicate'));
 assert.equal(ledger.snapshot().attempts[0]!.attemptId,'source');
 } finally {rmSync(root,{recursive:true,force:true});}
});

 test('vnext fixed 48 is independent and cumulative across fresh attempts',()=>{
 const root=mkdtempSync(join(process.cwd(),'.handoff-budget-test-'));
 try {
 const original=Ledger.initialize(join(root,'handoff-development-64.json'),source);
 const file=join(root,'handoff-vnext-48.json');
 assert.throws(()=>Ledger.initialize(file,source));
 const ledger=Ledger.initialize(file,vnextSource);
 assert.throws(()=>ledger.authorizeAdditional48(additional));
 ledger.reserve({attemptId:'one',phase:'dev',scenarioId:'software',maxCalls:40});
 ledger.settle('one',{modelCalls:30,usageComplete:true});
 assert.equal(new Ledger(file).remaining(),18);
 assert.throws(()=>ledger.reserve({attemptId:'overflow',phase:'dev',scenarioId:'software',maxCalls:19}));
 ledger.reserve({attemptId:'two',phase:'dev',scenarioId:'software',maxCalls:18});
 ledger.settle('two',{modelCalls:1,usageComplete:false});
 assert.equal(ledger.remaining(),0);assert.equal(original.remaining(),64);
 }finally{rmSync(root,{recursive:true,force:true});}
 });


test('work contracts fixed 64 allowance rejects mixing, recovery and grants across attempts',()=>{
 mkdirSync('.cache',{recursive:true});
 const root=mkdtempSync(join(process.cwd(),'.cache','work-contracts-budget-test-'));
 try {
 const file=join(root,'handoff-work-contracts-64.json');
 assert.throws(()=>Ledger.initialize(file,source));
 assert.throws(()=>Ledger.initialize(file,vnextSource));
 const ledger=Ledger.initialize(file,workSource);
 assert.equal(ledger.remaining(),64);
 assert.throws(()=>ledger.authorizeAdditional48(additional));
 assert.throws(()=>ledger.reserve({attemptId:'recovery',phase:'dev',scenarioId:'software',maxCalls:1,recoverySourceAttemptId:'prior'}));
 ledger.reserve({attemptId:'first',phase:'dev',scenarioId:'software',maxCalls:40});
 assert.throws(()=>new Ledger(file).reserve({attemptId:'parallel',phase:'dev',scenarioId:'software',maxCalls:1}));
 ledger.settle('first',{modelCalls:30,usageComplete:true});
 assert.equal(new Ledger(file).remaining(),34);
 assert.throws(()=>ledger.reserve({attemptId:'overflow',phase:'dev',scenarioId:'software',maxCalls:35}));
 ledger.reserve({attemptId:'second',phase:'dev',scenarioId:'software',maxCalls:34});
 ledger.settle('second',{modelCalls:1,usageComplete:false});
 assert.equal(new Ledger(file).remaining(),0);
 assert.throws(()=>ledger.authorizeAdditional48(additional));
 } finally {rmSync(root,{recursive:true,force:true});}
});

test('explicit work-contracts supplementary 48 preserves identity and permits exactly one final fresh run',()=>{
 mkdirSync('.cache',{recursive:true});
 const root=mkdtempSync(join(process.cwd(),'.cache','work-contracts-supplement-test-'));
 try {
 const file=join(root,'handoff-work-contracts-64.json');
 const ledger=Ledger.initialize(file,workSource);
 assert.throws(()=>ledger.authorizeAdditional48(workAdditional));
 ledger.reserve({attemptId:'first',phase:'dev',scenarioId:'software',maxCalls:48});
 assert.throws(()=>ledger.authorizeAdditional48(workAdditional));
 ledger.settle('first',{modelCalls:48,usageComplete:true});
 const before=ledger.snapshot();
 assert.equal(ledger.remaining(),16);
 assert.throws(()=>ledger.authorizeAdditional48(additional));
 ledger.authorizeAdditional48(workAdditional);
 const after=new Ledger(file).snapshot();
 assert.equal(after.instanceId,before.instanceId);
 assert.deepEqual(after.authorization,before.authorization);
 assert.deepEqual(after.attempts,before.attempts);
 assert.equal(after.additionalGrant,undefined);
 assert.equal(after.totalLimit,112);
 assert.equal(ledger.remaining(),64);
 assert.equal(after.workContractsGrant?.priorRemaining,16);
 assert.equal(after.workContractsGrant?.firstAttemptId,'first');
 assert.deepEqual(ledger.authorizeAdditional48(workAdditional),after.workContractsGrant);
 assert.throws(()=>ledger.reserve({attemptId:'overflow',phase:'dev',scenarioId:'software',maxCalls:65}));
 assert.throws(()=>ledger.reserve({attemptId:'recovery',phase:'dev',scenarioId:'software',maxCalls:64,recoverySourceAttemptId:'first'}));
 ledger.reserve({attemptId:'final',phase:'dev',scenarioId:'software',maxCalls:64});
 assert.equal(ledger.remaining(),0);
 assert.throws(()=>ledger.reserve({attemptId:'parallel',phase:'dev',scenarioId:'software',maxCalls:1}));
 ledger.settle('final',{modelCalls:60,usageComplete:true});
 assert.equal(new Ledger(file).remaining(),4);
 assert.deepEqual(ledger.authorizeAdditional48(workAdditional),after.workContractsGrant);
 assert.equal(ledger.remaining(),4);
 assert.throws(()=>ledger.reserve({attemptId:'third',phase:'dev',scenarioId:'software',maxCalls:4}));
 assert.equal(ledger.snapshot().attempts.length,2);
 assert.throws(()=>Ledger.initialize(file,workSource));
 const original=Ledger.initialize(join(root,'handoff-development-64.json'),source);
 assert.throws(()=>original.authorizeAdditional48(workAdditional));
 const vnext=Ledger.initialize(join(root,'handoff-vnext-48.json'),vnextSource);
 assert.throws(()=>vnext.authorizeAdditional48(workAdditional));
 } finally {rmSync(root,{recursive:true,force:true});}
});

test('work-contracts supplementary grant rejects wrong first usage, unknown accounting and multiple prior attempts',()=>{
 mkdirSync('.cache',{recursive:true});
 const root=mkdtempSync(join(process.cwd(),'.cache','work-contracts-grant-admission-test-'));
 try {
 for(const [name,calls,complete] of [['short',47,true],['unknown',48,false]] as const){
 const ledger=Ledger.initialize(join(root,name,'handoff-work-contracts-64.json'),workSource);
 ledger.reserve({attemptId:'first',phase:'dev',scenarioId:'software',maxCalls:48});
 ledger.settle('first',{modelCalls:calls,usageComplete:complete});
 assert.throws(()=>ledger.authorizeAdditional48(workAdditional));
 assert.equal(ledger.snapshot().totalLimit,64);
 }
 const ledger=Ledger.initialize(join(root,'multiple','handoff-work-contracts-64.json'),workSource);
 ledger.reserve({attemptId:'one',phase:'dev',scenarioId:'software',maxCalls:24});
 ledger.settle('one',{modelCalls:24,usageComplete:true});
 ledger.reserve({attemptId:'two',phase:'dev',scenarioId:'software',maxCalls:24});
 ledger.settle('two',{modelCalls:24,usageComplete:true});
 assert.throws(()=>ledger.authorizeAdditional48(workAdditional));
 assert.equal(ledger.remaining(),16);
 } finally {rmSync(root,{recursive:true,force:true});}
});


test('QA publication trial is a separate single fresh attempt even after low usage',()=>{
 const root=mkdtempSync(join(process.cwd(),'.handoff-publication-budget-test-'));
 try {
 const file=join(root,'handoff-qa-publication-trial-64.json');
 assert.throws(()=>Ledger.initialize(file,workSource));
 const ledger=Ledger.initialize(file,trialSource);
 assert.equal(ledger.snapshot().goalId,'jionglehe-handoff-qa-publication-trial-64');
 assert.equal(ledger.remaining(),64);
 assert.throws(()=>ledger.authorizeAdditional48(additional));
 assert.throws(()=>ledger.reserve({attemptId:'recovery',phase:'dev',scenarioId:'software',maxCalls:64,recoverySourceAttemptId:'old'}));
 assert.throws(()=>ledger.reserve({attemptId:'too-large',phase:'dev',scenarioId:'software',maxCalls:65}));
 ledger.reserve({attemptId:'only',phase:'dev',scenarioId:'software',maxCalls:64});
 ledger.settle('only',{modelCalls:1,usageComplete:true});
 assert.equal(new Ledger(file).remaining(),63);
 assert.throws(()=>new Ledger(file).reserve({attemptId:'retry',phase:'dev',scenarioId:'software',maxCalls:1}));
 assert.throws(()=>ledger.authorizeAdditional48(workAdditional));
 assert.throws(()=>Ledger.initialize(file,trialSource));
 } finally {rmSync(root,{recursive:true,force:true});}
});

import { HANDOFF_QA_PUBLICATION_RETEST_AUTHORIZATION_REF as retestSource } from '../src/strategies/jionglehe/teacher-full/handoff-budget.js';
test('QA publication retest is a separate single fresh attempt even after low usage',()=>{
 const root=mkdtempSync(join(process.cwd(),'.handoff-publication-budget-test-'));
 try {
 const file=join(root,'handoff-qa-publication-retest-64.json');
 assert.throws(()=>Ledger.initialize(file,workSource));
 const ledger=Ledger.initialize(file,retestSource);
 assert.equal(ledger.snapshot().goalId,'jionglehe-handoff-qa-publication-retest-64');
 assert.equal(ledger.remaining(),64);
 assert.throws(()=>ledger.authorizeAdditional48(additional));
 assert.throws(()=>ledger.reserve({attemptId:'recovery',phase:'dev',scenarioId:'software',maxCalls:64,recoverySourceAttemptId:'old'}));
 assert.throws(()=>ledger.reserve({attemptId:'too-large',phase:'dev',scenarioId:'software',maxCalls:65}));
 ledger.reserve({attemptId:'only',phase:'dev',scenarioId:'software',maxCalls:64});
 ledger.settle('only',{modelCalls:1,usageComplete:true});
 assert.equal(new Ledger(file).remaining(),63);
 assert.throws(()=>new Ledger(file).reserve({attemptId:'retry',phase:'dev',scenarioId:'software',maxCalls:1}));
 assert.throws(()=>ledger.authorizeAdditional48(workAdditional));
 assert.throws(()=>Ledger.initialize(file,retestSource));
 } finally {rmSync(root,{recursive:true,force:true});}
});

 test('final peer review profile permits one bounded reservation only', () => {
 const root=mkdtempSync(join(process.cwd(),'.handoff-budget-test-'));
 try {
 const profile=handoffOneShotProfile('lead-review-trial');
 const ledger=Ledger.initialize(join(root,profile.filename),profile.source);
 assert.equal(ledger.remaining(),64);
 assert.throws(()=>ledger.reserve({attemptId:'oversized',phase:'dev',scenarioId:'software',maxCalls:65}));
 ledger.reserve({attemptId:'only',phase:'dev',scenarioId:'software',maxCalls:64});
 ledger.settle('only',{modelCalls:1,usageComplete:true});
 assert.throws(()=>ledger.reserve({attemptId:'second',phase:'dev',scenarioId:'software',maxCalls:1}));
 assert.throws(()=>ledger.authorizeAdditional48(additional));
 } finally {rmSync(root,{recursive:true,force:true});}
 });

for (const stopAfterSuccess of [false,true]) test(`repair validation caps distinct attempts and stops after success=${stopAfterSuccess}`,()=>{
 const root=mkdtempSync(join(process.cwd(),'.handoff-budget-test-'));
 try {
  const file=join(root,'handoff-repair-validation-192.json');
  Ledger.initialize(file,HANDOFF_REPAIR_VALIDATION_SOURCE);
  for(let i=0;i<(stopAfterSuccess?1:3);i++) {
   const candidate=String(i+1).repeat(64), ledger=new Ledger(file,candidate);
   ledger.reserve({attemptId:'v'+i,phase:'dev',scenarioId:'software',maxCalls:64});
   assert.throws(()=>new Ledger(file,'f'.repeat(64)).reserve({attemptId:'parallel',phase:'dev',scenarioId:'software',maxCalls:64}));
   ledger.settle('v'+i,{modelCalls:1,usageComplete:true,passed:stopAfterSuccess});
   if(stopAfterSuccess) {
    assert.throws(()=>new Ledger(file,'f'.repeat(64)).reserve({attemptId:'pending',phase:'dev',scenarioId:'software',maxCalls:64}));
    ledger.finalizeRepairVerification('v'+i,{boundedVerification:{overall:'verified'}});
   }
   assert.throws(()=>new Ledger(file,candidate).reserve({attemptId:'same'+i,phase:'dev',scenarioId:'software',maxCalls:64}));
  }
  assert.throws(()=>new Ledger(file,'f'.repeat(64)).reserve({attemptId:'fourth',phase:'dev',scenarioId:'software',maxCalls:64}));
  assert.throws(()=>new Ledger(file).authorizeAdditional48(additional));
 } finally {rmSync(root,{recursive:true,force:true});}
});

test('repair validation cannot treat session quality alone as four-role success',()=>{
 const root=mkdtempSync(join(process.cwd(),'.handoff-budget-test-'));
 try {
  const file=join(root,'handoff-repair-validation-192.json');Ledger.initialize(file,HANDOFF_REPAIR_VALIDATION_SOURCE);
  const ledger=new Ledger(file,'a'.repeat(64));
  ledger.reserve({attemptId:'first',phase:'dev',scenarioId:'software',maxCalls:64});
  assert.equal(ledger.settle('first',{modelCalls:1,usageComplete:true,passed:true}).passed,false);
  assert.equal(ledger.finalizeRepairVerification('first',{boundedVerification:{overall:'unverified'}}).passed,false);
  new Ledger(file,'b'.repeat(64)).reserve({attemptId:'second',phase:'dev',scenarioId:'software',maxCalls:64});
 } finally {rmSync(root,{recursive:true,force:true});}
});
