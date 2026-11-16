import test from'node:test';import assert from'node:assert/strict';import{selectDevelopment,assessCandidate,revisionEligibility,pairedUncertainty,exactDiscordanceP,type RootObservation}from'../evaluation/performance-pipeline/decision.js';
const ids=['a','b','c','d','e','f'];const baseline=():RootObservation[]=>ids.flatMap((taskId,i)=>['S','E3-fixed','E3-DAG'].map(method=>({taskId,method,family:`f${i%3}`,rootPass:true,status:'submitted',persistedElapsedMs:method==='S'?100:120,logicalCalls:method==='S'?3:9}as RootObservation)));
test('development selection refuses added overhead, accepts prespecified quality/time signals and never drops missing roots',()=>{
 const rows=baseline();assert.equal(selectDevelopment(rows,ids).selected,null);
 const faster=rows.map(r=>r.method==='E3-fixed'?{...r,persistedElapsedMs:85}:r);assert.equal(selectDevelopment(faster,ids).selected,'E3-fixed');
 const quality=rows.map(r=>r.taskId==='a'&&r.method==='S'?{...r,rootPass:false}:r);assert.equal(selectDevelopment(quality,ids).selected,'E3-DAG');
 const lost=faster.map(r=>r.taskId==='b'&&r.method==='E3-fixed'?{...r,rootPass:false}:r);assert.equal(assessCandidate(lost,'E3-fixed',ids).eligible,false);
 const notRun=faster.map(r=>r.taskId==='f'&&r.method==='S'?{...r,status:'not_run'as const}:r);assert.equal(selectDevelopment(notRun,ids).selected,null);
 assert.throws(()=>selectDevelopment(faster.slice(1),ids),/MISSING_OR_DUPLICATE/);
});
test('single DR requires approval plus actual error/overhead/idle evidence, never a disappointing score alone',()=>{
 assert.equal(revisionEligibility({authorized:true,revisionAlreadyUsed:false,locatedImplementationError:false}).eligible,false);
 assert.equal(revisionEligibility({authorized:true,revisionAlreadyUsed:false,locatedImplementationError:false,handoffIntegrationFraction:.25}).eligible,true);
 assert.equal(revisionEligibility({authorized:false,revisionAlreadyUsed:false,locatedImplementationError:true}).eligible,false);
 assert.equal(revisionEligibility({authorized:true,revisionAlreadyUsed:true,locatedImplementationError:true}).eligible,false);
});
test('paired uncertainty retains failures, gives exact discordance test and deterministic source-cluster sensitivity',()=>{
 assert.equal(exactDiscordanceP(0,0),1);assert.equal(exactDiscordanceP(5,0),.0625);
 const rows=baseline().map(r=>r.method==='E3-DAG'?{...r,persistedElapsedMs:80}:r);
 const report=pairedUncertainty(rows,'E3-DAG',ids,100);assert.equal(report.point.passDifference,0);assert.equal(report.point.pairedMedianTStarRatio,.8);assert.deepEqual(report.taskBootstrap!.passDifference95,[0,0]);assert.equal(report.families,3);assert.deepEqual(report,pairedUncertainty(rows,'E3-DAG',ids,100));
 const failed=rows.map(r=>r.taskId==='a'&&r.method==='E3-DAG'?{...r,rootPass:false,persistedElapsedMs:1}:r);assert.equal(pairedUncertainty(failed,'E3-DAG',ids,100).point.passDifference,-1/6);
});

test('confirmation honors stricter speed, quality and complete token limits rather than development gates',async()=>{
 const{confirmationAssessment}=await import('../evaluation/performance-pipeline/decision.js');const taskIds=Array.from({length:12},(_,i)=>`c${i}`);
 const rows=taskIds.flatMap(taskId=>['S','E3-DAG'].map(method=>({taskId,method,family:'family',status:'submitted'as const,rootPass:true,persistedElapsedMs:method==='S'?100:90,tokenUsage:'complete',knownTokenTotals:{totalTokens:100}})));
 assert.equal(confirmationAssessment(rows,'E3-DAG',taskIds).recommended,false);
 const fast=rows.map(r=>r.method==='E3-DAG'?{...r,persistedElapsedMs:85}:r);assert.equal(confirmationAssessment(fast,'E3-DAG',taskIds).speed,true);
 assert.equal(confirmationAssessment(fast.map(r=>r.method==='E3-DAG'?{...r,knownTokenTotals:{totalTokens:151}}:r),'E3-DAG',taskIds).recommended,false);
 assert.equal(confirmationAssessment(fast.map(r=>r.taskId==='c0'?{...r,tokenUsage:'unavailable'}:r),'E3-DAG',taskIds).outcome,'cost_condition_unconfirmed');
 const quality=rows.map(r=>r.method==='S'&&['c0','c1'].includes(r.taskId)?{...r,rootPass:false}:r);assert.equal(confirmationAssessment(quality,'E3-DAG',taskIds).quality,true);
 assert.equal(confirmationAssessment(quality.map(r=>r.method==='E3-DAG'?{...r,persistedElapsedMs:126}:r),'E3-DAG',taskIds).recommended,false);
 assert.equal(confirmationAssessment(rows.map(r=>r.method==='S'&&r.taskId==='c0'?{...r,rootPass:false}:r),'E3-DAG',taskIds).quality,false);
});

test('unrun pair is unknown quality, not a failed observation or an exact-test discordance',()=>{const rows=baseline().map(r=>r.taskId==='a'&&r.method==='E3-DAG'?{...r,status:'not_run'as const,rootPass:false}:r);const r=pairedUncertainty(rows,'E3-DAG',ids,100);assert.equal(r.qualityInferenceEligible,false);assert.equal(r.point.passDifference,null);assert.equal(r.discordance.unknownPairs,1);assert.equal(r.discordance.sOnly,0);assert.equal(r.discordance.exactTwoSidedP,null);assert.equal(r.taskBootstrap,null);});
