import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { loadAcceptedHandoffCheckpoint, auditRecoveredHandoffDelivery } from '../src/strategies/jionglehe/teacher-full/handoff-checkpoint.js';
import { HANDOFF_FIXTURE, HANDOFF_PACK_ID } from '../src/strategies/jionglehe/teacher-full/handoff-fixture.js';
import { auditAcceptedQaReceipts } from '../src/strategies/jionglehe/teacher-full/qa-receipt-audit.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {auditQaReceipts} from '../src/strategies/jionglehe/teacher-full/qa-receipt-audit.js';
import type {AgentToolReceipt} from '../src/strategies/jionglehe/teacher-full/runtime.js';
import {createHash} from 'node:crypto';
function fixture(){
  const candidatePath='src/range-total.mjs',testPath='qa/range-total.test.mjs';
  const old='a'.repeat(64),next='b'.repeat(64),testHash=createHash('sha256').update('synthetic-test').digest('hex');
  const receipts:AgentToolReceipt[]=[];
  function add(toolName:string,agentId:string,taskId:string,value:unknown,args:unknown={}){
    const r:AgentToolReceipt={id:`tool-${receipts.length}`,observedAt:'2026-11-18T00:00:00Z',stageId:'task-1',orderId:'order',mode:agentId==='qa'?'review':'work',toolName,agentId,taskId,arguments:args,result:{details:value}};
    receipts.push(r);return r;
  }
  const artifact=(sha256:string,version:number)=>({path:candidatePath,sha256,version,bytes:1,owner:'dev',publicationId:`publication-${version}`});
  add('publish_artifacts','dev','dev-a',[artifact(old,1)]);
  add('import_artifacts','qa','qa-a',[{...artifact(old,1),targetPath:candidatePath}]);
  add('sandbox_write','qa','qa-a',{path:testPath,sha256:testHash},{path:testPath,content:'synthetic-test'});
  const fail=add('sandbox_exec','qa','qa-a',{exitCode:1,timedOut:false},{argv:['node','--test',testPath]});
  add('publish_artifacts','dev','dev-b',[artifact(next,2)]);
  add('import_artifacts','qa','qa-b',[{...artifact(next,2),targetPath:candidatePath}]);
  const pass=add('sandbox_exec','qa','qa-b',{exitCode:0,timedOut:false},{argv:['node','--test',testPath]});
  for(const [r,hash] of [[fail,old],[pass,next]] as const)r.privateFilesBefore=[{path:candidatePath,sha256:hash,bytes:1},{path:testPath,sha256:testHash,bytes:1}];
  const delivery=add('request_github_delivery','dev','delivery',{status:'pending-not-pushed',requestId:'delivery-id',artifacts:[artifact(next,2)]});
  fail.publishedBefore=[artifact(old,1)];pass.publishedBefore=[artifact(next,2)];delivery.publishedBefore=[artifact(next,2)];
  const decisions=([['qa-a','revise',fail.id],['qa-b','accept',pass.id]] as const).map(([taskId,verdict])=>({taskId,verdict,receiptIds:receipts.filter(r=>r.taskId===taskId).map(r=>r.id),orderId:'order',stageId:'task-1',owner:'dev',reviewer:'qa'}));
  return {receipts,decisions,candidatePath,testPath,candidateASha256:old,currentArtifacts:[artifact(next,2)],boardEvents:[
    {sequence:1,type:'review.decision',detail:decisions[0]},
    {sequence:2,type:'model.returned',detail:{taskId:'dev-b',agentId:'dev',mode:'work'}},
    {sequence:3,type:'review.decision',detail:decisions[1]},
    {sequence:4,type:'work.accepted',detail:{orderId:'order'}},
    {sequence:5,type:'model.returned',detail:{taskId:'delivery',agentId:'dev',mode:'work'}},
    {sequence:6,type:'work.delivery-queued',detail:{orderId:'order',status:'pending-not-pushed',artifacts:[artifact(next,2)]}},
  ]};
}
test('synthetic runtime-shaped receipts bind repair and queued B without running course tests',()=>assert.equal(auditQaReceipts(fixture()).status,'verified'));
test('script arguments resolve against actual private cwd',()=>{
  const wrong=fixture();
  for(const i of [3,6])wrong.receipts[i]!.arguments={argv:['node','qa/range-total.test.mjs'],cwd:'nested'};
  assert.equal(auditQaReceipts(wrong).status,'unverified');
  for(const args of [{argv:['node','./qa/range-total.test.mjs']},{argv:['node','--test','range-total.test.mjs'],cwd:'qa'}]){
    const valid=fixture();
    for(const i of [3,6])valid.receipts[i]!.arguments=args;
    assert.equal(auditQaReceipts(valid).status,'verified');
  }
});
test('latest identical-byte publication is matched by identity, and later final identity is rejected',()=>{
  const input=fixture();
  const earlier=structuredClone(input.receipts[4]!);
  earlier.id='earlier-publication';
  const oldFile=(earlier.result as {details:{publicationId:string;version:number}[]}).details[0]!;
  oldFile.publicationId='earlier-B';oldFile.version=1.5;
  input.receipts.splice(4,0,earlier);
  assert.equal(auditQaReceipts(input).status,'verified');
  input.currentArtifacts[0]!.publicationId='later-identical-B';
  input.currentArtifacts[0]!.version=3;
  assert.equal(auditQaReceipts(input).status,'unverified');
});
test('every required receipt and board link fails closed when removed',()=>{
  const input=fixture();
  for(let i=0;i<input.receipts.length;i++)assert.equal(auditQaReceipts({...input,receipts:input.receipts.filter((_,j)=>i!==j)}).status,'unverified');
  assert.equal(auditQaReceipts({...input,boardEvents:[]}).status,'unverified');
});
test('command substitution, timeout, stale private tests and queued A are rejected',()=>{
  for(const mutate of [
    (x:ReturnType<typeof fixture>)=>{x.receipts[3]!.arguments={argv:['node','-e','ignored',x.testPath]};},
    (x:ReturnType<typeof fixture>)=>{(x.receipts[3]!.result as any).details.timedOut=true;},
    (x:ReturnType<typeof fixture>)=>{x.receipts[6]!.privateFilesBefore![1]!.sha256='d'.repeat(64);},
    (x:ReturnType<typeof fixture>)=>{(x.receipts[7]!.result as any).details.artifacts[0].sha256='a'.repeat(64);},
    (x:ReturnType<typeof fixture>)=>{x.boardEvents.reverse();x.boardEvents[0]!.sequence=0;},
    (x:ReturnType<typeof fixture>)=>{x.decisions[1]!.reviewer='other';},
    (x:ReturnType<typeof fixture>)=>{(x.receipts[4]!.result as any).details[0].version=1;},
  ]) {const input=fixture();mutate(input);assert.equal(auditQaReceipts(input).status,'unverified');}
});
test('receipt audit cannot infer a pass from absent runtime evidence',()=>{
  const result=auditQaReceipts({receipts:[],decisions:[],candidatePath:'src/range-total.mjs',testPath:'qa/range-total.test.mjs',candidateASha256:'a'.repeat(64),currentArtifacts:[]});
  assert.equal(result.status,'unverified');
  assert.deepEqual(result.evidenceIds,[]);
});


test('accepted checkpoint matcher authenticates QA before queue without claiming complete handoff',()=>{
  const input=fixture(); input.receipts=input.receipts.filter(r=>r.toolName!=='request_github_delivery');
  const result=auditAcceptedQaReceipts(input);
  assert.equal(result.status,'verified'); assert.equal(result.evidenceIds.length,7);
  assert.equal(auditQaReceipts(input).status,'unverified');
  input.boardEvents=input.boardEvents.filter(e=>e.type!=='work.accepted');
  assert.equal(auditAcceptedQaReceipts(input).status,'unverified');
});

test('accepted checkpoint refuses an already queued prior chain and changed QA test',()=>{
  assert.equal(auditAcceptedQaReceipts(fixture()).status,'unverified');
  const input=fixture();input.receipts=input.receipts.filter(r=>r.toolName!=='request_github_delivery');
  input.receipts[6]!.privateFilesBefore![1]!.sha256='f'.repeat(64);
  assert.equal(auditAcceptedQaReceipts(input).status,'unverified');
});


test('read-only checkpoint authenticates saved synthetic chain and refuses changed source or ambiguous ordering',t=>{
  const root=mkdtempSync(join(tmpdir(),'checkpoint-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const input=fixture();input.receipts=input.receipts.filter(r=>r.toolName!=='request_github_delivery');
  const content='synthetic candidate B';const sha=createHash('sha256').update(content).digest('hex');
  let encoded=JSON.stringify(input).replaceAll('a'.repeat(64),createHash('sha256').update(HANDOFF_FIXTURE.content).digest('hex')).replaceAll('b'.repeat(64),sha);
  input.receipts.forEach(r=>encoded=encoded.replaceAll('"'+r.id+'"','"tool-'+randomUUID()+'"'));
  const saved=JSON.parse(encoded) as ReturnType<typeof fixture>;
  for(let i=0;i<saved.receipts.length;i++)saved.receipts[i]!.observedAt=new Date(Date.UTC(2026,0,1,0,0,i)).toISOString();
  const artifact=(saved.receipts[4]!.result as {details:{bytes:number}[]}).details[0]!;artifact.bytes=Buffer.byteLength(content);
  for(const r of saved.receipts)for(const f of r.publishedBefore??[])if(f.sha256===sha)f.bytes=artifact.bytes;
  const current={...(saved.currentArtifacts[0]!),bytes:artifact.bytes};
  saved.boardEvents=[
    {sequence:1,type:'model.returned',detail:{taskId:'dev-a',agentId:'dev',mode:'work'}},
    {sequence:2,type:'model.returned',detail:{taskId:'qa-a',agentId:'qa',mode:'review'}},
    {sequence:3,type:'review.decision',detail:saved.decisions[0]},
    {sequence:4,type:'model.returned',detail:{taskId:'dev-b',agentId:'dev',mode:'work'}},
    {sequence:5,type:'model.returned',detail:{taskId:'qa-b',agentId:'qa',mode:'review'}},
    {sequence:6,type:'review.decision',detail:saved.decisions[1]},
    {sequence:7,type:'work.accepted',detail:{orderId:'order',evidence:{files:[current]}}},
  ] as typeof saved.boardEvents;
  const save=(path:string,value:unknown)=>writeFileSync(join(root,path),JSON.stringify(value));
  for(const folder of ['evidence','controller/task-1','collaboration/versions'])mkdirSync(join(root,folder),{recursive:true});
  save('session-state.json',{kind:'bounded-development-handoff-session',protocol:'live-human',phase:'dev',scenarioId:'software',pack:{id:HANDOFF_PACK_ID},state:'settled',attemptId:'synthetic',directory:root});
  save('controller/task-1/board.json',{decisions:saved.boardEvents});save('collaboration/registry.json',{artifacts:[current]});
  saved.receipts.forEach(r=>save('evidence/'+r.id+'.json',r));
  writeFileSync(join(root,'collaboration/versions',sha+'.txt'),content);
  const checkpoint=loadAcceptedHandoffCheckpoint(root);assert.equal(checkpoint.content,content);assert.equal(checkpoint.historicalReceiptIds.length,7);
  assert.equal(auditRecoveredHandoffDelivery(checkpoint,root).verified,false);
  writeFileSync(join(root,'collaboration/versions',sha+'.txt'),'tampered');assert.throws(()=>loadAcceptedHandoffCheckpoint(root),/source bytes changed/);
  writeFileSync(join(root,'collaboration/versions',sha+'.txt'),content);
  saved.receipts[1]!.observedAt=saved.receipts[0]!.observedAt;save('evidence/'+saved.receipts[1]!.id+'.json',saved.receipts[1]);assert.throws(()=>loadAcceptedHandoffCheckpoint(root),/Ambiguous receipt time/);
});
