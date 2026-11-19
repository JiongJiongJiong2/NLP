import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { auditQaPeerInspection } from '../src/strategies/jionglehe/teacher-full/work-contracts.js';
import type { AgentToolReceipt } from '../src/strategies/jionglehe/teacher-full/runtime.js';

// Synthetic receipt provenance checks only; no teacher-task correctness claim.
const content='MOCK current QA matrix';
const report={path:'acceptance/task-1.json',sha256:createHash('sha256').update(content).digest('hex'),bytes:Buffer.byteLength(content),version:2};
const binding={agentId:'lead',path:report.path,targetPath:report.path,version:2,sha256:report.sha256};
const read={id:'read',agentId:'lead',taskId:'current',stageId:'task-1',orderId:'qa-order',mode:'review',toolName:'sandbox_read',arguments:{path:report.path},result:{details:{content,sha256:report.sha256,bytes:report.bytes,truncated:false}}} as AgentToolReceipt;
const imported={...read,id:'import',toolName:'import_artifacts',arguments:{},result:{details:[binding]}} as AgentToolReceipt;
const audit=(receipts:AgentToolReceipt[],imports=[binding])=>auditQaPeerInspection({receipts:[imported,...receipts],stageId:'task-1',orderId:'qa-order',reviewerId:'lead',taskIds:['current'],report,imports});
test('MOCK current lead content observation qualifies; metadata and absent observations do not',()=>{
  assert.equal(audit([read]),true);
  assert.equal(audit([]),false);
  assert.equal(audit([{...read,result:{details:{sha256:report.sha256,bytes:report.bytes}}}]),false);
});
for(const [name,patch] of Object.entries({
  staleContent:{result:{details:{content:'MOCK obsolete matrix'}}},
  previousCycle:{taskId:'previous'},wrongActor:{agentId:'qa'},wrongOrder:{orderId:'dev-order'},
  wrongStage:{stageId:'task-2'},wrongMode:{mode:'work'},failedRead:{error:'MOCK read failure'},
  truncatedRead:{result:{details:{content,truncated:true}}},wrongPath:{arguments:{path:'old.json'}},
}))test('MOCK final QA inspection rejects '+name,()=>assert.equal(audit([{...read,...patch} as AgentToolReceipt]),false));

test('MOCK same hash with stale publication version or absent import cannot qualify',()=>{
  assert.equal(audit([read],[{...binding,version:1}]),false);
  assert.equal(audit([read],[]),false);
  assert.equal(audit([read],[{...binding,agentId:'qa'}]),false);
});

test('MOCK paginated inspection requires every ordered segment',()=>{
  const page=(offset:number,text:string,truncated:boolean):AgentToolReceipt=>({...read,id:'page-'+offset,
    arguments:{path:report.path,offset},result:{details:{content:text,sha256:report.sha256,bytes:report.bytes,truncated}}});
  const first=page(0,content.slice(0,5),true),last=page(5,content.slice(5),false);
  assert.equal(audit([first,last]),true);
  assert.equal(audit([last]),false);
  assert.equal(audit([first]),false);
  assert.equal(audit([last,first]),false);
});

test('MOCK same-digest replacement import cannot authenticate an earlier old-version read',()=>{
  const oldBinding={...binding,version:1};
  const oldImport={...imported,id:'old-import',result:{details:[oldBinding]}};
  const inspect=(receipts:AgentToolReceipt[])=>auditQaPeerInspection({receipts,stageId:'task-1',orderId:'qa-order',reviewerId:'lead',taskIds:['current'],report,imports:[binding]});
  assert.equal(inspect([oldImport,read,imported]),false);
  assert.equal(inspect([oldImport,imported,read]),true);
  assert.equal(inspect([read]),false);
  assert.equal(audit([read],[binding,oldBinding]),false);
});
