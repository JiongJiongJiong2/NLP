/** Read-only historical audit: never validates an old plan against today's source tree. */
import { readFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { verifyAttempt } from '../text-evidence-io.js';
import { readFrozenJson, freezeJson, sha256 } from '../io.js';
import { verifyReceipt } from '../../src/strategies/bounty/text-evidence/session.js';

const root=resolve(process.argv[2]??'runs/text-evidence-plans/r1-frozen-20261108');
const out=resolve(process.argv[3]??'runs/need-evidence-20261109/o-baseline');
const execution=readFrozenJson(join(root,'execution-ended.json')) as any;
const grading=readFrozenJson(join(root,'grading.json')) as any;
const plan=readFrozenJson(join(root,'plan.json')) as any;
if(grading.planSha256!==sha256(readFileSync(join(root,'plan.json'))))throw new Error('HISTORICAL_PLAN_MISMATCH');
const rows=execution.attempts.map((entry:any)=>{
 const directory=join(root,'attempts',entry.directory.split('/').at(-1));
 const {output}=verifyAttempt(directory);
 const audit=output.audit;
 const signatures=audit.completions.every(([,v]:any)=>verifyReceipt(v.receipt,audit.publicKey));
 if(!signatures)throw new Error('HISTORICAL_SIGNATURE_FAILURE');
 const events=readFileSync(join(directory,'private-session/session.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
 const requests=events.flatMap((e:any,i:number)=>{
  if(e.type!=='request_created')return [];
  const request=e.data.request,before=events.slice(0,i);
  // Historical owner is identified by the signed request, not a guessed actor label.
  const ownProgress=before.filter((e:any)=>e.type==='progress_saved'&&e.data.actor===request.requester).at(-1)?.data.value;
  const reads=before.filter((e:any)=>e.type==='read'&&e.data.actor===request.requester).flatMap((e:any)=>e.data.passages.map((p:any)=>`${p.reference.docId}/${p.reference.passageId}`));
  const deliveries=audit.deliveries.filter((d:any)=>d.requestId===request.requestId);
  const refs=deliveries.flatMap((d:any)=>d.evidence.map((e:any)=>`${e.reference.docId}/${e.reference.passageId}`));
  return [{requestId:request.requestId,targetId:request.targetId,eventIndex:i,
   coveredAll:ownProgress?audit.task.targets.every((t:any)=>ownProgress.coveredTargetIds.includes(t.id)):null,
   privateProgress:ownProgress??null,ownerReadIds:[...new Set(reads)],deliveryReferences:refs,
   newFullReadIds:refs.filter((r:string)=>!reads.includes(r)),
   earliestEligibleGap:'not reconstructed: old progress lacks typed premise/conflict/query-to-target binding; do not infer a natural trigger from final outcome'}];
 });
 const grade=grading.grades.find((g:any)=>g.taskId===entry.taskId&&g.method===entry.method);
 return {taskId:entry.taskId,family:entry.family,method:entry.method,sealed:true,signatures,
  rootPass:grade.rootPass,elapsedMs:output.elapsedMs,usage:output.usage,requests};
});
const methods=Object.fromEntries(['S','F'].map(method=>{
 const subset=rows.filter((r:any)=>r.method===method);
 return [method,{planned:plan.entries.filter((e:any)=>e.method===method).length,started:subset.length,
 passed:subset.filter((r:any)=>r.rootPass).length,calls:subset.reduce((n:number,r:any)=>n+r.usage.logicalCalls,0),
 http:subset.reduce((n:number,r:any)=>n+r.usage.httpAttempts,0),elapsedMs:subset.reduce((n:number,r:any)=>n+r.elapsedMs,0),
 missingTokenAttempts:subset.filter((r:any)=>r.usage.tokenAvailability!=='complete').map((r:any)=>r.taskId)}];
}));
mkdirSync(out,{recursive:true});
freezeJson(join(out,'baseline.json'),{version:'need-evidence-baseline-v1',historicalPlanSha256:grading.planSha256,
 historicalSource:plan.source.commit,realRequests:0,methods,rows,
 limits:'Signatures bind recorded payloads, not truth. Existing frozen scores retained; no rescoring. New passages need semantic review before they count as new facts.'});
console.log(JSON.stringify({out,methods},null,2));
