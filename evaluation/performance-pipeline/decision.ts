/** Pure prespecified development gates, never model-visible. No API or gold loading. */
export interface RootObservation { taskId:string;method:string;family:string;status:'submitted'|'failed'|'not_run';rootPass:boolean;persistedElapsedMs?:number;logicalCalls?:number }
const median=(xs:number[])=>{const a=[...xs].sort((a,b)=>a-b);return a.length?(a[Math.floor((a.length-1)/2)]!+a[Math.ceil((a.length-1)/2)]!)/2:null;};
function pair(rows:RootObservation[],candidate:string,expectedTaskIds:string[]){
 if(!expectedTaskIds.length||new Set(expectedTaskIds).size!==expectedTaskIds.length)throw Error('DECISION_TASK_IDS');
 return expectedTaskIds.map(taskId=>{
  const s=rows.filter(r=>r.taskId===taskId&&r.method==='S'),c=rows.filter(r=>r.taskId===taskId&&r.method===candidate);
  if(s.length!==1||c.length!==1)throw Error('DECISION_MISSING_OR_DUPLICATE_PAIR');
  return{s:s[0]!,c:c[0]!};
 });
}
export function assessCandidate(rows:RootObservation[],candidate:'E3-fixed'|'E3-DAG',expectedTaskIds:string[]){
 const pairs=pair(rows,candidate,expectedTaskIds);
 const complete=pairs.every(p=>[p.s,p.c].every(r=>r.status!=='not_run'&&Number.isFinite(r.persistedElapsedMs)&&r.persistedElapsedMs!>0));
 const sPass=pairs.filter(p=>p.s.rootPass).length,cPass=pairs.filter(p=>p.c.rootPass).length;
 const candidateOnly=pairs.filter(p=>!p.s.rootPass&&p.c.rootPass).length,sOnly=pairs.filter(p=>p.s.rootPass&&!p.c.rootPass).length;
 const ratios=complete?pairs.map(p=>p.c.persistedElapsedMs!/p.s.persistedElapsedMs!):[];
 const ratio=median(ratios),eligible=complete&&cPass>=sPass&&(candidateOnly>0||sOnly===0&&ratio!==null&&ratio<=0.90);
 return{candidate,complete,sPass,cPass,candidateOnly,sOnly,pairedMedianTimeRatio:ratio,eligible,
  reason:!complete?'incomplete_planned_development_pairs':eligible?candidateOnly>0?'quality_signal':'prespecified_time_signal':'no_prespecified_entry_signal',
  totalCalls:pairs.reduce((s,p)=>s+(p.c.logicalCalls??0),0)};
}
export function selectDevelopment(rows:RootObservation[],taskIds:string[]){
 if(taskIds.length!==6)throw Error('DEVELOPMENT_REQUIRES_SIX_TASKS');
 const candidates=(['E3-fixed','E3-DAG']as const).map(c=>assessCandidate(rows,c,taskIds));
 const ranked=candidates.filter(c=>c.eligible).sort((a,b)=>b.cPass-a.cPass||a.sOnly-b.sOnly||(a.pairedMedianTimeRatio??Infinity)-(b.pairedMedianTimeRatio??Infinity)||a.totalCalls-b.totalCalls||a.candidate.localeCompare(b.candidate));
 return{selected:ranked[0]?.candidate??null,candidates,reason:ranked.length?'development_signal_only_freeze_required':'no_candidate_entry_signal_check_single_DR_eligibility',
  tieRule:'Root passes, fewer S-only successes, paired whole-root median time ratio, calls, lexical name; no confirmation outcomes.'};
}
export function revisionEligibility(evidence:{locatedImplementationError:boolean;handoffIntegrationFraction?:number;avoidableIdleFraction?:number;revisionAlreadyUsed:boolean;authorized:boolean}){
 const fraction=(x:number|undefined)=>x===undefined||Number.isFinite(x)&&x>=0&&x<=1;
 if(!fraction(evidence.handoffIntegrationFraction)||!fraction(evidence.avoidableIdleFraction))throw Error('REVISION_INVALID_FRACTION');
 const qualifies=evidence.locatedImplementationError||(evidence.handoffIntegrationFraction??0)>=.25||(evidence.avoidableIdleFraction??0)>=.20;
 return{eligible:evidence.authorized&&!evidence.revisionAlreadyUsed&&qualifies,requiresRecordedSourceLineage:true,
 reason:!evidence.authorized?'DR_not_authorized':evidence.revisionAlreadyUsed?'single_revision_already_used':qualifies?'record_evidence_and_one_bounded_local_revision_before_DR':'no_prespecified_revision_evidence'};
}
/** Two-sided exact binomial McNemar, no asymptotic significance claim. */
export function exactDiscordanceP(a:number,b:number){
 if(![a,b].every(x=>Number.isSafeInteger(x)&&x>=0)||a+b>1024)throw Error('DISCORDANCE_COUNTS');
 const n=a+b;if(!n)return 1;let probability=Math.pow(.5,n),sum=probability;
 for(let k=1;k<=Math.min(a,b);k++){probability*= (n-k+1)/k;sum+=probability;}return Math.min(1,2*sum);
}
/** Paired task bootstrap plus source-family cluster sensitivity. The small fixed set is not a population guarantee. */
export function pairedUncertainty(rows:RootObservation[],candidate:string,taskIds:string[],replicates=10000){
 if(!Number.isSafeInteger(replicates)||replicates<100||replicates>100000)throw Error('BOOTSTRAP_REPLICATES');
 const pairs=pair(rows,candidate,taskIds);let state=20261111;
 const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
 const success=(r:RootObservation)=>r.status==='submitted'&&r.rootPass;
 const tstar=(r:RootObservation)=>success(r)&&Number.isFinite(r.persistedElapsedMs)&&r.persistedElapsedMs!>0?r.persistedElapsedMs!:600000;
 const actualComplete=pairs.every(p=>[p.s,p.c].every(r=>r.status!=='not_run'&&Number.isFinite(r.persistedElapsedMs)&&r.persistedElapsedMs!>0));
 const metric=(sample:typeof pairs)=>({passDifference:sample.reduce((n,p)=>n+Number(success(p.c))-Number(success(p.s)),0)/sample.length,
  pairedMedianWholeRootTimeRatio:actualComplete?median(sample.map(p=>p.c.persistedElapsedMs!/p.s.persistedElapsedMs!)):null,pairedMedianTStarRatio:median(sample.map(p=>tstar(p.c)/tstar(p.s)))!});
 const interval=(xs:number[])=>{const a=xs.sort((a,b)=>a-b);return[a[Math.floor(.025*(a.length-1))]!,a[Math.ceil(.975*(a.length-1))]!]as[number,number];};
 const bootstrap=(groups:(typeof pairs)[])=>{const q:number[]=[],t:number[]=[],actual:number[]=[];for(let i=0;i<replicates;i++){const sample=groups.flatMap(()=>groups[Math.floor(random()*groups.length)]!),m=metric(sample);q.push(m.passDifference);t.push(m.pairedMedianTStarRatio);if(m.pairedMedianWholeRootTimeRatio!==null)actual.push(m.pairedMedianWholeRootTimeRatio);}return{passDifference95:interval(q),pairedMedianWholeRootTimeRatio95:actualComplete?interval(actual):null,pairedMedianTStarRatio95:interval(t)};};
 const familyMap=new Map<string,typeof pairs>();for(const p of pairs){if(p.s.family!==p.c.family)throw Error('PAIR_FAMILY_MISMATCH');familyMap.set(p.s.family,[...(familyMap.get(p.s.family)??[]),p]);}
 const fullyStarted=pairs.every(p=>p.s.status!=='not_run'&&p.c.status!=='not_run');
 const knownPairs=pairs.filter(p=>p.s.status!=='not_run'&&p.c.status!=='not_run');
 const cOnly=knownPairs.filter(p=>success(p.c)&&!success(p.s)).length,sOnly=knownPairs.filter(p=>success(p.s)&&!success(p.c)).length;
 return{pairs:pairs.length,families:familyMap.size,completeObservedPairs:knownPairs.length,qualityInferenceEligible:fullyStarted,point:{...metric(pairs),passDifference:fullyStarted?metric(pairs).passDifference:null,plannedDeliveryCoverageDifference:metric(pairs).passDifference},discordance:{unknownPairs:pairs.length-knownPairs.length,both:knownPairs.filter(p=>success(p.s)&&success(p.c)).length,neither:knownPairs.filter(p=>!success(p.s)&&!success(p.c)).length,candidateOnly:cOnly,sOnly,exactTwoSidedP:fullyStarted?exactDiscordanceP(cOnly,sOnly):null},
  taskBootstrap:fullyStarted?bootstrap(pairs.map(p=>[p])):null,familyClusterSensitivity:fullyStarted?bootstrap([...familyMap.values()]):null,replicates,seed:20261111,
  limitation:'Percentile paired bootstrap on the fixed small task set; cluster sensitivity has few source families. Neither interval proves noninferiority or generalization. T*=600s for failed/not-run roots is a penalty, not observed execution time.'};
}

export interface CostObservation extends RootObservation {tokenUsage?:string;knownTokenTotals?:{totalTokens:number}|null}
/** EXPERIMENTS §6 confirmation criteria; deliberately stricter than development entry gates. */
export function confirmationAssessment(rows:CostObservation[],candidate:string,taskIds:string[]){
 const pairs=pair(rows,candidate,taskIds)as{s:CostObservation;c:CostObservation}[];
 const passed=(r:RootObservation)=>r.status==='submitted'&&r.rootPass;
 const complete=pairs.every(p=>[p.s,p.c].every(r=>r.status!=='not_run'&&Number.isFinite(r.persistedElapsedMs)&&r.persistedElapsedMs!>0));
 const both=pairs.filter(p=>passed(p.s)&&passed(p.c)).length,candidateOnly=pairs.filter(p=>!passed(p.s)&&passed(p.c)).length,sOnly=pairs.filter(p=>passed(p.s)&&!passed(p.c)).length;
 const actualRatio=complete?median(pairs.map(p=>p.c.persistedElapsedMs!/p.s.persistedElapsedMs!)):null;
 const t=(r:RootObservation)=>passed(r)?r.persistedElapsedMs!:600000;
 const penaltyRatio=complete?median(pairs.map(p=>t(p.c)/t(p.s))):null;
 const tokensComplete=pairs.every(p=>[p.s,p.c].every(r=>r.tokenUsage==='complete'&&Number.isSafeInteger(r.knownTokenTotals?.totalTokens)&&r.knownTokenTotals!.totalTokens>=0));
 const sum=(arm:'s'|'c')=>pairs.reduce((n,p)=>n+(p[arm].knownTokenTotals?.totalTokens??0),0);
 const tokenRatio=tokensComplete&&sum('s')>0?sum('c')/sum('s'):null,costPass=tokenRatio!==null&&tokenRatio<=1.5;
 const speed=complete&&sOnly===0&&actualRatio!==null&&actualRatio<=.85&&penaltyRatio!==null&&penaltyRatio<=.85&&costPass;
 const quality=complete&&candidateOnly-sOnly>=2&&actualRatio!==null&&actualRatio<=1.25&&costPass;
 return{complete,pairs:pairs.length,cells:{both,candidateOnly,sOnly,neither:pairs.length-both-candidateOnly-sOnly},actualRatio,penaltyRatio,tokensComplete,tokenRatio,costPass,speed,quality,
  recommended:speed||quality,outcome:speed?'preliminary_speed_signal':quality?'preliminary_quality_signal':!complete?'incomplete_confirmation':!tokensComplete||tokenRatio===null?'cost_condition_unconfirmed':'no_prespecified_practical_advantage',
  criteria:'Full pairs; speed: no S-only, actual and T* ratios<=0.85; quality: candidate-only minus S-only>=2, actual ratio<=1.25; both require complete comparable token ratio<=1.5. Small-sample evidence only.'};
}
