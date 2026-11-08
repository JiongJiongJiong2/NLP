import { readFileSync } from 'node:fs';
import { verifyAttempt } from '../text-evidence-io.js';
export const scorerVersion='text-evidence-bundles-v1';
// Canary supports an actual module-load isolation audit, not just a dependency claim.
if(process.env.TEXT_EVIDENCE_FORBID_SCORER_IMPORT==='1')throw new Error('SCORER_IMPORT_CANARY');
export function gradeTextAttempt(directory:string,goldPath:string){
 const {output:o}=verifyAttempt(directory),gold=JSON.parse(readFileSync(goldPath,'utf8'));
 if(o.version==='text-evidence-fatal-v1')return{version:scorerVersion,taskId:o.taskId,method:o.method,rootPass:false,unfinished:true,error:o.error};
 if(gold.version!=='text-evidence-gold-v1')throw new Error('GOLD_VERSION');
 const expected=gold.tasks[o.taskId];if(!expected)throw new Error('GOLD_TASK_MISSING');
 const targets=Object.entries(expected).map(([id,e]:[string,any])=>{
  const a=o.answer?.targets.find((x:any)=>x.targetId===id),refs=new Set(a?.evidenceRefs.map((r:any)=>`${r.docId}/${r.passageId}`)??[]);
  return{targetId:id,labelCorrect:a?.label===e.label,evidenceCoverage:!!a&&e.bundles.some((bundle:string[])=>bundle.every(r=>refs.has(r))),
   novelReferences:[...refs].filter(r=>!e.bundles.flat().includes(r))};
 });
 const requestById=new Map(o.audit.requests.map((r:any)=>[r.requestId,r]));
 const evidence=o.audit.deliveries.map((d:any)=>{
  const request:any=requestById.get(d.requestId),e=expected[request.targetId],refs=new Set(d.evidence.map((x:any)=>`${x.reference.docId}/${x.reference.passageId}`));
  // Useful partial evidence is distinct from covering a whole compound target.
  const relation=e.label==='supported'?'supports':e.label==='refuted'?'contradicts':'background';
  const completeEvidenceBundle=e.bundles.some((b:string[])=>b.length>0&&b.every(r=>d.evidence.some((x:any)=>`${x.reference.docId}/${x.reference.passageId}`===r&&x.relation===relation)));
  const semanticValid=e.label==='insufficient'?d.status==='no_evidence_found':d.status==='evidence_found'&&d.evidence.length>0&&d.evidence.every((x:any)=>e.bundles.flat().includes(`${x.reference.docId}/${x.reference.passageId}`)&&x.relation===relation);
  const seen=new Set(request.alreadySeenEvidenceIds),newRefs=[...refs].filter(r=>!seen.has(r));
  return{id:d.id,delivered:true,provenanceValid:d.provenanceValid,semanticallyValid:semanticValid,completeEvidenceBundle,ownerAdopted:o.audit.responses.some((r:any)=>r.deliveryId===d.id&&r.action==='adopt'),
   novelPassageIds:newRefs,informationGain:'not causally established; repeated text/sourceId require separate audit'};
 });
 const actualRoot=o.phases.some((p:any)=>p.taskId===o.taskId&&p.kind==='final'&&p.status==='success'),rootPass=actualRoot&&!!o.answer&&targets.every(t=>t.labelCorrect&&t.evidenceCoverage)
  &&o.report.usage.modelCalls<=20&&o.report.usage.toolCalls<=96&&o.elapsedMs<=600000;
 return{version:scorerVersion,taskId:o.taskId,method:o.method,rootPass,actualRoot,jsonLegal:o.parsed!==null,provenanceValid:!!o.answer,targets,evidence,
  usage:o.usage,elapsedMs:o.elapsedMs,review:gold.review,semanticScope:'deterministic preannotated labels and required evidence bundles; free-form prose is not generally entailment-checked'};
}
