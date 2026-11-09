import {join} from 'node:path';
import {validatePilotV3} from './gap-pilot-plan.js';
import {freezeJson,readFrozenJson} from './io.js';
import {pilotStageV3,exportPilotTriggersV3,submitPilotTriggersV3,exportPilotAnswersV3,submitPilotAnswersV3,scorePilotV3,submitPilotContributionsV3,sealPilotSummaryV3} from './gap-pilot-review.js';
/** Scripted truth/latency patterns only. Refuses every live bundle. */
export async function reviewPilotFixtureV3(path:string,key:'P'|'Q'){
 const p=validatePilotV3(path);if(!p.bundle.fixture)throw Error('PILOT_NO_AUTO_LIVE_REVIEW');
 exportPilotTriggersV3(path,key);const s=pilotStageV3(path,key),view=readFrozenJson(join(s.dir,'trigger-review-input.json')) as any;
 const triggerFile=join(s.dir,'fixture-trigger-input.json');freezeJson(triggerFile,view.payload.map((p:any)=>({taskId:p.taskId,unresolvedProblem:!!p.prefix?.gap,qualified:!!p.prefix?.gap,neutralQuestion:!!p.prefix?.gap,reason:p.prefix?.gap?'Two actual zero-hit queries, no prior criterion reading, neutral question.':'Direct or no-decision fixture, no qualified peer request.',reviewer:'Deterministic fixture review, not independent semantic evidence'})));submitPilotTriggersV3(path,key,triggerFile);
 const blind=readFrozenJson(await exportPilotAnswersV3(path,key)) as any,semFile=join(s.dir,'fixture-semantic-input.json');
 freezeJson(semFile,blind.payload.map((p:any)=>({id:p.id,reviewer:'Deterministic synthetic answer rubric, not human/model performance',blindToMethodAndCost:true,targets:p.answer.targets.map((t:any)=>({targetId:t.targetId,semanticPass:t.label==='supported',alternativeEvidencePass:false,reason:'Synthetic official calibration readings support the fixture claims; intentionally wrong C labels test failure paths.'}))})));submitPilotAnswersV3(path,key,semFile);await scorePilotV3(path,key);
 const contributions=s.inspections.filter((i:any)=>i.row.method==='V').flatMap((i:any)=>i.output.audit.requests.map((r:any)=>{
  const reports=i.output.audit.deliveries.filter((d:any)=>d.requestId===r.requestId),wrong=reports.some((d:any)=>d.evidence.some((e:any)=>e.reference.docId==='d3')),refs=reports.flatMap((d:any)=>d.evidence.map((e:any)=>`${e.reference.docId}/${e.reference.passageId}`)),necessary=refs.length>0&&!wrong;
  return {taskId:i.output.taskId,targetId:r.targetId,requestId:r.requestId,category:wrong?'wrong':necessary?'new_necessary_fact':'unverified',verified:necessary,reportSemanticPass:reports.length?!wrong:null,
   reportSemanticsReason:!reports.length?'No formal report; signed decline is retained, not a semantic success.':wrong?'Enclosure colour does not establish a calibration criterion.':necessary?'Synthetic delivery quotes the actual Boreal calibration specification.':'Honest no-hit report only for its actual query; not corpus-wide absence.',sourceChain:refs,beforeState:'Recorded two zero-hit queries with unknown judgment, no criterion read.',ownerUse:necessary?'Legal fixture root explicitly cites the formally delivered reading.':'No verified necessary fact used from this request; owner continues alone.',priorVisibilityAudit:'No read/snippet of the delivered fact exists in the prefix; fixed fabricated fixture, not model contribution.',reviewer:'Deterministic fixture provenance and semantic calibration'};
 }));
 const conFile=join(s.dir,'fixture-contribution-input.json');freezeJson(conFile,contributions);submitPilotContributionsV3(path,key,conFile);
 return sealPilotSummaryV3(path,key);
}
