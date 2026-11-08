import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,readFileSync,writeFileSync,existsSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { BatchMeterV2,runLiveStageV2,runBatchFixtureV2 } from '../evaluation/need-evidence-live.js';
import { prepareBatchFixtureV2 } from '../evaluation/need-evidence-batch-fixture.js';
import { validateEContinuationV2 } from '../evaluation/need-evidence-summary.js';
import { recordAuthorizationV2,hashFileV2,authorizedCallsV2 } from '../evaluation/need-evidence-plan.js';
import { readFrozenJson,sha256 } from '../evaluation/io.js';
const temp=(t:any)=>{const p=mkdtempSync(join(tmpdir(),'need-evidence-batch-'));t.after(()=>rmSync(p,{recursive:true,force:true}));return p;};
test('batch meter persists independent hard caps before requests and preserves consecutive failure state',t=>{
 assert.equal(authorizedCallsV2(['D']),224);assert.equal(authorizedCallsV2(['E']),480);assert.equal(authorizedCallsV2(['D','E']),704);
 assert.throws(()=>authorizedCallsV2(['D','D']),/AUTHORIZATION_CONTENT/);
 const path=join(temp(t),'reservations.jsonl'),m=new BatchMeterV2(path,{logicalCalls:2,httpAttempts:1});
 assert.throws(()=>m.reserve('http','root-1','C'),/WITHOUT_LOGICAL/);
 m.reserve('logical','root-1','C');m.reserve('http','root-1','C');
 m.reserve('logical','root-2','V');assert.throws(()=>m.reserve('http','root-2','V'),/HTTP_HARD_CAP/);
 assert.throws(()=>m.reserve('logical','root-2','V'),/LOGICAL_HARD_CAP/);
 const entries=readFileSync(path,'utf8').trim().split('\n').map(s=>JSON.parse(s));assert.equal(entries.length,3);assert.ok(entries.every(e=>e.refund===false));
 assert.equal(m.observeUnit(true),null);assert.equal(m.observeUnit(true),null);assert.match(m.observeUnit(true)!,/Three consecutive/);
 assert.equal(m.observeUnit(false),null);assert.equal(m.consecutiveFailures,0);
 const cancelled=new BatchMeterV2(path,{logicalCalls:1,httpAttempts:1},()=>true);assert.throws(()=>cancelled.reserve('logical','root','C'),/STOPPED/);
});
test('same D/E batch machinery runs offline, freezes reviews, gates E, rejects tampering and refuses repeat/live fixture execution',{timeout:120000},async t=>{
 const root=temp(t),bundle=prepareBatchFixtureV2('test-matrix',root),dir=join(root,'test-matrix');
 const cli=(action:string,stage:string,canary=false)=>execFileSync(process.execPath,['--import','./evaluation/analysis/offline-network-guard.mjs','--import','tsx','evaluation/need-evidence.ts','--action',action,'--bundle',bundle,'--stage',stage],
  {encoding:'utf8',timeout:60000,env:{...process.env,TEXT_EVIDENCE_FORBID_SCORER_IMPORT:canary?'1':'0'},maxBuffer:4*1024*1024});
 await assert.rejects(runLiveStageV2(bundle,'D',hashFileV2(bundle)),/EXPLICIT_BATCH_MODE/);
 assert.throws(()=>recordAuthorizationV2(bundle,'This is not a real user grant',['D']),/AUTHORIZATION_CONTENT/);
 assert.equal(existsSync(join(dir,'operator-authorization.json')),false);
 assert.equal(existsSync(join(dir,'D','execution-started.json')),false);
 const execution=JSON.parse(cli('run-batch-fixture','D',true));assert.equal(execution.stopReason,null);assert.equal(execution.opportunities.length,8);
 assert.deepEqual(execution.opportunities.filter((p:any)=>p.selected).map((p:any)=>p.taskId),['fixture-ne2-d-1','fixture-ne2-d-2','fixture-ne2-d-3','fixture-ne2-d-4']);
 assert.equal(execution.httpReservations,0);assert.ok(execution.logicalReservations<=224);
 const result=JSON.parse(cli('review-batch-fixture','D'));assert.equal(result.integrity,true);assert.equal(result.decision.decision,'ELIGIBLE_E_VS_C');
 await assert.rejects(runBatchFixtureV2(bundle,'D'),/EEXIST/);
 const decisionPath=join(dir,'D','decision.json'),original=readFileSync(decisionPath),tampered=JSON.parse(original.toString());tampered.decision='STOP_D';
 writeFileSync(decisionPath,JSON.stringify(tampered)+'\n');writeFileSync(decisionPath+'.sha256',sha256(readFileSync(decisionPath))+'\n');
 assert.throws(()=>validateEContinuationV2(bundle),/FROZEN_D_GATE/);
 await assert.rejects(runBatchFixtureV2(bundle,'E'),/FROZEN_D_GATE/);assert.equal(existsSync(join(dir,'E','execution-started.json')),false);
 writeFileSync(decisionPath,original);writeFileSync(decisionPath+'.sha256',sha256(original)+'\n');
 const e=JSON.parse(cli('run-batch-fixture','E',true));assert.equal(e.stopReason,null);assert.equal(e.plannedRoots.length,24);assert.equal(e.httpReservations,0);
 const reviewed=JSON.parse(cli('review-batch-fixture','E'));assert.equal(reviewed.integrity,true);assert.equal(reviewed.decision.decision,'STOP_E');assert.equal(reviewed.decision.gates.tokens,false);
 const grading=readFrozenJson(join(dir,'E','grading.json')) as any;assert.equal(grading.grades.length,24);
 assert.ok(grading.grades.every((g:any)=>g.rootPass)); // Scripted fixture truth only, never model performance.
});
