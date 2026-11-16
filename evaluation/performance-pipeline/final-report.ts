if(process.env.NLP_PERFORMANCE_EXECUTION==='1')throw Error('SCORER_IMPORTED_DURING_EXECUTION');
import{readFileSync,existsSync}from'node:fs';import{join,resolve}from'node:path';import{readBoundPlan}from'./identity.js';import{verifyPlanSnapshot}from'./snapshot.js';import{readControlHistory}from'./control-store.js';
import{memoryAmortization}from'./memory-cost.js';
import{readJournalPrefix}from'./journal-read.js';
import type{ControllerState}from'./controller.js';import{digest}from'../../src/strategies/bounty/text-evidence/contracts.js';import{pairedUncertainty,confirmationAssessment,type RootObservation}from'./decision.js';import type{Stage}from'./stage.js';
type RuleReport=ReturnType<typeof import('./batch-score.js').scorePublicBatch>;
/** Reporting may run after source edits. It verifies frozen plan snapshots and output/report identities, never sends a request. */
export function finalReport(planPath:string,directory:string){const{plan,sha256}=readBoundPlan(planPath);verifyPlanSnapshot(planPath,plan);const root=resolve(directory),history=readControlHistory<ControllerState>(root,sha256),state=history.state;
 const reports:Partial<Record<Stage,RuleReport>>={};for(const[id,s]of Object.entries(state.stages)as[Stage,NonNullable<ControllerState['stages'][Stage]>][]){
  if(digest(readFileSync(s.receipt.terminalPath))!==s.receipt.terminalSha256)throw Error('REPORT_TERMINAL_CHANGED');
  if(s.reportPath){if(digest(readFileSync(s.reportPath))!==s.reportSha256)throw Error('REPORT_GRADE_CHANGED');const report:RuleReport=JSON.parse(readFileSync(s.reportPath,'utf8'));if(report.terminalSha256!==s.receipt.terminalSha256)throw Error('REPORT_TERMINAL_GRADE_BINDING');
   for(const row of report.rows)if(row.outputPath&&(digest(readFileSync(row.outputPath))!==row.outputSha256||digest(readFileSync(`${row.outputPath}.seal.json`))!==row.sealSha256))throw Error('REPORT_OUTPUT_CHANGED');reports[id]=report;
  }
 }
 const actual=new Map(Object.values(reports).flatMap(r=>r!.rows).map(r=>[r.attemptId,r]));
 const planned=[...plan.stages.D,...plan.stages.DR,...plan.stages.A,...plan.stages.C,...plan.stages.M];
 const journal=readJournalPrefix(join(root,'requests','requests.jsonl'),sha256);
 const rows=planned.map(p=>{const a=actual.get(p.attemptId),reservation=journal.attempts[p.attemptId];const method=a?.method??(p.method==='selected'?(p.phase.startsWith('M-')?state.selected??state.diagnosticSelected:state.selected)??'selected_unresolved':p.method);
  return{...p,...(a??{status:reservation?'interrupted_ungraded':'not_run',rootPass:null,TStarMs:600000,reason:reservation?'Started request attempt has no terminal graded batch; do not replay.':p.phase==='DR'&&!state.revisionSha256?'conditional_revision_not_used':p.phase==='C'&&!state.selected?'development_entry_gate_not_met':state.running===p.phase?'interrupted_or_running_batch_no_terminal_grading':state.stopReason??'conditional_stage_not_entered'}),method,reservation:reservation??null};});
 const g=state.stages.G?JSON.parse(readFileSync(state.stages.G.receipt.terminalPath,'utf8')):null;
 const probe=plan.stages.G.map(p=>{const a=g?.rows.find((r:any)=>r.configurationId===p.configurationId);return{configurationId:p.configurationId,block:p.block,width:p.width,plannedRequests:3,status:a?.status??'not_run',reason:a?.reason??state.stopReason??'G_not_entered',logicalCalls:a?.result?.report?.usage?.modelCalls??null,httpAttempts:a?.result?.httpAttempts??null,makespanMs:a?.result?.makespanMs??null};});
 const family=(taskId:string)=>planned.find(p=>p.taskId===taskId)?.family??'unknown';
 const obs=(report:RuleReport)=>report.rows.map(r=>({...r,family:family(r.taskId)}));
 const confirmation=reports.C&&state.selected?pairedUncertainty(obs(reports.C),state.selected,[...new Set(plan.stages.C.map(r=>r.taskId))]):null;
 const memory=reports['M-transfer']?pairedUncertainty(reports['M-transfer'].rows.map(r=>({...r,family:family(r.taskId),method:r.memoryCondition==='warm'?'warm':'S'})),'warm',[...new Set(plan.stages.M.filter(r=>r.phase==='M-transfer').map(r=>r.taskId))]):null;
 const totals={plannedRoots:planned.length,started:rows.filter(r=>r.status!=='not_run').length,submitted:rows.filter(r=>r.status==='submitted').length,rootPass:rows.filter(r=>r.rootPass===true).length,notRun:rows.filter(r=>r.status==='not_run').length,
  ungraded:rows.filter(r=>r.status==='interrupted_ungraded').length,knownLogicalCalls:rows.reduce((s,r)=>s+('logicalCalls'in r?Number(r.logicalCalls??0):0),0)+probe.reduce((s,p)=>s+(p.logicalCalls??0),0),knownHttpAttempts:rows.reduce((s,r)=>s+('httpAttempts'in r?Number(r.httpAttempts??0):0),0)+probe.reduce((s,p)=>s+(p.httpAttempts??0),0)};
 const ids=[...new Set(plan.stages.C.map(r=>r.taskId))];
 const assessment=reports.C&&state.selected?confirmationAssessment(obs(reports.C),state.selected,ids):null;
 const strata=reports.C&&state.selected?Object.fromEntries(['easy','wide','dependent'].map(structure=>{const subset=[...new Set(plan.stages.C.filter(r=>r.structure===structure).map(r=>r.taskId))];return[structure,confirmationAssessment(obs(reports.C!),state.selected!,subset)];})):null;
 const evidence=plan.mode==='fixture'?'synthetic_plumbing_only':assessment?.recommended?assessment.outcome:strata?.wide?.recommended?'conditional_wide_signal_full_threshold_not_met':'no_verified_frozen_advantage';
 return{version:'performance-final-report-v1',mode:plan.mode,fixtureScenario:plan.fixtureScenario,warning:plan.mode==='fixture'?'Synthetic scripted fixture; positive deliberately invalidates S. No school, reasoning capability, third-Agent or memory-benefit evidence.':'All scheduled and conditional roots retained; stage denominators must be compared separately.',
  planSha256:sha256,stateHash:history.stateHash,controllerStatus:state.status,stopReason:state.stopReason,selectedForEvaluation:state.selected,defaultConfiguration:plan.mode==='live'&&assessment?.recommended?state.selected:'S',evidence,
  executionWallBudget:{mainUsedMs:state.mainSpentMs,mainLimitMs:plan.limits.mainExecutionWallMs,memoryUsedMs:state.memorySpentMs,memoryLimitMs:plan.limits.memoryExecutionWallMs,outstandingExecutionReservationMs:state.runningWallAllocationMs??0,scope:'Cumulative execution-child wall time including validation/startup; local development gaps and offline scoring are reported separately, not consumed as model execution time.'},
  totals,journalEvidence:journal,probeSelection:g?.selection??null,probe,stages:Object.fromEntries(Object.entries(reports).map(([id,r])=>[id,{byMethod:r!.byMethod,reservations:r!.reservations,stopReason:r!.stopReason}])),confirmation,confirmationAssessment:assessment,predefinedStrata:strata,memoryTransfer:memory,
  memoryHistoryCost:reports['M-history']?.byMethod??null,memoryAmortization:reports['M-history']&&reports['M-transfer']?memoryAmortization(reports['M-history'].rows,reports['M-transfer'].rows):null,rows,
  limitations:['No blind independent annotation; finite structured findings/citation rubric, not arbitrary prose equivalence.','Exact discordance and bootstrap on few fixed tasks/families do not prove noninferiority or broad generalization.','T*=600 seconds is a failure/not-run penalty, not observed wall time.','Known counts can be incomplete after interrupted execution; reservations are separate and never refunded.','Currency price and exact model deployment revision unavailable.','Conditional unrun roots remain visible but are not pooled into a cross-stage performance rate.']};
}
