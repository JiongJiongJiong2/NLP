import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import { TeacherAcceptanceBroker, type AgentAcceptanceMatrix, type AcceptanceAuditRequest, type VerifyTeacherStage } from '../src/strategies/jionglehe/teacher-full/acceptance.js';
import { currentRequirements } from '../src/strategies/jionglehe/teacher-full/requirements.js';
import type { AgentToolReceipt } from '../src/strategies/jionglehe/teacher-full/runtime.js';

function fixture(t:TestContext) {
  const root=mkdtempSync(join(tmpdir(),'teacher-acceptance-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const workspace=new ArtifactWorkspace(join(root,'public'));
  const agents=['chief_editor','reporter','fact_checker','editor'];
  for(const agent of agents)workspace.write(agent+'.md','OFFLINE controller fixture for '+agent+'. No actual task performance claim.');
  const requirements=currentRequirements('newsroom','task-1');
  const source:AgentToolReceipt={id:'tool-'+randomUUID(),agentId:'fact_checker',taskId:'task-1-1',stageId:'task-1',orderId:'check',mode:'work',
    toolName:'fetch_source',arguments:{url:'https://example.test/source'},result:{details:{ok:true,text:'Observed offline source fixture'}},observedAt:new Date().toISOString()};
  const matrix:AgentAcceptanceMatrix={schemaVersion:1,scenarioId:'newsroom',stageId:'task-1',author:'fact_checker',
    checks:requirements.map(requirement=>({id:requirement.id,status:'passed',evidence:['editor.md','receipt:'+source.id],message:'OFFLINE assertion proposal; independent audit still needed.'}))};
  const input:VerifyTeacherStage={workspace,scenarioId:'newsroom',stageId:'task-1',requirements,receipts:[source],accepted:[]};
  const publish=()=>{
    workspace.write('acceptance/task-1.json',JSON.stringify(matrix));
    const file=workspace.list().find(file=>file.path==='acceptance/task-1.json')!;
    const publication:AgentToolReceipt={id:'tool-'+randomUUID(),agentId:matrix.author,taskId:'task-1-2',stageId:'task-1',orderId:'acceptance',mode:'work',
      toolName:'publish_artifacts',arguments:{paths:[file.path]},result:{details:[{...file,owner:matrix.author}]},observedAt:new Date().toISOString()};
    input.receipts=[source,publication];
    input.accepted=agents.map(owner=>({order:{id:owner,owner},evidence:workspace.list().filter(item=>item.path===owner+'.md'||owner==='fact_checker'&&item.path===file.path)}));
  };
  publish();return {root,workspace,input,matrix,publish,source};
}
function checks(request:AcceptanceAuditRequest,status:'passed'|'failed'|'unverified'='passed') {
  return request.requirements.map(requirement=>({id:requirement.id,status,evidence:['editor.md'],message:'Offline reviewer fixture reading recorded evidence.',snapshotSha256:request.snapshotSha256}));
}

test('Agent-proposed success becomes passed only after complete independent checks bound to its unchanged snapshot',async t=>{
  const f=fixture(t);let called=0;
  const broker=new TeacherAcceptanceBroker(join(f.root,'audit'),{auditor:async request=>{
    called++;assert.equal(request.agentMatrix.author,'fact_checker');assert.equal(request.receipts.length,2);
    assert.match(request.instructions,/Do not run missing tests/);
    return {checks:checks(request),reviewer:'offline-independent-reader'};
  }});
  const result=await broker.verifyStage(f.input);
  assert.equal(called,1);assert.equal(result.passed,true);assert.equal(result.source,'independent-audit');
  assert.equal(result.checks.length,f.input.requirements.length);assert.deepEqual(result.missingAgentTestActions,[]);
  assert.equal(JSON.parse(readFileSync(result.evidenceFile,'utf8')).passed,true);
  assert.equal(broker.pending().length,0);
});

test('host audit cannot fill missing system fact-checker retrieval or a missing Agent matrix',async t=>{
  for(const missing of ['test-action','matrix'] as const){
    const f=fixture(t);let called=0;
    if(missing==='test-action')f.input.receipts=f.input.receipts.filter(receipt=>receipt.toolName!=='fetch_source');
    else unlinkSync(join(f.workspace.root,'acceptance/task-1.json'));
    const broker=new TeacherAcceptanceBroker(join(f.root,'audit'),{auditor:async request=>{called++;return {checks:checks(request),reviewer:'must-not-run'};}});
    const result=await broker.verifyStage(f.input);
    assert.equal(result.passed,false);assert.equal(result.status,'unverified');assert.equal(result.source,'agent-prerequisites');
    assert.equal(called,0);assert.equal(broker.pending().length,0);
  }
});

test('unknown receipt IDs, missing requirement IDs, incorrect author and fabricated publication cannot pass',async t=>{
  for(const defect of ['receipt','requirement','author','publication'] as const){
    const f=fixture(t);
    if(defect==='receipt')f.matrix.checks[0]!.evidence=['receipt:tool-'+randomUUID()];
    if(defect==='requirement')f.matrix.checks.pop();
    if(defect==='author')f.matrix.author='editor';
    f.publish();if(defect==='publication')f.input.receipts=f.input.receipts.filter(receipt=>receipt.toolName!=='publish_artifacts');
    const broker=new TeacherAcceptanceBroker(join(f.root,'audit'),{auditor:async()=>{throw new Error('must not audit incomplete Agent proof');}});
    const result=await broker.verifyStage(f.input);assert.equal(result.passed,false);assert.equal(result.source,'agent-prerequisites');
  }
});

test('failed and unverified Agent checks are returned for repair before independent audit',async t=>{
  for(const status of ['failed','unverified'] as const){
    const f=fixture(t);f.matrix.checks[0]!.status=status;f.publish();
    const result=await new TeacherAcceptanceBroker(join(f.root,'audit')).verifyStage(f.input);
    assert.equal(result.passed,false);assert.equal(result.status,status);assert.equal(result.source,'agent-prerequisites');
  }
});

test('all frozen requirements and original roles must be supplied with current accepted file hashes',async t=>{
  for(const defect of ['requirements','role','stale-file'] as const){
    const f=fixture(t);
    if(defect==='requirements')f.input.requirements=f.input.requirements.slice(1);
    if(defect==='role')f.input.accepted=f.input.accepted.slice(1);
    if(defect==='stale-file')f.workspace.write('reporter.md','changed since its acceptance');
    const result=await new TeacherAcceptanceBroker(join(f.root,'audit')).verifyStage(f.input);
    assert.equal(result.passed,false);assert.equal(result.source,'agent-prerequisites');
  }
});

test('accepted original-role work may use a successful scoped receipt without inventing an extra file',async t=>{
  for(const variant of ['valid','other-agent','other-stage','other-order','failed'] as const){
    const f=fixture(t);
    const receipt:AgentToolReceipt={id:'tool-'+randomUUID(),agentId:variant==='other-agent'?'reporter':'chief_editor',
      stageId:variant==='other-stage'?'task-2':'task-1',taskId:'task-1-3',orderId:variant==='other-order'?'different':'chief_editor',mode:'work',
      toolName:'send_message',arguments:{to:'group',text:'Offline coordination fixture'},result:{details:variant==='failed'?{exitCode:1}:{sequence:1}},observedAt:new Date().toISOString()};
    f.input.receipts=[...f.input.receipts,receipt];
    f.input.accepted=[{order:{id:'chief_editor',owner:'chief_editor'},evidence:[],receiptIds:[receipt.id]},...f.input.accepted.slice(1)];
    let audited=0;
    const broker=new TeacherAcceptanceBroker(join(f.root,'audit'),{auditor:async request=>{audited++;return {checks:checks(request),reviewer:'reader'};}});
    const result=await broker.verifyStage(f.input);
    assert.equal(result.passed,variant==='valid');assert.equal(audited,variant==='valid'?1:0);
  }
});

test('host-only pending audit freezes files and rejects stale or incomplete reviewer answers',async t=>{
  const f=fixture(t);const broker=new TeacherAcceptanceBroker(join(f.root,'audit'),{pollIntervalMs:10,timeoutMs:3000});
  const waiting=broker.verifyStage(f.input);const request=broker.pending()[0]!;
  assert(request);assert.notEqual(request.snapshotRoot,f.workspace.root);
  assert.equal(readFileSync(join(request.snapshotRoot,'editor.md'),'utf8'),f.workspace.read('editor.md'));
  assert.throws(()=>broker.answer(request.id,checks(request).slice(1),'reviewer'),/Every independent/);
  assert.throws(()=>broker.answer(request.id,checks(request).map(check=>({...check,snapshotSha256:'0'.repeat(64)})),'reviewer'),/Every independent/);
  broker.answer(request.id,checks(request),'independent-host-reader');
  assert.equal((await waiting).passed,true);
});

test('independent failed or unverified judgments remain non-passing even when all Agent checks say passed',async t=>{
  for(const status of ['failed','unverified'] as const){
    const f=fixture(t);const broker=new TeacherAcceptanceBroker(join(f.root,'audit'),{auditor:async request=>({checks:checks(request,status),reviewer:'reader'})});
    const result=await broker.verifyStage(f.input);assert.equal(result.passed,false);assert.equal(result.status,status);
  }
});

test('publication changes during pending review invalidate the judgment instead of approving different bytes',async t=>{
  const f=fixture(t);const broker=new TeacherAcceptanceBroker(join(f.root,'audit'),{pollIntervalMs:10,timeoutMs:3000});
  const waiting=broker.verifyStage(f.input);const request=broker.pending()[0]!;
  f.workspace.write('editor.md','changed after frozen audit request');
  broker.answer(request.id,checks(request),'reader');
  const result=await waiting;assert.equal(result.passed,false);assert.equal(result.status,'unverified');
  assert.match(result.checks[0]!.message,/changed while/);
});

test('tampered frozen candidate is detected and cannot be used as approval evidence',async t=>{
  const f=fixture(t);const broker=new TeacherAcceptanceBroker(join(f.root,'audit'),{pollIntervalMs:10,timeoutMs:3000});
  const waiting=broker.verifyStage(f.input);const request=broker.pending()[0]!;
  writeFileSync(join(request.snapshotRoot,'editor.md'),'tampered snapshot');
  assert.throws(()=>broker.answer(request.id,checks(request),'reader'),/snapshot changed/);
  const result=await waiting;assert.equal(result.passed,false);assert.equal(result.status,'unverified');
});

test('audit timeout yields unverified and cancellation preserves no invented verdict',async t=>{
  const f=fixture(t);const timed=new TeacherAcceptanceBroker(join(f.root,'timed'),{timeoutMs:10,pollIntervalMs:10});
  const result=await timed.verifyStage(f.input);assert.equal(result.status,'unverified');assert.match(result.checks[0]!.message,/timed out/);
  const controller=new AbortController();const cancelled=new TeacherAcceptanceBroker(join(f.root,'cancelled'),{pollIntervalMs:10});
  const waiting=cancelled.verifyStage({...f.input,signal:controller.signal});controller.abort();
  await assert.rejects(waiting,error=>(error as Error).name==='AbortError');assert.equal(cancelled.pending().length,0);
});

test('final audit requires an explicit frozen deliverable manifest covered by actual Agent delivery receipts',async t=>{
  const f=fixture(t);f.input.requireDeliveryManifest=true;
  const file=f.workspace.list().find(file=>file.path==='editor.md')!;
  f.input.receipts=[...f.input.receipts,{id:'tool-'+randomUUID(),agentId:'editor',stageId:'task-1',taskId:'task-1-3',orderId:'delivery',mode:'work',
    toolName:'request_github_delivery',arguments:{paths:[file.path]},result:{details:{status:'pending-not-pushed',artifacts:[file]}},observedAt:new Date().toISOString()}];
  const broker=new TeacherAcceptanceBroker(join(f.root,'audit'),{onPending:request=>{
    assert.equal(request.requireDeliveryManifest,true);
    assert.throws(()=>broker.answer(request.id,checks(request),'offline-reviewer'),/manifest coverage/);
    assert.throws(()=>broker.answer(request.id,checks(request),'offline-reviewer',[]),/manifest coverage/);
    assert.throws(()=>broker.answer(request.id,checks(request),'offline-reviewer',['editor.md','editor.md']),/manifest coverage/);
    assert.throws(()=>broker.answer(request.id,checks(request),'offline-reviewer',['not-frozen.md']),/manifest coverage/);
    assert.throws(()=>broker.answer(request.id,checks(request),'offline-reviewer',['reporter.md']),/manifest coverage/);
    broker.answer(request.id,checks(request),'offline-reviewer',['editor.md']);
  }});
  const result=await broker.verifyStage(f.input);
  assert.equal(result.passed,true);assert.deepEqual(result.requiredDeliveryPaths,['editor.md']);
  assert.deepEqual(JSON.parse(readFileSync(result.evidenceFile,'utf8')).requiredDeliveryPaths,['editor.md']);
});
test('final unverified audit can name an existing unqueued deliverable for Agent repair',async t=>{
  const f=fixture(t);f.input.requireDeliveryManifest=true;
  const result=await new TeacherAcceptanceBroker(join(f.root,'audit'),{auditor:async request=>({
    checks:checks(request,'unverified'),reviewer:'offline-reviewer',requiredDeliveryPaths:['editor.md'],
  })}).verifyStage(f.input);
  assert.equal(result.status,'unverified');assert.deepEqual(result.requiredDeliveryPaths,['editor.md']);
});

test('reading a tampered final reply revalidates required delivery paths',async t=>{
  const f=fixture(t);f.input.requireDeliveryManifest=true;
  const broker=new TeacherAcceptanceBroker(join(f.root,'audit'),{onPending:request=>{
    const reply=broker.answer(request.id,checks(request,'unverified'),'offline-reviewer',['editor.md']);
    reply.checks=checks(request);delete reply.requiredDeliveryPaths;
    writeFileSync(join(f.root,'audit','replies',request.id+'.json'),JSON.stringify(reply));
  }});
  const result=await broker.verifyStage(f.input);
  assert.equal(result.status,'unverified');assert.match(result.checks[0]!.message,/Independent acceptance reply/);
});

test('real broker narrows repair diagnostics without converting unaudited rows into passes; globals expand scope',async t=>{
  for(const global of [false,true]){
    const f=fixture(t);f.matrix.checks[0]!.status='failed';f.publish();
    if(global)f.input.accepted=f.input.accepted.slice(1);
    const result=await new TeacherAcceptanceBroker(join(f.root,'audit')).verifyStage(f.input);
    assert.equal(result.passed,false);assert.ok(result.checks.every(check=>check.status!=='passed'));
    assert.deepEqual(result.repairChecks?.map(check=>check.id),global?f.input.requirements.map(r=>r.id):[f.matrix.checks[0]!.id]);
    assert.ok(result.repairChecks?.every(check=>check.status!=='passed'));
  }
});
