import { readFileSync } from 'node:fs';
import { verifyAttempt } from '../text-evidence-io.js';
import { canonical,digest } from '../../src/strategies/bounty/text-evidence/contracts.js';
if(process.env.TEXT_EVIDENCE_FORBID_SCORER_IMPORT==='1')throw new Error('SCORER_IMPORT_CANARY');
export const scorerVersionV2='need-evidence-label-bundle-and-review-v2';
export type SemanticReviewV2={id:string;targets:{targetId:string;semanticPass:boolean;alternativeEvidencePass:boolean;reason:string}[];reviewer:string;blindToMethodAndCost:boolean};
export function anonymousIdV2(task:unknown,answer:unknown){return digest(canonical({task,answer}));}
export function gradeAnswerV2(taskId:string,answer:any,expected:any,review:SemanticReviewV2|undefined){
 return Object.entries(expected).map(([targetId,g]:[string,any])=>{
  const a=answer?.targets.find((x:any)=>x.targetId===targetId),refs=new Set<string>(a?.evidenceRefs.map((r:any)=>`${r.docId}/${r.passageId}`)??[]);
  const autoBundle=!!a&&g.bundles.some((b:string[])=>b.every(ref=>refs.has(ref)));
  const r=review?.targets.find(x=>x.targetId===targetId);
  const reviewed=!!r&&typeof r.semanticPass==='boolean'&&typeof r.alternativeEvidencePass==='boolean'&&r.reason.trim().length>0&&!!review?.reviewer&&review.blindToMethodAndCost===true;
  const evidencePass=autoBundle||reviewed&&r!.alternativeEvidencePass&&(g.label==='insufficient'||refs.size>0);
  return {taskId,targetId,labelCorrect:a?.label===g.label,autoBundle,evidencePass,reviewed,semanticPass:reviewed&&r!.semanticPass,
   extraReferences:[...refs].filter(ref=>!g.bundles.flat().includes(ref)),
   pass:!!a&&a.label===g.label&&evidencePass&&reviewed&&r!.semanticPass};
 });
}
export function gradeEvidenceAttemptV2(directory:string,goldPath:string,reviews:readonly SemanticReviewV2[]=[]){
 const {output:o}=verifyAttempt(directory),gold=JSON.parse(readFileSync(goldPath,'utf8'));
 if(gold.version!=='need-evidence-gold-v2')throw new Error('V2_GOLD_VERSION');
 const expected=gold.tasks[o.taskId];if(!expected)throw new Error('V2_GOLD_TASK_MISSING');
 const task=o.audit?.task,id=anonymousIdV2(task,o.answer),matches=reviews.filter(r=>r.id===id);
 if(matches.length>1)throw new Error('V2_DUPLICATE_SEMANTIC_REVIEW');
 const review=matches[0];
 if(review&&(review.targets.length!==Object.keys(expected).length||new Set(review.targets.map(t=>t.targetId)).size!==Object.keys(expected).length))throw new Error('V2_REVIEW_TARGETS');
 const actualRoot=!!o.phases?.some((p:any)=>p.taskId===o.taskId&&p.kind==='final'&&p.actor==='A'&&p.status==='success');
 const legal=actualRoot&&!!o.answer&&o.report.results.some((r:any)=>r.taskId===o.taskId&&r.status==='success'&&!r.workUnit)&&
  o.usage.logicalCalls<=20&&o.report.usage.toolCalls<=96&&o.elapsedMs<=600000;
 const targets=gradeAnswerV2(o.taskId,legal?o.answer:null,expected,review);
 return {version:scorerVersionV2,taskId:o.taskId,family:task?.family,method:o.method,directory,anonymousId:id,
  legal,rootPass:legal&&targets.every(t=>t.pass),targets,usage:o.usage,elapsedMs:o.elapsedMs,
  reviewStatus:targets.every(t=>t.reviewed)?'reviewed':'unreviewed_counts_as_failure',
  reviewLimit:'Same implementation agent may review; no independent human or statistically generalizable result is implied.'};
}
