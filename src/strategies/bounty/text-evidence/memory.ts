import { readFileSync,writeFileSync,existsSync,mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { MemoryStore,MemoryEntry } from '../../../extensions/contracts.js';
import { canonical,digest } from './contracts.js';
import { terms } from './corpus.js';
/** Explicit history-only memory. R1 never constructs this store and injects []. */
export class TextMemoryStore implements MemoryStore {
 private entries:MemoryEntry[];
 constructor(readonly path:string,readonly frozen=false){this.entries=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):[];}
 async put(entry:MemoryEntry){
  if(this.frozen||entry.scope!=='private'||!entry.ownerAgentId||!entry.sourceTaskIds.length||entry.sourceTaskIds.some(x=>!x.startsWith('history-'))||entry.content.length>1600||/gold|hidden.label|F.only|S.only/i.test(entry.content))throw new Error('MEMORY_SCOPE_OR_FROZEN');
  if(this.entries.some(e=>e.id===entry.id))throw new Error('MEMORY_ID_REUSED');
  this.entries.push(structuredClone(entry));mkdirSync(dirname(this.path),{recursive:true});writeFileSync(this.path,JSON.stringify(this.entries,null,2)+'\n');
 }
 async search(query:string,agentId:string){
  const q=terms(query);return structuredClone(this.entries.filter(e=>e.ownerAgentId===agentId&&q.some(t=>terms(e.content).includes(t))).slice(0,3));
 }
 identity(){return digest(canonical(this.entries));}
}
