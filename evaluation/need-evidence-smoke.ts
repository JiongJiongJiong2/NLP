// Independent single-root engineering smoke. Plan/dry-run never load credentials.
import {readFileSync,existsSync,mkdirSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
import {sourceIdentity,exclusiveText} from './text-evidence-io.js';
import {freezeJson,readFrozenJson} from './io.js';
import {configV2,hashFileV2} from './need-evidence-plan.js';
import {canonical,digest} from '../src/strategies/bounty/text-evidence/contracts.js';
import {redact} from '../src/trace.js';
import {CorpusStore} from '../src/strategies/bounty/text-evidence/corpus.js';
import {runEvidenceAttemptV2} from './need-evidence-run.js';
import {inspectAttemptV2} from './need-evidence-audit.js';
import {BatchMeterV2} from './need-evidence-live.js';

const configPath='configs/bounty/need-evidence-v2.json';
const publicCorpus='evaluation/data/need-evidence-v2/public/oauth-evidence-corpus.json';
function configuration(credentials:boolean){
 const {config}=configV2(credentials,configPath);
 config.agents=config.agents.filter(a=>a.id==='A');config.maxModelCalls=4;config.maxTasks=1;
 config.runtime={...config.runtime,maxTurns:4,timeoutMs:120000,maxOutputTokens:2048,contextWindow:32768};
 const publicConfig=structuredClone(config);delete publicConfig.runtime.apiKey;
 return {config,publicConfig};
}
export function prepareSmokeV2(id:string,out='runs/need-evidence-repair-20261109'){
 if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(id))throw Error('SMOKE_ID');
 const source=sourceIdentity();if(source.dirty)throw Error('SMOKE_CLEAN_SOURCE_REQUIRED');
 const snapshot=new CorpusStore(JSON.parse(readFileSync(publicCorpus,'utf8'))).snapshot();
 snapshot.documents=snapshot.documents.filter(d=>d.id==='rfc6750').map(d=>({...d,passages:d.passages.filter(p=>p.id==='p1')}));
 // Recompute the document hash for this one-passage public calibration corpus.
 snapshot.documents.forEach(d=>{d.textSha256=digest(d.passages.map(p=>p.text).join('\n\n'));});
 const corpus=new CorpusStore(snapshot),directory=resolve(out,id);mkdirSync(directory,{recursive:true});
 const task={version:'text-evidence-task-v1',id:'bearer-title-smoke-01',family:'known-public-calibration',split:'dev',
  prompt:'Assess the single claim using only the supplied public excerpt. Search/read the original passage, cite it and explain the decision. This is an engineering smoke, not a performance benchmark.',
  targets:[{id:'t1',question:'The supplied RFC 6750 permits a client to use more than one method to transmit the bearer token in one request.'}],
  corpusId:snapshot.id,corpusSha256:corpus.sha256,asOf:'2026-11-09',decisionRules:'Use only the supplied excerpt. A directly contradicted claim is refuted.',limits:{logicalCalls:4,wallTimeMs:120000}};
 freezeJson(join(directory,'task.json'),task);freezeJson(join(directory,'corpus.json'),snapshot);
 const plan={version:'need-evidence-single-smoke-v1',id,source,configPath,publicConfig:configuration(false).publicConfig,
  files:{[configPath]:hashFileV2(configPath),[publicCorpus]:hashFileV2(publicCorpus),'task.json':hashFileV2(join(directory,'task.json')),'corpus.json':hashFileV2(join(directory,'corpus.json'))},
  method:'S',memory:'empty',helpers:0,attempts:1,noResume:true,noRetries:true,previousQuotaTransferred:false,
  maximum:{logicalCalls:4,httpAttempts:4,rootWallMs:120000,outputTokensPerRequest:2048,requestedOutputTokens:8192,tools:96,dispatches:1},
  monetaryCap:'unavailable; no verified provider price/server currency cap',
  acceptance:['one legal actual root; t1 refuted with RFC6750/p1 citation and source-consistent explanation',
   'all attempt/source/phase/wire hashes verify; public Bearer title unchanged; configured credential absent from persisted files',
   'requested model/config match; no explicit deployment/auth error; all HTTP usage complete',
   'counts within caps; no requests after first explicit deployment error; failure seals and stops without rerun'],
  purpose:'known calibration engineering only; no D/E continuation or performance/identity inference',
  authorization:'not granted; requires new explicit user approval of this plan hash; old D/E and R1 balances excluded'};
 const path=join(directory,'plan.json');freezeJson(path,plan);return path;
}
export function validateSmokeV2(path:string){
 const plan=readFrozenJson(path) as any,dir=dirname(path);
 if(plan.version!=='need-evidence-single-smoke-v1'||canonical(plan.source)!==canonical(sourceIdentity())||
  canonical(plan.publicConfig)!==canonical(configuration(false).publicConfig)||plan.method!=='S'||plan.attempts!==1||plan.helpers!==0||
  canonical(plan.maximum)!==canonical({logicalCalls:4,httpAttempts:4,rootWallMs:120000,outputTokensPerRequest:2048,requestedOutputTokens:8192,tools:96,dispatches:1}))throw Error('SMOKE_FROZEN_IDENTITY');
 for(const [file,hash] of Object.entries(plan.files))if(hashFileV2(file==='task.json'||file==='corpus.json'?join(dir,file):file)!==hash)throw Error('SMOKE_FILE_HASH');
 return plan;
}
export function recordSmokeAuthorizationV2(path:string,explicitUserText:string){
 validateSmokeV2(path);if(!explicitUserText.trim())throw Error('SMOKE_EXPLICIT_USER_GRANT_REQUIRED');
 return freezeJson(join(dirname(path),'authorization.json'),{planSha256:hashFileV2(path),approvedBy:'user',explicitUserText,logicalCalls:4,httpAttempts:4,priorQuotaTransferred:false});
}
export async function runSmokeV2(path:string,optIn:string){
 const plan=validateSmokeV2(path),dir=dirname(path),hash=hashFileV2(path);
 if(optIn!==hash)throw Error('SMOKE_HASH_OPT_IN_REQUIRED');
 const auth=readFrozenJson(join(dir,'authorization.json')) as any;
 if(auth.planSha256!==hash||auth.approvedBy!=='user'||!auth.explicitUserText?.trim()||auth.logicalCalls!==4||auth.httpAttempts!==4||auth.priorQuotaTransferred!==false)throw Error('SMOKE_EXPLICIT_USER_GRANT_REQUIRED');
 exclusiveText(join(dir,'execution-started.json'),JSON.stringify({planSha256:hash,at:new Date().toISOString()})+'\n');
 let output:any=null,error:string|null=null,audit:any=null,credentialAbsent:boolean|null=null,secret='';
 const meter=new BatchMeterV2(join(dir,'reservations.jsonl'),plan.maximum);
 try{
  if(existsSync('.env'))process.loadEnvFile('.env');
  const {config,publicConfig}=configuration(true);secret=config.runtime.apiKey??'';if(canonical(publicConfig)!==canonical(plan.publicConfig))throw Error('SMOKE_DEPLOYMENT_CONFIG_DRIFT');
  const task=readFrozenJson(join(dir,'task.json')) as any,corpus=new CorpusStore(readFrozenJson(join(dir,'corpus.json')));
  ({output}=await runEvidenceAttemptV2({config,task,corpus,method:'S',directory:join(dir,'attempt'),beforeModelCall:()=>{validateSmokeV2(path);meter.reserve('logical',task.id,'S');},beforeHttpAttempt:()=>meter.reserve('http',task.id,'S')}));
  const inspected=inspectAttemptV2(join(dir,'attempt'));audit={valid:inspected.valid,issues:inspected.issues};
  // Inspect only sealed attempt files, without copying or printing the key.
  const {seal}=await import('./text-evidence-io.js').then(m=>m.verifyAttempt(join(dir,'attempt')));
  credentialAbsent=Object.keys(seal.files).every(file=>!readFileSync(join(dir,'attempt',file),'utf8').includes(config.runtime.apiKey!));
 }catch(e){error=redact((e as Error).message,[secret]) as string;}
 const target=output?.answer?.targets[0],checks={legalRoot:!!output?.answer,expectedLabel:target?.label==='refuted',necessaryCitation:!!target?.evidenceRefs?.some((r:any)=>r.docId==='rfc6750'&&r.passageId==='p1'),auditValid:audit?.valid===true,credentialAbsent:credentialAbsent===true,usageComplete:output?.usage.tokenAvailability==='complete',noDeploymentFailure:!output?.batchStopReason};
 return freezeJson(join(dir,'execution-ended.json'),{planSha256:hash,logicalReservations:meter.logical,httpReservations:meter.http,error,audit,checks,decision:Object.values(checks).every(Boolean)&&!error?'AWAIT_SOURCE_SEMANTIC_REVIEW':'STOP_SMOKE',manualReviewRequired:'Verify explanation and public title against frozen source; no automatic semantic/performance success.',noResume:true});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const {values:v}=parseArgs({options:{action:{type:'string'},id:{type:'string'},plan:{type:'string'},'live-opt-in':{type:'string'}}});
 const result=v.action==='plan'?prepareSmokeV2(v.id!):v.action==='dry-run'?{valid:!!validateSmokeV2(resolve(v.plan!)),credentialsLoaded:false,httpAttempts:0}:v.action==='run'?await runSmokeV2(resolve(v.plan!),v['live-opt-in']??''):(()=>{throw Error('Use plan|dry-run|run');})();
 console.log(JSON.stringify(result,null,2));
}
