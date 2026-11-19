import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { auditQaPeerInspection, renderWorkContractOrder, workContractContext } from '../src/strategies/jionglehe/teacher-full/work-contracts.js';
import { replayQaFirstSubmission } from '../src/strategies/jionglehe/teacher-full/work-contract-replay.js';
import type { WorkOrder } from '../src/strategies/jionglehe/protocol.js';
import type { AgentToolReceipt } from '../src/strategies/jionglehe/teacher-full/runtime.js';

// Synthetic contract/provenance checks only; no system-agent task accomplishment.
for(const owner of ['release','lead']) test(`${owner} document duty preserves independently planned scope and topology`,()=>{
 const order:WorkOrder={id:`order-${owner}`,owner,reviewer:owner==='lead'?'qa':'lead',goal:'Requested original work',acceptance:'Include separately requested output',dependsOn:['dependency']};
 const before=structuredClone(order);
 assert.deepEqual(renderWorkContractOrder(order,'plan','task-1'),{order:before});
 for(const mode of ['work','review'] as const){
  const rendered=renderWorkContractOrder(order,mode,'task-1');
  assert.deepEqual(order,before);
  assert.equal(rendered.order.id,order.id);assert.equal(rendered.order.owner,owner);
  assert.equal(rendered.order.reviewer,order.reviewer);assert.equal(rendered.order.goal,order.goal);
  assert.deepEqual(rendered.order.dependsOn,order.dependsOn);
  assert.ok(rendered.order.acceptance.startsWith(order.acceptance));
  assert.equal(rendered.roleContract?.kind,'bounded-document-output');
  assert.match(rendered.order.acceptance,/publish your own/);
 }
 const work=workContractContext(order,'work').duties;
 assert.match(work,/publish/);assert.match(work,/optional/);
 assert.match(workContractContext(order,'review').duties,/native tools immediately/);
 assert.match(workContractContext(order,'review').duties,/own observation/);
});

test('typed QA contract requests author judgment and bare observed ID without mandatory history',()=>{
 const order:WorkOrder={id:'qa-order',owner:'qa',reviewer:'lead',goal:'Original',acceptance:'Original',dependsOn:['release-order']};
 const rendered=renderWorkContractOrder(order,'work','task-1');
 assert.equal(rendered.roleContract?.kind,'final-qa-current-candidate');
 assert.match(rendered.order.acceptance,/passed\|failed\|unverified/);
 assert.match(rendered.order.acceptance,/Choose status yourself/);
 assert.match(rendered.order.acceptance,/bare successful execution tool ID/);
 assert.match(rendered.order.acceptance,/history is not requested by default/);
 assert.match(workContractContext(order,'work').duties,/Personally judge status/);
 assert.deepEqual(rendered.order.dependsOn,order.dependsOn);
});

function inspectionFixture(){
 const content='{"synthetic":"same bytes across versions"}',sha256=createHash('sha256').update(content).digest('hex');
 const report={path:'acceptance/task-1.json',sha256,bytes:Buffer.byteLength(content),version:4};
 const binding=(version:number)=>({agentId:'lead',path:report.path,targetPath:report.path,version,sha256});
 const receipt=(id:string,toolName:string,result:unknown):AgentToolReceipt=>({id,agentId:'lead',taskId:'current-review',stageId:'task-1',orderId:'qa-order',mode:'review',toolName,arguments:{path:report.path},result,observedAt:'2026-01-01T00:00:00Z'});
 const imported=(version:number)=>receipt(`import-${version}`,'import_artifacts',{details:[binding(version)]});
 const read=receipt('read','sandbox_read',{details:{...report,content,truncated:false}});
 return {report,binding,imported,read,input:{stageId:'task-1',orderId:'qa-order',reviewerId:'lead',taskIds:['current-review'],report}};
}

test('same-byte v3 read cannot inherit v4 publication inspection through later import',()=>{
 const f=inspectionFixture();
 assert.equal(auditQaPeerInspection({...f.input,receipts:[f.imported(3),f.read,f.imported(4)],imports:[f.binding(3),f.binding(4)]}),false);
 assert.equal(auditQaPeerInspection({...f.input,receipts:[f.imported(3),f.imported(4),f.read],imports:[f.binding(3),f.binding(4)]}),true);
 assert.equal(auditQaPeerInspection({...f.input,receipts:[f.imported(4),f.read,f.imported(3)],imports:[f.binding(4),f.binding(3)]}),false);
});

test('a previous review cycle cannot supply fresh submitted-report observation',()=>{
 const f=inspectionFixture();f.read.taskId='previous-review';
 assert.equal(auditQaPeerInspection({...f.input,receipts:[f.imported(4),f.read],imports:[f.binding(4)]}),false);
});

test('read-only replay rejects mismatched invocation provenance without creating or editing files',()=>{
 const root=mkdtempSync(join(process.cwd(),'.bounded-replay-test-'));
 try {
  const path=join(root,'invocation.json'),content=JSON.stringify({kind:'untrusted',attemptId:'other'});
  writeFileSync(path,content);
  const result=replayQaFirstSubmission(root);
  assert.equal(result.status,'unknown');
  assert.deepEqual(readdirSync(root),['invocation.json']);
  assert.equal(readFileSync(path,'utf8'),content);
 }finally{rmSync(root,{recursive:true,force:true});}
});
