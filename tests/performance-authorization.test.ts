import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import {join}from'node:path';
import {createPlan}from'../evaluation/performance-pipeline/plan.js';
import {loadAuthorization,journalPolicy,type UserAuthorization}from'../evaluation/performance-pipeline/authorization.js';
import {digest}from'../src/strategies/bounty/text-evidence/contracts.js';
test('authority is plan/source/model/cap/stage bound and cannot reuse prior experiment balances',()=>{
 const plan=createPlan(),sha=digest(JSON.stringify(plan)),file=join(mkdtempSync(join(tmpdir(),'auth-scope-test-')),'test-vector.json');
 assert.throws(()=>journalPolicy(plan,sha,'live'),/LIVE_AUTHORIZATION/);
 assert.throws(()=>loadAuthorization(file,plan,sha),/EXPLICIT_NEW/);
 const vector:UserAuthorization={version:'performance-user-authorization-v1',decision:'approve',planSha256:sha,sourceSha256:plan.identity.sourceSha256,receivedAt:new Date().toISOString(),evidence:{kind:'explicit_user_message',text:'Synthetic parser test vector only; this test never sends requests.'},operatorAttestation:'matches_explicit_user_instruction_not_design_suggestions',model:plan.config.runtime.model,baseUrl:plan.config.runtime.baseUrl!,stages:['G','D','DR','A','C','M'],logicalCalls:1812,httpAttempts:1812,mainExecutionWallMs:plan.limits.mainExecutionWallMs,memoryExecutionWallMs:plan.limits.memoryExecutionWallMs,allowOneRevision:true,memoryAfterPerformanceStop:false};
 writeFileSync(file,JSON.stringify(vector));const verified=loadAuthorization(file,plan,sha);assert.equal(journalPolicy(plan,sha,'live',verified).logicalLimit,1812);
 for(const update of [{planSha256:digest('old-r1')},{sourceSha256:digest('other-source')},{logicalCalls:1813},{model:'different-model'},{allowOneRevision:false},{stages:['G','D']}] ){
  writeFileSync(file,JSON.stringify({...vector,...update}));assert.throws(()=>loadAuthorization(file,plan,sha),/SCOPE_MISMATCH/);
 }
 // The fixture policy is independently network-restricted by RequestJournal, never inferred paid approval.
 assert.equal(journalPolicy(plan,sha,'fixture').mode,'fixture');
});
