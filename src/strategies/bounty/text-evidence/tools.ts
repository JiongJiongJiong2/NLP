import type { AgentTool } from '@mariozechner/pi-agent-core';
import { TextEvidenceSession } from './session.js';
import { SearchSchema,ReadSchema,ProgressSchema,EndSchema,ReturnSchema,ResponseSchema,AnswerSchema,parse } from './contracts.js';
export function textTools(session:TextEvidenceSession,actor:string,id:string,kind:'research'|'helper'|'final'|'decision'):AgentTool[]{
 if(kind==='decision')return[];
 const make=(name:string,parameters:any,description:string,fn:(p:any,s?:AbortSignal)=>unknown):AgentTool=>({name,label:name,parameters,description,
  execute:async(_toolId,p,s)=>({content:[{type:'text',text:JSON.stringify(fn(parse(parameters,p),s))}],details:{}})});
 const common=[make('search_corpus',SearchSchema,'Search the entire allowed frozen corpus. Five snippets per page, 600 Unicode code points each. Snippets do not authorize final citation: read full passages.',(p,s)=>session.search(actor,id,p.query,p.offset??0,s)),
  make('read_passage',ReadSchema,'Read up to three full public passages and record private access. IDs only, no URLs or file paths.',(p,s)=>session.read(actor,id,p.references,s)),
  make('save_progress',ProgressSchema,'Save your private structured progress for your later work units. No correctness feedback.',(p,s)=>session.save(actor,id,p,s))];
 if(kind==='helper')return[...common,make('return_evidence',ReturnSchema,'Finish this assigned evidence work unit once. Include your actual search/read record IDs. Quotes and identity come from the service; relations are unverified hypotheses. Honest negative results are allowed.',(p,s)=>session.deliver(actor,id,p,s))];
 const owner=[...common,make('respond_to_evidence',ResponseSchema,'Explicitly adopt, reject or leave unresolved each formal delivery with your reason and its current target hash. Provenance does not prove meaning.',(p,s)=>session.respond(actor,id,p,s))];
 return kind==='research'?[...owner,make('end_research',EndSchema,'Yield this research unit: continue_self, request_peer, finalize, or stop. Does not finish the root. Requests must specify a public target, concrete gap and search direction.',(p,s)=>session.end(actor,id,p,s))]
 :[...owner,make('validate_answer',AnswerSchema,'Check ONLY schema, target coverage, version and reference visibility. No label or semantic feedback. Then return exactly one JSON answer as your final text.',(p,s)=>session.validateTool(actor,id,p,s))];
}
