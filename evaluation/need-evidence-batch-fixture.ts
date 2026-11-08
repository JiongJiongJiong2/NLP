import { readFileSync,mkdirSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { freezeJson } from './io.js';
import { prepareLiveBundleV2,validateLiveBundleV2 } from './need-evidence-plan.js';
import { loadStageV2,submitContributionsV2,sealSummaryV2 } from './need-evidence-summary.js';
import { exportTriggerReviewV2,submitTriggerReviewV2,exportBlindReviewV2,submitSemanticReviewV2,scoreStageV2 } from './need-evidence-review.js';
import { readFrozenJson } from './io.js';
/** Deliberately fabricated success/failure patterns to exercise gates, NEVER model scores. */
export function prepareBatchFixtureV2(id:string,out:string){
 if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(id))throw new Error('V2_FIXTURE_ID');
 const directory=resolve(out,id+'-inputs');mkdirSync(directory,{recursive:true});
 const task=JSON.parse(readFileSync('evaluation/fixtures/text-evidence-v1/complement-task.json','utf8')),
  corpus=resolve('evaluation/fixtures/text-evidence-v1/complement-corpus.json');
 const dataset:any={D:[],E:[]},gold:any={version:'need-evidence-gold-v2',tasks:{},review:'scripted engineering calibration only'};
 for(const [split,count] of [['D',8],['E',12]] as const)for(let i=0;i<count;i++){
  const taskId=`fixture-ne2-${split.toLowerCase()}-${i+1}`,family=`fixture-${split.toLowerCase()}-${Math.floor(i/2)+1}`;
  const path=join(directory,`${taskId}.json`);freezeJson(path,{...task,id:taskId,family,split:split==='D'?'dev':'test'});
  dataset[split].push({taskId,family,taskPath:path,corpusPath:corpus});
  gold.tasks[taskId]={t1:{label:'supported',bundles:[['d1/p1']]},t2:{label:'supported',bundles:[['d2/p1']]}};
 }
 const datasetPath=join(directory,'dataset.json'),goldPath=join(directory,'gold-private.json');freezeJson(datasetPath,dataset);freezeJson(goldPath,gold);
 return prepareLiveBundleV2(id,out,{datasetPath,goldPath});
}
/** Automatic labels here are permitted ONLY for this expressly synthetic mock fixture. */
export async function reviewBatchFixtureV2(bundlePath:string,key:'D'|'E'){
 const plans=validateLiveBundleV2(bundlePath);if(!plans.bundle.fixture)throw new Error('V2_NO_AUTOMATIC_LIVE_SEMANTIC_REVIEW');
 if(key==='D'){
  exportTriggerReviewV2(bundlePath);
  const directory=join(resolve(bundlePath,'..'),'D'),view=readFrozenJson(join(directory,'trigger-review-input.json')) as any;
  const file=join(directory,'fixture-trigger-input.json');freezeJson(file,view.payload.map((p:any)=>({taskId:p.taskId,unresolvedProblem:!!p.prefix?.gap,qualified:!!p.prefix?.gap,neutralQuestion:true,reason:'Synthetic two zero-hit queries followed by a neutral criterion question.',reviewer:'Deterministic trigger calibration'})));
  submitTriggerReviewV2(bundlePath,file);
 }
 const blindPath=await exportBlindReviewV2(bundlePath,key),blind=readFrozenJson(blindPath) as any;
 const reviews=blind.payload.map((p:any)=>({id:p.id,reviewer:'Deterministic scripted calibration, not human/model verification',blindToMethodAndCost:true,
  targets:p.answer.targets.map((t:any)=>({targetId:t.targetId,semanticPass:t.label==='supported',alternativeEvidencePass:false,reason:'Fixture expects supported calibration readings. Intentionally wrong labels exercise the failed-output path.'}))}));
 const directory=join(resolve(bundlePath,'..'),key),file=join(directory,'fixture-review-input.json');freezeJson(file,reviews);
 submitSemanticReviewV2(bundlePath,key,file);await scoreStageV2(bundlePath,key);
 const s=loadStageV2(bundlePath,key),contributions=s.inspections.filter((i:any)=>['V','W'].includes(i.output.method)).flatMap((i:any)=>i.output.audit.requests.map((r:any)=>({
  taskId:i.output.taskId,targetId:r.targetId,requestId:r.requestId,category:'new_necessary_fact',verified:true,
  reportSemanticPass:true,reportSemanticsReason:'Synthetic report correctly quotes the assigned public calibration criterion.',
  sourceChain:i.output.audit.deliveries.filter((d:any)=>d.requestId===r.requestId).flatMap((d:any)=>d.evidence.map((e:any)=>`${e.reference.docId}/${e.reference.passageId}`)),
  beforeState:'Synthetic prefix has two recorded zero-hit queries and unknown judgment.',ownerUse:'Fixture root uses the formally delivered Boreal reading.',
  priorVisibilityAudit:'Mock prefix contains no reading or snippet carrying the Boreal fact; not a claim about real model reasoning.',reviewer:'Deterministic synthetic contribution calibration'})));
 const input=join(directory,'fixture-contribution-input.json');freezeJson(input,contributions);submitContributionsV2(bundlePath,key,input);
 const summary=sealSummaryV2(bundlePath,key);
 return {scope:'SCRIPTED ENGINEERING ONLY. Patterns are fabricated to test gates; no model performance evidence.',stage:key,integrity:summary.integrity,decision:summary.decision,actualBatch:summary.actualBatch};
}
