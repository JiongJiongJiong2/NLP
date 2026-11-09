import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { canonical,digest } from '../src/strategies/bounty/text-evidence/contracts.js';
import { verifyReceipt } from '../src/strategies/bounty/text-evidence/session.js';
import { verifyAttempt } from './text-evidence-io.js';
import type { ContributionV2 } from './need-evidence-gates.js';
export function inspectAttemptV2(directory:string){
 const {output:o}=verifyAttempt(directory),a=o.audit;
 if(o.version!=='need-evidence-output-v2')return {valid:false,issues:['fatal or unknown output'],output:o,events:[],sessionEvents:[]};
 const events=readFileSync(join(directory,'trace',o.report.runId,'events.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
 const sessionEvents=readFileSync(join(directory,'private-session','session.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
 const issues:string[]=[];
 for(const [,done] of [...a.completions,...a.refusals]){
  const r=done.receipt,key=r.kind==='text-evidence-declined-v2'?a.refusalPublicKey:a.publicKey;
  if(!verifyReceipt(r,key)||r.payloadHash!==digest(done.answer)||r.rootTaskId!==o.taskId||!a.units.some(([id,u]:any)=>id===r.workUnitId&&u.actor===r.actor))issues.push('receipt identity or signature');
 }
 for(const report of a.deliveries){
  const request=a.requests.find((r:any)=>r.requestId===report.requestId);
  if(!request||request.targetHash!==report.targetHash||report.corpusSha256!==a.task.corpusSha256)issues.push('delivery version');
  const logs=report.queryIds.map((id:string)=>a.accesses.find((x:any)=>x.id===id&&x.actor===report.actor&&x.workUnitId===report.workUnitId));
  if(logs.some((x:any)=>!x))issues.push('delivery private access');
  for(const e of report.evidence)if(digest(e.quote)!==e.reference.passageSha256||!logs.some((x:any)=>x?.kind==='read'&&x.data.passages.some((p:any)=>canonical(p.reference)===canonical(e.reference)&&p.text===e.quote)))issues.push('same-unit read or quote');
 }
 for(const p of o.packets){
  const packet=JSON.parse(p.prompt.split('TEXT_EVIDENCE_PACKET\n')[1]);
  if(p.phaseProjectionSha256!==digest(canonical({prompt:p.prompt,systemPrompt:p.systemPrompt,tools:p.tools})))issues.push('phase projection hash');
  if(p.phase==='helper'&&(packet.privateProgress!==null||packet.unresolvedGap!==null||packet.restoredOwnerAction!==null||packet.lastOutcome!==null||
   ['ownRecentAccesses','accessBindings','deliveries','responses','memory','roles'].some(k=>packet[k]?.length!==0)||
   packet.request.progress!=='Resolve this neutral public evidence question. The owner judgment is withheld.'||packet.request.alreadySeenEvidenceIds.length))issues.push('blind packet scope');
  if(p.phase==='helper'&&p.tools.some((t:any)=>['save_progress','read_shared','validate_answer','respond_to_evidence'].includes(t.name)))issues.push('blind tool scope');
 }
 const calls=events.filter((e:any)=>e.type==='pi.model_request.started').length,http=events.filter((e:any)=>e.type==='pi.http_request.started').length;
 const projections=events.filter((e:any)=>e.type==='member.bounty.text_evidence_v2.wire_projection');
 for(const e of projections){
  if(digest(e.data.body)!==e.data.bodySha256)issues.push('wire projection hash');
  const phase=o.packets.find((p:any)=>p.taskId===e.data.workUnitId),payload=JSON.parse(e.data.body);
  const texts=(payload.messages??[]).flatMap((m:any)=>typeof m.content==='string'?[m.content]:Array.isArray(m.content)?m.content.filter((c:any)=>c.type==='text').map((c:any)=>c.text):[]);
  if(!phase||!texts.some((text:string)=>text.includes(phase.prompt)))issues.push('wire/phase input mismatch');
  if(phase&&canonical(payload.tools??[])!==canonical(phase.tools.map((t:any)=>({type:'function',function:{name:t.name,description:t.description,parameters:t.parameters}}))))issues.push('wire/phase tool mismatch');
 }
 if(http>0&&projections.length!==http)issues.push('missing live request projection');
 if(calls!==o.usage.actualLogicalCalls||http!==o.usage.actualHttpAttempts||http>calls)issues.push('request accounting');
 if(o.usage.logicalCalls>20||o.report.usage.toolCalls>96||o.phases.filter((p:any)=>p.kind==='final').length>1)issues.push('root resource or invocation bound');
 if(o.answer&&!o.phases.some((p:any)=>p.kind==='final'&&p.taskId===o.taskId&&p.actor==='A'&&p.status==='success'))issues.push('actual root');
 return {valid:issues.length===0,issues,output:o,events,sessionEvents};
}
export type ContributionReviewV2=ContributionV2&{requestId:string;reportSemanticPass:boolean|null;reportSemanticsReason:string};
/** A manual necessity/visibility interpretation cannot bypass the signed event chain. */
export function inspectContributionV2(directory:string,review:ContributionReviewV2,pairedResolution?:{taskId:string;targetId:string;C:{legal:boolean;targetPass:boolean;reasoningWrong:boolean};V:{legal:boolean;targetPass:boolean}}){
 const inspection=inspectAttemptV2(directory),o=inspection.output,a=o.audit,issues=[...inspection.issues];
 const request=a?.requests.find((r:any)=>r.requestId===review.requestId&&r.targetId===review.targetId);
 if(!request||o.taskId!==review.taskId)issues.push('request scope');
 const reports=a?.deliveries.filter((d:any)=>d.requestId===review.requestId)??[];
 if(!reports.length&&review.reportSemanticPass!==null)issues.push('no formal report exists for semantic rating');
 const beforeIndex=inspection.sessionEvents.findIndex((e:any)=>e.type==='request_created'&&e.data.request.requestId===review.requestId);
 const before=beforeIndex<0?[]:inspection.sessionEvents.slice(0,beforeIndex);
 const ownReads=before.filter((e:any)=>e.type==='read'&&e.data.actor==='A').flatMap((e:any)=>e.data.passages);
 const ownSnippets=before.filter((e:any)=>e.type==='search'&&e.data.actor==='A').flatMap((e:any)=>e.data.results);
 const sourceEvidence=reports.flatMap((d:any)=>d.evidence.map((e:any)=>({...e,deliveryId:d.id})));
 const key=(r:any)=>`${r.docId}/${r.passageId}`;
 for(const id of review.sourceChain){
  const evidence=sourceEvidence.find((e:any)=>key(e.reference)===id);
  if(!evidence||!a.responses.some((r:any)=>r.deliveryId===evidence.deliveryId)||
   !o.answer?.targets.find((t:any)=>t.targetId===review.targetId)?.evidenceRefs.some((r:any)=>key(r)===id))issues.push('formal delivery, explicit owner response or root use missing');
  if(review.category==='new_necessary_fact'&&evidence&&(ownReads.some((p:any)=>key(p.reference)===id||p.text===evidence.quote)||ownSnippets.some((p:any)=>p.snippet.includes(evidence.quote.trim()))))issues.push('claimed new passage already visible');
 }
 let interpretationBasis:string=review.category;
 if(review.category==='correct_reinterpretation'){
  const gap=a?.importedOwnerState?.gap??a?.gaps.map(([,g]:any)=>g).find((g:any)=>g.targetId===review.targetId);
  const final=o.answer?.targets.find((t:any)=>t.targetId===review.targetId);
  const resolvedUnknown=gap?.judgment==='unknown'&&pairedResolution!==undefined&&pairedResolution.taskId===o.taskId&&pairedResolution.targetId===review.targetId&&pairedResolution.C.legal&&pairedResolution.V.legal&&pairedResolution.C.targetPass===false&&pairedResolution.C.reasoningWrong===true&&pairedResolution.V.targetPass===true;
  interpretationBasis=resolvedUnknown?'resolved_unknown_vs_paired_C_not_a_claim_of_prior_error':gap?.judgment==='unknown'?'unverified_unknown_state':'explicit_prior_judgment';
  if(!gap||!final||(!resolvedUnknown&&(gap.judgment==='unknown'||gap.judgment===final.label)))issues.push(pairedResolution?'no explicit prior wrong judgment or legal paired uncertainty-resolution evidence':'no explicit prior wrong judgment');
 }
 const eligibleCategory=['new_necessary_fact','correct_reinterpretation'].includes(review.category);
 const verified=review.verified&&eligibleCategory&&review.sourceChain.length>0&&inspection.valid&&issues.length===0&&!!review.priorVisibilityAudit&&!!review.beforeState&&!!review.ownerUse&&!!review.reviewer;
 return {review:{...review,verified,reportSemanticPass:reports.length?review.reportSemanticPass:null},issues,interpretationBasis,ownerReadRefs:ownReads.map((p:any)=>key(p.reference)),ownerSnippets:ownSnippets,
  limits:'Automated provenance and obvious prior-visibility checks plus disclosed manual semantic/novel-fact review. A changed passage ID alone never establishes new necessary information.'};
}
