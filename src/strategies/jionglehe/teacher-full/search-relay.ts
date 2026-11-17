import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { assertArtifactPathNoLinks } from '../../../scenarios/workspace.js';
import type { SearchProvider, SearchResponse } from './research.js';

export interface SearchRelayRequest {
  schemaVersion: 1; id: string; query: string; count: number; createdAt: string; expiresAt: string;
}
export interface SearchServiceEvidence {
  /** Must be the unchanged query passed to the installed search service. */
  query: string;
  toolName: string;
  /** Untouched response returned by that service. It is archived, not treated as instructions. */
  result: unknown;
  retrievedAt?: string;
}
export interface SearchRelayReply {
  schemaVersion: 1; id: string; query: string; requestSha256: string;
  answeredAt: string; response: SearchResponse; responseSha256: string;
  rawFile: string; rawSha256: string;
}
interface Terminal {
  schemaVersion: 1; id: string; requestSha256: string;
  status: 'consumed' | 'cancelled' | 'timed-out' | 'failed'; at: string;
}
export interface FileSearchRelayOptions {
  timeoutMs?: number; pollIntervalMs?: number;
  onPending?: (request: Readonly<SearchRelayRequest>) => void;
}
const encoded = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
function idChecked(id: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(id)) throw new Error('Invalid search relay request ID');
  return id;
}
function limit(value: number | undefined, fallback: number, maximum: number) {
  const selected = value ?? fallback;
  if (!Number.isSafeInteger(selected) || selected < 10 || selected > maximum) throw new Error('Invalid search relay wait limit');
  return selected;
}
function validResponse(value: SearchResponse, count: number) {
  if (!value || typeof value.provider !== 'string' || !value.provider.trim() || value.provider.length > 300
      || typeof value.scope !== 'string' || !value.scope.trim() || value.scope.length > 2000
      || !Array.isArray(value.results) || value.results.length > count
      || value.notes !== undefined && (!Array.isArray(value.notes) || value.notes.length > 20 || value.notes.some(note=>typeof note!=='string'||note.length>2000))) {
    throw new Error('Invalid observed search response or result count');
  }
  for (const result of value.results) {
    if (!result || typeof result.title !== 'string' || result.title.length > 4000 || typeof result.url !== 'string'
        || result.url.length > 4000 || typeof result.snippet !== 'string' || result.snippet.length > 20000) throw new Error('Invalid observed search result');
    const url = new URL(result.url);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Search results must be observed public HTTP(S) URLs without credentials');
  }
}

/**
 * A transport adapter for an installed search service, not a substitute researcher.
 * The system agent chooses each query and all editorial/investment conclusions.
 * The host forwards the exact pending query, mechanically extracts the service's
 * observed URLs/titles/snippets, and calls answer with its untouched raw result.
 * No host-written articles, conclusions or manually chosen topic lists enter this relay.
 */
export class FileSearchRelay {
  readonly root: string;
  private readonly requests: string;
  private readonly replies: string;
  private readonly raw: string;
  private readonly terminals: string;
  private readonly timeoutMs: number;
  private readonly pollIntervalMs: number;
  constructor(root: string, private readonly options: FileSearchRelayOptions = {}) {
    this.root=resolve(root); assertArtifactPathNoLinks(this.root);
    this.requests=join(this.root,'requests'); this.replies=join(this.root,'replies');
    this.raw=join(this.root,'raw'); this.terminals=join(this.root,'terminal');
    for(const directory of [this.requests,this.replies,this.raw,this.terminals]) {
      assertArtifactPathNoLinks(directory); mkdirSync(directory,{recursive:true});
    }
    this.timeoutMs=limit(options.timeoutMs,120000,120000);
    this.pollIntervalMs=limit(options.pollIntervalMs,250,60000);
  }
  private path(directory: string,id: string,extension='.json') {
    const path=join(directory,idChecked(id)+extension); assertArtifactPathNoLinks(path); return path;
  }
  private immutable(path: string,text: string) {
    assertArtifactPathNoLinks(path);
    if(existsSync(path)) throw new Error('Search relay observation already exists; replacement is refused');
    const temporary=path+'.'+randomUUID()+'.tmp'; assertArtifactPathNoLinks(temporary);
    try {
      writeFileSync(temporary,text,{flag:'wx',mode:0o600});
      if(existsSync(path)) throw new Error('Search relay observation already exists');
      renameSync(temporary,path);
    } finally {if(existsSync(temporary))unlinkSync(temporary);}
  }
  private locked<T>(id: string,operation:()=>T): T {
    const path=this.path(this.requests,id,'.lock'); const fd=openSync(path,'wx',0o600);
    try{return operation();}finally{closeSync(fd);unlinkSync(path);}
  }
  private request(id:string):{value:SearchRelayRequest;sha256:string} {
    const text=readFileSync(this.path(this.requests,id),'utf8');
    const expected=readFileSync(this.path(this.requests,id,'.sha256'),'utf8').trim();
    if(digest(text)!==expected)throw new Error('Immutable search request changed');
    const value=JSON.parse(text) as SearchRelayRequest;
    if(value.schemaVersion!==1 || value.id!==id || typeof value.query!=='string' || !value.query.trim() || value.query.length>500
        || !Number.isSafeInteger(value.count) || value.count<1 || value.count>6 || !Number.isFinite(Date.parse(value.createdAt))
        || !Number.isFinite(Date.parse(value.expiresAt)) || Date.parse(value.expiresAt)<=Date.parse(value.createdAt)) throw new Error('Invalid stored search request');
    return {value,sha256:expected};
  }
  private terminal(request:SearchRelayRequest,requestSha256:string,status:Terminal['status']) {
    const path=this.path(this.terminals,request.id);
    if(existsSync(path))return;
    this.immutable(path,encoded({schemaVersion:1,id:request.id,requestSha256,status,at:new Date().toISOString()} satisfies Terminal));
  }
  private reply(request:SearchRelayRequest,requestSha256:string):SearchRelayReply|undefined {
    const path=this.path(this.replies,request.id); if(!existsSync(path))return undefined;
    const value=JSON.parse(readFileSync(path,'utf8')) as SearchRelayReply;
    if(value.schemaVersion!==1 || value.id!==request.id || value.query!==request.query || value.requestSha256!==requestSha256
        || !Number.isFinite(Date.parse(value.answeredAt)) || value.responseSha256!==digest(encoded(value.response))
        || value.rawFile!==request.id+'.json' || !/^[a-f0-9]{64}$/.test(value.rawSha256)) throw new Error('Search reply identity or content hash mismatch');
    validResponse(value.response,request.count);
    const raw=readFileSync(this.path(this.raw,request.id),'utf8');
    if(digest(raw)!==value.rawSha256)throw new Error('Raw search service evidence changed');
    const evidence=JSON.parse(raw) as SearchServiceEvidence;
    if(evidence.query!==request.query || typeof evidence.toolName!=='string' || !evidence.toolName.trim() || !('result' in evidence)) throw new Error('Raw service evidence does not match agent query');
    return value;
  }
  /** Host helper. Read pending queries and forward them unchanged to the installed search tool. */
  pending(): SearchRelayRequest[] {
    return readdirSync(this.requests).filter(name=>name.endsWith('.json')).flatMap(name=>{
      const id=name.slice(0,-5); if(existsSync(this.path(this.requests,id,'.lock')))return [];
      const {value,sha256}=this.request(id);
      if(existsSync(this.path(this.terminals,id)) || Date.parse(value.expiresAt)<=Date.now() || this.reply(value,sha256))return [];
      return [value];
    }).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
  }
  /** Host-only transport completion. The host must not replace agent research with its own prose. */
  answer(id:string,response:SearchResponse,rawEvidence:SearchServiceEvidence):SearchRelayReply {
    return this.locked(id,()=>{
      const {value:request,sha256}=this.request(id); validResponse(response,request.count);
      if(!rawEvidence || rawEvidence.query!==request.query || typeof rawEvidence.toolName!=='string' || !rawEvidence.toolName.trim()
          || rawEvidence.toolName.length>300 || !('result' in rawEvidence) || rawEvidence.result===undefined
          || rawEvidence.retrievedAt!==undefined&&!Number.isFinite(Date.parse(rawEvidence.retrievedAt))) throw new Error('Exact-query raw service evidence is required');
      const raw=encoded(rawEvidence); if(Buffer.byteLength(raw,'utf8')>5*1024*1024)throw new Error('Raw search evidence exceeds size limit');
      const existing=this.reply(request,sha256);
      if(existing) {
        if(existing.responseSha256!==digest(encoded(response)) || existing.rawSha256!==digest(raw)) throw new Error('Search request already answered with a different observation');
        return existing;
      }
      if(existsSync(this.path(this.terminals,id)) || Date.parse(request.expiresAt)<=Date.now())throw new Error('Search request cancelled or expired; late answer refused');
      const reply:SearchRelayReply={schemaVersion:1,id,query:request.query,requestSha256:sha256,answeredAt:new Date().toISOString(),
        response:structuredClone(response),responseSha256:digest(encoded(response)),rawFile:id+'.json',rawSha256:digest(raw)};
      const rawPath=this.path(this.raw,id);
      if(existsSync(rawPath)) {
        if(digest(readFileSync(rawPath,'utf8'))!==digest(raw))throw new Error('Previously archived raw search evidence differs');
      } else this.immutable(rawPath,raw);
      this.immutable(this.path(this.replies,id),encoded(reply));
      return reply;
    });
  }
  asProvider(): SearchProvider {
    return async(query,count,signal)=>{
      signal?.throwIfAborted();
      if(typeof query!=='string'||!query.trim()||query.length>500||/[\u0000-\u001f]/u.test(query)
          ||!Number.isSafeInteger(count)||count<1||count>6)throw new Error('Invalid exact-query search request');
      const id='search-'+randomUUID(); const now=Date.now();
      const request:SearchRelayRequest={schemaVersion:1,id,query,count,createdAt:new Date(now).toISOString(),expiresAt:new Date(now+this.timeoutMs).toISOString()};
      const text=encoded(request); const sha256=digest(text);
      this.locked(id,()=>{
        this.immutable(this.path(this.requests,id),text);
        this.immutable(this.path(this.requests,id,'.sha256'),sha256+'\n');
      });
      try {
        this.options.onPending?.(structuredClone(request));
        for(;;) {
          signal?.throwIfAborted();
          const current=this.request(id);
          if(current.sha256!==sha256)throw new Error('Immutable search request changed');
          const reply=this.reply(request,sha256);
          if(reply) {
            this.terminal(request,sha256,'consumed');
            return {...structuredClone(reply.response),notes:[...(reply.response.notes??[]),`Installed search transport request ${id}; raw service evidence SHA-256 ${reply.rawSha256}.`]};
          }
          const remaining=Date.parse(request.expiresAt)-Date.now();
          if(remaining<=0){this.terminal(request,sha256,'timed-out');throw new Error('Installed search relay timed out; no observation was fabricated');}
          await delay(Math.min(this.pollIntervalMs,remaining),undefined,{signal});
        }
      } catch(error) {
        this.terminal(request,sha256,signal?.aborted?'cancelled':'failed'); throw error;
      }
    };
  }
}
