import { Type, type Static, type TSchema } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { createHash } from 'node:crypto';
const obj = <T extends Record<string, TSchema>>(fields:T) => Type.Object(fields,{additionalProperties:false});
export const str = (max=1600) => Type.String({minLength:1,maxLength:max});
export const hash = Type.String({pattern:'^[a-f0-9]{64}$'});
export const id = Type.String({pattern:'^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$'});
const list = <T extends TSchema>(s:T,max=32) => Type.Array(s,{maxItems:max});
const choice = <const T extends readonly string[]>(values:T) => Type.Unsafe<T[number]>(Type.Union(values.map(v=>Type.Literal(v))));
export const ReferenceSchema=obj({docId:id,passageId:id,passageSha256:hash});
export type Reference=Static<typeof ReferenceSchema>;
export const DocumentSchema=obj({id,sourceId:id,title:str(600),url:str(2000),publisher:str(300),publishedAt:Type.Union([str(80),Type.Null()]),retrievedAt:str(80),licenseOrUseBasis:str(2000),textSha256:hash,
 passages:Type.Array(obj({id,text:str(8000),textSha256:hash}),{minItems:1,maxItems:2000})});
export type CorpusDocument=Static<typeof DocumentSchema>;
export const CorpusSchema=obj({version:Type.Literal('text-evidence-corpus-v1'),id,documents:Type.Array(DocumentSchema,{minItems:1,maxItems:1000})});
export type Corpus=Static<typeof CorpusSchema>;
export const TaskSchema=obj({version:Type.Literal('text-evidence-task-v1'),id,family:id,split:choice(['history','dev','test']),prompt:str(12000),
 targets:Type.Array(obj({id,question:str(2000)}),{minItems:1,maxItems:8}),corpusId:id,corpusSha256:hash,asOf:str(80),decisionRules:str(6000),
 limits:obj({logicalCalls:Type.Integer({minimum:1,maximum:20}),wallTimeMs:Type.Integer({minimum:1,maximum:600000})})});
export type TextEvidenceTask=Static<typeof TaskSchema>;
export const RequestSchema=obj({version:Type.Literal('text-evidence-request-v1'),requestId:id,rootTaskId:id,requester:id,targetId:id,targetHash:hash,question:str(2000),progress:str(2400),
 triedQueries:list(str(400),12),alreadySeenEvidenceIds:list(str(250),24),desired:choice(['find_support','find_contradiction','resolve_conflict']),corpusSha256:hash});
export type EvidenceRequest=Static<typeof RequestSchema>;
export const SearchSchema=obj({query:str(400),offset:Type.Optional(Type.Integer({minimum:0,maximum:10000}))});
export const ReadSchema=obj({references:Type.Array(obj({docId:id,passageId:id}),{minItems:1,maxItems:3})});
export const ProgressSchema=obj({coveredTargetIds:list(id,8),seenEvidenceIds:list(str(250),32),pending:list(str(400),12),draft:Type.String({maxLength:6000})});
export type Progress=Static<typeof ProgressSchema>;
export const EndSchema=obj({action:choice(['continue_self','request_peer','finalize','stop']),reason:str(),targetId:Type.Optional(id),question:Type.Optional(str(2000)),desired:Type.Optional(choice(['find_support','find_contradiction','resolve_conflict']))});
export type EndAction=Static<typeof EndSchema>;
export const ReturnSchema=obj({requestId:id,targetHash:hash,status:choice(['evidence_found','no_evidence_found','insufficient_information']),
 evidence:list(obj({reference:ReferenceSchema,relation:choice(['supports','contradicts','background']),explanation:str()}),8),queryIds:Type.Array(id,{minItems:1,maxItems:20,uniqueItems:true}),summary:str(2400)});
export type ReturnInput=Static<typeof ReturnSchema>;
export const DeliverySchema=obj({version:Type.Literal('text-evidence-delivery-v1'),id,requestId:id,rootTaskId:id,actor:id,workUnitId:id,corpusSha256:hash,targetHash:hash,
 status:ReturnSchema.properties.status,evidence:list(obj({id,reference:ReferenceSchema,quote:str(8000),sourceId:id,relation:choice(['supports','contradicts','background']),explanation:str()}),8),
 queryIds:ReturnSchema.properties.queryIds,summary:str(2400),provenanceValid:Type.Literal(true),semanticVerdict:Type.Literal('not_evaluated')});
export type Delivery=Static<typeof DeliverySchema>;
export const ResponseSchema=obj({deliveryId:id,targetHash:hash,action:choice(['adopt','reject','unresolved']),reason:str()});
export const AnswerSchema=obj({version:Type.Literal('text-evidence-answer-v1'),taskId:id,corpusSha256:hash,
 targets:Type.Array(obj({targetId:id,label:choice(['supported','refuted','insufficient']),evidenceRefs:list(ReferenceSchema,16),explanation:str(2400)}),{minItems:1,maxItems:8})});
export type Answer=Static<typeof AnswerSchema>;
export function parse<T extends TSchema>(schema:T,value:unknown):Static<T>{
 if(!Value.Check(schema,value))throw new Error(`TEXT_SCHEMA: ${[...Value.Errors(schema,value)].slice(0,4).map(x=>`${x.path}: ${x.message}`).join('; ')}`);
 return structuredClone(value) as Static<T>;
}
/** Versioned canonical JSON: recursively sorted object keys, arrays retain declared order. */
export function canonical(value:unknown):string {
 if(Array.isArray(value))return `[${value.map(canonical).join(',')}]`;
 if(value!==null&&typeof value==='object')return `{${Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>`${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
 return JSON.stringify(value);
}
export const digest=(value:string|Uint8Array)=>createHash('sha256').update(value).digest('hex');
export const corpusHash=(corpus:Corpus)=>digest(canonical(corpus));
export const targetHash=(task:TextEvidenceTask,targetId:string)=>{
 const target=task.targets.find(t=>t.id===targetId);if(!target)throw new Error('UNKNOWN_TARGET');
 return digest(canonical({version:'target-hash-v1',target,asOf:task.asOf,decisionRules:task.decisionRules}));
};
export const profile={version:'text-evidence-policy-v1',calls:20,wallMs:600000,tools:96,dispatches:10,phaseCalls:4,phaseMs:120000,
 maxRounds:3,reserveCalls:6,reserveMs:180000,reserveTools:12,reserveDispatches:2,outputTokens:16384} as const;
