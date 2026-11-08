import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { verifyAttempt } from './text-evidence-io.js';
import { sha256 } from './io.js';
import type { HistoryObservationV2 } from '../src/strategies/bounty/text-evidence/memory-v2.js';
/** Only operator-frozen history attempts can become a memory derivation source. */
export function observationsFromHistoryV2(allowlist:readonly {directory:string;sealSha256:string}[]):HistoryObservationV2[]{
 const observations:HistoryObservationV2[]=[];
 for(const item of allowlist){
  if(sha256(readFileSync(join(item.directory,'completion-seal.json')))!==item.sealSha256)throw new Error('MEMORY_HISTORY_SEAL_IDENTITY');
  const {output}=verifyAttempt(item.directory);
  if(output.version!=='need-evidence-output-v2'||output.audit?.task?.split!=='history')throw new Error('MEMORY_ONLY_EXPLICIT_HISTORY_SPLIT');
  const events=readFileSync(join(item.directory,'trace',output.report.runId,'events.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line));
  for(const event of events){
   if(event.type!=='member.bounty.text_evidence.search')continue;
   const data=event.data,access=output.audit.accesses.find((a:any)=>a.id===data.queryId&&a.actor===data.actor&&a.workUnitId===data.workUnitId&&a.kind==='search');
   if(!access||access.data.query!==data.query||access.data.total!==data.total)throw new Error('MEMORY_HISTORY_EVENT_MISMATCH');
   observations.push({taskId:output.taskId,eventId:`${output.report.runId}:${event.sequence}`,actor:data.actor,kind:'search',query:data.query,total:data.total});
  }
 }
 return observations;
}
