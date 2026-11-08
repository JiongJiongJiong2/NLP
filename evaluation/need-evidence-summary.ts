import { readFileSync } from 'node:fs';
import { join,dirname } from 'node:path';
import { Type } from '@sinclair/typebox';
import { canonical,parse } from '../src/strategies/bounty/text-evidence/contracts.js';
import { readFrozenJson,freezeJson } from './io.js';
import { hashFileV2,validateLiveBundleV2 } from './need-evidence-plan.js';
import { inspectAttemptV2,inspectContributionV2,type ContributionReviewV2 } from './need-evidence-audit.js';
import { decideDevelopmentV2 } from './need-evidence-gates.js';
import { decideGap } from '../src/strategies/bounty/text-evidence/policy-v2.js';
import { validatePrefixEnvelope,type PrefixEnvelopeV2 } from './need-evidence-run.js';
import { providerUsageCompleteV2 } from './need-evidence-usage.js';
const text=()=>Type.String({minLength:1,maxLength:4000});
const ContributionSchema=Type.Array(Type.Object({taskId:text(),targetId:text(),requestId:text(),category:Type.Union(['new_necessary_fact','correct_reinterpretation','redundant','wrong','unverified'].map(x=>Type.Literal(x))),
 verified:Type.Boolean(),reportSemanticPass:Type.Union([Type.Boolean(),Type.Null()]),reportSemanticsReason:text(),sourceChain:Type.Array(text(),{maxItems:16,uniqueItems:true}),beforeState:text(),ownerUse:text(),priorVisibilityAudit:text(),reviewer:text()},{additionalProperties:false}),{maxItems:12});
export function loadStageV2(bundlePath:string,key:'D'|'E'){
 const plans=validateLiveBundleV2(bundlePath),directory=join(dirname(bundlePath),key),ended=readFrozenJson(join(directory,'execution-ended.json')) as any,
  grading=readFrozenJson(join(directory,'grading.json')) as any;
 if(ended.bundleSha256!==hashFileV2(bundlePath)||grading.bundleSha256!==ended.bundleSha256||grading.semanticReviewSha256!==hashFileV2(join(directory,'semantic-review.json')))throw new Error('V2_STAGE_REVIEW_BINDING');
 const inspections=ended.rows.filter((r:any)=>r.status==='sealed').map((r:any)=>({row:r,...inspectAttemptV2(r.directory)}));
 return {plans,directory,ended,grading,inspections};
}
export function submitContributionsV2(bundlePath:string,key:'D'|'E',file:string){
 const s=loadStageV2(bundlePath,key),input=parse(ContributionSchema,JSON.parse(readFileSync(file,'utf8'))) as ContributionReviewV2[];
 const requests=s.inspections.filter((i:any)=>['V','W'].includes(i.output.method)).flatMap((i:any)=>i.output.audit.requests.map((r:any)=>({taskId:i.output.taskId,requestId:r.requestId,directory:i.row.directory})));
 if(input.length!==requests.length||new Set(input.map(r=>r.requestId)).size!==input.length)throw new Error('V2_CONTRIBUTION_FULL_REQUEST_DENOMINATOR');
 const audits=input.map(r=>{const request=requests.find((q:any)=>q.taskId===r.taskId&&q.requestId===r.requestId);if(!request)throw new Error('V2_CONTRIBUTION_REQUEST_SCOPE');return inspectContributionV2(request.directory,r);});
 return freezeJson(join(s.directory,'contribution-audit.json'),{bundleSha256:hashFileV2(bundlePath),gradingSha256:hashFileV2(join(s.directory,'grading.json')),inputSha256:hashFileV2(file),submittedReviews:input,audits,
  limits:'All actual requests, including declines/no-delivery/wrong/redundant, are retained. Verified is provenance checks plus disclosed manual fact/visibility review, not an independent human certificate.'});
}
export function summarizeStageV2(bundlePath:string,key:'D'|'E'){
 const s=loadStageV2(bundlePath,key),contributions=readFrozenJson(join(s.directory,'contribution-audit.json')) as any;
 if(contributions.bundleSha256!==hashFileV2(bundlePath)||contributions.gradingSha256!==hashFileV2(join(s.directory,'grading.json')))throw new Error('V2_CONTRIBUTION_GRADING_BINDING');
 const actualCalls=s.inspections.reduce((n:number,i:any)=>n+i.output.usage.actualLogicalCalls,0),actualHttp=s.inspections.reduce((n:number,i:any)=>n+i.output.usage.actualHttpAttempts,0);
 let prefixIntegrity=true;
 if(key==='D'){
  let selected=0;
  prefixIntegrity=s.ended.opportunities.length===8;
  for(let index=0;index<s.ended.opportunities.length;index++){
   const op=s.ended.opportunities[index],prefix=s.inspections.find((i:any)=>i.output.taskId===op.taskId&&i.output.method==='prefix');
   if(!prefix||s.plans.D.entries[index]?.taskId!==op.taskId){prefixIntegrity=false;continue;}
   const cp=readFrozenJson(join(prefix.row.directory,'checkpoint.json')) as PrefixEnvelopeV2;
   validatePrefixEnvelope(cp);
   const eligible=decideGap({action:cp.checkpoint.action?.action??'continue_self',gap:cp.checkpoint.gap??undefined,accesses:cp.checkpoint.bindings,requests:0,
    targets:prefix.output.audit.task.targets.map((t:any)=>t.id),helpers:s.plans.D.publicConfig.agents.filter((a:any)=>a.id!=='A'&&a.capabilities.includes('evidence-search')).map((a:any)=>a.id),
    remaining:{calls:20-cp.usage.modelCalls,ms:600000-cp.elapsedMs,tools:96-cp.usage.toolCalls,dispatches:10-cp.dispatches}}).dispatch;
   const shouldSelect=eligible&&selected<4;if(shouldSelect)selected++;
   const expectedMethods=shouldSelect?(index%2?['V','C']:['C','V']):['C'];
   if(op.eligible!==eligible||op.selected!==shouldSelect||op.checkpointSha256!==cp.sha256||canonical(op.methods)!==canonical(expectedMethods))prefixIntegrity=false;
   if(canonical(s.ended.rows.filter((r:any)=>r.taskId===op.taskId).map((r:any)=>r.method))!==canonical(['prefix',...expectedMethods]))prefixIntegrity=false;
   for(const method of expectedMethods){
    const branch=s.inspections.find((i:any)=>i.output.taskId===op.taskId&&i.output.method===method);
    if(!branch){prefixIntegrity=false;continue;}
    const manifest=readFrozenJson(join(branch.row.directory,'manifest.json')) as any,a=branch.output.audit;
    const imported=a.accesses.filter((x:any)=>x.workUnitId==='checkpoint-import');
    const normalizeGap=(g:any)=>{if(!g)return null;const {accessIds,...rest}=g;return rest;};
    if(manifest.checkpointSha256!==cp.sha256||canonical(imported.map((x:any)=>x.data))!==canonical(cp.checkpoint.accesses.map(x=>x.data))||
     canonical(a.importedOwnerState.action)!==canonical(cp.checkpoint.action)||canonical(normalizeGap(a.importedOwnerState.gap))!==canonical(normalizeGap(cp.checkpoint.gap))||
     branch.output.usage.logicalCalls!==cp.usage.modelCalls+branch.output.usage.actualLogicalCalls||a.publicKey===prefix.output.audit.publicKey)prefixIntegrity=false;
   }
  }
 }else{
  const expected=s.plans.E.entries.flatMap((e:any,index:number)=>(index%2?['W','S']:['S','W']).map(method=>`${e.taskId}/${method}`));
  if(canonical(s.ended.rows.map((r:any)=>`${r.taskId}/${r.method}`))!==canonical(expected))prefixIntegrity=false;
 }
 const integrity=prefixIntegrity&&s.ended.stopReason===null&&s.ended.unrun.length===0&&s.ended.rows.every((r:any)=>r.status==='sealed')&&s.inspections.every((i:any)=>i.valid)&&
  s.ended.logicalReservations>=actualCalls&&s.ended.logicalReservations<=s.plans[key].budget.logicalCalls&&s.ended.httpReservations===actualHttp&&actualHttp<=actualCalls;
 const methods=key==='D'?['C','V']:['S','W'];
 const totals=Object.fromEntries(methods.map(method=>{
  const grades=s.grading.grades.filter((g:any)=>g.method===method),complete=grades.length>0&&grades.every((g:any)=>g.usage&&typeof g.elapsedMs==='number');
  return [method,{planned:s.ended.plannedRoots.filter((r:any)=>r.method===method).length,started:s.ended.rows.filter((r:any)=>r.method===method).length,
   graded:grades.length,passed:grades.filter((g:any)=>g.rootPass).length,subtargets:grades.reduce((n:number,g:any)=>n+g.targets.filter((t:any)=>t.pass).length,0),
   subtargetDenominator:grades.reduce((n:number,g:any)=>n+g.targets.length,0),complete,
   elapsedMs:complete?grades.reduce((n:number,g:any)=>n+g.elapsedMs,0):null,
   logicalCalls:complete?grades.reduce((n:number,g:any)=>n+g.usage.logicalCalls,0):null,
   tokenComplete:complete&&grades.every((g:any)=>g.usage.tokenAvailability==='complete'),
   knownTokens:grades.reduce((n:number,g:any)=>n+(g.usage?.tokens?.totalTokens??0),0)}];
 }));
 for(const method of methods){
  const times=s.grading.grades.filter((g:any)=>g.method===method&&Number.isFinite(g.elapsedMs)).map((g:any)=>g.elapsedMs).sort((a:number,b:number)=>a-b),n=times.length;
  Object.assign(totals[method]!,{timeSamples:n,medianMs:n?(n%2?times[Math.floor(n/2)]:(times[n/2-1]+times[n/2])/2):null,p90Ms:n?times[Math.ceil(n*.9)-1]:null});
 }
 const pairs=s.plans[key].entries.map((e:any)=>{
  const a=s.grading.grades.find((g:any)=>g.taskId===e.taskId&&g.method===methods[0]),b=s.grading.grades.find((g:any)=>g.taskId===e.taskId&&g.method===methods[1]);
  return {taskId:e.taskId,family:e.family,first:a??null,second:b??null,
   outcome:!a||!b||!a.usage||!b.usage?'incomplete':a.rootPass&&b.rootPass?'both':a.rootPass?'first-only':b.rootPass?'second-only':'neither',
   elapsedDifferenceMs:a?.elapsedMs!=null&&b?.elapsedMs!=null?b.elapsedMs-a.elapsedMs:null};
 });
 const paired=pairs.filter((p:any)=>p.outcome!=='incomplete'),common=paired.filter((p:any)=>p.outcome==='both');
 const pairCosts=(rows:any[])=>({pairs:rows.length,firstElapsedMs:rows.reduce((n,p)=>n+p.first.elapsedMs,0),secondElapsedMs:rows.reduce((n,p)=>n+p.second.elapsedMs,0),
  firstCalls:rows.reduce((n,p)=>n+p.first.usage.logicalCalls,0),secondCalls:rows.reduce((n,p)=>n+p.second.usage.logicalCalls,0)});
 const families=[...new Set(pairs.map((p:any)=>p.family))].map(family=>{
  const rows=pairs.filter((p:any)=>p.family===family);return {family,pairs:rows.length,completePairs:rows.filter((p:any)=>p.outcome!=='incomplete').length,
   firstOnly:rows.filter((p:any)=>p.outcome==='first-only').length,secondOnly:rows.filter((p:any)=>p.outcome==='second-only').length,both:rows.filter((p:any)=>p.outcome==='both').length,neither:rows.filter((p:any)=>p.outcome==='neither').length};
 });
 const httpRecords=s.inspections.flatMap((i:any)=>i.events.filter((e:any)=>e.type==='pi.http_request.started').map((e:any)=>({attempt:i.row.directory,event:e,
  usage:i.events.find((w:any)=>w.type==='pi.wire_response'&&w.taskId===e.taskId&&w.data.logicalCall===e.data.logicalCall)?.data})));
 const usageComplete=httpRecords.filter((r:any)=>r.usage?.usageAvailability==='available'&&providerUsageCompleteV2(r.usage.providerUsage)).length;
 const reportCounts={requests:s.inspections.reduce((n:number,i:any)=>n+i.output.audit.requests.length,0),deliveries:s.inspections.reduce((n:number,i:any)=>n+i.output.audit.deliveries.length,0),
  helperUnitsStarted:s.inspections.reduce((n:number,i:any)=>n+i.output.phases.filter((p:any)=>p.kind==='helper').length,0),
  helperUnitsProtocolComplete:s.inspections.reduce((n:number,i:any)=>n+i.output.phases.filter((p:any)=>p.kind==='helper'&&p.status==='success').length,0),
  declines:s.inspections.reduce((n:number,i:any)=>n+i.output.audit.refusals.length,0),adopted:s.inspections.reduce((n:number,i:any)=>n+i.output.audit.responses.filter((r:any)=>r.action==='adopt').length,0),
  semanticallyValidReports:contributions.audits.filter((a:any)=>a.review.reportSemanticPass===true).length,
  wrongReports:contributions.audits.filter((a:any)=>a.review.reportSemanticPass===false).length,unverifiedReports:contributions.audits.filter((a:any)=>a.review.reportSemanticPass===null).length};
 const firstHelperActions=s.inspections.flatMap((i:any)=>i.output.phases.filter((p:any)=>p.kind==='helper').map((p:any)=>i.events.find((e:any)=>e.data.workUnitId===p.taskId&&['member.bounty.text_evidence.search','member.bounty.text_evidence.read','member.bounty.text_evidence_v2.declined'].includes(e.type))?.type));
 Object.assign(reportCounts,{acceptedByFirstWork:firstHelperActions.filter((name:any)=>['member.bounty.text_evidence.search','member.bounty.text_evidence.read'].includes(name)).length,declinedAtFirstAction:firstHelperActions.filter((name:any)=>name==='member.bounty.text_evidence_v2.declined').length,
  noFormalDeliveryOrDecline:reportCounts.helperUnitsStarted-reportCounts.deliveries-reportCounts.declines,requestedButNotStarted:reportCounts.requests-reportCounts.helperUnitsStarted});
 let decision:any,opportunityAudit:any=null;
 if(key==='D'){
  const triggerFile=readFrozenJson(join(s.directory,'trigger-review.json')) as any;
  if(triggerFile.bundleSha256!==hashFileV2(bundlePath)||triggerFile.executionSha256!==hashFileV2(join(s.directory,'execution-ended.json'))||triggerFile.inputSha256!==hashFileV2(join(s.directory,'trigger-review-input.json')))throw new Error('V2_TRIGGER_REVIEW_BINDING');
  const points=s.ended.opportunities.filter((p:any)=>p.selected).map((p:any)=>({...p,eligible:true,
   C:s.grading.grades.find((g:any)=>g.taskId===p.taskId&&g.method==='C'),V:s.grading.grades.find((g:any)=>g.taskId===p.taskId&&g.method==='V')}));
  for(const point of points){const review=triggerFile.reviews.find((r:any)=>r.taskId===point.taskId);point.eligible=review?.qualified===true&&review.neutralQuestion===true;}
  const triggerInput=readFrozenJson(join(s.directory,'trigger-review-input.json')) as any;
  opportunityAudit={denominator:8,unresolvedProblems:triggerFile.reviews.filter((r:any)=>r.unresolvedProblem).length,
   ownerRequests:triggerInput.payload.filter((p:any)=>p.prefix?.action?.action==='request_peer').length,codeEligible:s.ended.opportunities.filter((p:any)=>p.eligible).length,
   selected:s.ended.opportunities.filter((p:any)=>p.selected).length,qualifiedSelected:points.filter((p:any)=>p.eligible).length,
   unresolvedWithoutOwnerRequest:triggerFile.reviews.filter((r:any)=>r.unresolvedProblem&&triggerInput.payload.find((p:any)=>p.taskId===r.taskId)?.prefix?.action?.action!=='request_peer').map((r:any)=>r.taskId),
   selectedButDisqualified:points.filter((p:any)=>!p.eligible).map((p:any)=>p.taskId),scope:'Only the frozen first-prefix observation per task; later states are trace evidence, not replacement checkpoints.'};
  decision={...decideDevelopmentV2(points,contributions.audits.map((a:any)=>a.review),integrity),triggerReviewSha256:hashFileV2(join(s.directory,'trigger-review.json'))};
 }else{
  const S=totals.S!,W=totals.W!,valid=contributions.audits.filter((a:any)=>a.review.verified&&s.grading.grades.some((g:any)=>g.method==='W'&&g.taskId===a.review.taskId&&g.rootPass&&g.targets.some((t:any)=>t.targetId===a.review.targetId&&t.pass))),families=new Set(valid.map((a:any)=>s.plans.E.entries.find((e:any)=>e.taskId===a.review.taskId).family));
  const gates={integrity,completePairs:pairs.length===12&&pairs.every((p:any)=>p.outcome!=='incomplete'),roots:W.passed>=S.passed,subtargets:W.subtargets>=S.subtargets,
   time:S.complete&&W.complete&&W.elapsedMs<=S.elapsedMs,calls:S.complete&&W.complete&&W.logicalCalls<=S.logicalCalls*1.1,
   tokens:S.tokenComplete&&W.tokenComplete&&W.knownTokens<=S.knownTokens*1.1,contributions:families.size>=2};
  decision={gates,decision:Object.values(gates).every(Boolean)?'PASS_E_OBSERVED_STRICT_GATES':'STOP_E',
   attribution:'Small developer-constructed family split; no helper identity effect or future-task statistical non-inferiority claim.'};
 }
 const binding={bundleSha256:hashFileV2(bundlePath),executionSha256:hashFileV2(join(s.directory,'execution-ended.json')),
  gradingSha256:hashFileV2(join(s.directory,'grading.json')),contributionSha256:hashFileV2(join(s.directory,'contribution-audit.json'))};
 const failureModes={noLegalRoot:s.grading.grades.filter((g:any)=>!g.legal).length,labelFailures:s.grading.grades.reduce((n:number,g:any)=>n+g.targets.filter((t:any)=>t.labelCorrect===false).length,0),
  evidenceFailures:s.grading.grades.reduce((n:number,g:any)=>n+g.targets.filter((t:any)=>t.evidencePass===false).length,0),semanticFailures:s.grading.grades.reduce((n:number,g:any)=>n+g.targets.filter((t:any)=>t.reviewed&&t.semanticPass===false).length,0),
  workUnitErrors:s.inspections.flatMap((i:any)=>i.output.phases.filter((p:any)=>p.error).map((p:any)=>({taskId:i.output.taskId,method:i.output.method,kind:p.kind,error:p.error,phaseTimedOut:p.phaseTimedOut}))),
  note:'Check-level counts overlap; actual work-unit errors remain separate from final root correctness.'};
 const summary={version:'need-evidence-summary-v2',scope:s.plans.bundle.fixture?'SCRIPTED ENGINEERING; NO MODEL PERFORMANCE CLAIM':'local developer-verified RFC evidence experiment',stage:key,...binding,integrity,totals,pairs,families,pairedCosts:pairCosts(paired),commonPassCosts:pairCosts(common),reportCounts,failureModes,decision,
  actualBatch:{logicalReservations:s.ended.logicalReservations,httpReservations:s.ended.httpReservations,observedLogicalCalls:actualCalls,observedHttpAttempts:actualHttp,batchWallMs:s.ended.batchWallMs},
  usageCompleteness:{httpAttempts:httpRecords.length,completeUsage:usageComplete,missingUsage:httpRecords.length-usageComplete,unfinishedRows:s.ended.rows.filter((r:any)=>r.status!=='sealed').length},
  opportunityDenominator:key==='D'?s.plans.D.entries.length:null,opportunities:s.ended.opportunities,opportunityAudit,
  interpretation:'Virtual roots each include shared prefix; actual batch pays prefix once. D performance comparisons use selected complete pairs, not the unequal C-all/V-selected totals. Unrun time/token is missing, not zero. Synthetic-zero token records never establish a live cost gate.'};
 return {summary,decision:{...binding,...decision}};
}
export function sealSummaryV2(bundlePath:string,key:'D'|'E'){
 const {summary,decision}=summarizeStageV2(bundlePath,key),directory=join(dirname(bundlePath),key);
 freezeJson(join(directory,'summary.json'),summary);freezeJson(join(directory,'decision.json'),decision);return summary;
}
/** Recompute the D decision and all artifact bindings, rather than trusting an editable decision field. */
export function validateEContinuationV2(bundlePath:string){
 const path=join(dirname(bundlePath),'D','decision.json'),stored=readFrozenJson(path),actual=summarizeStageV2(bundlePath,'D').decision;
 if(canonical(stored)!==canonical(actual)||actual.decision!=='ELIGIBLE_E_VS_C')throw new Error('V2_E_FROZEN_D_GATE_NOT_MET');
 return actual;
}
