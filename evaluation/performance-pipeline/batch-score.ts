if(process.env.NLP_PERFORMANCE_EXECUTION==='1')throw Error('SCORER_IMPORTED_DURING_EXECUTION');
import {readFileSync}from'node:fs';
import{dirname,join,resolve}from'node:path';
import{digest}from'../../src/strategies/bounty/text-evidence/contracts.js';
import{loadPublic}from'./data.js';
import{requestOverlap}from'./time-cost.js';
import{gradeSealed,type Gold}from'./score.js';
import type{PublicBatchIndex}from'./batch.js';
/** A batch must be terminal before any private rubric is opened. Never runs a model. */
const completeMedian=(xs:(number|undefined)[])=>{if(!xs.length||xs.some(x=>x===undefined||!Number.isFinite(x)))return null;const a=(xs as number[]).slice().sort((a,b)=>a-b);return(a[Math.floor((a.length-1)/2)]!+a[Math.ceil((a.length-1)/2)]!)/2;};
export function scorePublicBatch(path:string,goldPaths:Record<string,string>,snapshotFiles:Record<string,string>={}){
 const raw=readFileSync(path),index:PublicBatchIndex=JSON.parse(raw.toString('utf8'));
 if(readFileSync(`${path}.sha256`,'utf8').trim()!==digest(raw)||index.version!=='performance-batch-v1'||!index.terminalAt||!Array.isArray(index.rows)||new Set(index.rows.map(r=>r.attemptId)).size!==index.rows.length)throw Error('BATCH_TERMINAL_IDENTITY');
 // Verify every output before opening any gold; do not partially grade a corrupted batch.
 for(const row of index.rows){
  if(!['submitted','failed','not_run'].includes(row.status))throw Error('BATCH_NONTERMINAL_ROW');
  if(row.outputPath){
   if(resolve(row.outputPath)!==resolve(dirname(path),row.attemptId,'output.json')||digest(readFileSync(row.outputPath))!==row.outputSha256||digest(readFileSync(`${row.outputPath}.seal.json`))!==row.sealSha256)throw Error('BATCH_OUTPUT_IDENTITY');
  }else if(row.status==='submitted')throw Error('BATCH_MISSING_SUBMISSION');
 }
 const rows=index.rows.map(row=>{
  let grade:ReturnType<typeof gradeSealed>|null=null;
  if(row.outputPath){
   const goldPath=goldPaths[row.taskId];if(!goldPath)throw Error('BATCH_GOLD_NOT_MAPPED');
   const{task,corpus}=loadPublic(snapshotFiles[row.taskPath]??row.taskPath,snapshotFiles[row.corpusPath]??row.corpusPath);const gold:Gold=JSON.parse(readFileSync(snapshotFiles[goldPath]??goldPath,'utf8'));
   grade=gradeSealed(row.outputPath,task,corpus,gold);
  }
  let targetCount:number|null=null;try{targetCount=loadPublic(snapshotFiles[row.taskPath]??row.taskPath,snapshotFiles[row.corpusPath]??row.corpusPath).task.targets.length;}catch{/* Broken public input is already an explicit failed attempt. */}
  const output=row.outputPath?JSON.parse(readFileSync(row.outputPath,'utf8')):null;
  const transportUsage=output?.telemetry?.tokenUsage??'unavailable';
  const tokenUsage=index.kind==='fixture'&&output?'synthetic':transportUsage;
  const knownTokenTotals=output?.report?.usage?{inputTokens:output.report.usage.inputTokens,outputTokens:output.report.usage.outputTokens,totalTokens:output.report.usage.totalTokens}:null;
  const overlap=output&&row.persistedElapsedMs!==undefined?requestOverlap(output.telemetry?.requestIntervals??[],row.persistedElapsedMs):null;
  return{...row,grade,targetCount,targetCorrect:grade?.targets.filter(t=>t.passed).length??0,runtimeStatus:output?.report?.status??null,methodCompliance:output?.methodCompliance??null,phaseMetrics:output?.telemetry?.phaseMetrics??null,modelActors:output?.telemetry?.modelActors??[],publishedActors:output?.telemetry?.publishedActors??[],peakModelRequests:output?.telemetry?.peakModelRequests??null,transportUsage,tokenUsage,knownTokenTotals,overlap,rootPass:row.status==='submitted'&&grade?.rootPass===true,TStarMs:row.status==='submitted'&&grade?.rootPass===true?row.persistedElapsedMs!:600000};
 });
 const byMethod=Object.fromEntries([...new Set(rows.map(r=>r.method))].map(method=>{
  const group=rows.filter(r=>r.method===method),started=group.filter(r=>r.status!=='not_run'),passed=group.filter(r=>r.rootPass);
  return[method,{planned:group.length,started:started.length,submitted:group.filter(r=>r.status==='submitted').length,rootPass:passed.length,failed:started.length-passed.length-started.filter(r=>r.grade?.rootPass===null).length,notRun:group.length-started.length,
   plannedPassRate:passed.length/group.length,attemptedPassRate:started.length?passed.length/started.length:null,
   actualCallCoverage:{rootsWithLogicalCounts:started.filter(r=>r.logicalCalls!==undefined).length,rootsWithHttpCounts:started.filter(r=>r.httpAttempts!==undefined).length,started:started.length},
   tokens:{completeRealUsageRoots:started.filter(r=>r.tokenUsage==='complete').length,syntheticRoots:started.filter(r=>r.tokenUsage==='synthetic').length,unavailableRoots:started.filter(r=>r.tokenUsage==='unavailable').length,
    knownInput:started.reduce((s,r)=>s+(r.knownTokenTotals?.inputTokens??0),0),knownOutput:started.reduce((s,r)=>s+(r.knownTokenTotals?.outputTokens??0),0),knownTotal:started.reduce((s,r)=>s+(r.knownTokenTotals?.totalTokens??0),0),
    interpretation:'Reported totals are partial when any usage is unavailable; synthetic tokens are not real model consumption.'},
   knownCallsPerSuccessfulRoot:passed.length?started.reduce((s,r)=>s+(r.logicalCalls??0),0)/passed.length:null,
   logicalCalls:started.reduce((s,r)=>s+(r.logicalCalls??0),0),httpAttempts:started.reduce((s,r)=>s+(r.httpAttempts??0),0),
   runtimeCompleted:started.filter(r=>r.runtimeStatus==='success').length,protocolCompliant:started.filter(r=>r.methodCompliance===true).length,semanticStructuredPass:started.filter(r=>r.grade?.structuredPass).length,unverified:started.filter(r=>r.grade?.rootPass===null).length,
   targets:{knownPlanned:group.reduce((s,r)=>s+(r.targetCount??0),0),knownAttempted:started.reduce((s,r)=>s+(r.targetCount??0),0),correct:started.reduce((s,r)=>s+r.targetCorrect,0),unknownRootTargetCounts:group.filter(r=>r.targetCount===null).length},
   medianActualElapsedMs:completeMedian(started.map(r=>r.persistedElapsedMs)),
   actualRoleRoots:Object.fromEntries(['owner','researcher','verifier'].map(a=>[a,started.filter(r=>r.modelActors.includes(a)).length])),peakInFlight:Math.max(0,...started.map(r=>r.peakModelRequests??0)),threeRoleEffectiveRoots:started.filter(r=>r.methodCompliance&&['owner','researcher','verifier'].every(a=>r.modelActors.includes(a))&&['researcher','verifier'].every(a=>r.publishedActors.includes(a))).length,
   knownPersistedElapsedMs:started.reduce((s,r)=>s+(r.persistedElapsedMs??0),0),meanTStarMs:group.reduce((s,r)=>s+r.TStarMs,0)/group.length}];
 }));
 return{version:'performance-batch-rule-report-v1',kind:index.kind,warning:index.warning,stage:index.stage,terminalSha256:digest(raw),stopReason:index.stopReason,byMethod,rows,
  reservations:index.journal,limitations:['Finite structured findings and necessary citation packages; not unrestricted prose equivalence.','No independent blind human annotation claim.','Not-run roots remain visible; attempted and planned denominators differ.','Currency cost unavailable: no verified school price. Call/token totals are not a currency estimate.', 'Call totals are known lower bounds when actualCallCoverage is incomplete; reservations are separate.', 'Small development/ablation counts do not establish noninferiority or causal third-agent benefit.']};
}
