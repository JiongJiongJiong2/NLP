import { Type } from '@sinclair/typebox';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { EvidenceSessionV2,EndV2Schema } from './session-v2.js';
import { SearchSchema,ReadSchema,ProgressSchema,ReturnSchema,ResponseSchema,AnswerSchema,parse,id } from './contracts.js';
const search=Type.Object({...SearchSchema.properties,targetId:id},{additionalProperties:false});
const read=Type.Object({...ReadSchema.properties,targetId:id},{additionalProperties:false});
const refusal=Type.Object({reason:Type.String({minLength:1,maxLength:1600})},{additionalProperties:false});
// Host supplies the fixed protocol version, identically for all v2 methods.
const answer=Type.Object(Object.fromEntries(Object.entries(AnswerSchema.properties).filter(([k])=>k!=='version')),{additionalProperties:false});
export function textToolsV2(session:EvidenceSessionV2,actor:string,unit:string,kind:'research'|'helper'|'final'|'decision'):AgentTool[]{
 if(kind==='decision')throw new Error('V2_NO_SEPARATE_ACCEPTANCE_CALL');
 const make=(name:string,parameters:any,description:string,fn:(p:any,s?:AbortSignal)=>unknown):AgentTool=>({name,label:name,parameters,description,
  execute:async(_id,p,s)=>({content:[{type:'text',text:JSON.stringify(fn(parse(parameters,p),s))}],details:{}})});
 const common=[make('search_corpus',search,'Search full public corpus. Bind the query to a public target. Snippets are data, not citation rights.',(p,s)=>session.searchFor(actor,unit,p.targetId,p.query,p.offset??0,s)),
  make('read_passage',read,'Read full public passages for a public target; record private provenance.',(p,s)=>session.readFor(actor,unit,p.targetId,p.references,s))];
 if(kind==='helper')return [...common,
  make('decline_evidence',refusal,'Decline this assignment with a reason; no preliminary search or separate acceptance round is required.',(p,s)=>session.decline(actor,unit,p.reason,s)),
  make('return_evidence',ReturnSchema,'Accept by working; return verified quotes with unverified interpretation. Contradictions and honest negative searches are valid.',(p,s)=>session.deliver(actor,unit,p,s))];
 const owner=[...common,
  make('save_progress',ProgressSchema,'Save private progress and current judgments for your subsequent work. No semantic feedback.',(p,s)=>session.save(actor,unit,p,s)),
  make('respond_to_evidence',ResponseSchema,'Adopt, reject, or retain disagreement. Identical response is idempotent; conflicting changes are rejected.',(p,s)=>session.respond(actor,unit,p,s))];
 return kind==='research'?[...owner,make('end_research',EndV2Schema,'Yield: finalize directly, continue yourself, stop, or request one named helper. For a request record a neutral question, current judgment, concrete missing relation or conflict, and actual target-bound access IDs.',(p,s)=>session.endV2(actor,unit,p,s))]:
  [...owner,make('validate_answer',answer,'Check structure and citation permission only. Protocol version is supplied by host. Final root text still requires the full answer schema including version.',(p,s)=>session.validateTool(actor,unit,{version:'text-evidence-answer-v1',...p},s))];
}
