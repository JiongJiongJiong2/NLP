import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareMemo, validateMemo } from '../src/strategies/bounty/performance-pipeline/memo.js';
import { fixtureTask, fixtureCorpus, scriptedPipelineStream } from '../evaluation/performance-pipeline/fixture.js';
import { runPipeline, roleDefinitions } from '../src/strategies/bounty/performance-pipeline/pipeline.js';
import { gradeFinal, gradeSealed, type Gold } from '../evaluation/performance-pipeline/score.js';
import { sealScoreInput } from '../evaluation/performance-pipeline/seal.js';
import type { EvidenceTask } from '../src/strategies/bounty/performance-pipeline/contracts.js';
const corpus=fixtureCorpus();
const task:EvidenceTask={...fixtureTask('easy'),deliveryFormat:'structured-memo-v1',targets:[{id:'t1',question:'Version B requires encryption.',requiredFields:['version','encryption']}]};
const gold:Gold={version:'performance-structured-gold-v1',taskId:task.id,targets:[{targetId:'t1',verdict:'supported',findings:{version:['B'],encryption:['required']},evidencePackages:[['policy/p1']]}]};
const input=()=>({taskId:task.id,claims:[{targetId:'t1',verdict:'supported' as const,findings:{version:'B',encryption:'required'},citations:[corpus.read({docId:'policy',passageId:'p1'}).reference]}]});
test('canonical memo expresses exactly submitted findings; inconsistent prose/extra assertions cannot pass',()=>{
 const memo=prepareMemo(task,input());assert.equal(validateMemo(task,memo).markdown,memo.markdown);
 assert.equal(gradeFinal(memo,task,corpus,gold).structuredPass,true);assert.equal(gradeFinal(memo,task,corpus,gold).proseReviewRequired,false);
 const wrong=input();wrong.claims[0]!.findings.encryption='optional';assert.equal(gradeFinal(prepareMemo(task,wrong),task,corpus,gold).structuredPass,false);
 const poisoned={...memo,markdown:memo.markdown+'\nEncryption is optional.'};assert.throws(()=>validateMemo(task,poisoned),/NOT_CANONICAL/);
 assert.equal(gradeFinal(poisoned,task,corpus,gold).structuredPass,false);
 const extra={...input(),claims:input().claims.map(c=>({...c,findings:{...c.findings,unrequested:'an unsupported claim'}}))};assert.throws(()=>prepareMemo(task,extra),/FINDING_KEYS/);
});
test('actual Pi root returns canonical Markdown/JSON unchanged and sealed scoring is automatic without a judge',async()=>{
 for(const method of ['S','E3-fixed','E3-DAG'] as const){
  const result=await runPipeline({config:{name:'memo-plumbing',strategy:'single',agents:roleDefinitions,maxTasks:12,maxModelCalls:24,outputDir:'unused',runtime:{provider:'mock',model:'mock',maxTurns:24,maxOutputTokens:4096,timeoutMs:10000,contextWindow:32768,temperature:0}},task,corpus,method,width:2,emit:()=>{},runtimeOptions:{createMockStream:scriptedPipelineStream}});
  assert.equal(result.validationError,null);assert.equal(result.methodCompliance,true);
  assert.deepEqual(JSON.parse(result.report.results[0]!.answer),result.final);
  const file=join(mkdtempSync(join(tmpdir(),'memo-score-')),'output.json');writeFileSync(file,JSON.stringify(result));sealScoreInput(file,task,corpus);
  const grade=gradeSealed(file,task,corpus,gold);assert.equal(grade.rootPass,true);assert.equal(grade.reviewStatus,'canonical_structured_memo_no_llm_judge');
 }
});
test('genuine extra background references are allowed; necessary alternate packages are explicit',async()=>{
 const {CorpusStore}=await import('../src/strategies/bounty/text-evidence/corpus.js');const {digest}=await import('../src/strategies/bounty/text-evidence/contracts.js');
 const raw=corpus.snapshot(),doc=raw.documents[0]!;doc.passages.push({...doc.passages[0]!,id:'p2'});doc.textSha256=digest(doc.passages.map(p=>p.text).join('\n\n'));
 const background='Additional historical background only.';raw.documents.push({...doc,id:'background',sourceId:'background',textSha256:digest(background),passages:[{id:'p1',text:background,textSha256:digest(background)}]});
 const sources=new CorpusStore(raw),submitted=input();submitted.claims[0]!.citations=[sources.read({docId:'policy',passageId:'p2'}).reference,sources.read({docId:'background',passageId:'p1'}).reference];
 const alternatives:Gold={...gold,targets:gold.targets.map(t=>({...t,evidenceRequirements:[[['policy/p1'],['policy/p2']]]}))};
 assert.equal(gradeFinal(prepareMemo(task,submitted),task,sources,alternatives).structuredPass,true);
});
test('an unaddressed requirement is insufficient rather than refuted',()=>{
 const absent:EvidenceTask={...task,targets:[{id:'t1',question:'Does this synthetic corpus specify a key-rotation interval?',requiredFields:['interval_status']}]};
 const rubric:Gold={version:gold.version,taskId:task.id,targets:[{targetId:'t1',verdict:'insufficient',findings:{interval_status:['not_stated']},evidencePackages:[[]]}]};
 const claims=[{targetId:'t1',verdict:'insufficient' as const,findings:{interval_status:'not_stated'},citations:[]}];
 assert.equal(gradeFinal(prepareMemo(absent,{taskId:task.id,claims}),absent,corpus,rubric).structuredPass,true);
 assert.equal(gradeFinal(prepareMemo(absent,{taskId:task.id,claims:claims.map(c=>({...c,verdict:'refuted'}))}),absent,corpus,rubric).structuredPass,false);
});
