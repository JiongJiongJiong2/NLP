/** Synthetic engineering demo: public execution child first, private rule-scoring child after terminal seal. */
import{mkdtempSync,mkdirSync,writeFileSync}from'node:fs';import{resolve,join}from'node:path';import{execFileSync}from'node:child_process';
import{fixtureTask,fixtureCorpus}from'../evaluation/performance-pipeline/fixture.js';
const out=resolve(process.argv[2]??'runs/performance-pipeline-20261111/batch-demo');mkdirSync(out,{recursive:true});const directory=mkdtempSync(join(out,'demo-'));
const base=fixtureTask('easy'),task={...base,deliveryFormat:'structured-memo-v1',targets:base.targets.map(t=>({...t,requiredFields:['version','encryption']}))};
const taskPath=join(directory,'task.json'),corpusPath=join(directory,'corpus.json'),goldPath=join(directory,'fixture-gold.json');
writeFileSync(taskPath,JSON.stringify(task,null,2)+'\n',{flag:'wx'});writeFileSync(corpusPath,JSON.stringify(fixtureCorpus().snapshot(),null,2)+'\n',{flag:'wx'});
writeFileSync(goldPath,JSON.stringify({version:'performance-structured-gold-v1',taskId:task.id,targets:task.targets.map(t=>({targetId:t.id,verdict:'supported',findings:{version:['B'],encryption:['required']},evidencePackages:[['policy/p1']]}))},null,2)+'\n',{flag:'wx'});
const attempts=['S','E3-fixed','E3-DAG'].map(method=>({attemptId:`D-${method}`,taskId:task.id,taskPath,corpusPath,method}));
const policy={planSha256:'a'.repeat(64),mode:'fixture',logicalLimit:72,httpLimit:72,stageLimits:{D:72},attempts:Object.fromEntries(attempts.map(a=>[a.attemptId,{stage:'D',maxCalls:24,outputTokens:4096}])),model:'mock',baseUrl:'mock'};
const config={name:'offline-batch-fixture',strategy:'single',agents:[],maxTasks:12,maxModelCalls:24,outputDir:directory,runtime:{provider:'mock',model:'mock',maxTurns:24,maxOutputTokens:4096,timeoutMs:10000,contextWindow:32768,temperature:0}};
const specPath=join(directory,'public-spec.json'),goldMap=join(directory,'gold-map.json');writeFileSync(specPath,JSON.stringify({kind:'offline-scripted-fixture',stage:'D',directory:join(directory,'batch'),journalDirectory:join(directory,'journal'),policy,attempts,config,width:2,wallTimeMs:600000,gateEvidenceSha256:'b'.repeat(64)},null,2)+'\n',{flag:'wx'});writeFileSync(goldMap,JSON.stringify({[task.id]:goldPath})+'\n',{flag:'wx'});
const imports=['--import','./evaluation/analysis/offline-network-guard.mjs','--import','tsx'];
const worker=JSON.parse(execFileSync(process.execPath,[...imports,'evaluation/performance-pipeline-worker.ts','--spec',specPath],{env:{...process.env,NLP_PERFORMANCE_EXECUTION:'1',NLP_OFFLINE_NETWORK_LOG:join(directory,'network.jsonl')},encoding:'utf8'}));
const result=execFileSync(process.execPath,[...imports,'evaluation/performance-pipeline-batch-score.ts','--index',worker.path,'--gold-map',goldMap,'--out',join(directory,'report.json')],{env:{...process.env,NLP_PERFORMANCE_EXECUTION:'0',NLP_OFFLINE_NETWORK_LOG:join(directory,'network.jsonl')},encoding:'utf8'});
console.log('OFFLINE synthetic batch. No school calls; no model performance inference.');console.log(result.trim());
