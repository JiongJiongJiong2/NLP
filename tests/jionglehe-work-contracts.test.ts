import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { attachWorkContracts, auditQaFollowup, authenticatedQaHistoryReceiptIds, renderWorkContractOrder, workContractContext, type QaFollowupInput } from '../src/strategies/jionglehe/teacher-full/work-contracts.js';
import type { QaReviewDecision } from '../src/strategies/jionglehe/teacher-full/qa-receipt-audit.js';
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

test('repeated unchanged cross-role optional history stays rejected until QA removes it and republishes',()=>{
  const f=fixture();
  const release={...structuredClone(f.input.receipts[0]!),id:'release-observation',agentId:'release',mode:'work' as const,orderId:'release-order',result:{details:{exitCode:0,timedOut:false}}};
  (f.input.receipts as AgentToolReceipt[]).splice(2,0,release);
  f.matrix.history.push({evidence:['receipt:release-observation'],message:'QA-authored optional release observation'});
  f.publish();
  const before=structuredClone({input:f.input,matrix:f.matrix});
  const first=auditQaFollowup(f.input),second=auditQaFollowup(f.input);
  assert.equal(first.status,'unverified');
  assert.match(first.message,/not an authenticated earlier chain receipt/);
  assert.deepEqual(second,first);
  assert.deepEqual({input:f.input,matrix:f.matrix},before,'auditing never edits agent evidence');
  f.matrix.history.pop();f.publish();
  assert.equal(auditQaFollowup(f.input).status,'verified');
  const withoutCurrent={...f.input,receipts:f.input.receipts.filter(r=>r.id!=='current')};
  assert.equal(auditQaFollowup(withoutCurrent).status,'unverified','removing optional history cannot replace current successful QA execution');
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

test('real-history scalar evidence shape and labelled arrays are compatible without relaxing current checks',()=>{
  const f=fixture();
  (f.matrix.history as unknown[])[0]={evidence:'receipt:original-failure',message:'Historical intentional failure'};
  f.publish();assert.equal(auditQaFollowup(f.input).status,'verified');
  for(const bad of [42,null,[],['receipt:accepted',42],{id:'accepted'}]) {
    const g=fixture();(g.matrix.history as unknown[])[0]={evidence:bad,message:'Earlier observations'};g.publish();
    const result=auditQaFollowup(g.input);assert.equal(result.status,'unverified');
    assert.match(result.message,/matrix\.history\[0\]\.evidence.*string.*array.*republish/);
  }
  const g=fixture();(g.matrix.checks[0] as any).evidence='receipt:current';g.publish();
  assert.equal(auditQaFollowup(g.input).status,'unverified');
});

function messageHistoryFixture() {
  const f=fixture(), receipts=f.input.receipts as AgentToolReceipt[];
  const failure=receipts[0]!,pass=receipts[1]!;
  const message=(id:string,taskId:string):AgentToolReceipt=>({id,taskId,agentId:'qa',stageId:'task-1',orderId:'producer',mode:'review',
    toolName:'send_message',arguments:{to:'dev',text:'Synthetic observed review decision'},observedAt:'2026-11-19T00:00:00Z',
    result:{details:{from:'qa',to:'dev',text:'Synthetic observed review decision',sequence:1}}});
  const reviseMessage=message('revise-message',failure.taskId),acceptMessage=message('accept-message',pass.taskId);
  receipts.splice(1,0,reviseMessage);receipts.splice(3,0,acceptMessage);
  const decisions:QaReviewDecision[]=[{taskId:failure.taskId,orderId:'producer',stageId:'task-1',owner:'dev',reviewer:'qa',verdict:'revise',receiptIds:[failure.id,reviseMessage.id]},
    {taskId:pass.taskId,orderId:'producer',stageId:'task-1',owner:'dev',reviewer:'qa',verdict:'accept',receiptIds:[pass.id,acceptMessage.id]}];
  const chain=['publication-a','import-a','script',failure.id,'publication-b','import-b',pass.id,'delivery'];
  (f.matrix.history as unknown[]).push({evidence:'receipt:revise-message',message:'Historical revise message'}, {evidence:'receipt:accept-message',message:'Historical accept message after retest'});
  f.publish();
  f.input.allowedHistoricalReceiptIds=authenticatedQaHistoryReceiptIds(receipts,decisions,chain);
  return {...f,decisions,chain,reviseMessage,acceptMessage};
}
test('matched native QA review messages extend authenticated history, including accept message after passing retest',()=>{
  const f=messageHistoryFixture();
  assert.ok(f.input.allowedHistoricalReceiptIds!.includes('revise-message'));
  assert.ok(f.input.allowedHistoricalReceiptIds!.includes('accept-message'));
  assert.equal(auditQaFollowup(f.input).status,'verified');
});
test('fabricated, unrelated, failed, wrong-recipient or unmatched QA messages cannot become historical evidence',()=>{
  for(const mutate of [
    (f:ReturnType<typeof messageHistoryFixture>)=>{f.acceptMessage.orderId='unrelated';},
    (f:ReturnType<typeof messageHistoryFixture>)=>{f.acceptMessage.stageId='task-2';},
    (f:ReturnType<typeof messageHistoryFixture>)=>{f.acceptMessage.taskId='another-turn';},
    (f:ReturnType<typeof messageHistoryFixture>)=>{f.acceptMessage.mode='work';},
    (f:ReturnType<typeof messageHistoryFixture>)=>{f.acceptMessage.agentId='lead';},
    (f:ReturnType<typeof messageHistoryFixture>)=>{f.acceptMessage.error='send failed';},
    (f:ReturnType<typeof messageHistoryFixture>)=>{(f.acceptMessage.arguments as any).to='group';},
    (f:ReturnType<typeof messageHistoryFixture>)=>{(f.acceptMessage.result as any).details.text='different';},
    (f:ReturnType<typeof messageHistoryFixture>)=>{f.decisions[1]!.receiptIds=['accepted'];},
    (f:ReturnType<typeof messageHistoryFixture>)=>{f.decisions[0]!.receiptIds=[];},
  ]) {
    const f=messageHistoryFixture();mutate(f);
    f.input.allowedHistoricalReceiptIds=authenticatedQaHistoryReceiptIds(f.input.receipts,f.decisions,f.chain);
    assert.equal(auditQaFollowup(f.input).status,'unverified');
  }
});

function reviewObservationFixture(toolName='sandbox_list') {
  const f=messageHistoryFixture();
  const observation:AgentToolReceipt={id:'observed-review-tool',taskId:f.decisions[1]!.taskId,agentId:'qa',stageId:'task-1',orderId:'producer',mode:'review',toolName,
    arguments:{},result:toolName==='sandbox_exec'?{details:{exitCode:1,timedOut:false}}:{details:[{path:'qa/synthetic.test.mjs',bytes:23,sha256:'c'.repeat(64)}]},observedAt:'2026-11-19T00:00:00Z'};
  const receipts=f.input.receipts as AgentToolReceipt[];
  receipts.splice(receipts.findIndex(r=>r.id==='current'),0,observation);
  f.decisions[1]!.receiptIds=[...f.decisions[1]!.receiptIds,observation.id];
  f.matrix.history.push({evidence:[observation.id].map(id=>'receipt:'+id),message:'Historical observed tool result, not current execution'});
  f.publish();
  f.input.allowedHistoricalReceiptIds=authenticatedQaHistoryReceiptIds(receipts,f.decisions,f.chain);
  return {...f,observation};
}
test('genuine linked QA review listings, reads and test-failure observations are valid history only',()=>{
  for(const name of ['sandbox_list','sandbox_read','list_team_artifacts','sandbox_exec']) {
    const f=reviewObservationFixture(name);
    const result=auditQaFollowup(f.input);
    assert.equal(result.status,'verified');
    assert.ok(!result.evidenceIds.includes(f.observation.id));
    assert.ok('historicalObservations' in result);
    const observed=result.historicalObservations!.find(o=>o.receiptId===f.observation.id)!;
    assert.equal(observed.toolName,name);assert.equal(observed.scope,'history-only-observation');assert.equal(observed.narrativeValidated,false);
    if(name==='sandbox_exec')assert.equal(observed.exitCode,1);
    f.input.submittedReceiptIds=[f.observation.id];
    assert.equal(auditQaFollowup(f.input).status,'unverified');
  }
});
test('unlinked, cross-role, cross-order and failed tool records cannot be admitted by historical narrative',()=>{
  for(const mutate of [
    (f:ReturnType<typeof reviewObservationFixture>)=>{f.observation.agentId='dev';},
    (f:ReturnType<typeof reviewObservationFixture>)=>{f.observation.stageId='task-2';},
    (f:ReturnType<typeof reviewObservationFixture>)=>{f.observation.orderId='other-dev-order';},
    (f:ReturnType<typeof reviewObservationFixture>)=>{f.observation.taskId='another-review';},
    (f:ReturnType<typeof reviewObservationFixture>)=>{f.observation.mode='work';},
    (f:ReturnType<typeof reviewObservationFixture>)=>{f.observation.error='tool invocation failed';},
    (f:ReturnType<typeof reviewObservationFixture>)=>{f.observation.result={isError:true,details:[]};},
    (f:ReturnType<typeof reviewObservationFixture>)=>{f.observation.result=undefined;},
    (f:ReturnType<typeof reviewObservationFixture>)=>{f.decisions[1]!.receiptIds=f.decisions[1]!.receiptIds.filter(id=>id!==f.observation.id);},
    (f:ReturnType<typeof reviewObservationFixture>)=>{f.input.receipts=f.input.receipts.filter(r=>r.id!==f.observation.id);},
  ]) {
    const f=reviewObservationFixture();mutate(f);
    f.input.allowedHistoricalReceiptIds=authenticatedQaHistoryReceiptIds(f.input.receipts,f.decisions,f.chain);
    assert.equal(auditQaFollowup(f.input).status,'unverified');
  }
  const f=reviewObservationFixture();
  f.matrix.checks[0]!.evidence.push('receipt:'+f.observation.id);f.publish();
  assert.equal(auditQaFollowup(f.input).status,'unverified');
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
  assert.deepEqual(output,before);
  assert.deepEqual(output.orders.map(o=>[o.id,o.goal,o.dependsOn]),input.orders.map(o=>[o.id,o.goal,o.dependsOn]));
  output.orders[0]!.dependsOn.push('changed');assert.deepEqual(input,before);
});

test('duplicate historical A/B plan goal remains board provenance while QA work, reviewer and helper receive final-B duty',()=>{
  const original=plan();
  const qa=original.orders[2]!;
  qa.goal='Privately import exact A, author qa/range-total.test.mjs, execute with fixed argv/cwd, return revise on observed failure without editing production source; on review turn import exact B and rerun the identical unmodified test; publish acceptance/task-1.json with current-order evidence for every requirement.';
  qa.acceptance='Recorded import versions/receipts for A and B, identical argv/cwd and unchanged test contents across both runs, revise decision on A failure, pass on B, and published acceptance/task-1.json with actual check evidence.';
  const recorded=structuredClone(original);
  const validated=attachWorkContracts(original);
  for(const mode of ['work','review','help'] as const) {
    const rendered=renderWorkContractOrder(validated.orders[2]!,mode,'task-1');
    assert.equal(rendered.roleContract?.kind,'final-qa-current-candidate');
    assert.equal(rendered.roleContract?.reportPath,'acceptance/task-1.json');
    assert.match(rendered.order.goal,/accepted current B/);
    assert.match(rendered.order.acceptance,/unchanged independently authored private test on exact accepted B with identical argv and cwd in this order/);
    assert.match(rendered.order.acceptance,/submit_work\(\{qaReport:/);
    assert.match(rendered.order.acceptance,/Choose status yourself from observed evidence/);
    assert.ok(!JSON.stringify(rendered).includes('Privately import exact A'));
    assert.ok(!JSON.stringify(rendered).includes('return revise on observed failure'));
    assert.deepEqual(rendered.sourcePlanOrder,{purpose:'original-plan-provenance-only',operative:false,orderId:qa.id});
    assert.deepEqual([rendered.order.id,rendered.order.owner,rendered.order.reviewer,rendered.order.dependsOn],[qa.id,qa.owner,qa.reviewer,qa.dependsOn]);
    const context=workContractContext(rendered.order,mode,{stageId:'task-1'});
    assert.ok(!('acceptedExecution' in context) || context.acceptedExecution===undefined);
    assert.ok(!JSON.stringify(context).includes('qa/range-total.test.mjs'));
  }
  assert.deepEqual(original,recorded);
  assert.deepEqual(validated,recorded);
  for(const order of original.orders.filter(o=>o.owner!=='qa')) {
    for(const mode of ['work','review','help'] as const) {
      const rendered=renderWorkContractOrder(order,mode,'task-1').order;
      assert.deepEqual({...rendered,acceptance:order.acceptance},order);
      assert.ok(rendered.acceptance.startsWith(order.acceptance));
    }
  }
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
