import { readFileSync,writeFileSync,appendFileSync,mkdirSync,existsSync } from 'node:fs';
import { dirname } from 'node:path';
import type { MemoryEntry,MemoryStore } from '../../../extensions/contracts.js';
import { canonical,digest } from './contracts.js';
import { terms } from './corpus.js';
export type HistoryObservationV2={taskId:string;eventId:string;actor:string;kind:'search';query:string;total:number};
export type ExperienceV2={id:string;ownerAgentId:string;sourceTaskIds:string[];sourceEventIds:string[];
 trigger:string;action:string;observedOutcome:string;limits:string;version:number;supersedes:string|null;retired:boolean};
/** Explicit event allowlist, rather than trusting a task's name or model self-evaluation. */
export class EvidenceMemoryV2 implements MemoryStore {
 private rules:ExperienceV2[];
 constructor(readonly path:string,readonly history:readonly HistoryObservationV2[],readonly frozen=false){
  if(new Set(history.map(e=>e.eventId)).size!==history.length)throw new Error('MEMORY_EVENT_ID_DUPLICATE');
  this.rules=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):[];
  for(const rule of this.rules)this.validate(rule);
 }
 private validate(rule:ExperienceV2){
  if(!rule.sourceEventIds.length||rule.sourceEventIds.some(id=>!this.history.some(e=>e.eventId===id&&e.actor===rule.ownerAgentId&&rule.sourceTaskIds.includes(e.taskId))))throw new Error('MEMORY_HISTORY_NOT_ALLOWLISTED');
  if(rule.sourceTaskIds.some(id=>!rule.sourceEventIds.some(eventId=>this.history.some(e=>e.eventId===eventId&&e.taskId===id))))throw new Error('MEMORY_TASK_WITHOUT_EVENT');
  if(rule.trigger.length+rule.action.length+rule.observedOutcome.length+rule.limits.length>1600)throw new Error('MEMORY_CONTENT_LIMIT');
 }
 private persist(event:string){mkdirSync(dirname(this.path),{recursive:true});writeFileSync(this.path,JSON.stringify(this.rules,null,2)+'\n');appendFileSync(this.path+'.events.jsonl',JSON.stringify({event,rules:this.rules})+'\n');}
 /** Deterministic procedural lesson from actual failed queries and a later hit; no task answers retained. */
 deriveQueryExpansion(actor:string,taskId:string,eventIds:string[]){
  if(this.frozen)throw new Error('MEMORY_FROZEN');
  const events=eventIds.map(id=>this.history.find(e=>e.eventId===id&&e.actor===actor&&e.taskId===taskId));
  if(events.some(e=>!e)||events.length<3||events[0]!.total!==0||events[1]!.total!==0||events.at(-1)!.total<1||new Set(events.map(e=>e!.query)).size<3||
   events.some((e,i)=>i>0&&this.history.indexOf(e!)<=this.history.indexOf(events[i-1]!)))throw new Error('MEMORY_QUERY_SEQUENCE_NOT_OBSERVED');
  const rule:ExperienceV2={id:`experience-${digest(canonical({actor,taskId,eventIds})).slice(0,24)}`,ownerAgentId:actor,sourceTaskIds:[taskId],sourceEventIds:eventIds,
   trigger:'Two distinct evidence searches return no hits.',action:'Change the query wording using public task terms before repeating a zero-hit query.',
   observedOutcome:'Two zero-hit searches were followed by a differently worded query with a hit; correctness was not inferred.',
   limits:'Query-hit feedback only; not proof of truth or of improved future task performance.',version:1,supersedes:null,retired:false};
  this.validate(rule);if(this.rules.some(e=>e.id===rule.id))throw new Error('MEMORY_RULE_REUSED');this.rules.push(rule);this.persist('derive');return structuredClone(rule);
 }
 retire(id:string,actor:string){
  if(this.frozen)throw new Error('MEMORY_FROZEN');const rule=this.rules.find(e=>e.id===id&&e.ownerAgentId===actor&&!e.retired);
  if(!rule)throw new Error('MEMORY_RETIRE_SCOPE');rule.retired=true;rule.version++;this.persist('explicit-retirement');
 }
 retireAfterFailedReuse(id:string,actor:string,feedbackIds:string[]){
  if(this.frozen)throw new Error('MEMORY_FROZEN');const rule=this.rules.find(r=>r.id===id&&r.ownerAgentId===actor&&!r.retired);
  const events=feedbackIds.map(id=>this.history.find(e=>e.eventId===id&&e.actor===actor));
  if(!rule||events.length!==3||events.some(e=>!e||e.total!==0||rule.sourceTaskIds.includes(e.taskId))||new Set(events.map(e=>e!.taskId)).size!==1||new Set(events.map(e=>e!.query)).size!==3||
   events.some((e,i)=>i>0&&this.history.indexOf(e!)<=this.history.indexOf(events[i-1]!))||this.history.indexOf(events[0]!)<=Math.max(...rule.sourceEventIds.map(id=>this.history.findIndex(e=>e.eventId===id))))throw new Error('MEMORY_FAILED_REUSE_NOT_OBSERVED');
  rule.sourceTaskIds.push(events[0]!.taskId);rule.sourceEventIds.push(...feedbackIds);rule.version++;rule.retired=true;
  rule.observedOutcome+=' On a later task, changing the query after two zero-hit queries still returned no hits; retired conservatively, not a proof of general uselessness.';
  this.validate(rule);this.persist('retire-after-observed-zero-hit-reuse');return structuredClone(rule);
 }
 async put(_entry:MemoryEntry){throw new Error('MEMORY_REQUIRES_OBSERVED_EVENT_DERIVATION');}
 async search(query:string,actor:string){
  const tokens=terms(query);return this.rules.filter(r=>r.ownerAgentId===actor&&!r.retired&&tokens.some(t=>terms(r.trigger+' '+r.action).includes(t))).slice(0,3)
   .map(r=>({id:r.id,ownerAgentId:actor,scope:'private' as const,content:r.trigger+' '+r.action+' '+r.limits,sourceTaskIds:[...r.sourceTaskIds],
    metadata:{sourceEventIds:r.sourceEventIds,version:r.version,supersedes:r.supersedes,observedOutcome:r.observedOutcome}}));
 }
 identity(){return digest(canonical(this.rules));}
}
