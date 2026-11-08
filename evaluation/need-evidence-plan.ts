import { readFileSync,mkdirSync } from 'node:fs';
import { resolve,join,dirname } from 'node:path';
import { parseConfig } from '../src/config.js';
import { canonical } from '../src/strategies/bounty/text-evidence/contracts.js';
import { promptsV2 } from '../src/strategies/bounty/text-evidence/strategy-v2.js';
import { policyV2 } from '../src/strategies/bounty/text-evidence/policy-v2.js';
import { freezeJson,readFrozenJson,sha256 } from './io.js';
import { sourceIdentity } from './text-evidence-io.js';
import { loadTextTask } from './adapters/text-evidence.js';
const data='evaluation/data/need-evidence-v2/dataset.json';
export const liveConfigPathV2='configs/bounty/need-evidence-v2.json';
export const hashFileV2=(p:string)=>sha256(readFileSync(p));
export function configV2(credentials=false,path=liveConfigPathV2){
 const raw=JSON.parse(readFileSync(path,'utf8'));
 const c=raw.runtime.provider==='mock'?parseConfig(raw,{}):parseConfig(raw,{UST_MODEL:credentials?process.env.UST_MODEL:raw.calibrationTarget.model,UST_BASE_URL:credentials?process.env.UST_BASE_URL:raw.calibrationTarget.baseUrl,UST_API_KEY:credentials?process.env.UST_API_KEY:'offline-placeholder'});
 const publicConfig=structuredClone(c);delete publicConfig.runtime.apiKey;
 return {config:c,publicConfig};
}
export function prepareLiveBundleV2(id:string,out:string,engineering?:{datasetPath:string;goldPath:string}){
 if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(id)||!/^v(22|24)\./.test(process.version))throw new Error('V2_BUNDLE_ID_NODE');
 const source=sourceIdentity();if(!engineering&&source.dirty)throw new Error('V2_LIVE_PLAN_REQUIRES_CLEAN_COMMIT');
 const datasetPath=engineering?.datasetPath??data,goldPath=engineering?.goldPath??'evaluation/scorers/need-evidence-gold-v2.json',configPath=engineering?'configs/bounty/need-evidence-mock-v2.json':liveConfigPathV2;
 const dataset=JSON.parse(readFileSync(datasetPath,'utf8')),registryPath='evaluation/data/need-evidence-v2/sources.json';
 const registry=JSON.parse(readFileSync(registryPath,'utf8')),files:Record<string,string>={};
 for(const p of [datasetPath,registryPath,'evaluation/data/need-evidence-v2/freeze.json','evaluation/data/need-evidence-v2/passage-locations-private.json',goldPath,'evaluation/scorers/need-evidence.ts',configPath,...registry.sources.map((s:any)=>s.path)])files[p]=hashFileV2(p);
 for(const split of ['D','E'])for(const e of dataset[split])for(const p of [e.taskPath,e.corpusPath])files[p]=hashFileV2(p);
 const directory=resolve(out,id);mkdirSync(directory,{recursive:true});
 const common={source,files,fixture:!!engineering,goldPath,configPath,publicConfig:configV2(false,configPath).publicConfig,policy:policyV2,prompts:promptsV2,
  root:{logicalCalls:20,httpAttempts:20,wallMs:600000,tools:96,dispatches:10},memory:'empty',cache:'none',serial:true,transport:'compatible-sse-v2; no HTTP retry',
  providerRevision:'unavailable',seed:'unsupported',review:'post-batch anonymous method/cost-blind source review by same implementation agent; no independent human claimed',
  noResume:true,noRootRetries:true};
 const D={version:'need-evidence-stage-v2',id:id+'-D',stage:'D',...common,entries:dataset.D,
  budget:{logicalCalls:224,httpAttempts:224,workUnitWallMs:6720000},
  sampling:'One normal owner prefix per each of 8 tasks; C on all; merged V only at first 4 eligible checkpoints in frozen order, across any families. Eligibility before scores; no replacement for failed/no-gap prefixes.',
  prefix:{calls:4,wallMs:120000},suffix:{calls:16,wallMs:480000},suffixOrder:'even task index C,V; odd V,C',
  primaryGate:'correction; 4 eligible checkpoints across 2 families; V root count >= C; >=2 families with verified necessary contribution and target improvement over C',
  strongest:'On the same selected checkpoints compare root pass count, total elapsed, calls; tie C. If strongest is V, stop as equivalent workflow rather than run duplicate E.'};
 const E={version:'need-evidence-stage-v2',id:id+'-E-C',stage:'E',...common,entries:dataset.E,
  budget:{logicalCalls:480,httpAttempts:480,workUnitWallMs:14400000},methods:['S','W'],strongest:'C',
  order:'even task index S,W; odd W,S',gate:'Only after a complete, reviewed, integrity-valid D with decision ELIGIBLE_E_VS_C. No code/prompt/data changes.',
  acceptance:{rootPassNonLoss:true,subtargetNonLoss:true,totalElapsedRatioMax:1,logicalCallRatioMax:1.1,completeTokenRatioMax:1.1,contributionFamiliesMin:2,completePairs:12,unknownUsage:'cannot pass'}};
 const dHash=freezeJson(join(directory,'D-plan.json'),D),eHash=freezeJson(join(directory,'E-C-plan.json'),E);
 const bundle={version:'need-evidence-authorization-bundle-v2',id,fixture:!!engineering,createdAt:new Date().toISOString(),source,
  stages:{D:{path:'D-plan.json',sha256:dHash},E:{path:'E-C-plan.json',sha256:eHash}},
  maximum:{logicalCalls:704,httpAttempts:704,workUnitWallMs:21120000,outputTokens:704*16384,
   contextWindow:1048576,contextReserveTokens:1024,inputByteBoundPerRequest:1048576-1024-1,
   monetaryCap:'unavailable: no verified provider price or server-side currency cap. Logical/HTTP/output/time caps are enforced, not a currency guarantee.'},
  authorization:'not granted by plan creation; requires explicit new user quota authorization for this exact bundle hash; R1 balance excluded',
  dataEgress:'Only public task/excerpt corpus, bounded own progress/access logs, neutral requests, formal reports and public rules go to HKGAI via shared Pi; gold/scorer/private annotations and other actors private drafts are never tools.',
  stop:['identity or provenance drift; privacy/gold leak; budget accounting loss','401/403 or wrong deployment','three consecutive transport-failed units across all roots','user cancellation or crash; no resume','D gate fails or strongest V is computationally equivalent','E strict gate fails or succeeds: seal and stop, no second holdout'],
  optionalM:'excluded; separately authorized, no transfer from D/E',equivalentE:'If S★=V, E skipped with zero requests; do not buy two identical paths.'};
 const path=join(directory,'authorization-bundle.json');freezeJson(path,bundle);return path;
}
export function validateLiveBundleV2(path:string){
 const bundle=readFrozenJson(path) as any;
 if(bundle.version!=='need-evidence-authorization-bundle-v2'||canonical(bundle.source)!==canonical(sourceIdentity()))throw new Error('V2_BUNDLE_SOURCE');
 const stages:any={};
 for(const key of ['D','E']){
  const entry=bundle.stages[key],p=join(dirname(path),entry.path);
  if(hashFileV2(p)!==entry.sha256)throw new Error('V2_STAGE_HASH');
  const stage=readFrozenJson(p) as any;stages[key]=stage;
  if(stage.version!=='need-evidence-stage-v2'||stage.stage!==key||stage.fixture!==bundle.fixture||stage.configPath!==(bundle.fixture?'configs/bounty/need-evidence-mock-v2.json':liveConfigPathV2)||
   !bundle.fixture&&stage.goldPath!=='evaluation/scorers/need-evidence-gold-v2.json'||canonical(stage.source)!==canonical(bundle.source)||canonical(stage.policy)!==canonical(policyV2)||canonical(stage.prompts)!==canonical(promptsV2)||canonical(stage.publicConfig)!==canonical(configV2(false,stage.configPath).publicConfig))throw new Error('V2_STAGE_IDENTITY');
  for(const [p,h] of Object.entries(stage.files))if(hashFileV2(p)!==h)throw new Error('V2_FROZEN_FILE');
  for(const e of stage.entries){const {task}=loadTextTask(e.taskPath,e.corpusPath);if(task.id!==e.taskId||task.family!==e.family||task.limits.logicalCalls!==20||task.limits.wallTimeMs!==600000)throw new Error('V2_ENTRY');}
 }
 if(stages.D.entries.length!==8||stages.E.entries.length!==12||stages.D.budget.logicalCalls!==224||stages.D.budget.httpAttempts!==224||stages.E.budget.logicalCalls!==480||stages.E.budget.httpAttempts!==480||bundle.maximum.logicalCalls!==704||bundle.maximum.httpAttempts!==704)throw new Error('V2_BUDGET_IDENTITY');
 return {bundle,D:stages.D,E:stages.E};
}
/** Call only after an explicit new user quota grant; the original goal is not a grant. */
export function authorizedCallsV2(stages:('D'|'E')[]){
 if(!stages.length||stages.some(s=>!['D','E'].includes(s))||new Set(stages).size!==stages.length)throw new Error('V2_AUTHORIZATION_CONTENT');
 return (stages.includes('D')?224:0)+(stages.includes('E')?480:0);
}
export function recordAuthorizationV2(path:string,explicitUserText:string,stages:('D'|'E')[]){
 validateLiveBundleV2(path);
 const cap=authorizedCallsV2(stages),eOnly=!stages.includes('D');
 if((readFrozenJson(path) as any).fixture||!explicitUserText.trim())throw new Error('V2_AUTHORIZATION_CONTENT');
 let parentAuthorizationSha256:string|null=null;
 if(eOnly){
  const parentPath=join(dirname(path),'operator-authorization.json'),parent=readFrozenJson(parentPath) as any,ended=readFrozenJson(join(dirname(path),'D','execution-ended.json')) as any;
  if(parent.approvedBy!=='user'||!parent.stages.includes('D')||parent.bundleSha256!==hashFileV2(path)||ended.bundleSha256!==hashFileV2(path))throw new Error('V2_E_AUTHORIZATION_REQUIRES_PRIOR_D');
  parentAuthorizationSha256=hashFileV2(parentPath);
 }
 return freezeJson(join(dirname(path),eOnly?'operator-authorization-E.json':'operator-authorization.json'),{version:'need-evidence-user-authorization-v2',bundleSha256:hashFileV2(path),
  approvedBy:'user',explicitUserText,stages,logicalCalls:cap,httpAttempts:cap,parentAuthorizationSha256,
  priorBalanceTransferred:false,recordedAt:new Date().toISOString()});
}
