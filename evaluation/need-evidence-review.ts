import { readFileSync } from 'node:fs';
import { dirname,join } from 'node:path';
import { Type } from '@sinclair/typebox';
import { parse } from '../src/strategies/bounty/text-evidence/contracts.js';
import { verifyAttempt } from './text-evidence-io.js';
import { freezeJson,readFrozenJson } from './io.js';
import { hashFileV2,validateLiveBundleV2 } from './need-evidence-plan.js';
import { loadTextTask } from './adapters/text-evidence.js';
import type { SemanticReviewV2 } from './scorers/need-evidence.js';
const ReviewSchema=Type.Array(Type.Object({id:Type.String({pattern:'^[a-f0-9]{64}$'}),reviewer:Type.String({minLength:1,maxLength:300}),blindToMethodAndCost:Type.Literal(true),
 targets:Type.Array(Type.Object({targetId:Type.String({minLength:1,maxLength:120}),semanticPass:Type.Boolean(),alternativeEvidencePass:Type.Boolean(),reason:Type.String({minLength:1,maxLength:4000})},{additionalProperties:false}),{minItems:1,maxItems:8})
},{additionalProperties:false}),{maxItems:24});
const TriggerSchema=Type.Array(Type.Object({taskId:Type.String({minLength:1,maxLength:120}),unresolvedProblem:Type.Boolean(),qualified:Type.Boolean(),neutralQuestion:Type.Boolean(),reason:Type.String({minLength:1,maxLength:4000}),reviewer:Type.String({minLength:1,maxLength:300})},{additionalProperties:false}),{minItems:8,maxItems:8});
function endedV2(bundlePath:string,key:'D'|'E'){
 const plans=validateLiveBundleV2(bundlePath),directory=join(dirname(bundlePath),key),ended=readFrozenJson(join(directory,'execution-ended.json')) as any;
 if(ended.bundleSha256!==hashFileV2(bundlePath)||ended.stage!==key)throw new Error('V2_REVIEW_BATCH_IDENTITY');
 for(const row of ended.rows)if(row.status==='sealed')verifyAttempt(row.directory);
 return {plans,directory,ended};
}
export function exportTriggerReviewV2(bundlePath:string){
 const {plans,directory,ended}=endedV2(bundlePath,'D');
 const payload=plans.D.entries.map((entry:any)=>{
  const prefix=ended.rows.find((r:any)=>r.taskId===entry.taskId&&r.method==='prefix'&&r.status==='sealed');
  const {task}=loadTextTask(entry.taskPath,entry.corpusPath);
  if(!prefix)return {taskId:entry.taskId,task,prefix:null};
  const p=readFrozenJson(join(prefix.directory,'checkpoint.json')) as any,c=p.checkpoint;
  return {taskId:entry.taskId,task,prefix:{privateProgress:c.progress,action:c.action,gap:c.gap,
   accesses:c.accesses.map((a:any)=>({id:a.id,kind:a.kind,data:a.data}))}};
 });
 return freezeJson(join(directory,'trigger-review-input.json'),{bundleSha256:hashFileV2(bundlePath),executionSha256:hashFileV2(join(directory,'execution-ended.json')),payload,
  rubric:'Review only the pre-handoff owner observations. unresolvedProblem records a specific question visible in progress/accesses even if the owner did not request help. qualified records whether the actual frozen request satisfies the rule; neutralQuestion records neutrality. Mark already-covered, unbound, non-neutral, absent or failed checkpoints unqualified as appropriate. No suffix answers, scores, methods or costs are provided. Selected but disqualified checkpoints are not replaced.'});
}
export function submitTriggerReviewV2(bundlePath:string,file:string){
 const {directory}=endedV2(bundlePath,'D'),view=readFrozenJson(join(directory,'trigger-review-input.json')) as any;
 const reviews=parse(TriggerSchema,JSON.parse(readFileSync(file,'utf8')));
 if(new Set(reviews.map(r=>r.taskId)).size!==8||reviews.some(r=>!view.payload.some((p:any)=>p.taskId===r.taskId))||
  reviews.some(r=>r.qualified&&!view.payload.find((p:any)=>p.taskId===r.taskId).prefix?.gap))throw new Error('V2_TRIGGER_REVIEW_SCOPE');
 return freezeJson(join(directory,'trigger-review.json'),{bundleSha256:hashFileV2(bundlePath),executionSha256:hashFileV2(join(directory,'execution-ended.json')),inputSha256:hashFileV2(join(directory,'trigger-review-input.json')),reviews});
}
export async function exportBlindReviewV2(bundlePath:string,key:'D'|'E'){
 const {plans,directory,ended}=endedV2(bundlePath,key),scorer=await import('./scorers/need-evidence.js');
 if(key==='D'){
  const triggers=readFrozenJson(join(directory,'trigger-review.json')) as any;
  if(triggers.bundleSha256!==hashFileV2(bundlePath)||triggers.executionSha256!==hashFileV2(join(directory,'execution-ended.json')))throw new Error('V2_TRIGGER_REVIEW_BEFORE_OUTCOME_REVIEW');
 }
 const payloads=new Map<string,unknown>(),mapping:any[]=[];
 for(const row of ended.rows){
  if(row.method==='prefix'||row.status!=='sealed')continue;
  const {output}=verifyAttempt(row.directory);if(!output.answer)continue;
  const id=scorer.anonymousIdV2(output.audit.task,output.answer),entry=plans[key].entries.find((e:any)=>e.taskId===row.taskId);
  const {corpus}=loadTextTask(entry.taskPath,entry.corpusPath);
  payloads.set(id,{id,task:output.audit.task,corpus:corpus.snapshot(),answer:output.answer});
  mapping.push({id,directory:row.directory,method:row.method,taskId:row.taskId});
 }
 const payload=[...payloads].sort(([a],[b])=>a.localeCompare(b)).map(([,p])=>p);
 freezeJson(join(directory,'blind-review.json'),{version:'need-evidence-blind-review-v2',bundleSha256:hashFileV2(bundlePath),payload,
  rubric:'Check the claim, every necessary inference, exact cited passages, version/scope and any extra citation. Set semanticPass false for a material wrong explanation or contradiction. Compatible background is allowed. alternativeEvidencePass is only for a fully sufficient alternative bundle of real citations, with exact fact/source justification in reason. No-answer runs are already failures. Do not consult method/cost mapping until correctness verdicts are sealed.',
  reviewerLimit:'Same implementation agent is allowed but must be disclosed; this is not an independent human review.'});
 freezeJson(join(directory,'blind-mapping-private.json'),{mapping});
 return join(directory,'blind-review.json');
}
export function submitSemanticReviewV2(bundlePath:string,key:'D'|'E',file:string){
 const {directory}=endedV2(bundlePath,key),blind=readFrozenJson(join(directory,'blind-review.json')) as any;
 const reviews=parse(ReviewSchema,JSON.parse(readFileSync(file,'utf8'))) as SemanticReviewV2[];
 if(reviews.length!==blind.payload.length||new Set(reviews.map(r=>r.id)).size!==reviews.length)throw new Error('V2_REVIEW_FULL_DENOMINATOR');
 for(const review of reviews){
  const item=blind.payload.find((p:any)=>p.id===review.id);
  if(!item||review.targets.length!==item.task.targets.length||new Set(review.targets.map(t=>t.targetId)).size!==item.task.targets.length||review.targets.some(t=>!item.task.targets.some((q:any)=>q.id===t.targetId)))throw new Error('V2_REVIEW_TARGET_SCOPE');
 }
 return freezeJson(join(directory,'semantic-review.json'),{bundleSha256:hashFileV2(bundlePath),blindSha256:hashFileV2(join(directory,'blind-review.json')),reviews});
}
export async function scoreStageV2(bundlePath:string,key:'D'|'E'){
 const {plans,directory,ended}=endedV2(bundlePath,key),scorer=await import('./scorers/need-evidence.js');
 const reviewFile=readFrozenJson(join(directory,'semantic-review.json')) as any;
 if(reviewFile.bundleSha256!==hashFileV2(bundlePath)||reviewFile.blindSha256!==hashFileV2(join(directory,'blind-review.json')))throw new Error('V2_REVIEW_SEAL_IDENTITY');
 const goldPath=plans[key].goldPath;
 const grades=ended.rows.filter((r:any)=>r.method!=='prefix'&&r.status==='sealed').map((r:any)=>scorer.gradeEvidenceAttemptV2(r.directory,goldPath,reviewFile.reviews));
 // Keep failed/unrun roots in the public denominator, with zero partial credit when no legal sealed answer exists.
 for(const root of ended.plannedRoots){
  if(grades.some((g:any)=>g.taskId===root.taskId&&g.method===root.method))continue;
  const entry=plans[key].entries.find((e:any)=>e.taskId===root.taskId),{task}=loadTextTask(entry.taskPath,entry.corpusPath);
  grades.push({...root,rootPass:false,legal:false,targets:task.targets.map(t=>({targetId:t.id,pass:false})),usage:null,elapsedMs:null,reviewStatus:'unrun_or_unsealed',directory:null});
 }
 return freezeJson(join(directory,'grading.json'),{bundleSha256:hashFileV2(bundlePath),scorerVersion:scorer.scorerVersionV2,
  semanticReviewSha256:hashFileV2(join(directory,'semantic-review.json')),grades,stopReason:ended.stopReason});
}
