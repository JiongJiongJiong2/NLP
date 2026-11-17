import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type } from '@sinclair/typebox';
import { ArtifactWorkspace, assertArtifactPathNoLinks, type ArtifactFile } from '../../../scenarios/workspace.js';
import { sandboxPath, type AgentSandbox } from './sandbox.js';

type Peer = Pick<AgentSandbox, 'exportFiles' | 'importFiles' | 'listFiles' | 'deleteFile'>;
export interface PublishedArtifact extends ArtifactFile {
  version: number;
  owner: string;
  publicationId: string;
  publishedAt: string;
}
export interface TeamMessage { sequence: number; from: string; to: string; text: string; at: string }
export interface MemoryNote {
  id: string; agentId: string; text: string; evidence: ArtifactFile[]; receiptIds: string[];
  state: 'provisional' | 'accepted'; at: string;
  acceptance?: { orderId: string; scope: 'peer' | 'system'; at: string };
}
interface Registry {
  schemaVersion: 1;
  agentIds: string[];
  artifacts: PublishedArtifact[];
  handovers: { path: string; version: number; from: string; to: string; at: string }[];
  messages: TeamMessage[];
  imports: { agentId: string; targetPath: string; path: string; version: number; sha256: string }[];
}
export interface TeacherCollaborationOptions {
  root: string;
  workspace: ArtifactWorkspace;
  manager: { createAgent(agentId: string): Promise<Peer> };
  agentIds: readonly string[];
}
export interface ArtifactImport { path: string; version: number; targetPath?: string }
const hash = (value: string) => createHash('sha256').update(value,'utf8').digest('hex');
const json = <T>(path:string):T => JSON.parse(readFileSync(path,'utf8')) as T;
const clone = <T>(value:T):T => structuredClone(value);
const timestamp = () => new Date().toISOString();
const response = (value:unknown) => ({content:[{type:'text' as const,text:JSON.stringify(value)}],details:value as Record<string,unknown>});
function safeAgent(id:string) {
  if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/u.test(id)||id==='group')throw new Error('Invalid original agent ID');
  return id;
}
function writeAtomic(path:string,value:unknown) {
  assertArtifactPathNoLinks(path);
  const temporary=path+'.'+randomUUID()+'.tmp';
  try{writeFileSync(temporary,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});renameSync(temporary,path);}
  finally{if(existsSync(temporary))unlinkSync(temporary);}
}
function pathsValid(paths:readonly string[]) {
  if(!Array.isArray(paths)||!paths.length||paths.length>200)throw new Error('Supply one to two hundred artifact paths');
  const names=paths.map(path=>sandboxPath(path));
  if(new Set(names.map(name=>name.toLowerCase())).size!==names.length)throw new Error('Duplicate or case-aliased artifact paths');
  return names;
}
function validateFiles(files:readonly {path:string;content:string;bytes:number;sha256:string}[], paths:readonly string[]) {
  if(files.length!==paths.length||files.some(file=>!paths.includes(file.path)||typeof file.content!=='string'
    ||Buffer.byteLength(file.content,'utf8')!==file.bytes||hash(file.content)!==file.sha256)
    ||new Set(files.map(file=>file.path)).size!==files.length)throw new Error('Private artifact export did not match its actual bytes and SHA');
}

/** Explicit publishing exchanges versioned artifacts; private files and memories stay owner-scoped. */
export function createTeacherCollaboration(options:TeacherCollaborationOptions) {
  const root=resolve(options.root);const publicRoot=options.workspace.root;
  const inside=relative(publicRoot,root);
  if(!inside||!isAbsolute(inside)&&inside!=='..'&&!inside.startsWith('..\\')&&!inside.startsWith('../'))throw new Error('Private collaboration state must be outside the public artifact workspace');
  assertArtifactPathNoLinks(root);mkdirSync(root,{recursive:true});
  const agents=[...options.agentIds].map(safeAgent);
  if(!agents.length||new Set(agents).size!==agents.length)throw new Error('Original agent IDs must be unique');
  const stateFile=join(root,'registry.json');const versions=join(root,'versions');const memories=join(root,'memory');
  mkdirSync(versions,{recursive:true});mkdirSync(memories,{recursive:true});
  if(!existsSync(stateFile))writeAtomic(stateFile,{schemaVersion:1,agentIds:agents,artifacts:[],handovers:[],messages:[],imports:[]} satisfies Registry);
  let queue:Promise<unknown>=Promise.resolve();
  function owner(agentId:string) {
    if(!agents.includes(agentId))throw new Error('Unknown original agent');return agentId;
  }
  function state():Registry {
    const stored=json<Registry>(stateFile);
    if(stored.schemaVersion!==1||JSON.stringify(stored.agentIds)!==JSON.stringify(agents)
      ||![stored.artifacts,stored.handovers,stored.messages,stored.imports].every(Array.isArray))throw new Error('Collaboration state does not match this team');
    return stored;
  }
  function latest(stored:Registry,path:string) {
    return stored.artifacts.filter(file=>file.path===path).at(-1);
  }
  function latestFiles(stored:Registry) {
    const result=new Map<string,PublishedArtifact>();
    stored.artifacts.forEach(file=>result.set(file.path,file));
    return [...result.values()].sort((a,b)=>a.path.localeCompare(b.path));
  }
  function memory(agentId:string):MemoryNote[] {
    const path=join(memories,owner(agentId)+'.json');assertArtifactPathNoLinks(path);
    if(!existsSync(path))return [];
    const notes=json<MemoryNote[]>(path);
    if(!Array.isArray(notes)||notes.some(note=>note.agentId!==agentId||!['provisional','accepted'].includes(note.state)))throw new Error('Private memory owner mismatch');
    return notes;
  }
  function content(file:PublishedArtifact) {
    const path=join(versions,file.sha256+'.txt');assertArtifactPathNoLinks(path);
    const value=readFileSync(path,'utf8');
    if(hash(value)!==file.sha256||Buffer.byteLength(value,'utf8')!==file.bytes)throw new Error('Published version evidence changed');
    return value;
  }
  function transaction<T>(operation:(stored:Registry,onRollback:(undo:()=>Promise<void>)=>void)=>Promise<T>,signal?:AbortSignal):Promise<T> {
    const result=queue.then(async()=>{
      signal?.throwIfAborted();
      const lock=join(root,'registry.lock');assertArtifactPathNoLinks(lock);
      const fd=openSync(lock,'wx',0o600);
      const undo:(()=>Promise<void>)[]=[];
      try {
        const stored=state();const value=await operation(stored,operation=>undo.push(operation));
        signal?.throwIfAborted();
        writeAtomic(stateFile,stored);return clone(value);
      }catch(error){
        for(const rollback of undo.reverse())await rollback();
        throw error;
      }finally{closeSync(fd);unlinkSync(lock);}
    });
    queue=result.catch(()=>undefined);return result;
  }
  async function publish(agentId:string, paths:readonly string[],signal?:AbortSignal) {
    owner(agentId);const names=pathsValid(paths);
    return transaction(async (stored,onRollback)=>{
      signal?.throwIfAborted();
      for(const path of names) {
        const current=latest(stored,path);
        const alias=latestFiles(stored).find(file=>file.path.toLowerCase()===path.toLowerCase()&&file.path!==path);
        if(alias)throw new Error('Published paths cannot use case aliases');
        const handover=stored.handovers.filter(h=>h.path===path&&h.version===current?.version).at(-1);
        if(current&&current.owner!==agentId&&handover?.to!==agentId)throw new Error('Published path belongs to another agent; obtain handover or publish a new path');
      }
      const peer=await options.manager.createAgent(agentId);
      const files=await peer.exportFiles(names,signal);validateFiles(files,names);
      const before=new Map(options.workspace.list().map(file=>[file.path,options.workspace.read(file.path)]));
      const written:string[]=[];
      const published:PublishedArtifact[]=[];
      onRollback(async()=>{
        for(const path of [...written].reverse()) {
          if(before.has(path))options.workspace.writeAtomic(path,before.get(path)!);
          else {const absolute=join(publicRoot,...path.split('/'));assertArtifactPathNoLinks(absolute);unlinkSync(absolute);}
        }
      });
      for(const file of files) {
          signal?.throwIfAborted();
          options.workspace.writeAtomic(file.path,file.content);written.push(file.path);
          const blob=join(versions,file.sha256+'.txt');assertArtifactPathNoLinks(blob);
          if(existsSync(blob)){
            if(readFileSync(blob,'utf8')!==file.content)throw new Error('Version blob hash collision or corruption');
          }else writeFileSync(blob,file.content,{flag:'wx',mode:0o600});
          published.push({path:file.path,bytes:file.bytes,sha256:file.sha256,owner:agentId,
            version:(latest(stored,file.path)?.version??0)+1,publicationId:randomUUID(),publishedAt:timestamp()});
      }
      stored.artifacts.push(...published);
      return published;
    },signal);
  }
  async function importArtifacts(agentId:string,requested:readonly ArtifactImport[],settings:{overwrite?:boolean;signal?:AbortSignal}={}) {
    owner(agentId);pathsValid(requested.map(item=>item.targetPath??item.path));
    return transaction(async (stored,onRollback)=>{
      settings.signal?.throwIfAborted();
      const selected=requested.map(item=>{
        const path=sandboxPath(item.path);
        if(!Number.isSafeInteger(item.version)||item.version<1)throw new Error('Import requires an explicit published version');
        const file=stored.artifacts.find(file=>file.path===path&&file.version===item.version);
        if(!file)throw new Error('Requested artifact version has not been published');
        return {published:file,path:sandboxPath(item.targetPath??path),content:content(file)};
      });
      const peer=await options.manager.createAgent(agentId);const current=await peer.listFiles(settings.signal);
      for(const file of selected) {
        const existing=current.find(item=>item.path===file.path);
        const previous=stored.imports.filter(item=>item.agentId===agentId&&item.targetPath===file.path).at(-1);
        if(existing&&!settings.overwrite&&existing.sha256!==file.published.sha256&&existing.sha256!==previous?.sha256)throw new Error('Import would replace a locally edited private file; choose a new target or explicit overwrite');
      }
      const backups=await peer.exportFiles(selected.filter(file=>current.some(item=>item.path===file.path)).map(file=>file.path),settings.signal);
      onRollback(async()=>{
        for(const file of selected) {
          const old=backups.find(item=>item.path===file.path);
          if(old)await peer.importFiles([{path:old.path,content:old.content}]);
          else if((await peer.listFiles()).some(item=>item.path===file.path))await peer.deleteFile(file.path);
        }
      });
      const observed=await peer.importFiles(selected.map(file=>({path:file.path,content:file.content})),settings.signal);
      settings.signal?.throwIfAborted();
      if(observed.length!==selected.length||observed.some(file=>!selected.some(wanted=>wanted.path===file.path&&wanted.published.sha256===file.sha256)))throw new Error('Imported files differ from the published versions');
      const receipts=selected.map(file=>({agentId,targetPath:file.path,path:file.published.path,version:file.published.version,sha256:file.published.sha256}));
      stored.imports.push(...receipts);return receipts;
    },settings.signal);
  }
  async function handover(agentId:string,path:string,to:string,signal?:AbortSignal) {
    owner(agentId);owner(to);const name=sandboxPath(path);
    return transaction(async stored=>{
      const file=latest(stored,name);
      if(!file||file.owner!==agentId||agentId===to)throw new Error('Only the current publisher can hand over its artifact');
      const record={path:name,version:file.version,from:agentId,to,at:timestamp()};stored.handovers.push(record);return record;
    },signal);
  }
  async function send(agentId:string,to:string,text:string,signal?:AbortSignal) {
    owner(agentId);if(to!=='group')owner(to);
    if(typeof text!=='string'||!text.trim()||text.length>20000)throw new Error('A bounded nonempty message is required');
    return transaction(async stored=>{
      const message:TeamMessage={sequence:stored.messages.length+1,from:agentId,to,text,at:timestamp()};
      stored.messages.push(message);return message;
    },signal);
  }
  function messages(agentId:string,afterSequence=0,limit=100) {
    owner(agentId);
    if(!Number.isSafeInteger(afterSequence)||afterSequence<0||!Number.isSafeInteger(limit)||limit<1||limit>100)throw new Error('Invalid message pagination');
    return clone(state().messages.filter(message=>message.sequence>afterSequence&&(message.to==='group'||message.to===agentId||message.from===agentId)).slice(-limit));
  }
  async function note(agentId:string,text:string,evidencePaths:readonly string[],receiptIds:readonly string[],signal?:AbortSignal) {
    owner(agentId);
    if(typeof text!=='string'||!text.trim()||text.length>8000||!Array.isArray(receiptIds)||receiptIds.length>100
      ||receiptIds.some(id=>typeof id!=='string'||!id||id.length>200)||!evidencePaths.length&&!receiptIds.length)throw new Error('A memory lesson needs bounded text and actual evidence paths or tool receipt IDs');
    const names=evidencePaths.length?pathsValid(evidencePaths):[];
    return transaction(async(_stored,onRollback)=>{
      const peer=await options.manager.createAgent(agentId);
      const files=await peer.exportFiles(names,signal);validateFiles(files,names);
      signal?.throwIfAborted();
      const record:MemoryNote={id:randomUUID(),agentId,text,evidence:files.map(({path,bytes,sha256})=>({path,bytes,sha256})),
        receiptIds:[...new Set(receiptIds)],state:'provisional',at:timestamp()};
      const notes=memory(agentId);const before=clone(notes);const memoryPath=join(memories,agentId+'.json');const existed=existsSync(memoryPath);
      onRollback(async()=>{if(existed)writeAtomic(memoryPath,before);else if(existsSync(memoryPath)){assertArtifactPathNoLinks(memoryPath);unlinkSync(memoryPath);}});
      notes.push(record);
      writeAtomic(memoryPath,notes);return record;
    },signal);
  }
  async function accept(agentId:string,orderId:string,evidencePaths:readonly string[],settings:{scope?:'peer'|'system';receiptIds?:readonly string[]}={}) {
    owner(agentId);
    if(!orderId?.trim()||orderId.length>200||settings.scope!==undefined&&!['peer','system'].includes(settings.scope))throw new Error('Acceptance needs an actual order and evidence scope');
    const names=evidencePaths.length?pathsValid(evidencePaths):[];
    const receipts=new Set(settings.receiptIds??[]);
    return transaction(async()=>{
      const peer=await options.manager.createAgent(agentId);const files=await peer.exportFiles(names);validateFiles(files,names);
      const notes=memory(agentId);const promoted:string[]=[];
      for(const item of notes) {
        if(item.state!=='provisional'||!item.evidence.length&&!item.receiptIds.length)continue;
        const matchingFiles=item.evidence.every(old=>files.some(file=>file.path===old.path&&file.sha256===old.sha256&&file.bytes===old.bytes));
        const matchingReceipts=item.receiptIds.every(id=>receipts.has(id));
        if(!matchingFiles||!matchingReceipts)continue;
        item.state='accepted';item.acceptance={orderId,scope:settings.scope??'peer',at:timestamp()};promoted.push(item.id);
      }
      writeAtomic(join(memories,agentId+'.json'),notes);return {promoted,scope:settings.scope??'peer'};
    });
  }
  function view(agentId:string) {
    owner(agentId);
    const stored=state();
    return {messages:messages(agentId,0,50),artifacts:clone(latestFiles(stored)),memory:clone(memory(agentId).slice(-20)),
      imports:clone(stored.imports.filter(item=>item.agentId===agentId).slice(-100)),
      memoryScope:'Private owner lessons. Provisional notes are unverified; accepted notes are limited to the recorded peer/system evidence scope.'};
  }
  function tools(agentId:string):AgentTool[] {
    owner(agentId);
    const path=Type.String({minLength:1,maxLength:1000});
    return [
      {name:'publish_artifacts',label:'Publish private artifacts',description:'Publish exact files from your private sandbox to the versioned team registry. Other publishers cannot overwrite your path without your explicit handover.',
        parameters:Type.Object({paths:Type.Array(path,{minItems:1,maxItems:200})},{additionalProperties:false}),
        execute:async(_id,params,signal)=>response(await publish(agentId,(params as {paths:string[]}).paths,signal))},
      {name:'import_artifacts',label:'Import published versions',description:'Import explicitly named published versions into your own private sandbox. Locally edited files require explicit overwrite or a new target path.',
        parameters:Type.Object({artifacts:Type.Array(Type.Object({path,version:Type.Integer({minimum:1}),targetPath:Type.Optional(path)},{additionalProperties:false}),{minItems:1,maxItems:200}),
          overwrite:Type.Optional(Type.Boolean())},{additionalProperties:false}),
        execute:async(_id,params,signal)=>{const p=params as {artifacts:ArtifactImport[];overwrite?:boolean};return response(await importArtifacts(agentId,p.artifacts,{overwrite:p.overwrite,signal}));}},
      {name:'list_team_artifacts',label:'List published artifacts',description:'List published files and their explicit versions, owners, SHA and byte sizes.',
        parameters:Type.Object({},{additionalProperties:false}),execute:async()=>response(clone(state().artifacts))},
      {name:'handover_artifact',label:'Hand over a published path',description:'Grant another original role permission to publish the next version of a path you currently own.',
        parameters:Type.Object({path,to:Type.String()},{additionalProperties:false}),execute:async(_id,params,signal)=>{const p=params as {path:string;to:string};return response(await handover(agentId,p.path,p.to,signal));}},
      {name:'send_message',label:'Message a role or group',description:'Send from your actual identity to an original role privately, or to group. Private messages are visible only to sender and recipient.',
        parameters:Type.Object({to:Type.String(),text:Type.String({minLength:1,maxLength:20000})},{additionalProperties:false}),
        execute:async(_id,params,signal)=>{const p=params as {to:string;text:string};return response(await send(agentId,p.to,p.text,signal));}},
      {name:'read_messages',label:'Read authorized messages',description:'Read group messages and private messages you sent or received. Other role conversations are excluded before context selection.',
        parameters:Type.Object({afterSequence:Type.Optional(Type.Integer({minimum:0})),limit:Type.Optional(Type.Integer({minimum:1,maximum:100}))},{additionalProperties:false}),
        execute:async(_id,params)=>{const p=params as {afterSequence?:number;limit?:number};return response(messages(agentId,p.afterSequence,p.limit));}},
      {name:'memory_note',label:'Save private provisional lesson',description:'Save your own experience with actual private evidence paths and/or tool receipt IDs. It remains provisional until the controller accepts corresponding unchanged evidence; this is not model training or general correctness proof.',
        parameters:Type.Object({text:Type.String({minLength:1,maxLength:8000}),evidencePaths:Type.Array(path,{maxItems:200}),receiptIds:Type.Optional(Type.Array(Type.String({minLength:1,maxLength:200}),{maxItems:100}))},{additionalProperties:false}),
        execute:async(_id,params,signal)=>{const p=params as {text:string;evidencePaths:string[];receiptIds?:string[]};return response(await note(agentId,p.text,p.evidencePaths,p.receiptIds??[],signal));}},
      {name:'memory_get',label:'Read own experience',description:'Read only your private lessons with their provisional or peer/system accepted evidence scope.',
        parameters:Type.Object({},{additionalProperties:false}),execute:async()=>response(memory(agentId))},
    ];
  }
  state();
  return {publish,import:importArtifacts,handover,send,messages,note,accept,view,tools};
}
