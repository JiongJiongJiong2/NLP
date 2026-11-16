/** Parent controller. It may inspect private grading; execution always runs in a separate public child. */
import{verifyPlanSnapshot,snapshotPlan}from'./snapshot.js';
import{readFileSync,existsSync,writeFileSync,mkdirSync}from'node:fs';import{resolve,join,sep}from'node:path';import{spawn}from'node:child_process';
import{canonical,digest}from'../../src/strategies/bounty/text-evidence/contracts.js';import{dryRunPlan,createPlan,type PerformancePlan}from'./plan.js';import{readBoundPlan,executionIdentity}from'./identity.js';
import{loadAuthorization,type VerifiedAuthorization}from'./authorization.js';import{ControlStore,freezeJson}from'./control-store.js';import{stageAttempts,type Stage,type StageSpec,type StageReceipt,type Selected}from'./stage.js';
import{selectProbeWidth}from'./probe.js';
import{selectDevelopment,assessCandidate,revisionEligibility,pairedUncertainty,confirmationAssessment,type RootObservation}from'./decision.js';
type RuleReport=ReturnType<typeof import('./batch-score.js').scorePublicBatch>;
interface SavedStage {receipt:StageReceipt;reportPath?:string;reportSha256?:string;}
export interface ControllerState {version:'performance-controller-state-v1';stages:Partial<Record<Stage,SavedStage>>;running:Stage|null;runningStartedAt?:string|null;runningWallAllocationMs?:number;width:1|2|3;selected:Selected|null;diagnosticSelected:Selected|null;
 mainSpentMs:number;memorySpentMs:number;status:string;stopReason:string|null;revisionSha256:string|null;}
export interface ControllerAdapters {execute:(spec:StageSpec)=>Promise<StageReceipt>;score:(receipt:StageReceipt,plan:PerformancePlan,out:string)=>Promise<RuleReport>;}
export function validateControllerPlan(path:string,revisionPath?:string){
 if(!revisionPath){dryRunPlan(path);return readBoundPlan(path);}
 const bound=readBoundPlan(path);verifyPlanSnapshot(path,bound.plan);const {plan,sha256}=bound,identity=executionIdentity(plan,sha256,revisionPath),norm=createPlan({includeDR:plan.stages.DR.length>0,includeM:plan.stages.M.length>0,...(plan.mode==='fixture'?{fixtureRoot:plan.dataRoot,fixtureScenario:plan.fixtureScenario!,fixtureBaseUrl:plan.config.runtime.provider==='ust'?plan.config.runtime.baseUrl:undefined}:{})});
 norm.createdAt=plan.createdAt;norm.identity.sourceFiles=plan.identity.sourceFiles;norm.identity.sourceSha256=plan.identity.sourceSha256;
 if(canonical(norm)!==canonical(plan)||!identity.revision)throw Error('REVISED_PLAN_PROTOCOL_CHANGED');
 for(const[file,hash]of Object.entries(plan.identity.scoringFiles))if(digest(readFileSync(file))!==hash)throw Error('REVISED_SCORER_OR_GOLD_CHANGED');return bound;
}
function checkReceipt(receipt:StageReceipt,stage:Stage,directory:string){
 if(receipt.stage!==stage||resolve(receipt.terminalPath)!==join(resolve(directory),stage==='G'?'probe-terminal.json':'batch-terminal.json')||!Number.isFinite(receipt.elapsedMs)||receipt.elapsedMs<0||digest(readFileSync(receipt.terminalPath))!==receipt.terminalSha256||readFileSync(`${receipt.terminalPath}.sha256`,'utf8').trim()!==receipt.terminalSha256)throw Error('CONTROLLER_STAGE_RECEIPT');
}
function observations(report:RuleReport,plan:PerformancePlan){
 const families=new Map([...plan.stages.D,...plan.stages.DR,...plan.stages.A,...plan.stages.C,...plan.stages.M].map(r=>[r.taskId,r.family]));
 return report.rows.map(r=>({...r,family:families.get(r.taskId)??'unknown'}));
}
export async function childJson(args:string[],env:NodeJS.ProcessEnv,signal?:AbortSignal,processDirectory?:string){
 return new Promise<any>((resolveResult,reject)=>{
  const child=spawn(process.execPath,args,{env,stdio:['ignore','pipe','pipe']});if(processDirectory&&child.pid)freezeJson(join(processDirectory,'child-start.json'),{pid:child.pid,startedAt:new Date().toISOString()});let out='',error='';
  const cancel=()=>child.kill('SIGTERM');signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
  child.stdout.on('data',b=>{out+=b.toString();if(out.length>4*1024*1024)child.kill('SIGTERM');});child.stderr.on('data',b=>{error=(error+b.toString()).slice(-16000);});
  child.once('error',reject);child.once('close',code=>{if(processDirectory&&!existsSync(join(processDirectory,'child-exit.json')))freezeJson(join(processDirectory,'child-exit.json'),{pid:child.pid??null,code,endedAt:new Date().toISOString()});signal?.removeEventListener('abort',cancel);if(code!==0)reject(Error(`STAGE_CHILD_EXIT_${code}:${error}`));else try{resolveResult(JSON.parse(out));}catch{reject(Error('STAGE_CHILD_INVALID_JSON'));}});
 });
}
function goldMap(plan:PerformancePlan,planPath:string){
 const entries=['dev-index.json','confirmation-index.json','memory-index.json'].flatMap(name=>JSON.parse(readFileSync(join(`${planPath}.snapshot`,'files',plan.identity.scoringFiles[join(plan.dataRoot,name)]!),'utf8')).entries);
 return Object.fromEntries(entries.map((e:any)=>{const path=join(plan.dataRoot,e.gold);if(!Object.hasOwn(plan.identity.scoringFiles,path))throw Error('CONTROLLER_GOLD_IDENTITY');return[e.taskId,path];}));
}
function liveAdapters(planPath:string,signal?:AbortSignal):ControllerAdapters{return{
 execute:async spec=>{const path=join(spec.directory,'stage-spec.json');mkdirSync(spec.directory,{recursive:true});freezeJson(path,spec);return childJson(['--import','tsx','evaluation/performance-pipeline-worker.ts','--controlled','--spec',path],{...process.env,NLP_PERFORMANCE_EXECUTION:'1'},signal,spec.directory);},
 score:async(receipt,plan,out)=>{const map=join(resolve(out,'..'),`${receipt.stage}-gold-map.json`);freezeJson(map,goldMap(plan,planPath));await childJson(['--import','./evaluation/analysis/offline-network-guard.mjs','--import','tsx','evaluation/performance-pipeline-batch-score.ts','--index',receipt.terminalPath,'--gold-map',map,'--plan',planPath,'--out',out],{...process.env,NLP_PERFORMANCE_EXECUTION:'0'});return JSON.parse(readFileSync(out,'utf8'));}
};}
/** Adapters are an offline test seam; live CLI never accepts an injected implementation. */
export async function runController(o:{planPath:string;authorizationPath:string;directory:string;fixture?:boolean;revisionPath?:string;finishDevelopment?:boolean;reviewDevelopment?:boolean;signal?:AbortSignal;adapters?:ControllerAdapters}){
 const{plan,sha256}=validateControllerPlan(o.planPath,o.revisionPath);
 if(!!o.fixture!==(plan.mode==='fixture'))throw Error('CONTROLLER_FIXTURE_OPT_IN');
 const authorization:VerifiedAuthorization=o.fixture?{authorizationSha256:digest('fixture-no-paid-authorization'),planSha256:sha256,stages:['G','D','DR','A','C','M'],memoryAfterPerformanceStop:true,allowOneRevision:plan.stages.DR.length>0}:loadAuthorization(o.authorizationPath,plan,sha256);
 const store=new ControlStore<ControllerState>(o.directory,sha256,authorization.authorizationSha256,{version:'performance-controller-state-v1',stages:{},running:null,runningStartedAt:null,runningWallAllocationMs:0,width:1,selected:null,diagnosticSelected:null,mainSpentMs:0,memorySpentMs:0,status:'ready',stopReason:null,revisionSha256:null});
 const adapters=o.adapters??liveAdapters(o.planPath,o.signal);let state=structuredClone(store.state);const root=store.directory;
 const save=(reason:string)=>store.save(reason,structuredClone(state));
 const readReport=(stage:Stage):RuleReport=>{const saved=state.stages[stage]!;if(!saved.reportPath||digest(readFileSync(saved.reportPath))!==saved.reportSha256)throw Error('CONTROLLER_SAVED_REPORT_IDENTITY');return JSON.parse(readFileSync(saved.reportPath,'utf8'));};
 const validateRows=(id:Stage,receipt:StageReceipt,selected?:Selected)=>{const terminal=JSON.parse(readFileSync(receipt.terminalPath,'utf8'));if(id==='G'){if(canonical(terminal.rows.map((r:any)=>r.configurationId))!==canonical(plan.stages.G.map(r=>r.configurationId)))throw Error('CONTROLLER_G_PLANNED_DENOMINATOR');}else{const expected=stageAttempts(plan,id,selected);if(canonical(terminal.rows.map((r:any)=>({attemptId:r.attemptId,taskId:r.taskId,taskPath:r.taskPath,corpusPath:r.corpusPath,method:r.method,...(r.memoryCondition?{memoryCondition:r.memoryCondition}:{})})))!==canonical(expected))throw Error('CONTROLLER_PLANNED_DENOMINATOR');}};
 const stage=async(id:Stage,evidence:unknown,selected?:Selected)=>{
  const directory=join(root,'execution',id),saved=state.stages[id];
  if(saved){checkReceipt(saved.receipt,id,directory);validateRows(id,saved.receipt,selected);if(saved.reportPath)readReport(id);return saved;}
  if(state.running)throw Error(`INTERRUPTED_STAGE_NO_REPLAY:${state.running}`);
  if(o.signal?.aborted){state.status='stopped';state.stopReason='cancelled';save('cancelled_before_stage');return null;}
  const memory=id.startsWith('M-'),remaining=(memory?plan.limits.memoryExecutionWallMs:plan.limits.mainExecutionWallMs)-(memory?state.memorySpentMs:state.mainSpentMs);
  if(remaining<=0){state.status='stopped';state.stopReason=memory?'memory_wall_budget':'main_wall_budget';save('wall_budget');return null;}
  validateControllerPlan(o.planPath,o.revisionPath);
  const spec:StageSpec={version:'performance-stage-v1',controlIdentityPath:store.identityPath,gatePath:join(root,`${id}-gate.json`),stage:id,planPath:resolve(o.planPath),authorizationPath:resolve(o.authorizationPath),directory,journalDirectory:join(root,'requests'),width:state.width,
   ...(selected?{selected}:{}),wallTimeMs:Math.floor(remaining),gateEvidenceSha256:digest(canonical(evidence)),...(o.revisionPath?{revisionPath:resolve(o.revisionPath)}:{})};
  if(id==='M-transfer'){const history=state.stages['M-history']!.receipt;spec.memorySnapshotPath=history.memorySnapshotPath;spec.memorySnapshotSha256=history.memorySnapshotSha256;}
  state.running=id;state.runningStartedAt=new Date().toISOString();state.runningWallAllocationMs=Math.floor(remaining);state.status='executing';save(`start_${id}`);store.gate(spec);
  const began=performance.now();let receipt:StageReceipt;
  try{receipt=await adapters.execute(spec);}catch(error){const path=join(directory,'stage-receipt.json');if(existsSync(path))receipt=JSON.parse(readFileSync(path,'utf8'));else{state.status='interrupted_no_replay';state.stopReason=error instanceof Error?error.message:'stage_child_failure';save(`interrupted_${id}`);throw error;}}
  checkReceipt(receipt,id,directory);validateRows(id,receipt,selected);const elapsed=Math.max(receipt.elapsedMs,performance.now()-began);if(memory)state.memorySpentMs+=elapsed;else state.mainSpentMs+=elapsed;
  const completed:SavedStage={receipt};state.stages[id]=completed;state.running=null;state.runningStartedAt=null;state.runningWallAllocationMs=0;save(`seal_${id}`);
  if(id!=='G'){
   const out=join(root,`${id}-grading.json`);let report:RuleReport;
   if(existsSync(out)){report=JSON.parse(readFileSync(out,'utf8'));if(report.terminalSha256!==receipt.terminalSha256)throw Error('CONTROLLER_ORPHAN_GRADE_IDENTITY');}
   else report=await adapters.score(receipt,plan,out);
   if(report.terminalSha256!==receipt.terminalSha256)throw Error('CONTROLLER_GRADE_IDENTITY');completed.reportPath=out;completed.reportSha256=digest(readFileSync(out));save(`grade_${id}`);
  }
  if(receipt.stopReason){state.status='stopped';state.stopReason=receipt.stopReason;save(`stop_${id}`);}return completed;
 };
 try{
  if(o.revisionPath&&state.revisionSha256&&digest(readFileSync(o.revisionPath))!==state.revisionSha256)throw Error('SECOND_REVISION_FORBIDDEN');
  if(o.revisionPath&&state.stages.C&&!state.revisionSha256)throw Error('REVISION_AFTER_CONFIRMATION_FORBIDDEN');
  if(state.status==='terminal'&&existsSync(join(root,'controller-report.json')))return{state,summaryPath:join(root,'controller-report.json')};
  if(state.running){
   // A terminal child receipt can be recovered without executing the child again.
   const id=state.running,path=join(root,'execution',id,'stage-receipt.json');
   if(!existsSync(path))return{state,requires:'Inspect stopped/running child and request journal; no automatic replay of an interrupted stage.'};
   const receipt:StageReceipt=JSON.parse(readFileSync(path,'utf8'));checkReceipt(receipt,id,join(root,'execution',id));state.stages[id]={receipt};state.running=null;if(receipt.stopReason){state.status='stopped';state.stopReason=receipt.stopReason;}
   const ended=Date.parse(receipt.finishedAt??''),began=Date.parse(state.runningStartedAt??'');const elapsed=Number.isFinite(ended)&&Number.isFinite(began)&&ended>=began?Math.max(receipt.elapsedMs,ended-began):Math.max(receipt.elapsedMs,state.runningWallAllocationMs??0);if(id.startsWith('M-'))state.memorySpentMs+=elapsed;else state.mainSpentMs+=elapsed;state.runningStartedAt=null;state.runningWallAllocationMs=0;save(`recover_sealed_${id}`);
  }
  // A completed child may have been interrupted before private grading. Resume analysis only.
  for(const[id,saved]of Object.entries(state.stages)as[Stage,SavedStage][]){if(id!=='G'&&!saved.reportPath){const out=join(root,`${id}-grading.json`);if(!existsSync(out))await adapters.score(saved.receipt,plan,out);const report=JSON.parse(readFileSync(out,'utf8'));if(report.terminalSha256!==saved.receipt.terminalSha256)throw Error('CONTROLLER_RECOVERED_GRADE_IDENTITY');saved.reportPath=out;saved.reportSha256=digest(readFileSync(out));save(`recover_grade_${id}`);}}
  const g=await stage('G',{planSha256:sha256,entry:'offline_checks_and_new_authorization'});if(!g||g.receipt.stopReason)return{state};
  const probe=JSON.parse(readFileSync(g.receipt.terminalPath,'utf8'));if(canonical(selectProbeWidth(probe.rows.flatMap((r:any)=>r.result?[r.result]:[])))!==canonical(probe.selection))throw Error('CONTROLLER_PROBE_DECISION_CHANGED');if(!probe.selection||![1,2,3].includes(probe.selection.width))throw Error('CONTROLLER_PROBE_SELECTION');state.width=probe.selection.width;save('select_service_width');
  const d=await stage('D',{G:g.receipt.terminalSha256,width:state.width});if(!d||d.receipt.stopReason)return{state};
  const ids=[...new Set(plan.stages.D.map(r=>r.taskId))],development=selectDevelopment(observations(readReport('D'),plan),ids);
  state.selected=development.selected;state.diagnosticSelected=[...development.candidates].sort((a,b)=>b.cPass-a.cPass||(a.pairedMedianTimeRatio??Infinity)-(b.pairedMedianTimeRatio??Infinity)||a.candidate.localeCompare(b.candidate))[0]!.candidate;save('development_selection');
  if(o.reviewDevelopment&&!o.revisionPath&&!state.stages.A){state.status='development_review';state.stopReason=null;save('local_development_review');return{state,development};}
  if(o.revisionPath){
   if(state.stages.C&&state.revisionSha256!==digest(readFileSync(o.revisionPath)))throw Error('REVISION_AFTER_CONFIRMATION_FORBIDDEN');const identity=executionIdentity(plan,sha256,o.revisionPath),revision=identity.revision!;
   if(!revisionEligibility({...revision.evidence,authorized:authorization.allowOneRevision,revisionAlreadyUsed:false}).eligible)throw Error('DR_EVIDENCE_NOT_ELIGIBLE');
   if(!(resolve(revision.evidence.path)===d.reportPath||resolve(revision.evidence.path).startsWith(join(root,'execution','D')+sep))||!existsSync(revision.evidence.path))throw Error('DR_EVIDENCE_MUST_BE_FROM_THIS_RUN');
   const revisionSha256=digest(readFileSync(o.revisionPath));if(state.revisionSha256&&state.revisionSha256!==revisionSha256)throw Error('SECOND_REVISION_FORBIDDEN');const revisedPlan={...plan,identity:{...plan.identity,sourceFiles:revision.sourceFiles,sourceSha256:revision.newSourceSha256}};
   const archive=join(root,'revision-source');if(existsSync(`${archive}.snapshot`))verifyPlanSnapshot(archive,revisedPlan);else{snapshotPlan(archive,revisedPlan);freezeJson(join(root,'revision-record.json'),revision);}
   state.revisionSha256=revisionSha256;save('bind_single_revision');
   const dr=await stage('DR',{D:d.receipt.terminalSha256,revisionSha256},revision.candidate);if(!dr||dr.receipt.stopReason)return{state};
   const assessment=assessCandidate(observations(readReport('DR'),plan),revision.candidate,ids);state.selected=assessment.eligible?revision.candidate:null;state.diagnosticSelected=revision.candidate;save('revision_selection');
  }else if(!state.selected&&authorization.allowOneRevision&&!o.finishDevelopment){state.status='review_optional_local_revision';state.stopReason='No entry signal. Inspect D evidence before a single qualifying DR or finish-development decision.';save('optional_revision_review');return{state,development};}
  if(state.selected){
   const a=await stage('A',{selected:state.selected,development:state.stages.DR?.reportSha256??d.reportSha256},state.selected);if(!a||a.receipt.stopReason)return{state};
   const freezePath=join(root,'confirmation-freeze.json'),identity=executionIdentity(plan,sha256,o.revisionPath);
   const freeze={planSha256:sha256,selected:state.selected,width:state.width,sourceSha256:identity.sourceSha256,publicFiles:plan.identity.publicFiles,scoringFiles:plan.identity.scoringFiles,order:plan.stages.C,memory:'empty frozen; updates=false'};
   if(existsSync(freezePath)){if(canonical(JSON.parse(readFileSync(freezePath,'utf8')))!==canonical(freeze))throw Error('CONFIRMATION_FREEZE_CHANGED');}else freezeJson(freezePath,freeze);
   const c=await stage('C',{freezeSha256:digest(readFileSync(freezePath)),A:a.receipt.terminalSha256},state.selected);if(!c||c.receipt.stopReason)return{state};
   const outcome=confirmationAssessment(observations(readReport('C'),plan),state.selected,[...new Set(plan.stages.C.map(r=>r.taskId))]);
   if(!outcome.recommended){state.status='performance_stop';state.stopReason=`C: ${outcome.outcome}; retain S default.`;save('confirmation_practical_stop');}
  }else{state.status='performance_stop';state.stopReason='No prespecified development advantage; retain conservative S default.';save('performance_stop');}
  if(plan.stages.M.length&&(!state.stopReason||authorization.memoryAfterPerformanceStop)&&state.diagnosticSelected){
   const selected=state.selected??state.diagnosticSelected;
   const history=await stage('M-history',{mainStop:state.stopReason,selected,memoryAuthorization:true},selected);if(!history||history.receipt.stopReason)return{state};
   const transfer=await stage('M-transfer',{history:history.receipt.terminalSha256,snapshot:history.receipt.memorySnapshotSha256},selected);if(!transfer||transfer.receipt.stopReason)return{state};
  }
  state.status='terminal';save('conditional_protocol_terminal');
  const confirmation=state.stages.C&&state.selected?pairedUncertainty(observations(readReport('C'),plan),state.selected,[...new Set(plan.stages.C.map(r=>r.taskId))]):null;
  const summary={kind:'performance-controller-report',mode:plan.mode,fixtureScenario:plan.fixtureScenario,warning:plan.mode==='fixture'?'Synthetic scripted engineering results only; positive scenario intentionally invalidates S. No model capability, multi-agent advantage or memory benefit inference.':'No superiority claim follows from protocol completion alone.',state,development,confirmation,planSha256:sha256,authorizationSha256:authorization.authorizationSha256};
  const summaryPath=join(root,'controller-report.json');if(!existsSync(summaryPath))freezeJson(summaryPath,summary);return{state,summaryPath,development,confirmation};
 }finally{store.close();}
}


export async function scoreSealedStages(planPath:string,directory:string){
 const{plan,sha256}=readBoundPlan(planPath);verifyPlanSnapshot(planPath,plan);const{readControlHistory}=await import('./control-store.js');const old=readControlHistory<ControllerState>(directory,sha256);
 const store=new ControlStore<ControllerState>(directory,sha256,old.identity.authorizationSha256,old.state),adapters=liveAdapters(planPath);let state=structuredClone(store.state);
 try{for(const[id,saved]of Object.entries(state.stages)as[Stage,SavedStage][]){if(id==='G')continue;checkReceipt(saved.receipt,id,join(store.directory,'execution',id));if(saved.reportPath){if(digest(readFileSync(saved.reportPath))!==saved.reportSha256)throw Error('OFFLINE_GRADE_CHANGED');continue;}
 const out=join(store.directory,`${id}-grading.json`);if(!existsSync(out))await adapters.score(saved.receipt,plan,out);const report=JSON.parse(readFileSync(out,'utf8'));if(report.terminalSha256!==saved.receipt.terminalSha256)throw Error('OFFLINE_GRADE_TERMINAL');saved.reportPath=out;saved.reportSha256=digest(readFileSync(out));store.save(`offline_grade_${id}`,structuredClone(state));}
 return{offline:true,requests:0,graded:Object.keys(state.stages).filter(s=>s!=='G')};}finally{store.close();}
}
