import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { attachWorkContracts, auditQaFollowup, type QaFollowupInput } from '../src/strategies/jionglehe/teacher-full/work-contracts.js';
import type { AgentToolReceipt } from '../src/strategies/jionglehe/teacher-full/runtime.js';
import type { Plan } from '../src/strategies/jionglehe/protocol.js';

// Invented plumbing evidence only: no teacher-task implementation or tests are executed.
function fixture() {
  const file = {path:'src/synthetic.mjs',sha256:'b'.repeat(64),bytes:12,version:2,publicationId:'synthetic-b',owner:'dev'};
  const script = {path:'qa/synthetic.test.mjs',sha256:'c'.repeat(64),bytes:23};
  const receipts: AgentToolReceipt[] = [];
  const add = (id: string, mode: 'work'|'review', toolName: string, result: unknown) => {
    const receipt: AgentToolReceipt = {id,mode,toolName,result,agentId:'qa',taskId:id+'-task',stageId:'task-1',
      orderId:mode==='review'?'producer':'verification',observedAt:'2026-11-19T00:00:00Z',
      arguments:{argv:['node','--test',script.path]},publishedBefore:[structuredClone(file)],privateFilesBefore:[structuredClone(file),structuredClone(script)]};
    receipts.push(receipt); return receipt;
  };
  add('original-failure','review','sandbox_exec',{details:{exitCode:1,timedOut:false}});
  add('accepted','review','sandbox_exec',{details:{exitCode:0,timedOut:false}});
  add('current','work','sandbox_exec',{details:{exitCode:0,timedOut:false}});
  const reportPath='acceptance/task-1.json';
  const matrix={schemaVersion:1,scenarioId:'software',stageId:'task-1',author:'qa',
    checks:[{id:'private-qa-repair-retest',status:'passed',evidence:['receipt:current'],message:'Synthetic current observations'}],
    history:[{evidence:['receipt:original-failure','receipt:accepted'],message:'Earlier review observations only'}]};
  const input: QaFollowupInput = {receipts,stageId:'task-1',orderId:'verification',qaAgentId:'qa',acceptedReceiptId:'accepted',
    candidatePath:file.path,testPath:script.path,submittedReceiptIds:['current'],currentArtifacts:[structuredClone(file)],reportPath,
    allowedHistoricalReceiptIds:['original-failure','accepted']};
  function publish() {
    const content=JSON.stringify(matrix);
    input.reportContent=content;
    const report={path:reportPath,sha256:createHash('sha256').update(content).digest('hex'),bytes:Buffer.byteLength(content),
      owner:'qa',version:1,publicationId:'matrix-publication'};
    const previous=receipts.findIndex(r=>r.id==='report');
    if(previous>=0)receipts.splice(previous,1);
    add('report','work','publish_artifacts',{details:[report]});
    input.currentArtifacts=[structuredClone(file),structuredClone(report)];
  }
  publish();
  return {input,matrix,publish};
}

test('current submitted QA action and exact owned matrix authenticate synthetic provenance only',()=>{
  const {input}=fixture();
  assert.deepEqual(auditQaFollowup(input).evidenceIds,['current','report']);
  assert.equal(auditQaFollowup(input).status,'verified');
});

test('historical accepted review cannot substitute for current submitted work',()=>{
  for(const mutate of [
    (x:QaFollowupInput)=>{x.submittedReceiptIds=['accepted'];},
    (x:QaFollowupInput)=>{x.receipts=x.receipts.filter(r=>r.id!=='current');},
    (x:QaFollowupInput)=>{x.receipts=x.receipts.map(r=>r.id==='current'?{...r,orderId:'different'}:r);},
    (x:QaFollowupInput)=>{x.receipts=x.receipts.map(r=>r.id==='current'?{...r,stageId:'task-2'}:r);},
    (x:QaFollowupInput)=>{x.receipts=x.receipts.map(r=>r.id==='current'?{...r,agentId:'lead'}:r);},
    (x:QaFollowupInput)=>{x.receipts=x.receipts.map(r=>r.id==='current'?{...r,mode:'help'}:r);},
    (x:QaFollowupInput)=>{x.receipts=[...x.receipts,x.receipts[2]!];},
  ]) {const {input}=fixture();mutate(input);assert.equal(auditQaFollowup(input).status,'unverified');}
});

test('current command, successful result, exact private source/test and publication identity must match',()=>{
  for(const mutate of [
    (r:AgentToolReceipt)=>{r.arguments={argv:['node','qa/synthetic.test.mjs']};},
    (r:AgentToolReceipt)=>{r.arguments={argv:['node','--test','qa/synthetic.test.mjs'],cwd:'elsewhere'};},
    (r:AgentToolReceipt)=>{r.result={details:{exitCode:1,timedOut:false}};},
    (r:AgentToolReceipt)=>{r.result={details:{exitCode:0,timedOut:true}};},
    (r:AgentToolReceipt)=>{r.result=undefined;},
    (r:AgentToolReceipt)=>{r.result={isError:true,details:{exitCode:0,timedOut:false}};},
    (r:AgentToolReceipt)=>{r.privateFilesBefore![0]!.sha256='d'.repeat(64);},
    (r:AgentToolReceipt)=>{r.privateFilesBefore![1]!.sha256='d'.repeat(64);},
    (r:AgentToolReceipt)=>{r.privateFilesBefore![1]!.bytes++;},
    (r:AgentToolReceipt)=>{(r.publishedBefore![0] as any).publicationId='same-bytes-republished';},
  ]) {const {input}=fixture();mutate(input.receipts[2]!);assert.equal(auditQaFollowup(input).status,'unverified');}
  const {input}=fixture();(input.currentArtifacts[0] as any).publicationId='later-identical-publication';
  assert.equal(auditQaFollowup(input).status,'unverified');
});

test('matrix schema, exact content and fresh matching passed requirement are mandatory',()=>{
  for(const mutate of [
    (m:ReturnType<typeof fixture>['matrix'])=>{m.author='lead';},
    (m:ReturnType<typeof fixture>['matrix'])=>{m.stageId='task-2';},
    (m:ReturnType<typeof fixture>['matrix'])=>{m.schemaVersion=2;},
    (m:ReturnType<typeof fixture>['matrix'])=>{m.checks[0]!.status='unverified';},
    (m:ReturnType<typeof fixture>['matrix'])=>{m.checks[0]!.id='other-requirement';},
    (m:ReturnType<typeof fixture>['matrix'])=>{m.checks[0]!.evidence=['receipt:accepted'];},
    (m:ReturnType<typeof fixture>['matrix'])=>{m.checks[0]!.message='';},
    (m:ReturnType<typeof fixture>['matrix'])=>{m.checks.push({...m.checks[0]!});},
  ]) {const f=fixture();mutate(f.matrix);f.publish();assert.equal(auditQaFollowup(f.input).status,'unverified');}
  for(const content of [undefined,'not-json','{}','[]']) {
    const {input}=fixture();input.reportContent=content;assert.equal(auditQaFollowup(input).status,'unverified');
  }
  const {input}=fixture();input.reportContent+=' ';
  assert.equal(auditQaFollowup(input).status,'unverified');
});

test('matrix must come from this QA order after execution and remain the exact latest publication',()=>{
  for(const mutate of [
    (r:AgentToolReceipt)=>{r.orderId='earlier-order';},
    (r:AgentToolReceipt)=>{r.mode='review';},
    (r:AgentToolReceipt)=>{r.agentId='release';},
    (r:AgentToolReceipt)=>{r.error='publish failed';},
    (r:AgentToolReceipt)=>{(r.result as any).details[0].owner='release';},
  ]) {const {input}=fixture();mutate(input.receipts[3]!);assert.equal(auditQaFollowup(input).status,'unverified');}
  const f=fixture();(f.input.currentArtifacts[1] as any).publicationId='later';assert.equal(auditQaFollowup(f.input).status,'unverified');
  const g=fixture();g.input.receipts=[g.input.receipts[0]!,g.input.receipts[1]!,g.input.receipts[3]!,g.input.receipts[2]!];
  assert.equal(auditQaFollowup(g.input).status,'unverified');
});

test('history may cite actual earlier intentional failures but unknown and cross-stage IDs fail closed',()=>{
  const valid=fixture();assert.equal(auditQaFollowup(valid.input).status,'verified');
  for(const id of ['invented','report']) {
    const f=fixture();f.matrix.history[0]!.evidence.push('receipt:'+id);f.publish();assert.equal(auditQaFollowup(f.input).status,'unverified');
  }
  const f=fixture();f.input.receipts[0]!.stageId='task-2';assert.equal(auditQaFollowup(f.input).status,'unverified');
  const g=fixture();g.matrix.checks[0]!.evidence.push('receipt:original-failure');g.publish();assert.equal(auditQaFollowup(g.input).status,'unverified');
  const unrelated=fixture();unrelated.input.allowedHistoricalReceiptIds=['accepted'];assert.equal(auditQaFollowup(unrelated.input).status,'unverified');
});

test('matrix can cite a later matching execution among several valid submitted checks',()=>{
  const f=fixture();
  const later=structuredClone(f.input.receipts[2]!);later.id='later-current';
  (f.input.receipts as AgentToolReceipt[]).splice(3,0,later);
  f.input.submittedReceiptIds=['current','later-current'];
  f.matrix.checks[0]!.evidence=['receipt:later-current'];
  f.publish();
  assert.deepEqual(auditQaFollowup(f.input).evidenceIds,['later-current','report']);
});

function plan():Plan {
  return {summary:'Independently chosen synthetic tasks',orders:[
    {id:'build',owner:'dev',reviewer:'qa',goal:'Invented developer goal',acceptance:'Invented acceptance',dependsOn:[]},
    {id:'release',owner:'release',reviewer:'lead',goal:'Invented release goal',acceptance:'Invented acceptance',dependsOn:['build']},
    {id:'validate',owner:'qa',reviewer:'lead',goal:'Invented QA goal',acceptance:'Invented acceptance',dependsOn:['release']},
    {id:'summarize',owner:'lead',reviewer:'release',goal:'Invented lead goal',acceptance:'Invented acceptance',dependsOn:['validate']},
  ]};
}
test('contract graph preserves model-authored tasks and supports transitive producer dependencies without mutating input',()=>{
  const input=plan(),before=structuredClone(input),output=attachWorkContracts(input);
  assert.deepEqual(input,before);
  assert.deepEqual(output.orders.map(o=>[o.id,o.goal,o.dependsOn]),input.orders.map(o=>[o.id,o.goal,o.dependsOn]));
  output.orders[0]!.dependsOn.push('changed');assert.deepEqual(input,before);
});
test('graph rejects duplicated responsibilities, early QA/lead, invalid reviewers and invalid dependencies',()=>{
  for(const mutate of [
    (p:Plan)=>{p.orders.push({...p.orders[0]!,id:'second-dev'});},
    (p:Plan)=>{p.orders[0]!.reviewer='release';},
    (p:Plan)=>{p.orders[2]!.reviewer='qa';},
    (p:Plan)=>{p.orders[2]!.dependsOn=['build'];},
    (p:Plan)=>{p.orders[1]!.dependsOn=[];p.orders[2]!.dependsOn=['build','release'];},
    (p:Plan)=>{p.orders[3]!.dependsOn=['build'];},
    (p:Plan)=>{p.orders[0]!.dependsOn=['summarize'];},
    (p:Plan)=>{p.orders[0]!.dependsOn=['missing'];},
    (p:Plan)=>{p.orders[1]!.id='build';},
  ]) {const p=plan();mutate(p);assert.throws(()=>attachWorkContracts(p));}
});
test('partial replan validates combined graph and cannot mutate or replace accepted orders',()=>{
  const original=plan(),accepted=original.orders.slice(0,2),before=structuredClone(accepted);
  const replacement={summary:'Replan remaining work',orders:original.orders.slice(2)};
  assert.equal(attachWorkContracts(replacement,accepted).orders.length,2);
  assert.deepEqual(accepted,before);
  assert.throws(()=>attachWorkContracts({...replacement,orders:[accepted[0]!,...replacement.orders]},accepted));
});
