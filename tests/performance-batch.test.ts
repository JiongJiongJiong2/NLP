import test from'node:test';import assert from'node:assert/strict';import{mkdtempSync,mkdirSync,writeFileSync,readFileSync}from'node:fs';import{tmpdir}from'node:os';import{join}from'node:path';
import{executePublicBatch}from'../evaluation/performance-pipeline/batch.js';import{scorePublicBatch}from'../evaluation/performance-pipeline/batch-score.js';
import{RequestJournal}from'../evaluation/performance-pipeline/journal.js';import{fixtureTask,fixtureCorpus,scriptedPipelineStream}from'../evaluation/performance-pipeline/fixture.js';import{roleDefinitions}from'../src/strategies/bounty/performance-pipeline/pipeline.js';import type{RunConfig}from'../src/core/contracts.js';
function setup(){const directory=mkdtempSync(join(tmpdir(),'public-batch-')),task={...fixtureTask('easy'),deliveryFormat:'structured-memo-v1',targets:[{id:'t1',question:'Encryption in B.',requiredFields:['version','encryption']}]};
 const taskPath=join(directory,'task.json'),corpusPath=join(directory,'corpus.json'),goldPath=join(directory,'gold.json');writeFileSync(taskPath,JSON.stringify(task));writeFileSync(corpusPath,JSON.stringify(fixtureCorpus().snapshot()));writeFileSync(goldPath,JSON.stringify({version:'performance-structured-gold-v1',taskId:task.id,targets:[{targetId:'t1',verdict:'supported',findings:{version:['B'],encryption:['required']},evidencePackages:[['policy/p1']]}]}));
 const attempts=['S','E3-fixed','E3-DAG'].map(method=>({attemptId:`D-${method}`,taskId:task.id,taskPath,corpusPath,method:method as'S'|'E3-fixed'|'E3-DAG'}));
 const journal=new RequestJournal(join(directory,'journal'),{planSha256:'a'.repeat(64),mode:'fixture',logicalLimit:72,httpLimit:72,stageLimits:{D:72},attempts:Object.fromEntries(attempts.map(a=>[a.attemptId,{stage:'D',maxCalls:24,outputTokens:4096}])),model:'mock',baseUrl:'mock'});journal.openStage('D','b'.repeat(64));
 const config:RunConfig={name:'fixture-batch',strategy:'single',agents:roleDefinitions,maxTasks:12,maxModelCalls:24,outputDir:directory,runtime:{provider:'mock',model:'mock',maxTurns:24,maxOutputTokens:4096,timeoutMs:5000,contextWindow:32768,temperature:0}};
 return{directory,task,taskPath,goldPath,attempts,journal,config};}
test('terminal public-only batch seals all roots before isolated rule grading and forbids replay',async()=>{const s=setup();try{
 const result=await executePublicBatch({...s,stage:'D',directory:join(s.directory,'batch'),width:2,stageDeadlineMs:performance.now()+600000,runtimeOptions:{createMockStream:scriptedPipelineStream}});
 assert.equal(result.index.rows.filter(r=>r.status==='submitted').length,3);assert.ok(result.index.rows.every(r=>r.persistedElapsedMs!>0));assert.ok(result.index.journal.logicalReservations>0);assert.equal(result.index.journal.httpReservations,0);
 const report=scorePublicBatch(result.path,{[s.task.id]:s.goldPath});for(const method of Object.values(report.byMethod))assert.equal(method.rootPass,1);
 await assert.rejects(executePublicBatch({...s,stage:'D',directory:join(s.directory,'again'),width:2,stageDeadlineMs:performance.now()+600000,runtimeOptions:{createMockStream:scriptedPipelineStream}}),/REPLAY/);
 const output=result.index.rows[0]!.outputPath!;writeFileSync(output,readFileSync(output,'utf8')+' ');assert.throws(()=>scorePublicBatch(result.path,{[s.task.id]:s.goldPath}),/OUTPUT_IDENTITY/);
 }finally{s.journal.close();}});
test('pre-start deadline retains all planned not-run roots with zero reservations and full denominator',async()=>{const s=setup();try{const result=await executePublicBatch({...s,stage:'D',directory:join(s.directory,'batch'),width:1,stageDeadlineMs:performance.now()-1});
 assert.equal(result.index.stopReason,'stage_deadline');assert.equal(result.index.rows.filter(r=>r.status==='not_run').length,3);assert.equal(result.index.journal.logicalReservations,0);const report=scorePublicBatch(result.path,{});for(const method of Object.values(report.byMethod)){assert.equal(method.planned,1);assert.equal(method.notRun,1);assert.equal(method.attemptedPassRate,null);assert.equal(method.meanTStarMs,600000);}
 }finally{s.journal.close();}});
test('input failure consumes exactly one attempt and preserves subsequent roots without reading gold during execution',async()=>{const s=setup();try{
 const bad=join(s.directory,'bad.json');writeFileSync(bad,'{');const attempts=s.attempts.map((a,i)=>i===0?{...a,taskPath:bad}:a);
 const result=await executePublicBatch({...s,attempts,stage:'D',directory:join(s.directory,'batch'),width:2,stageDeadlineMs:performance.now()+600000,runtimeOptions:{createMockStream:scriptedPipelineStream}});
 assert.equal(result.index.rows[0]!.status,'failed');assert.equal(result.index.journal.attempts['D-S']!.logical,0);assert.equal(result.index.rows.filter(r=>r.status==='submitted').length,2);assert.equal(scorePublicBatch(result.path,{[s.task.id]:s.goldPath}).byMethod.S!.failed,1);
 }finally{s.journal.close();}});

test('execution canary is set before child imports; terminal batch scoring is a later offline process',async()=>{
 const{spawnSync}=await import('node:child_process');const s=setup();s.journal.close();
 const specPath=join(s.directory,'public-spec.json'),goldMap=join(s.directory,'gold-map.json');
 writeFileSync(specPath,JSON.stringify({kind:'offline-scripted-fixture',stage:'D',directory:join(s.directory,'batch-child'),journalDirectory:join(s.directory,'journal-child'),policy:s.journal.policy,attempts:s.attempts,config:s.config,width:2,wallTimeMs:600000,gateEvidenceSha256:'c'.repeat(64)}));
 writeFileSync(goldMap,JSON.stringify({[s.task.id]:s.goldPath}));
 const env={...process.env,NLP_PERFORMANCE_EXECUTION:'1'},worker=spawnSync(process.execPath,['--import','./evaluation/analysis/offline-network-guard.mjs','--import','tsx','evaluation/performance-pipeline-worker.ts','--spec',specPath],{env,encoding:'utf8',timeout:10000});
 assert.equal(worker.status,0,worker.stderr);const index=JSON.parse(worker.stdout).path;
 const poisoned=spawnSync(process.execPath,['--import','tsx','--input-type=module','-e',"await import('./evaluation/performance-pipeline/batch-score.ts')"],{env,encoding:'utf8'});assert.notEqual(poisoned.status,0);assert.match(poisoned.stderr,/SCORER_IMPORTED_DURING_EXECUTION/);
 const score=spawnSync(process.execPath,['--import','./evaluation/analysis/offline-network-guard.mjs','--import','tsx','evaluation/performance-pipeline-batch-score.ts','--index',index,'--gold-map',goldMap,'--out',join(s.directory,'grade.json')],{env:{...env,NLP_PERFORMANCE_EXECUTION:'0'},encoding:'utf8',timeout:10000});
 assert.equal(score.status,0,score.stderr);const result=JSON.parse(score.stdout);assert.equal(result.kind,'fixture');assert.equal(result.byMethod['E3-DAG'].rootPass,1);
});

test('frozen source changes stop subsequent roots and keep them explicitly not-run',async()=>{const s=setup();try{
 const{digest}=await import('../src/strategies/bounty/text-evidence/contracts.js');const marker=join(s.directory,'frozen.txt');writeFileSync(marker,'frozen');const fileIdentity={[marker]:digest(readFileSync(marker))};
 const result=await executePublicBatch({...s,stage:'D',directory:join(s.directory,'batch'),width:2,fileIdentity,stageDeadlineMs:performance.now()+600000,beforeRoot:()=>{writeFileSync(marker,'changed');},runtimeOptions:{createMockStream:scriptedPipelineStream}});
 assert.equal(result.index.rows[0]!.status,'submitted');assert.equal(result.index.rows[1]!.status,'failed');assert.equal(result.index.rows[2]!.status,'not_run');assert.equal(result.index.stopReason,'frozen_source_or_data_changed');
 }finally{s.journal.close();}});
test('history carries role procedures; paired roots receive the same frozen warm or empty cold snapshot',async()=>{const s=setup();try{
 const attempts=s.attempts.map((a,i)=>({...a,taskId:s.task.id,memoryCondition:'history'as const}));
 const history=await executePublicBatch({...s,attempts,stage:'D',directory:join(s.directory,'history'),width:2,memoryMode:'history',stageDeadlineMs:performance.now()+600000,runtimeOptions:{createMockStream:scriptedPipelineStream}});
 const snapshot=JSON.parse(readFileSync(join(s.directory,'history','memory-snapshot.json'),'utf8'));assert.ok(snapshot.researcher.length);assert.ok(snapshot.verifier.length);const bytes=JSON.stringify(snapshot);
 const t=setup();try{
  const paired=t.attempts.slice(1).map((a,i)=>({...a,memoryCondition:i===0?'warm'as const:'cold'as const}));
  const result=await executePublicBatch({...t,attempts:paired,stage:'D',directory:join(t.directory,'paired'),width:2,memoryMode:'paired',memorySnapshot:snapshot,stageDeadlineMs:performance.now()+600000,runtimeOptions:{createMockStream:scriptedPipelineStream}});
  assert.equal(result.index.rows.filter(r=>r.status==='submitted').length,2);assert.equal(JSON.stringify(snapshot),bytes);
  for(const row of result.index.rows){const{readdirSync}=await import('node:fs');const traceBase=join(t.directory,'paired',row.attemptId,'trace');const eventPath=join(traceBase,readdirSync(traceBase)[0]!,'events.jsonl');const events=readFileSync(eventPath,'utf8').trim().split('\n').map(line=>JSON.parse(line));const reads=events.filter(e=>e.type==='member.bounty.performance.memory_read');assert.ok(reads.length);assert.equal(reads.some(e=>e.data.count>0),row.memoryCondition==='warm');const output=JSON.parse(readFileSync(row.outputPath!,'utf8'));assert.equal(JSON.stringify(output.memoryFinal),row.memoryCondition==='warm'?bytes:JSON.stringify({owner:[],researcher:[],verifier:[]}));}
 }finally{t.journal.close();}
 }finally{s.journal.close();}});
