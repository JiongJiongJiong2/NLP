import {readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {Type} from '@sinclair/typebox';
import {canonical,parse,digest} from '../src/strategies/bounty/text-evidence/contracts.js';
import {freezeJson,readFrozenJson} from './io.js';
import {hashFileV2} from './need-evidence-plan.js';
import {validatePilotV3,pilotRulesV3} from './gap-pilot-plan.js';
import {prefixEligibilityV3,suffixOrderV3} from './gap-pilot-run.js';
import {loadTextTask} from './adapters/text-evidence.js';
import {inspectAttemptV2,inspectContributionV2,type ContributionReviewV2} from './need-evidence-audit.js';
import {providerUsageCompleteV2} from './need-evidence-usage.js';
import type {PrefixEnvelopeV2} from './need-evidence-run.js';
const text=()=>Type.String({minLength:1,maxLength:4000});
const Triggers=Type.Array(Type.Object({taskId:text(),unresolvedProblem:Type.Boolean(),qualified:Type.Boolean(),neutralQuestion:Type.Boolean(),reason:text(),reviewer:text()},{additionalProperties:false}),{minItems:4,maxItems:4});
const Semantics=Type.Array(Type.Object({id:Type.String({pattern:'^[a-f0-9]{64}$'}),reviewer:text(),blindToMethodAndCost:Type.Literal(true),targets:Type.Array(Type.Object({targetId:text(),semanticPass:Type.Boolean(),alternativeEvidencePass:Type.Boolean(),reason:text()},{additionalProperties:false}),{minItems:1,maxItems:8})},{additionalProperties:false}),{maxItems:6});
const Contributions=Type.Array(Type.Object({taskId:text(),targetId:text(),requestId:text(),category:Type.Union(['new_necessary_fact','correct_reinterpretation','redundant','wrong','unverified'].map(x=>Type.Literal(x))),verified:Type.Boolean(),reportSemanticPass:Type.Union([Type.Boolean(),Type.Null()]),reportSemanticsReason:text(),sourceChain:Type.Array(text(),{maxItems:16,uniqueItems:true}),beforeState:text(),ownerUse:text(),priorVisibilityAudit:text(),reviewer:text()},{additionalProperties:false}),{maxItems:2});
export function pilotStageV3(path:string,key:'P'|'Q'){
 const plans=validatePilotV3(path),dir=join(dirname(path),key),ended=readFrozenJson(join(dir,'execution-ended.json')) as any;
 if(ended.version!=='gap-pilot-execution-v3'||ended.bundleSha256!==hashFileV2(path)||ended.stage!==key)throw Error('PILOT_ENDED_IDENTITY');
 const inspections=ended.rows.filter((r:any)=>r.status==='sealed').map((row:any)=>({row,...inspectAttemptV2(row.directory)}));
 return {plans,dir,ended,inspections};
}
export function exportPilotTriggersV3(path:string,key:'P'|'Q'){
 const s=pilotStageV3(path,key),payload=s.plans[key].entries.map((e:any)=>{
  const p=s.inspections.find((i:any)=>i.row.method==='prefix'&&i.row.taskId===e.taskId);
  return {taskId:e.taskId,task:loadTextTask(e.taskPath,e.corpusPath).task,prefix:p?(readFrozenJson(join(p.row.directory,'checkpoint.json')) as PrefixEnvelopeV2).checkpoint:null};
 });
 return freezeJson(join(s.dir,'trigger-review-input.json'),{bundleSha256:hashFileV2(path),endedSha256:hashFileV2(join(s.dir,'execution-ended.json')),payload,rubric:'Prefix only: specific uncovered question, actual failed queries/read scope, neutral question. No suffix answers/scores/costs. Direct/no-decision/no-gap/unrun all remain denominator. Already-covered requests are unqualified; do not replace a selected point.'});
}
export function submitPilotTriggersV3(path:string,key:'P'|'Q',file:string){
 const s=pilotStageV3(path,key),view=readFrozenJson(join(s.dir,'trigger-review-input.json')) as any,reviews=parse(Triggers,JSON.parse(readFileSync(file,'utf8')));
 if(new Set(reviews.map(r=>r.taskId)).size!==4||reviews.some(r=>!view.payload.some((p:any)=>p.taskId===r.taskId)||r.qualified&&!view.payload.find((p:any)=>p.taskId===r.taskId)?.prefix?.gap))throw Error('PILOT_TRIGGER_DENOMINATOR');
 return freezeJson(join(s.dir,'trigger-review.json'),{bundleSha256:hashFileV2(path),endedSha256:hashFileV2(join(s.dir,'execution-ended.json')),inputSha256:hashFileV2(join(s.dir,'trigger-review-input.json')),reviews});
}
export async function exportPilotAnswersV3(path:string,key:'P'|'Q'){
 const s=pilotStageV3(path,key),tr=readFrozenJson(join(s.dir,'trigger-review.json')) as any;
 if(tr.bundleSha256!==hashFileV2(path)||tr.endedSha256!==hashFileV2(join(s.dir,'execution-ended.json'))||tr.inputSha256!==hashFileV2(join(s.dir,'trigger-review-input.json')))throw Error('PILOT_PREFIX_REVIEW_FIRST');
 const scorer=await import('./scorers/need-evidence.js'),payload=new Map<string,any>(),mapping:any[]=[];
 for(const i of s.inspections){if(i.row.method==='prefix'||!i.output.answer)continue;
  const id=scorer.anonymousIdV2(i.output.audit.task,i.output.answer),e=s.plans[key].entries.find((e:any)=>e.taskId===i.output.taskId);
  payload.set(id,{id,task:i.output.audit.task,answer:i.output.answer,corpus:loadTextTask(e.taskPath,e.corpusPath).corpus.snapshot()});mapping.push({id,taskId:e.taskId,method:i.row.method,directory:i.row.directory});
 }
 freezeJson(join(s.dir,'blind-answer-review.json'),{bundleSha256:hashFileV2(path),payload:[...payload.values()].sort((a,b)=>a.id.localeCompare(b.id)),rubric:'Check exact necessary premises/version/scope and explanation. Compatible background permitted. Full alternative citation bundles require explicit source/fact justification. Do not inspect method/cost mapping before sealing judgments. Same implementation reviewer disclosed.'});
 freezeJson(join(s.dir,'blind-mapping-private.json'),{mapping});
 return join(s.dir,'blind-answer-review.json');
}
export function submitPilotAnswersV3(path:string,key:'P'|'Q',file:string){
 const s=pilotStageV3(path,key),view=readFrozenJson(join(s.dir,'blind-answer-review.json')) as any,reviews=parse(Semantics,JSON.parse(readFileSync(file,'utf8')));
 if(reviews.length!==view.payload.length||new Set(reviews.map(r=>r.id)).size!==reviews.length)throw Error('PILOT_SEMANTIC_DENOMINATOR');
 for(const r of reviews){const p=view.payload.find((p:any)=>p.id===r.id);if(!p||r.targets.length!==p.task.targets.length||new Set(r.targets.map(t=>t.targetId)).size!==p.task.targets.length||r.targets.some(t=>!p.task.targets.some((x:any)=>x.id===t.targetId)))throw Error('PILOT_TARGET_SCOPE');}
 return freezeJson(join(s.dir,'semantic-review.json'),{bundleSha256:hashFileV2(path),blindSha256:hashFileV2(join(s.dir,'blind-answer-review.json')),reviews});
}
export async function scorePilotV3(path:string,key:'P'|'Q'){
 const s=pilotStageV3(path,key),review=readFrozenJson(join(s.dir,'semantic-review.json')) as any;
 if(review.bundleSha256!==hashFileV2(path)||review.blindSha256!==hashFileV2(join(s.dir,'blind-answer-review.json')))throw Error('PILOT_SEMANTIC_BINDING');
 const scorer=await import('./scorers/need-evidence.js');
 const grades=s.inspections.filter((i:any)=>i.row.method!=='prefix').map((i:any)=>{
  const g=scorer.gradeEvidenceAttemptV2(i.row.directory,s.plans[key].goldPath,review.reviews),legal=g.legal&&Number.isFinite(i.row.elapsedMs)&&i.row.elapsedMs<=600000;
  return {...g,legal,rootPass:g.rootPass&&legal,targets:g.targets.map(t=>({...t,pass:t.pass&&legal})),runtimeRecordedElapsedMs:g.elapsedMs,elapsedMs:i.row.elapsedMs};
 });
 for(const root of s.ended.plannedRoots)if(!grades.some((g:any)=>g.taskId===root.taskId&&g.method===root.method)){
  const e=s.plans[key].entries.find((e:any)=>e.taskId===root.taskId),{task}=loadTextTask(e.taskPath,e.corpusPath);
  grades.push({...root,directory:null,legal:false,rootPass:false,targets:task.targets.map(t=>({targetId:t.id,pass:false})),elapsedMs:null,usage:null,reviewStatus:s.ended.rows.some((r:any)=>r.taskId===root.taskId&&r.method===root.method)?'started_but_unsealed':'unrun'} as any);
 }
 return freezeJson(join(s.dir,'grading.json'),{bundleSha256:hashFileV2(path),endedSha256:hashFileV2(join(s.dir,'execution-ended.json')),semanticSha256:hashFileV2(join(s.dir,'semantic-review.json')),scorerVersion:scorer.scorerVersionV2,grades});
}
function gradedV3(path:string,key:'P'|'Q'){
 const s=pilotStageV3(path,key),grading=readFrozenJson(join(s.dir,'grading.json')) as any;
 if(grading.bundleSha256!==hashFileV2(path)||grading.endedSha256!==hashFileV2(join(s.dir,'execution-ended.json'))||grading.semanticSha256!==hashFileV2(join(s.dir,'semantic-review.json')))throw Error('PILOT_GRADING_BINDING');
 return {...s,grading};
}
export function submitPilotContributionsV3(path:string,key:'P'|'Q',file:string){
 const s=gradedV3(path,key),reviews=parse(Contributions,JSON.parse(readFileSync(file,'utf8'))) as ContributionReviewV2[],requests=s.inspections.filter((i:any)=>i.row.method==='V').flatMap((i:any)=>i.output.audit.requests.map((r:any)=>({taskId:i.output.taskId,requestId:r.requestId,directory:i.row.directory})));
 if(reviews.length!==requests.length||new Set(reviews.map(r=>r.requestId)).size!==reviews.length)throw Error('PILOT_CONTRIBUTION_DENOMINATOR');
 const audits=reviews.map(r=>{const request=requests.find((q:any)=>q.taskId===r.taskId&&q.requestId===r.requestId);if(!request)throw Error('PILOT_CONTRIBUTION_SCOPE');
  const C=s.grading.grades.find((g:any)=>g.taskId===r.taskId&&g.method==='C'),V=s.grading.grades.find((g:any)=>g.taskId===r.taskId&&g.method==='V');
  const ct=C?.targets.find((t:any)=>t.targetId===r.targetId);
  return inspectContributionV2(request.directory,r,{taskId:r.taskId,targetId:r.targetId,C:{legal:C?.legal===true,targetPass:ct?.pass===true,reasoningWrong:ct?.reviewed===true&&(ct.labelCorrect===false||ct.semanticPass===false)},V:{legal:V?.legal===true,targetPass:V?.targets.find((t:any)=>t.targetId===r.targetId)?.pass===true}});
 });
 return freezeJson(join(s.dir,'contribution-audit.json'),{bundleSha256:hashFileV2(path),gradingSha256:hashFileV2(join(s.dir,'grading.json')),submittedInputSha256:hashFileV2(file),submittedReviews:reviews,audits});
}
const totals=(grades:any[])=>{
 const complete=grades.length>0&&grades.every(g=>g.usage&&Number.isFinite(g.elapsedMs)),tokensComplete=grades.length>0&&grades.every(g=>g.usage?.tokenAvailability==='complete');
 const knownTokens=grades.reduce((n,g)=>n+(g.usage?.tokens?.totalTokens??0),0);
 return {roots:grades.filter(g=>g.rootPass).length,subtargets:grades.reduce((n,g)=>n+g.targets.filter((t:any)=>t.pass).length,0),
  elapsedMs:complete?grades.reduce((n,g)=>n+g.elapsedMs,0):null,calls:complete?grades.reduce((n,g)=>n+g.usage.logicalCalls,0):null,tokens:tokensComplete?knownTokens:null,knownTokens,complete,tokensComplete};
};
/** Frozen exploratory funding gate P, then strict conditional workflow gate Q. */
export function decidePilotV3(key:'P'|'Q',points:any[],contributions:any[],integrity:boolean,fixture=false){
 const C=points.map(p=>p.C),V=points.map(p=>p.V),complete=points.length===2&&points.every(p=>p.eligible&&p.C?.legal&&p.V?.legal&&p.C.usage&&p.V.usage&&Number.isFinite(p.C.elapsedMs)&&Number.isFinite(p.V.elapsedMs));
 const c=totals(C.filter(Boolean)),v=totals(V.filter(Boolean)),limits=pilotRulesV3[key];
 const valid=contributions.filter(x=>{const p=points.find(p=>p.taskId===x.taskId);return x.verified&&x.reportSemanticPass===true&&['new_necessary_fact','correct_reinterpretation'].includes(x.category)&&p?.C?.legal&&p?.V?.legal&&(key==='P'||p.V.rootPass===true)&&p.C.targets.some((t:any)=>t.targetId===x.targetId&&!t.pass)&&p.V.targets.some((t:any)=>t.targetId===x.targetId&&t.pass)&&x.sourceChain.length>0;});
 const families=new Set(valid.map(x=>points.find(p=>p.taskId===x.taskId).family));
 const known=c.tokensComplete&&v.tokensComplete,fixtureOnly=fixture&&key==='P';
 const gates={integrity,complete,qualifiedFamilies:new Set(points.filter(p=>p.eligible).map(p=>p.family)).size===2,rootNonLoss:v.roots>=c.roots,subtargetNonLoss:v.subtargets>=c.subtargets,positiveQualitySignal:v.roots>c.roots||v.subtargets>c.subtargets,
  contributions:families.size===2,time:c.elapsedMs!==null&&v.elapsedMs!==null&&c.elapsedMs>0&&v.elapsedMs<=c.elapsedMs*limits.pairedTimeRatioMax,calls:c.calls!==null&&v.calls!==null&&c.calls>0&&v.calls<=c.calls*limits.pairedCallsRatioMax,
  tokens:known&&c.tokens!==null&&v.tokens!==null&&c.tokens>0&&v.tokens<=c.tokens*limits.pairedTokensRatioMax||fixtureOnly,
  perPointCompute:key==='P'||complete&&points.every(p=>p.C.usage.tokenAvailability==='complete'&&p.V.usage.tokenAvailability==='complete'&&p.V.usage.logicalCalls<=p.C.usage.logicalCalls&&p.V.usage.tokens.totalTokens<=p.C.usage.tokens.totalTokens)};
 return {gates,selected:points.map(p=>p.taskId),validContributions:valid,paired:{C:c,V:v},fixtureOnlySyntheticTokenGate:fixtureOnly,
  decision:Object.values(gates).every(Boolean)?key==='P'?'ELIGIBLE_Q_WORKFLOW_ONLY':'PASS_Q_CONDITIONAL_WORKFLOW':'STOP_'+key,attribution:pilotRulesV3.attribution};
}
export function summarizePilotV3(path:string,key:'P'|'Q'){
 const s=gradedV3(path,key),con=readFrozenJson(join(s.dir,'contribution-audit.json')) as any,tr=readFrozenJson(join(s.dir,'trigger-review.json')) as any;
 if(con.bundleSha256!==hashFileV2(path)||con.gradingSha256!==hashFileV2(join(s.dir,'grading.json'))||tr.bundleSha256!==hashFileV2(path)||tr.endedSha256!==hashFileV2(join(s.dir,'execution-ended.json'))||tr.inputSha256!==hashFileV2(join(s.dir,'trigger-review-input.json')))throw Error('PILOT_REVIEW_BINDING');
 const seen=new Set<string>();let prefixIntegrity=s.ended.opportunities.length===4;
 for(let index=0;index<s.ended.opportunities.length;index++){
  const op=s.ended.opportunities[index],e=s.plans[key].entries[index],p=s.inspections.find((i:any)=>i.row.method==='prefix'&&i.row.taskId===op.taskId);
  if(!e||!p||e.taskId!==op.taskId){prefixIntegrity=false;continue;}
  const raw=readFrozenJson(join(p.row.directory,'checkpoint.json')) as PrefixEnvelopeV2,pairing=readFrozenJson(join(s.dir,'prefix-pairings',op.taskId+'.json')) as any,cp=pairing.checkpoint as PrefixEnvelopeV2;
  const {sha256:rawHash,...rawBody}=raw;
  if(pairing.rawCheckpointFileSha256!==hashFileV2(join(p.row.directory,'checkpoint.json'))||pairing.rawCheckpointEnvelopeSha256!==rawHash||pairing.prefixAttemptSealSha256!==hashFileV2(join(p.row.directory,'completion-seal.json'))||
   cp.elapsedMs!==p.row.actualElapsedMs||cp.elapsedMs<raw.elapsedMs||canonical({...rawBody,elapsedMs:cp.elapsedMs})!==canonical(Object.fromEntries(Object.entries(cp).filter(([k])=>k!=='sha256'))))prefixIntegrity=false;
  const eligible=prefixEligibilityV3(cp,s.plans[key].publicConfig.agents.filter((a:any)=>a.id!=='A'&&a.capabilities.includes('evidence-search')).map((a:any)=>a.id),p.output.audit.task.targets.map((t:any)=>t.id)).dispatch,selected=eligible&&!seen.has(op.family);if(selected)seen.add(op.family);
  const methods=suffixOrderV3(key,index,selected);
  if(op.checkpointSha256!==cp.sha256||op.eligible!==eligible||op.selected!==selected||canonical(op.methods)!==canonical(methods)||canonical(s.ended.rows.filter((r:any)=>r.taskId===op.taskId).map((r:any)=>r.method))!==canonical(['prefix',...methods]))prefixIntegrity=false;
  for(const binding of cp.checkpoint.bindings)if(binding.kind==='search'&&cp.checkpoint.accesses.find(a=>a.id===binding.id)?.data.total!==binding.resultCount)prefixIntegrity=false;
  for(const method of methods){
   const b=s.inspections.find((i:any)=>i.row.method===method&&i.row.taskId===op.taskId);if(!b){prefixIntegrity=false;continue;}
   const manifest=readFrozenJson(join(b.row.directory,'manifest.json')) as any,imported=b.output.audit.accesses.filter((a:any)=>a.workUnitId==='checkpoint-import');
   const withoutIds=(gap:any)=>{if(!gap)return null;const {accessIds,...rest}=gap;return rest;};
   if(manifest.checkpointSha256!==cp.sha256||manifest.policy!==s.plans[key].protocol.id||manifest.protocol?.wholeRootContinuation!==true||manifest.config.maxModelCalls!==20||b.output.phases[0]?.before.remainingCalls!==20-cp.usage.modelCalls||canonical(imported.map((a:any)=>a.data))!==canonical(cp.checkpoint.accesses.map(a=>a.data))||
    canonical(b.output.audit.importedOwnerState.action)!==canonical(cp.checkpoint.action)||canonical(withoutIds(b.output.audit.importedOwnerState.gap))!==canonical(withoutIds(cp.checkpoint.gap))||b.output.audit.publicKey===p.output.audit.publicKey||b.output.usage.logicalCalls!==cp.usage.modelCalls+b.output.usage.actualLogicalCalls||b.row.elapsedMs!==b.row.actualElapsedMs+cp.elapsedMs||b.row.elapsedMs<b.output.elapsedMs)prefixIntegrity=false;
  }
 }
 const actualCalls=s.inspections.reduce((n:number,i:any)=>n+i.output.usage.actualLogicalCalls,0),actualHttp=s.inspections.reduce((n:number,i:any)=>n+i.output.usage.actualHttpAttempts,0);
 const integrity=prefixIntegrity&&s.ended.stopReason===null&&s.ended.unrun.length===0&&s.ended.rows.every((r:any)=>r.status==='sealed')&&s.inspections.every((i:any)=>i.valid)&&s.ended.logicalReservations>=actualCalls&&s.ended.logicalReservations<=120&&s.ended.httpReservations===actualHttp&&actualHttp<=actualCalls&&s.ended.batchWallMs<=3600000;
 const points=s.ended.opportunities.filter((o:any)=>o.selected).map((o:any)=>({...o,eligible:tr.reviews.some((r:any)=>r.taskId===o.taskId&&r.qualified&&r.neutralQuestion),C:s.grading.grades.find((g:any)=>g.taskId===o.taskId&&g.method==='C'),V:s.grading.grades.find((g:any)=>g.taskId===o.taskId&&g.method==='V')}));
 const decision=decidePilotV3(key,points,con.audits.map((a:any)=>a.review),integrity,s.plans.bundle.fixture);
 const pairs=s.plans[key].entries.map((e:any)=>{
  const C=s.grading.grades.find((g:any)=>g.taskId===e.taskId&&g.method==='C'),V=s.grading.grades.find((g:any)=>g.taskId===e.taskId&&g.method==='V');
  return {taskId:e.taskId,family:e.family,C:C??null,V:V??null,selected:!!V,outcome:!C?.usage||!V?.usage?'not_paired':C.rootPass&&V.rootPass?'both':C.rootPass?'C-only':V.rootPass?'V-only':'neither',timeDeltaMs:C?.elapsedMs!=null&&V?.elapsedMs!=null?V.elapsedMs-C.elapsedMs:null};
 });
 const allReports=s.inspections.filter((i:any)=>i.row.method==='V'),counts={requests:0,deliveries:0,declines:0,adopted:0,helperUnits:0,acceptedByFirstWork:0,declinedAtFirstAction:0,requestedButNotStarted:0,noFormalOutcome:0,semanticallyValidReports:0,wrong:0,redundant:0,unverified:0,verifiedNecessary:0};
 for(const i of allReports){counts.requests+=i.output.audit.requests.length;counts.deliveries+=i.output.audit.deliveries.length;counts.declines+=i.output.audit.refusals.length;counts.adopted+=i.output.audit.responses.filter((r:any)=>r.action==='adopt').length;counts.helperUnits+=i.output.phases.filter((p:any)=>p.kind==='helper').length;}
 for(const i of allReports)for(const phase of i.output.phases.filter((p:any)=>p.kind==='helper')){
  const first=i.events.find((e:any)=>e.data.workUnitId===phase.taskId&&['member.bounty.text_evidence.search','member.bounty.text_evidence.read','member.bounty.text_evidence_v2.declined'].includes(e.type));
  if(first?.type==='member.bounty.text_evidence_v2.declined')counts.declinedAtFirstAction++;
  else if(first)counts.acceptedByFirstWork++;
 }
 counts.requestedButNotStarted=counts.requests-counts.helperUnits;counts.noFormalOutcome=counts.helperUnits-counts.deliveries-counts.declines;
 for(const a of con.audits){if(a.review.reportSemanticPass===true)counts.semanticallyValidReports++;if(a.review.reportSemanticPass===false)counts.wrong++;if(a.review.category==='redundant')counts.redundant++;if(a.review.reportSemanticPass===null)counts.unverified++;if(a.review.verified)counts.verifiedNecessary++;}
 const wire=s.inspections.flatMap((i:any)=>i.events.filter((e:any)=>e.type==='pi.wire_response')),
  completeUsage=wire.filter((e:any)=>e.data.usageAvailability==='available'&&providerUsageCompleteV2(e.data.providerUsage));
 const knownTokens=completeUsage.reduce((n:number,e:any)=>n+e.data.providerUsage.total_tokens,0),gradedTotals=(method:string)=>{
  const gs=s.grading.grades.filter((g:any)=>g.method===method),t=totals(gs),times=gs.filter((g:any)=>g.elapsedMs!=null).map((g:any)=>g.elapsedMs).sort((a:number,b:number)=>a-b);
  return {...t,planned:s.ended.plannedRoots.filter((r:any)=>r.method===method).length,started:s.ended.rows.filter((r:any)=>r.method===method).length,subtargetDenominator:gs.reduce((n:number,g:any)=>n+g.targets.length,0),elapsedMs:t.complete?t.elapsedMs:null,calls:t.complete?t.calls:null,medianMs:times.length?(times.length%2?times[Math.floor(times.length/2)]:(times[times.length/2-1]+times[times.length/2])/2):null,p90Ms:times.length?times[Math.ceil(times.length*.9)-1]:null};
 };
 return {version:'gap-pilot-summary-v3',scope:s.plans.bundle.fixture?'SCRIPTED ENGINEERING ONLY':'Prospective bounded state-reset continuation pilot; conditional points only',stage:key,
  binding:{bundleSha256:hashFileV2(path),endedSha256:hashFileV2(join(s.dir,'execution-ended.json')),triggerSha256:hashFileV2(join(s.dir,'trigger-review.json')),gradingSha256:hashFileV2(join(s.dir,'grading.json')),contributionSha256:hashFileV2(join(s.dir,'contribution-audit.json'))},
  integrity,decision,totals:{C:gradedTotals('C'),V:gradedTotals('V')},pairs,
  families:[...new Set(pairs.map((p:any)=>p.family))].map(family=>({family,rows:pairs.filter((p:any)=>p.family===family).map((p:any)=>({taskId:p.taskId,outcome:p.outcome,timeDeltaMs:p.timeDeltaMs}))})),
  opportunityDenominator:4,observedPrefixes:s.ended.opportunities.length,noUsableDecision:s.ended.opportunities.filter((o:any)=>o.decision==='no_usable_decision').length,directFinalizes:s.ended.opportunities.filter((o:any)=>o.decision==='finalize').length,unresolvedProblems:tr.reviews.filter((r:any)=>r.unresolvedProblem).length,
  selected:points.length,qualifiedSelected:points.filter((p:any)=>p.eligible).length,ownerRequests:s.ended.opportunities.filter((o:any)=>o.decision==='request_peer').length,opportunities:s.ended.opportunities,reportCounts:counts,
  commonPassedCosts:{C:totals(pairs.filter((p:any)=>p.outcome==='both').map((p:any)=>p.C)),V:totals(pairs.filter((p:any)=>p.outcome==='both').map((p:any)=>p.V))},
  actual:{logicalReservations:s.ended.logicalReservations,httpReservations:s.ended.httpReservations,observedLogicalCalls:s.ended.rows.every((r:any)=>r.status==='sealed')?actualCalls:null,observedHttpAttempts:s.ended.rows.every((r:any)=>r.status==='sealed')?actualHttp:null,batchWallMs:s.ended.batchWallMs,attemptWindowsMs:s.ended.rows.reduce((n:number,r:any)=>n+(r.actualElapsedMs??0),0),unassignedOrIncompleteAttemptMs:s.ended.batchWallMs-s.ended.rows.reduce((n:number,r:any)=>n+(r.actualElapsedMs??0),0),knownTokens:completeUsage.length||s.ended.httpReservations===0?knownTokens:null,completeUsage:completeUsage.length,missingUsage:Math.max(actualHttp,s.ended.httpReservations)-completeUsage.length,incompleteAttempts:s.ended.rows.filter((r:any)=>r.status!=='sealed').length,
   knownTools:s.inspections.flatMap((i:any)=>i.output.phases).reduce((n:any,p:any)=>({proposed:n.proposed+p.proposedTools,admitted:n.admitted+p.admittedTools,denied:n.denied+p.unadmittedTools}),{proposed:0,admitted:0,denied:0})},
  failures:s.inspections.flatMap((i:any)=>i.output.phases.filter((p:any)=>p.status!=='success').map((p:any)=>({taskId:i.output.taskId,method:i.row.method,error:p.error}))),
  limits:'No statistical claim, no helper identity effect. Virtual paired roots each include one prefix; actual batch pays shared prefix once. Unselected V is not a second observed result. Unrun time/token remains missing.'};
}
export function sealPilotSummaryV3(path:string,key:'P'|'Q'){
 const s=summarizePilotV3(path,key),dir=join(dirname(path),key);freezeJson(join(dir,'summary.json'),s);freezeJson(join(dir,'decision.json'),{...s.binding,...s.decision});return s;
}
export function validateConfirmationV3(path:string){
 const dir=join(dirname(path),'P'),recomputed=summarizePilotV3(path,'P'),summary=readFrozenJson(join(dir,'summary.json')),decision=readFrozenJson(join(dir,'decision.json'));
 if(recomputed.decision.decision!=='ELIGIBLE_Q_WORKFLOW_ONLY'||canonical(summary)!==canonical(recomputed)||canonical(decision)!==canonical({...recomputed.binding,...recomputed.decision}))throw Error('PILOT_FROZEN_P_GATE_NOT_MET');
 return {decisionSha256:hashFileV2(join(dir,'decision.json')),summarySha256:hashFileV2(join(dir,'summary.json'))};
}
