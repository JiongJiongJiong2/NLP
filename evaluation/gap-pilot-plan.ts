import {readFileSync,mkdirSync,existsSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {sourceIdentity} from './text-evidence-io.js';
import {freezeJson,readFrozenJson} from './io.js';
import {configV2,hashFileV2} from './need-evidence-plan.js';
import {canonical} from '../src/strategies/bounty/text-evidence/contracts.js';
import {pilotProtocolV3} from '../src/strategies/bounty/text-evidence/pilot-v3.js';
import {loadTextTask} from './adapters/text-evidence.js';
export const pilotConfigV3='configs/bounty/gap-pilot-v3.json';
export const pilotMockConfigV3='configs/bounty/gap-pilot-mock-v3.json';
export const pilotDatasetV3='evaluation/data/gap-pilot-v3.json';
export const pilotGoldV3='evaluation/scorers/need-evidence-gold-v2.json';
export const pilotBudgetV3={logicalCalls:120,httpAttempts:120,stageWallMs:3600000,prefixCalls:4,prefixWallMs:120000,suffixCalls:20,suffixWallMs:600000,rootCalls:20,rootWallMs:600000,tools:96,dispatches:10} as const;
export const pilotProtocolIdentityV3={id:pilotProtocolV3.id,researchPrompt:pilotProtocolV3.researchPrompt,wholeRootContinuation:true,followContinueWithinPrefix:true,gate:'actual-zero-hit-searches; pure pilotGapV3; no hidden-label access'};
export const pilotRulesV3={
 selection:'Per stage 4 fixed tasks in alternating family order. Follow continue_self only within 4 TOTAL prefix calls/120 seconds; stop on first request/finalize/stop/no-usable-decision or exhausted prefix. First code-eligible checkpoint in each of 2 families, at most 2 total V branches. All 4 get C. No replacement of selected but manually disqualified points. Selection sealed before suffixes/scores.',
 ordering:'P even task index C,V, odd V,C; Q reversed. Unselected C only. Selected order fixed before any suffix score.',
 primary:'necessary fact, explicit correction, or source-grounded resolution of typed unknown with verified delivery/owner use and target improvement vs legal C, in both selected families; root count nonloss and strictly positive net root/subtarget quality; exchanging failures is not a signal. Q contributions must belong to complete correct V roots. Unknown-resolution is not a claim that owner had a prior wrong judgment.',
 P:{points:2,families:2,pairedTimeRatioMax:1.5,pairedCallsRatioMax:1.5,pairedTokensRatioMax:1.5},
 Q:{points:2,families:2,pairedTimeRatioMax:1,pairedCallsRatioMax:1,pairedTokensRatioMax:1,perPointCallsAndTokensNonIncrease:true,subtargetsNonLoss:true,contributionsOnCorrectRootsOnly:true},
 confirmation:'Q only after complete integrity-valid P with both qualified families and positive contribution chains, no root loss and complete costs within P caps. Same frozen workflow, different fixed source families. Q is conditional-checkpoint replication, not full-system held-out win rate or statistical non-inferiority.',
 attribution:'C vs independent blind review workflow V only. Same-model R/H are computationally equivalent; V can be implemented by one actor R. No claim of helper identity/specialization gain; a strongest single agent with this workflow is equivalent to V.',
 noOpportunity:'No gap, direct completion, no structured decision, stop, ineligible and unrun remain denominator rows. Never add harder tasks or ask another paid decision question.',
 default:'Keep single owner S/C unless Q strict gate passes; then only an opt-in typed-gap single-actor R workflow is supported by this small conditional pilot. W remains explicit demo; no automatic broad deployment.',
 stop:['source/data/privacy/projection integrity drift','first explicit deployment or 401/403 error','3 consecutive transport-failed units across roots','hard caps/cancellation/crash; no resume or root retry','P gate fails: no Q; Q ends on pass or fail; no replacement tasks'],
 review:'Prefix-only trigger review sealed before anonymous method/cost-blind root review; then all actual requests contribution audit. Same implementation reviewer disclosed; no independent human claim.'
} as const;
export function preparePilotV3(id:string,out='runs/gap-pilot-20261109',fixture=false,fixtureVariant='mixed'){
 if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(id)||!/^v(22|24)\./.test(process.version))throw Error('PILOT_ID_NODE');
 if(fixture&&!['mixed','reinterpretation','direct','continue-first','no-decision','decline','negative','wrong'].includes(fixtureVariant))throw Error('PILOT_FIXTURE_VARIANT');
 const source=sourceIdentity();if(!fixture&&source.dirty)throw Error('PILOT_CLEAN_SOURCE_REQUIRED');
 const directory=resolve(out,id);mkdirSync(directory,{recursive:true});
 const dataset=JSON.parse(readFileSync(pilotDatasetV3,'utf8')),goldPath=fixture?join(directory,'fixture-gold-private.json'):pilotGoldV3;
 if(fixture){
  const template=JSON.parse(readFileSync('evaluation/fixtures/text-evidence-v1/complement-task.json','utf8')),gold:any={version:'need-evidence-gold-v2',tasks:{}};
  for(const key of ['P','Q'])dataset[key]=Array.from({length:4},(_,i)=>{
   const taskId=`fixture-gp3-${key.toLowerCase()}-${i+1}`,family=`fixture-${key.toLowerCase()}-${i%2+1}`,taskPath=join(directory,taskId+'.json');
   freezeJson(taskPath,{...template,id:taskId,family,split:key==='P'?'dev':'test'});
   gold.tasks[taskId]={t1:{label:'supported',bundles:[['d1/p1']]},t2:{label:'supported',bundles:[['d2/p1']]}};
   return {taskId,family,taskPath,corpusPath:resolve('evaluation/fixtures/text-evidence-v1/complement-corpus.json'),fixtureScenario:['direct','continue-first','no-decision'].includes(fixtureVariant)?fixtureVariant:i<2?(fixtureVariant==='reinterpretation'?'reinterpret-known':'deliver'):i===2?'direct':'no-decision',fixtureReport:['decline','negative','wrong'].includes(fixtureVariant)?fixtureVariant:key==='Q'&&i===1?'decline':'deliver'};
  });
  freezeJson(goldPath,gold);
 }
 const configPath=fixture?pilotMockConfigV3:pilotConfigV3,publicConfig=configV2(false,configPath).publicConfig;
 const common={source,fixture,configPath,publicConfig,goldPath,protocol:pilotProtocolIdentityV3,rules:pilotRulesV3,budget:pilotBudgetV3,
  memory:'empty; no cross-task cache',reset:'bounded-public-state-reset; each arm gets all remaining calls/time from the same 20-call/600-second root, prefix charged',reviewer:'same implementation agent; not independent human'};
 const stages:any={};
 for(const key of ['P','Q']){
  const entries=dataset[key],files:Record<string,string>={};
  for(const file of [configPath,pilotDatasetV3,goldPath,'evaluation/scorers/need-evidence.ts','evaluation/data/need-evidence-v2/freeze.json',...entries.flatMap((e:any)=>[e.taskPath,e.corpusPath])])files[file]=hashFileV3(file);
  const stage={version:'gap-pilot-stage-v3',id:id+'-'+key,stage:key,...common,entries,files};
  const path=join(directory,key+'-plan.json');stages[key]={path:key+'-plan.json',sha256:freezeJson(path,stage)};
 }
 const bundle={version:'gap-pilot-bundle-v3',id,fixture,source,stages,rules:pilotRulesV3,
  maximum:{logicalCalls:240,httpAttempts:240,executionWallMs:7200000,outputTokensPerRequest:4096,requestedOutputTokens:983040,contextWindow:131072,contextReserveTokens:1024,inputByteBoundPerRequest:130047},
  accounting:'Stage P and conditional Q each <=120 logical/HTTP and 3600000ms actual execution wall, including orchestration. Separate durable reservations, no refund/transfer. Offline review waiting and post-seal analysis timed separately, not paid execution.',
  price:'unavailable; no verified price or currency cap. Byte estimate is not tokenizer/billing guarantee.',
  egress:'Only public task/corpus, bounded own observations, neutral request and formal reports to HKGAI through shared Pi; no gold/private reviewer annotations or peer private drafts.',
  priorQuotaTransferred:false,authorization:'none; new explicit hash-bound user grant required; prior D/E and smoke ended'};
 const path=join(directory,'authorization-bundle.json');freezeJson(path,bundle);return path;
}
const hashFileV3=hashFileV2;
export function validatePilotV3(path:string){
 const bundle=readFrozenJson(path) as any;
 if(bundle.version!=='gap-pilot-bundle-v3'||canonical(bundle.source)!==canonical(sourceIdentity())||canonical(bundle.rules)!==canonical(pilotRulesV3)||bundle.priorQuotaTransferred!==false||
  canonical(bundle.maximum)!==canonical({logicalCalls:240,httpAttempts:240,executionWallMs:7200000,outputTokensPerRequest:4096,requestedOutputTokens:983040,contextWindow:131072,contextReserveTokens:1024,inputByteBoundPerRequest:130047}))throw Error('PILOT_BUNDLE_IDENTITY');
 const stages:any={};
 for(const key of ['P','Q']){
  const item=bundle.stages[key];if(!item||item.path!==key+'-plan.json')throw Error('PILOT_STAGE_PATH');
  const stage=readFrozenJson(join(dirname(path),item.path)) as any;
  if(hashFileV2(join(dirname(path),item.path))!==item.sha256||stage.version!=='gap-pilot-stage-v3'||stage.stage!==key||stage.fixture!==bundle.fixture||canonical(stage.source)!==canonical(bundle.source)||
   canonical(stage.rules)!==canonical(pilotRulesV3)||canonical(stage.protocol)!==canonical(pilotProtocolIdentityV3)||canonical(stage.budget)!==canonical(pilotBudgetV3)||stage.configPath!==(bundle.fixture?pilotMockConfigV3:pilotConfigV3)||canonical(stage.publicConfig)!==canonical(configV2(false,stage.configPath).publicConfig))throw Error('PILOT_STAGE_IDENTITY');
  for(const [file,hash] of Object.entries(stage.files))if(hashFileV2(file)!==hash)throw Error('PILOT_FILE_DRIFT');
  if(stage.entries.length!==4||new Set(stage.entries.map((e:any)=>e.family)).size!==2)throw Error('PILOT_DENOMINATOR');
  for(const e of stage.entries){const {task}=loadTextTask(e.taskPath,e.corpusPath);if(task.id!==e.taskId||task.family!==e.family||task.limits.logicalCalls!==20||task.limits.wallTimeMs!==600000)throw Error('PILOT_TASK');}
  stages[key]=stage;
 }
 if(new Set([...stages.P.entries,...stages.Q.entries].map((e:any)=>e.family)).size!==4||new Set([...stages.P.entries,...stages.Q.entries].map((e:any)=>e.taskId)).size!==8)throw Error('PILOT_STAGE_LEAKAGE');
 return {bundle,P:stages.P,Q:stages.Q};
}
export function recordPilotAuthorizationV3(path:string,text:string,stages:('P'|'Q')[]){
 const p=validatePilotV3(path);
 if(p.bundle.fixture||!text.trim()||!stages.includes('P')||stages.some(s=>!['P','Q'].includes(s))||new Set(stages).size!==stages.length)throw Error('PILOT_NEW_USER_QUOTA_REQUIRED');
 return freezeJson(join(dirname(path),'operator-authorization.json'),{version:'gap-pilot-authorization-v3',bundleSha256:hashFileV2(path),approvedBy:'user',explicitUserText:text,stages,logicalCalls:120*stages.length,httpAttempts:120*stages.length,executionWallMs:3600000*stages.length,priorQuotaTransferred:false});
}
export function requirePilotAuthorizationV3(path:string,stage:'P'|'Q',optIn:string){
 const p=validatePilotV3(path),hash=hashFileV2(path);
 if(p.bundle.fixture||optIn!==hash)throw Error('PILOT_EXPLICIT_LIVE_OPT_IN_REQUIRED');
 const auth=readFrozenJson(join(dirname(path),'operator-authorization.json')) as any;
 if(auth.version!=='gap-pilot-authorization-v3'||auth.bundleSha256!==hash||auth.approvedBy!=='user'||!auth.explicitUserText?.trim()||!auth.stages.includes(stage)||!auth.stages.includes('P')||auth.stages.some((s:string)=>!['P','Q'].includes(s))||new Set(auth.stages).size!==auth.stages.length||auth.logicalCalls!==120*auth.stages.length||auth.httpAttempts!==auth.logicalCalls||auth.executionWallMs!==3600000*auth.stages.length||auth.priorQuotaTransferred!==false)throw Error('PILOT_NEW_USER_QUOTA_REQUIRED');
 if(existsSync(join(dirname(path),stage,'execution-started.json')))throw Error('PILOT_NO_RESUME');
 return p;
}
