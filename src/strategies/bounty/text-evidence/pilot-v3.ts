import {decideGap,type GapState} from './policy-v2.js';
import {promptsV2} from './strategy-v2.js';
import {terms} from './corpus.js';
/** Prospective workflow-only protocol; old v2 policy/results are not regraded. */
export function pilotGapV3(state:GapState):ReturnType<typeof decideGap>{
 if(state.action==='request_peer'&&state.gap?.kind==='search_exhausted'){
  const failed=state.gap.accessIds.map(id=>state.accesses.find(a=>a.id===id&&a.targetId===state.gap!.targetId&&a.kind==='search'));
  if(failed.some(a=>!a||a.resultCount!==0))return {dispatch:false,reason:'zero_hit_evidence_required'};
  const retrievalQueries=failed.map(a=>terms(a!.query??'').sort().join(' ')).filter(Boolean);
  if(new Set(retrievalQueries).size<2)return {dispatch:false,reason:'two_distinct_retrieval_queries_required'};
 }
 return decideGap(state);
}
export const pilotProtocolV3={id:'gap-pilot-protocol-v3',gapGate:pilotGapV3,wholeRootContinuation:true,followContinueWithinPrefix:true,
 researchPrompt:promptsV2.research+' This research unit has at most four model calls. On its last available call, yield with end_research rather than start another search. Choose finalize when covered, continue_self when no justified request is available, or stop when appropriate. A peer request is optional, never a required outcome. Two distinct queries justify search_exhausted only when BOTH have zero actual results. If you cannot form a valid decision, leave it unresolved; the experiment records no usable decision and does not invent a gap.'};
