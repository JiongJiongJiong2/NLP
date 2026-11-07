/** Independent evaluation only: imported after the entire frozen batch has ended or stopped. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { executeCode } from '../../src/services/code-executor.js';
import { verifyArtifactSignature } from '../../src/services/artifacts.js';
import { verifyWorkUnitSignature } from '../../src/strategies/bounty/verification-session.js';
import { contentHash } from '../../src/services/workspaces.js';
import { verifyEvidenceAttempt } from '../evidence-help-io.js';

export function referenceRule(id:string,x:any):unknown{
 const ascii=(s:any)=>typeof s==='string'&&/^[\x00-\x7f]*$/.test(s);
 if(id==='ehelp-copy-01'){
  if(!x||!x.document||Array.isArray(x.document)||typeof x.document!=='object'||!['from','to'].every(k=>typeof x[k]==='string'&&/^[A-Za-z]+$/.test(x[k])))throw new Error('outside_public_spec');
  if(!Object.hasOwn(x.document,x.from))return{ok:false};const d=JSON.parse(JSON.stringify(x.document));d[x.to]=JSON.parse(JSON.stringify(x.document[x.from]));return{ok:true,document:d};
 }
 if(id==='ehelp-range-01'){if(!x||![x.value,x.lower,x.upper].every(Number.isFinite)||x.lower>x.upper)throw new Error('outside_public_spec');return x.value>=x.lower&&x.value<=x.upper;}
 if(id==='ehelp-dedupe-01'){if(!Array.isArray(x)||!x.every(ascii))throw new Error('outside_public_spec');const seen=new Set<string>();return x.filter(s=>{const k=s.toLowerCase();if(seen.has(k))return false;seen.add(k);return true;});}
 if(id==='ehelp-parse-01'){if(!ascii(x))throw new Error('outside_public_spec');const k=x.indexOf(':');return k<0?null:{key:x.substring(0,k),value:x.substring(k+1)};}
 if(id==='ehelp-prefix-01'){if(!x||!ascii(x.text)||!ascii(x.prefix))throw new Error('outside_public_spec');if(x.text.indexOf(x.prefix)!==0)return x.text;return x.text.substring(x.prefix.length);}
 if(id==='ehelp-clamp-01'){if(!x||!Number.isFinite(x.value)||!Number.isInteger(x.lower)||!Number.isInteger(x.upper)||x.lower>x.upper)throw new Error('outside_public_spec');const f=Math.floor(x.value);return f<x.lower?x.lower:f>x.upper?x.upper:f;}
 throw new Error('Unknown independent rule task');
}
function withinQuestion(id:string,x:any){
 if(id==='ehelp-copy-01')return x&&Object.hasOwn(x.document??{},x.from)&&x.document[x.from]===null;
 if(id==='ehelp-range-01')return x&&(x.value===x.lower||x.value===x.upper);
 if(id==='ehelp-dedupe-01')return Array.isArray(x)&&new Set(x.map(s=>String(s).toLowerCase())).size<x.length;
 if(id==='ehelp-parse-01')return typeof x==='string'&&x.indexOf(':')>=0&&x.indexOf(':',x.indexOf(':')+1)>=0;
 if(id==='ehelp-prefix-01')return x&&(x.prefix===''||x.text.startsWith(x.prefix+x.prefix));
 if(id==='ehelp-clamp-01')return x&&x.value<0&&!Number.isInteger(x.value);return false;
}
export async function gradeEvidenceAttempt(directory:string){
 const {manifest:m,output:o,events,sealedFiles}=verifyEvidenceAttempt(directory);
 const privateCases=JSON.parse(readFileSync(new URL('./evidence-help-private.json',import.meta.url),'utf8'));
 const hidden=privateCases[o.taskId];if(!hidden)throw new Error('Unknown grader task');
 const artifact=JSON.parse(readFileSync(join(directory,'final-artifact.json'),'utf8'));
 const execute=async(code:string,inputs:any[])=>{const r=await executeCode(code,inputs);return{execution:r,passed:r.status==='completed'&&inputs.every((x,i)=>r.cases[i]?.ok&&isDeepStrictEqual(r.cases[i]!.value,referenceRule(o.taskId,x)))};};
 const final=await execute(artifact.code,hidden.inputs),receipt=o.rootReceipt;
 const rootValid=!!receipt&&verifyArtifactSignature(receipt,m.publicKey)&&receipt.actor===m.config.agents[0].id&&receipt.scope==='root'&&receipt.rootTaskId===o.taskId&&receipt.goalId===o.taskId&&receipt.baseHash===m.initialHash&&receipt.artifactHash===contentHash(artifact.code);
 if(receipt&&!rootValid)throw new Error('INVALID_ROOT_RECEIPT_IN_SEALED_ATTEMPT');
 const sourceFor=(hash:string)=>{
  if(m.checkpoint?.sourceHash===hash)return m.checkpoint.source;
  const edited=events.find(e=>e.type==='artifact.edited'&&e.data.hash===hash);
  const actor=edited?.data.actor??m.config.agents[0].id,index=m.config.agents.findIndex((a:any)=>a.id===actor);
  return readFileSync(join(directory,'workspaces','versions',String(index),`${hash}.js`),'utf8');
 };
 const evidence=[];
 for(const d of o.deliveries){
  const completion=events.find(e=>e.type==='member.bounty.verification.delivered'&&e.data.report.id===d.id)?.data.receipt;
  if(!completion||!verifyWorkUnitSignature(completion,m.workUnitPublicKey)||completion.payloadHash!==contentHash(JSON.stringify(d))||completion.rootTaskId!==o.taskId||completion.workUnitId!==d.workUnitId||completion.actor!==d.actor||completion.kind!=='observation')throw new Error('INVALID_OBSERVATION_RECEIPT');
  const checkedSource=sourceFor(d.targetHash);if(contentHash(checkedSource)!==d.targetHash)throw new Error('OBSERVATION_SOURCE_HASH_MISMATCH');
  const cases=[];
  for(const check of d.checks)for(const c of check.cases){
   let expected;try{expected=referenceRule(o.taskId,c.input);}catch{cases.push({checkId:check.id,verdict:'uncertain',reason:'reference_cannot_adjudicate_input'});continue;}
   const replay=await executeCode(checkedSource,[c.input]);const actual=replay.cases[0];
   const reproduced=!!actual&&isDeepStrictEqual(actual,c.actual);
   const actualCorrect=actual?.ok===true&&isDeepStrictEqual(actual.value,expected),expectedValid=!c.expectationProvided||isDeepStrictEqual(c.expected,expected);
   const withinRequestedRule=withinQuestion(o.taskId,c.input);
   cases.push({checkId:check.id,input:c.input,actual:c.actual,reference:expected,reproduced,expectedValid,actualCorrect,withinRequestedRule,
    verdict:!reproduced||!withinRequestedRule?'uncertain':actualCorrect?'no_counterexample':expectedValid?'valid_counterexample':'incorrect_expected'});
  }
  evidence.push({deliveryId:d.id,targetHash:d.targetHash,claim:d.status,cases,
   counterexampleValid:cases.some(x=>x.verdict==='valid_counterexample'),falsePositive:d.status==='suspected_counterexample'&&cases.length>0&&cases.every(x=>x.verdict==='no_counterexample'||x.verdict==='incorrect_expected'),
   nonReproductionSupported:d.status==='not_reproduced'&&cases.length>0&&cases.every(x=>x.verdict==='no_counterexample'),semanticVerdict:cases.length?'independently_adjudicated':'uncertain'});
 }
 const beforeHash=m.checkpoint?.sourceHash??o.deliveries[0]?.targetHash??m.initialHash,before=await execute(sourceFor(beforeHash),hidden.inputs);
 return{taskId:o.taskId,mode:o.mode,rootSubmitted:rootValid,finalContentPassed:final.passed,rootPassed:rootValid&&final.passed,initialContentPassed:before.passed,
  correctDraftHarmed:before.passed&&!final.passed,evidence,finalHash:artifact.hash,elapsedMs:o.elapsedMs,newUsage:o.newUsage,seededUsage:o.seededUsage,combinedRootUsage:o.combinedRootUsage,sealedFiles,
  interpretation:m.kind==='scripted-engineering-fixture'?'Engineering fixture outcome, not model ability':'Development paired diagnostic, not generalization'};
}
