import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { readFrozenJson, freezeJson, sha256 } from './io.js';
import { contentHash } from '../src/services/workspaces.js';
import { checkSyntax, executeCode } from '../src/services/code-executor.js';
import { verifyArtifactSignature } from '../src/services/artifacts.js';
import { loadCooperationDev } from './adapters/cooperation-dev.js';
import type { ArtifactReceipt } from '../src/core/contracts.js';
import type { TaskPackage } from './contracts.js';
export const historicalFoundationDirectory='runs/foundation-live/foundation-calibration-926bfca8-4316-4e5f-936c-03fe5de985bb';
export function verifyFrozenAttempt(directory:string){
 const seal=readFrozenJson(join(directory,'completion.json')) as any;
 for(const [name,hash] of Object.entries(seal.files)) {
  if(name.startsWith('/')||name.split('/').includes('..')||sha256(readFileSync(join(directory,name)))!==hash)throw new Error('HISTORICAL_SEAL_MISMATCH');
 }return seal;
}
export function historicalDelivery(base:string,order:number){
 const execution=readFrozenJson(join(base,'execution.json')) as any;const row=execution.attempts.find((a:any)=>a.order===order);if(!row?.frozen)throw new Error('Historical attempt absent');
 const directory=row.directory;const seal=verifyFrozenAttempt(directory);const manifest=readFrozenJson(join(directory,'manifest.json')) as any;
 const events=readFileSync(join(directory,'events.jsonl'),'utf8').trim().split('\n').map(l=>JSON.parse(l));
 const receipt=events.find(e=>e.type==='artifact.submitted'&&e.data.receipt.scope==='work')?.data.receipt as ArtifactReceipt;
 if(!receipt||!verifyArtifactSignature(receipt,manifest.publicKey))throw new Error('Historical work receipt invalid');
 const saved=JSON.parse(readFileSync(join(directory,'workspaces/receipts',`${receipt.id}.json`),'utf8'));if(!isDeepStrictEqual(saved,receipt))throw new Error('Receipt registry mismatch');
 const source=readFileSync(join(directory,'workspaces/published',`${receipt.artifactHash}.js`),'utf8');
 const ownerSource=readFileSync(join(directory,'workspaces/versions/0',`${manifest.initialHash}.js`),'utf8');
 const task=readFrozenJson(join(directory,'task-package.json')) as TaskPackage;
 if(contentHash(source)!==receipt.artifactHash||contentHash(ownerSource)!==manifest.initialHash||receipt.rootTaskId!==task.id||receipt.actor!=='B'||receipt.scope!=='work'||receipt.baseHash!==manifest.initialHash)throw new Error('Historical candidate binding mismatch');
 return {version:1,order,source,hash:receipt.artifactHash,ownerSource,ownerHash:manifest.initialHash,task,
  provenance:{directory,completionSha256:sha256(readFileSync(join(directory,'completion.json'))),manifestSha256:sha256(readFileSync(join(directory,'manifest.json'))),receiptId:receipt.id},oldReceipt:receipt};
}
export async function auditRepair(base=historicalFoundationDirectory){
 const regression=JSON.parse(readFileSync('evaluation/fixtures/foundation-repair-public-regressions.json','utf8'));const rows=[];
 for(const order of [6,7,8,11]){
  let source:string,hash:string,task:TaskPackage,directory:string;
  if(order===6){const execution=readFrozenJson(join(base,'execution.json')) as any;directory=execution.attempts.find((a:any)=>a.order===6).directory;verifyFrozenAttempt(directory);const a=readFrozenJson(join(directory,'final-artifact.json')) as any;source=a.code;hash=a.sha256;task=readFrozenJson(join(directory,'task-package.json')) as TaskPackage;}
  else {const m=historicalDelivery(base,order);({source,hash,task}=m);directory=m.provenance.directory;}
  if(contentHash(source)!==hash)throw new Error('Artifact content mismatch');const problem=loadCooperationDev(task);
  const syntax=await checkSyntax(source),execution=await executeCode(source,regression.cases.map((c:any)=>c.input));
  const publicRun=await executeCode(source,problem.publicCases.map(c=>c.input));
  const checks=regression.cases.map((c:any,i:number)=>({...c,actual:execution.cases[i],passed:execution.cases[i]?.ok===true&&isDeepStrictEqual(execution.cases[i]?.value,c.expected)}));
  if(checks[2].passed||order===8&&checks[3].passed||order===11&&(checks[0].passed||checks[1].passed))throw new Error('Known public regression not reproduced');
  rows.push({order,directory,hash,syntax,publicPassed:problem.publicCases.every((c,i)=>publicRun.cases[i]?.ok===true&&isDeepStrictEqual(publicRun.cases[i]?.value,c.expected)),checks});
 }
 const task=historicalDelivery(base,8).task;const seed=loadCooperationDev(task).seed;
 const control=await executeCode(seed,[regression.cases[2].input]);if(!isDeepStrictEqual(control.cases[0]?.value,regression.cases[2].expected))throw new Error('Seed environment control failed');
 const execution=readFrozenJson(join(base,'execution.json')) as any;const fifth=execution.attempts.find((a:any)=>a.order===5);verifyFrozenAttempt(fifth.directory);
 const events=readFileSync(join(fifth.directory,'events.jsonl'),'utf8').trim().split('\n').map(l=>JSON.parse(l));
 const empty=events.filter(e=>e.type==='pi.tool_arguments'&&e.data.toolName==='edit_file'&&e.data.jsonComplete===true&&e.data.rawBytes===2&&e.data.rawSha256===contentHash('{}'));
 if(empty.length!==25)throw new Error('Expected 25 genuinely empty edit argument requests');
 return {version:1,kind:'offline-public-spec-audit',providerRequests:0,regressionSha256:sha256(readFileSync('evaluation/fixtures/foundation-repair-public-regressions.json')),emptyEditRequests:empty.length,missingFields:['baseHash','operationId','mode','text'],control:{seedHash:contentHash(seed),actual:control.cases[0],passed:true},rows};
}
async function main(){const {values}=parseArgs({options:{base:{type:'string',default:historicalFoundationDirectory},out:{type:'string'}}});if(!values.out||existsSync(values.out))throw new Error('Specify a NEW --out JSON file');const result=await auditRepair(values.base);freezeJson(resolve(values.out),result);console.log(`Offline public audit: ${values.out}; providerRequests=0`);}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(e.message);process.exitCode=1;});
