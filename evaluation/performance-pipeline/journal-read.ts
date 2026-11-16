import{readFileSync,existsSync}from'node:fs';import{canonical,digest}from'../../src/strategies/bounty/text-evidence/contracts.js';
/** Report verified debt without acquiring a writer or repairing a damaged journal. */
export function readJournalPrefix(path:string,planSha256:string){
 const attempts:Record<string,{status:string;logicalReservations:number;httpReservations:number;outputSha256?:string}>={};let sequence=0,previousHash='0'.repeat(64),logicalReservations=0,httpReservations=0,problem:string|null=null;
 if(!existsSync(path))return{attempts,logicalReservations,httpReservations,lastVerifiedHash:previousHash,verifiedRows:0,problem:'journal_not_created'};
 const raw=readFileSync(path,'utf8'),lines=raw.split('\n');if(lines.at(-1)!=='')problem='torn_tail_unknown_uncommitted_debt';
 for(const line of lines.slice(0,-1)){
  try{const row=JSON.parse(line),{hash,...body}=row;if(row.sequence!==sequence+1||row.previousHash!==previousHash||digest(canonical(body))!==hash)throw Error('hash_chain');
   if(sequence===0&&(row.kind!=='identity'||row.data.planSha256!==planSha256))throw Error('plan_identity');
   if(!['identity','stage_open','attempt_started','logical_reserved','http_reserved','attempt_ended','interrupted'].includes(row.kind))throw Error('event_kind');const d=row.data;if(row.kind==='attempt_started')attempts[d.attemptId]={status:'started',logicalReservations:0,httpReservations:0};
   if(row.kind==='logical_reserved'){if(!attempts[d.attemptId])throw Error('logical_scope');attempts[d.attemptId]!.logicalReservations++;logicalReservations++;}
   if(row.kind==='http_reserved'){if(!attempts[d.attemptId])throw Error('http_scope');attempts[d.attemptId]!.httpReservations++;httpReservations++;}
   if(row.kind==='attempt_ended'||row.kind==='interrupted'){if(!attempts[d.attemptId])throw Error('terminal_scope');attempts[d.attemptId]!.status=row.kind==='interrupted'?'interrupted':d.status;if(row.kind==='attempt_ended')attempts[d.attemptId]!.outputSha256=d.outputSha256;}
   sequence=row.sequence;previousHash=row.hash;
  }catch(error){problem=`unverified_suffix:${error instanceof Error?error.message:'invalid_json'}`;break;}
 }
 return{attempts,logicalReservations,httpReservations,lastVerifiedHash:previousHash,verifiedRows:sequence,problem};
}
