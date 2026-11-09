/** Observable gap gate. This module never infers eligibility from hidden answers. */
export type GapAccess={id:string;kind:'search'|'read';targetId:string;query?:string;sourceIds?:string[];resultCount?:number};
export type UnresolvedGap={
 targetId:string;question:string;helperId:string;judgment:'supported'|'refuted'|'insufficient'|'unknown';
 kind:'missing_premise'|'source_conflict'|'search_exhausted';
 accessIds:string[];knownPremise?:string;missingRelation?:string;
};
export type GapState={action:'continue_self'|'request_peer'|'finalize'|'stop';gap?:UnresolvedGap;
 targets:readonly string[];helpers:readonly string[];accesses:readonly GapAccess[];requests:number;
 remaining:{calls:number;ms:number;tools:number;dispatches:number}};
export const policyV2={version:'need-evidence-policy-v2',maxHelpers:1,helperCalls:4,helperMs:120000,
 reserveCalls:6,reserveMs:180000,reserveTools:12,reserveDispatches:2,
 hypothesis:'workflow-only; same-model neutral R/H are one computational intervention',
 primaryGate:'correction: >=2 families with verified necessary contribution and target improvement vs C'} as const;
export function decideGap(state:GapState):{dispatch:boolean;reason:string;gap?:UnresolvedGap}{
 const deny=(reason:string)=>({dispatch:false,reason});
 if(state.action!=='request_peer')return deny(`owner_${state.action}`);
 if(state.requests>=policyV2.maxHelpers)return deny('request_limit');
 const g=state.gap;
 if(!g||!state.targets.includes(g.targetId)||!g.question.trim()||!state.helpers.includes(g.helperId))return deny('invalid_target_question_or_helper');
 if(!['missing_premise','source_conflict','search_exhausted'].includes(g.kind))return deny('invalid_gap_kind');
 if(new Set(g.accessIds).size!==g.accessIds.length)return deny('duplicate_access');
 // A read premise can serve multiple public targets. Only failed-query evidence
 // must have been attempted for this same target; do not force duplicate reads.
 const records=g.accessIds.map(id=>state.accesses.find(a=>a.id===id&&(a.targetId===g.targetId||g.kind!=='search_exhausted'&&a.kind==='read')));
 if(!records.length||records.some(a=>!a))return deny('unbound_access');
 if(g.kind==='missing_premise'&&(!records.some(a=>a!.kind==='read')||!g.knownPremise?.trim()||!g.missingRelation?.trim()))return deny('missing_premise_not_demonstrated');
 if(g.kind==='source_conflict'){
  const reads=records.filter(a=>a!.kind==='read'),sources=new Set(reads.flatMap(a=>a!.sourceIds??[]));
  if(reads.some(a=>a!.sourceIds)?sources.size<2:reads.length<2)return deny('conflict_needs_two_sources');
 }
 if(g.kind==='search_exhausted'&&new Set(records.filter(a=>a!.kind==='search').map(a=>a!.query?.normalize('NFKC').trim().toLowerCase()).filter(Boolean)).size<2)return deny('needs_two_distinct_queries');
 const r=state.remaining;
 if(Object.values(r).some(v=>!Number.isFinite(v)||v<0))return deny('invalid_resource_state');
 if(r.calls<10||r.ms<300000||r.tools<24||r.dispatches<3)return deny('preserve_final_reserve');
 return {dispatch:true,reason:g.kind,gap:structuredClone(g)};
}
