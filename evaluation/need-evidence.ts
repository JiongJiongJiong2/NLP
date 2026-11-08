import { readFileSync,mkdirSync,existsSync } from 'node:fs';
import { resolve,join,dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parseConfig } from '../src/config.js';
import { canonical } from '../src/strategies/bounty/text-evidence/contracts.js';
import { promptsV2 } from '../src/strategies/bounty/text-evidence/strategy-v2.js';
import { policyV2 } from '../src/strategies/bounty/text-evidence/policy-v2.js';
import { sourceIdentity,exclusiveText,verifyAttempt } from './text-evidence-io.js';
import { freezeJson,readFrozenJson,sha256 } from './io.js';
import { runEvidenceAttemptV2,type PrefixEnvelopeV2 } from './need-evidence-run.js';
import { needEvidenceFixture } from './fixtures/need-evidence-scripted.js';
import { loadTextTask } from './adapters/text-evidence.js';
const fixturePaths={config:'configs/bounty/need-evidence-mock-v2.json',task:'evaluation/fixtures/text-evidence-v1/complement-task.json',corpus:'evaluation/fixtures/text-evidence-v1/complement-corpus.json'};
const fileHash=(p:string)=>sha256(readFileSync(p));
const scenarios=['deliver','decline','negative','wrong','no-delivery','malformed','invalid-root'];
export function prepareEngineeringV2(id:string,out:string){
 if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(id)||!/^v(22|24)\./.test(process.version))throw new Error('V2_ID_OR_NODE');
 const directory=resolve(out,id);mkdirSync(directory,{recursive:true});
 const plan={version:'need-evidence-engineering-plan-v2',id,source:sourceIdentity(),createdAt:new Date().toISOString(),fixture:true,
  paths:fixturePaths,hashes:Object.fromEntries(Object.entries(fixturePaths).map(([k,p])=>[k,fileHash(p)])),scenarios,policy:policyV2,prompts:promptsV2,
  realLogicalCalls:0,realHttpAttempts:0,scope:'scripted plumbing only; no model performance or human-independent review',
  noResume:true,noRetries:true,continuity:'bounded-public-state-reset',mergedReview:'V represents equivalent R/H; no identity effect estimated'};
 const path=join(directory,'plan.json');freezeJson(path,plan);return path;
}
export function validateEngineeringV2(path:string){
 const plan=readFrozenJson(path) as ReturnType<typeof JSON.parse>;
 if(plan.version!=='need-evidence-engineering-plan-v2'||!plan.fixture||canonical(plan.policy)!==canonical(policyV2)||canonical(plan.prompts)!==canonical(promptsV2)||
  canonical(plan.scenarios)!==canonical(scenarios)||canonical(plan.paths)!==canonical(fixturePaths))throw new Error('V2_ENGINEERING_PLAN');
 if(canonical(plan.source)!==canonical(sourceIdentity()))throw new Error('V2_SOURCE_IDENTITY');
 for(const [key,p] of Object.entries(fixturePaths))if(fileHash(p)!==plan.hashes[key])throw new Error('V2_FIXTURE_HASH');
 return plan;
}
export async function runEngineeringV2(path:string){
 const plan=validateEngineeringV2(path),root=dirname(path);
 exclusiveText(join(root,'execution-started.json'),JSON.stringify({planSha256:fileHash(path),startedAt:new Date().toISOString(),realCalls:0})+'\n');
 const config=parseConfig(JSON.parse(readFileSync(fixturePaths.config,'utf8')),{});
 if(config.runtime.provider!=='mock')throw new Error('V2_FIXTURE_ONLY');
 const rows:any[]=[];let stopReason:string|null=null;
 try{
  for(const scenario of scenarios){
   const prefixDir=join(root,'attempts',`${scenario}-prefix`);
   await runEvidenceAttemptV2({...loadTextTask(fixturePaths.task,fixturePaths.corpus),config,method:'prefix',directory:prefixDir,fixture:needEvidenceFixture(scenario)});
   verifyAttempt(prefixDir);
   const checkpoint=readFrozenJson(join(prefixDir,'checkpoint.json')) as PrefixEnvelopeV2;
   for(const method of ['C','V'] as const){
    const directory=join(root,'attempts',`${scenario}-${method}`);
    const {output}=await runEvidenceAttemptV2({...loadTextTask(fixturePaths.task,fixturePaths.corpus),config,method,checkpoint,directory,fixture:needEvidenceFixture(scenario)});
    verifyAttempt(directory);rows.push({scenario,method,directory,validActualRoot:!!output.answer,
     virtualCalls:output.usage.logicalCalls,actualCalls:output.usage.actualLogicalCalls,actualHttp:output.usage.actualHttpAttempts,
     deliveries:output.audit.deliveries.length,refusals:output.audit.refusals.length,responses:output.audit.responses,
     expectedEngineeringOutcome:scenario==='invalid-root'?!output.answer:!!output.answer});
   }
  }
  const directory=join(root,'attempts','direct-W');
  const {output}=await runEvidenceAttemptV2({...loadTextTask(fixturePaths.task,fixturePaths.corpus),config,method:'W',directory,fixture:needEvidenceFixture('direct')});
  verifyAttempt(directory);rows.push({scenario:'direct',method:'W',directory,validActualRoot:!!output.answer,deliveries:output.audit.deliveries.length,
   expectedEngineeringOutcome:!!output.answer&&output.audit.requests.length===0});
 }catch(e){stopReason=(e as Error).message;throw e;}
 finally{freezeJson(join(root,'execution-ended.json'),{planSha256:fileHash(path),endedAt:new Date().toISOString(),rows,stopReason,realModelCalls:0,
  allExpectedEngineeringOutcomes:rows.length===15&&rows.every(r=>r.expectedEngineeringOutcome),scope:plan.scope});}
 return readFrozenJson(join(root,'execution-ended.json'));
}
export async function mainV2(args=process.argv.slice(2)){
 const {values:v}=parseArgs({args,options:{action:{type:'string'},id:{type:'string'},out:{type:'string'},plan:{type:'string'},directory:{type:'string'},
  bundle:{type:'string'},stage:{type:'string'},file:{type:'string'},'live-opt-in':{type:'string'}}});
 if(v.action==='audit-data')return (await import('./need-evidence-data.js')).auditDataV2();
 if(v.action==='plan-batch-fixture')return (await import('./need-evidence-batch-fixture.js')).prepareBatchFixtureV2(v.id!,v.out??'runs/need-evidence-20261109');
 if(v.action==='export-trigger-review')return (await import('./need-evidence-review.js')).exportTriggerReviewV2(resolve(v.bundle!));
 if(v.action==='submit-trigger-review')return (await import('./need-evidence-review.js')).submitTriggerReviewV2(resolve(v.bundle!),resolve(v.file!));
 if(['run-batch-fixture','review-batch-fixture','submit-contributions','seal-summary'].includes(v.action??'')){
  if(!['D','E'].includes(v.stage??''))throw new Error('V2_STAGE_REQUIRED');
  const bundle=resolve(v.bundle!),stage=v.stage as 'D'|'E';
  if(v.action==='run-batch-fixture')return (await import('./need-evidence-live.js')).runBatchFixtureV2(bundle,stage);
  if(v.action==='review-batch-fixture')return (await import('./need-evidence-batch-fixture.js')).reviewBatchFixtureV2(bundle,stage);
  const summary=await import('./need-evidence-summary.js');
  if(v.action==='submit-contributions')return summary.submitContributionsV2(bundle,stage,resolve(v.file!));
  return summary.sealSummaryV2(bundle,stage);
 }
 if(v.action==='plan-live')return (await import('./need-evidence-plan.js')).prepareLiveBundleV2(v.id!,v.out??'runs/need-evidence-20261109');
 if(v.action==='dry-run-live'){
  const {validateLiveBundleV2,hashFileV2}=await import('./need-evidence-plan.js'),p=validateLiveBundleV2(resolve(v.bundle!));
  return {valid:true,fixture:p.bundle.fixture,bundleSha256:hashFileV2(resolve(v.bundle!)),D:p.D.budget,E:p.E.budget,maximum:p.bundle.maximum,realHttpAttempts:0,credentialsLoaded:false};
 }
 if(['run-live','export-review','submit-review','score-stage'].includes(v.action??'')){
  if(!['D','E'].includes(v.stage??''))throw new Error('V2_STAGE_REQUIRED');
  const bundle=resolve(v.bundle!),stage=v.stage as 'D'|'E';
  if(v.action==='run-live')return (await import('./need-evidence-live.js')).runLiveStageV2(bundle,stage,v['live-opt-in']??'');
  const review=await import('./need-evidence-review.js');
  if(v.action==='export-review')return review.exportBlindReviewV2(bundle,stage);
  if(v.action==='submit-review')return review.submitSemanticReviewV2(bundle,stage,resolve(v.file!));
  return review.scoreStageV2(bundle,stage);
 }
 if(v.action==='plan-fixture')return prepareEngineeringV2(v.id!,v.out??'runs/need-evidence-20261109');
 if(v.action==='replay')return verifyAttempt(resolve(v.directory!)).output;
 const path=resolve(v.plan!);
 if(v.action==='dry-run'){const plan=validateEngineeringV2(path);return{valid:true,planSha256:fileHash(path),scenarios:plan.scenarios.length,realHttpAttempts:0,credentialsLoaded:false};}
 if(v.action==='run-fixture')return runEngineeringV2(path);
 if(v.action==='summarize'){
  validateEngineeringV2(path);if(!existsSync(join(dirname(path),'execution-ended.json')))throw new Error('V2_BATCH_NOT_ENDED');
  const result=readFrozenJson(join(dirname(path),'execution-ended.json')) as any;
  for(const row of result.rows)verifyAttempt(row.directory);return result;
 }
 throw new Error('Use plan-fixture|dry-run|run-fixture|replay|summarize|audit-data|plan-live|dry-run-live|run-live|export-review|submit-review|score-stage. Live requires a new frozen bundle and explicit user quota record.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)mainV2().then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e);process.exitCode=1;});
