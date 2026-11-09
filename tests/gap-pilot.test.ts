import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {pilotGapV3,pilotProtocolV3} from '../src/strategies/bounty/text-evidence/pilot-v3.js';
import {runEvidenceAttemptV2,type PrefixEnvelopeV2} from '../evaluation/need-evidence-run.js';
import {loadTextTask} from '../evaluation/adapters/text-evidence.js';
import {parseConfig} from '../src/config.js';
import {needEvidenceFixture} from '../evaluation/fixtures/need-evidence-scripted.js';
import {inspectContributionV2,type ContributionReviewV2} from '../evaluation/need-evidence-audit.js';
import {preparePilotV3,recordPilotAuthorizationV3} from '../evaluation/gap-pilot-plan.js';
import {runPilotV3,prefixEligibilityV3} from '../evaluation/gap-pilot-run.js';
import {EvidenceSessionV2} from '../src/strategies/bounty/text-evidence/session-v2.js';
import {canonical,digest} from '../src/strategies/bounty/text-evidence/contracts.js';
import {decidePilotV3,validateConfirmationV3} from '../evaluation/gap-pilot-review.js';
import {sha256} from '../evaluation/io.js';
const temp=(t:any)=>{const p=mkdtempSync(join(tmpdir(),'gap-pilot-'));t.after(()=>rmSync(p,{recursive:true,force:true}));return p;};
test('prefix selector uses all public targets: a t1 read may anchor a genuine t2 bridge question',t=>{
 const {task,corpus}=loadTextTask('evaluation/data/need-evidence-v2/public/ne2-ntp-evidence-01-task.json','evaluation/data/need-evidence-v2/public/ntp-evidence-corpus.json');
 const s=new EvidenceSessionV2(task,corpus,'A',['A','B'],()=>{},temp(t));s.register('prefix','A','research');
 const read=s.readFor('A','prefix','t1',[{docId:'rfc5905',passageId:'p1'}]);
 s.endV2('A','prefix',{action:'request_peer',reason:'Base parameter read; need later RATE-specific scope.',targetId:'t2',question:'What later RATE-specific maximum applies?',desired:'find_support',gap:{targetId:'t2',question:'What later RATE-specific maximum applies?',helperId:'B',judgment:'unknown',kind:'missing_premise',knownPremise:'Base MAXPOLL is 17.',missingRelation:'The later RATE-specific reasonable maximum.',accessIds:[read.queryId]}});
 // Synthetic timing/account envelope, never a provider model run.
 const body={version:'need-evidence-prefix-v2' as const,protocolId:pilotProtocolV3.id,checkpoint:s.exportCheckpoint('prefix'),usage:{inputTokens:0,outputTokens:0,totalTokens:0,modelCalls:2,toolCalls:1},elapsedMs:1,dispatches:1,actualHttpAttempts:0,tokenAvailability:'synthetic-zero'};
 const cp={...body,sha256:digest(canonical(body))};
 assert.equal(prefixEligibilityV3(cp,['B'],task.targets.map(t=>t.id)).dispatch,true);
 assert.equal(prefixEligibilityV3(cp,['B'],['t1']).dispatch,false,'visited-target-only list would silently lose the bridge');s.close();
});
test('pilot search-exhausted requires two measured zero-hit queries, not merely different text',()=>{
 const s:any={action:'request_peer',gap:{targetId:'t1',question:'What necessary premise remains?',helperId:'B',judgment:'unknown',kind:'search_exhausted',accessIds:['q1','q2']},targets:['t1'],helpers:['B'],requests:0,accesses:[{id:'q1',kind:'search',targetId:'t1',query:'first',resultCount:0},{id:'q2',kind:'search',targetId:'t1',query:'second',resultCount:0}],remaining:{calls:16,ms:480000,tools:90,dispatches:9}};
 assert.equal(pilotGapV3(s).dispatch,true);s.accesses[1].resultCount=3;assert.equal(pilotGapV3(s).dispatch,false);delete s.accesses[1].resultCount;assert.equal(pilotGapV3(s).dispatch,false);
 s.accesses[1].resultCount=0;s.accesses[1].query=' FIRST ';assert.equal(pilotGapV3(s).dispatch,false);
 s.accesses[0].query='first alpha';s.accesses[1].query='ALPHA, first!';assert.equal(pilotGapV3(s).dispatch,false);
 s.accesses[1].query='first beta';assert.equal(pilotGapV3(s).dispatch,true);
 s.action='finalize';assert.equal(pilotGapV3(s).reason,'owner_finalize');
});
test('pilot funding/strict gates preserve failures, resource limits, no opportunity and workflow-only attribution',()=>{
 const grade=(taskId:string,pass:boolean,calls:number,time:number,tokens:number)=>({taskId,family:taskId,legal:true,rootPass:pass,elapsedMs:time,usage:{logicalCalls:calls,tokenAvailability:'complete',tokens:{totalTokens:tokens}},targets:[{targetId:'t2',pass}]});
 const points=['a','b'].map(taskId=>({taskId,family:taskId,eligible:true,C:grade(taskId,false,8,100,1000),V:grade(taskId,true,10,120,1200)}));
 const contributions=points.map(p=>({taskId:p.taskId,targetId:'t2',category:'new_necessary_fact',reportSemanticPass:true,verified:true,sourceChain:['d2/p1']}));
 assert.equal(decidePilotV3('P',points,contributions,true).decision,'ELIGIBLE_Q_WORKFLOW_ONLY');
 assert.equal(decidePilotV3('Q',points,contributions,true).decision,'STOP_Q');
 for(const p of points){p.V.elapsedMs=90;p.V.usage.logicalCalls=8;p.V.usage.tokens.totalTokens=1000;}
 assert.equal(decidePilotV3('Q',points,contributions,true).decision,'PASS_Q_CONDITIONAL_WORKFLOW');
 points[0]!.V.usage.logicalCalls=9;points[1]!.V.usage.logicalCalls=7;assert.equal(decidePilotV3('Q',points,contributions,true).gates.perPointCompute,false);points[0]!.V.usage.logicalCalls=8;points[1]!.V.usage.logicalCalls=8;
 assert.equal(decidePilotV3('P',points,contributions,false).decision,'STOP_P');
 assert.equal(decidePilotV3('P',[],[],true).decision,'STOP_P');
 points[0]!.eligible=false;assert.equal(decidePilotV3('P',points,contributions,true).decision,'STOP_P');points[0]!.eligible=true;
 points[0]!.C.usage.tokenAvailability='unavailable';assert.equal(decidePilotV3('P',points,contributions,true).decision,'STOP_P');
 const swaps=['a','b'].map(taskId=>({taskId,family:taskId,eligible:true,C:{...grade(taskId,false,8,100,1000),targets:[{targetId:'t1',pass:true},{targetId:'t2',pass:false}]},V:{...grade(taskId,false,8,90,1000),targets:[{targetId:'t1',pass:false},{targetId:'t2',pass:true}]}}));
 assert.equal(decidePilotV3('P',swaps,contributions,true).gates.positiveQualitySignal,false,'swapping failed subtargets with zero net quality cannot buy Q');
 assert.equal(decidePilotV3('Q',swaps,contributions,true).gates.contributions,false,'Q contributions must appear on correct complete V roots, not failed ones');
});
test('new pilot protocol retains R/H equivalence, signed refusal and negative/counter evidence paths',async t=>{
 const root=temp(t),config=parseConfig(JSON.parse(readFileSync('configs/bounty/gap-pilot-mock-v3.json','utf8')),{}),loaded=loadTextTask('evaluation/fixtures/text-evidence-v1/complement-task.json','evaluation/fixtures/text-evidence-v1/complement-corpus.json');
 await runEvidenceAttemptV2({...loaded,config,method:'prefix',directory:join(root,'prefix'),protocol:pilotProtocolV3,fixture:needEvidenceFixture()});
 const cp=JSON.parse(readFileSync(join(root,'prefix/checkpoint.json'),'utf8')) as PrefixEnvelopeV2;
 const runs:any={};for(const mode of ['R','V'] as const)runs[mode]=(await runEvidenceAttemptV2({...loaded,config,method:mode,checkpoint:cp,directory:join(root,mode),protocol:pilotProtocolV3,fixture:needEvidenceFixture()})).output;
 for(const mode of ['R','V']){assert.equal(runs[mode].phases[0].before.remainingCalls,20-cp.usage.modelCalls);assert.ok(runs[mode].phases[0].before.remainingMs>480000);}
 const normalize=(value:any):any=>typeof value==='string'?value.replace(/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/g,'<nonce>'):Array.isArray(value)?value.map(normalize):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([k])=>k!=='remainingMs').map(([k,v])=>[k,k==='actor'?'<actor>':normalize(v)])):value;
 const packets=(o:any)=>o.packets.map((p:any)=>({phase:p.phase,systemPrompt:p.systemPrompt,tools:p.tools,packet:normalize(JSON.parse(p.prompt.split('TEXT_EVIDENCE_PACKET\n')[1]))}));
 assert.deepEqual(packets(runs.R),packets(runs.V));assert.ok(runs.R.phases.every((p:any)=>p.actor==='A'));assert.equal(runs.R.usage.logicalCalls,runs.V.usage.logicalCalls);
 for(const scenario of ['decline','negative','wrong']){
  const {output}=await runEvidenceAttemptV2({...loaded,config,method:'V',checkpoint:cp,directory:join(root,scenario),protocol:pilotProtocolV3,fixture:needEvidenceFixture(scenario)});
  assert.ok(output.answer);assert.equal(output.audit.requests.length,1);
  if(scenario==='decline')assert.equal(output.audit.refusals.length,1);
  if(scenario==='negative')assert.equal(output.audit.deliveries[0]!.status,'no_evidence_found');
  if(scenario==='wrong')assert.equal(output.audit.responses[0]!.action,'reject');
 }
 const conflict=loadTextTask('evaluation/fixtures/text-evidence-v1/conflict-duplicate-task.json','evaluation/fixtures/text-evidence-v1/conflict-duplicate-corpus.json');
 const {output}=await runEvidenceAttemptV2({...conflict,config,method:'W',directory:join(root,'counter'),protocol:pilotProtocolV3,fixture:needEvidenceFixture('counterevidence')});
 assert.ok(output.answer);assert.equal(output.audit.deliveries[0]!.evidence[0]!.relation,'contradicts');
});
test('unknown interpretation needs legal paired C failure/V success and never fabricates prior error or novel information',async t=>{
 const dir=temp(t),config=parseConfig(JSON.parse(readFileSync('configs/bounty/gap-pilot-mock-v3.json','utf8')),{}),loaded=loadTextTask('evaluation/fixtures/text-evidence-v1/complement-task.json','evaluation/fixtures/text-evidence-v1/complement-corpus.json');
 await runEvidenceAttemptV2({...loaded,config,method:'prefix',directory:join(dir,'prefix'),protocol:pilotProtocolV3,fixture:needEvidenceFixture('reinterpret-known')});
 const cp=JSON.parse(readFileSync(join(dir,'prefix/checkpoint.json'),'utf8')) as PrefixEnvelopeV2;
 const C=(await runEvidenceAttemptV2({...loaded,config,method:'C',checkpoint:cp,directory:join(dir,'C'),protocol:pilotProtocolV3,fixture:needEvidenceFixture('both-wrong')})).output;
 const V=(await runEvidenceAttemptV2({...loaded,config,method:'V',checkpoint:cp,directory:join(dir,'V'),protocol:pilotProtocolV3,fixture:needEvidenceFixture('reinterpret-known')})).output;
 assert.ok(C.answer&&V.answer);assert.equal(cp.checkpoint.gap!.judgment,'unknown');
 const review:ContributionReviewV2={taskId:loaded.task.id,targetId:'t2',requestId:V.audit.requests[0]!.requestId,category:'correct_reinterpretation',verified:true,reportSemanticPass:true,reportSemanticsReason:'Known official error meets public threshold, independently interpreted.',sourceChain:['d2/p1'],beforeState:'Already read, typed unknown; no prior wrong judgment claimed.',ownerUse:'Formal report explicitly adopted and used in actual V root.',priorVisibilityAudit:'Full passage already read. Interpretation claim only, no new information.',reviewer:'Synthetic provenance calibration only'};
 assert.equal(inspectContributionV2(join(dir,'V'),review).review.verified,false,'legacy/default strict rule unchanged');
 const context={taskId:loaded.task.id,targetId:'t2',C:{legal:true,targetPass:(C.answer as any).targets[1].label==='supported',reasoningWrong:true},V:{legal:true,targetPass:(V.answer as any).targets[1].label==='supported'}};
 const allowed=inspectContributionV2(join(dir,'V'),review,context);assert.equal(allowed.review.verified,true);assert.equal(allowed.interpretationBasis,'resolved_unknown_vs_paired_C_not_a_claim_of_prior_error');
 assert.equal(inspectContributionV2(join(dir,'V'),{...review,category:'new_necessary_fact'},context).review.verified,false,'already-read fact is never new');
 assert.equal(inspectContributionV2(join(dir,'V'),review,{...context,C:{legal:true,targetPass:true,reasoningWrong:false}}).review.verified,false);
 assert.equal(inspectContributionV2(join(dir,'V'),review,{...context,C:{legal:false,targetPass:false,reasoningWrong:true}}).review.verified,false);
 assert.equal(inspectContributionV2(join(dir,'V'),review,{...context,C:{legal:true,targetPass:false,reasoningWrong:false}}).review.verified,false,'mere citation/format loss is not verified interpretation repair');
 assert.equal(inspectContributionV2(join(dir,'V'),review,{...context,V:{legal:true,targetPass:false}}).review.verified,false);
});
for(const variant of ['mixed','reinterpretation','direct','continue-first','no-decision'])test(`offline pilot ${variant}: full denominator, sealed review, conditional gate and no repeat/live authorization`,{timeout:120000},async t=>{
 const out=temp(t),bundle=preparePilotV3('matrix-'+variant,out,true,variant),dir=join(out,'matrix-'+variant);
 const cli=(action:string,stage:string,canary=false)=>execFileSync(process.execPath,['--import','./evaluation/analysis/offline-network-guard.mjs','--import','tsx','evaluation/gap-pilot.ts','--action',action,'--bundle',bundle,'--stage',stage],{encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024,env:{...process.env,TEXT_EVIDENCE_FORBID_SCORER_IMPORT:canary?'1':'0'}});
 assert.throws(()=>recordPilotAuthorizationV3(bundle,'Not a real user grant',['P','Q']),/NEW_USER_QUOTA/);
 await assert.rejects(runPilotV3(bundle,'P',false,'fake'),/EXPLICIT_LIVE/);assert.equal(existsSync(join(dir,'operator-authorization.json')),false);
 const execution=JSON.parse(cli('run-fixture','P',true));assert.equal(execution.stopReason,null);assert.equal(execution.opportunities.length,4);assert.equal(execution.httpReservations,0);
 assert.equal(execution.plannedRoots.filter((r:any)=>r.method==='C').length,4);
 const result=JSON.parse(cli('review-fixture','P'));assert.equal(result.integrity,true);assert.equal(result.opportunityDenominator,4);
 await assert.rejects(runPilotV3(bundle,'P',true),/EEXIST/);
 if(!['mixed','reinterpretation'].includes(variant)){
  assert.equal(result.decision.decision,'STOP_P');assert.equal(result.selected,0);
  assert.equal(variant==='no-decision'?result.noUsableDecision:result.directFinalizes,4);
  if(variant==='continue-first'){
   const prefix=execution.rows.find((r:any)=>r.method==='prefix'),cp=JSON.parse(readFileSync(join(prefix.directory,'checkpoint.json'),'utf8'));
   assert.equal(cp.dispatches,2);assert.equal(cp.usage.modelCalls,3);assert.equal(cp.checkpoint.action.action,'finalize');
  }
  await assert.rejects(runPilotV3(bundle,'Q',true),/FROZEN_P_GATE/);assert.equal(existsSync(join(dir,'Q','execution-started.json')),false);return;
 }
 assert.equal(result.directFinalizes,1);assert.equal(result.noUsableDecision,1);assert.equal(result.selected,2);
 assert.equal(result.decision.decision,'ELIGIBLE_Q_WORKFLOW_ONLY');assert.equal(result.reportCounts.verifiedNecessary,2);
 const decisionPath=join(dir,'P','decision.json'),original=readFileSync(decisionPath),tampered=JSON.parse(original.toString());tampered.decision='PASS_Q_CONDITIONAL_WORKFLOW';
 writeFileSync(decisionPath,JSON.stringify(tampered)+'\n');writeFileSync(decisionPath+'.sha256',sha256(readFileSync(decisionPath))+'\n');
 assert.throws(()=>validateConfirmationV3(bundle),/FROZEN_P_GATE/);
 writeFileSync(decisionPath,original);writeFileSync(decisionPath+'.sha256',sha256(original)+'\n');
 const q=JSON.parse(cli('run-fixture','Q',true));assert.equal(q.stopReason,null);assert.equal(q.opportunities.length,4);assert.equal(q.httpReservations,0);
 const reviewed=JSON.parse(cli('review-fixture','Q'));assert.equal(reviewed.integrity,true);assert.equal(reviewed.decision.decision,'STOP_Q');assert.equal(reviewed.decision.gates.tokens,false);
 assert.equal(reviewed.reportCounts.declines,1);assert.equal(reviewed.reportCounts.unverified,1);assert.equal(reviewed.reportCounts.declinedAtFirstAction,1);assert.equal(reviewed.reportCounts.acceptedByFirstWork,1);
 assert.deepEqual(q.opportunities[0].methods,['V','C']);assert.deepEqual(q.opportunities[1].methods,['C','V']);
});
