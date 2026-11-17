import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync, appendFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { HumanResponder } from '../../../scenarios/contracts.js';
import { assertArtifactPathNoLinks } from '../../../scenarios/workspace.js';

export interface HumanQuestion {
  requestId?: string;
  question: string;
  stageId?: string;
  agentId?: string;
  context?: Record<string, unknown>;
}
export interface HumanRecord extends Omit<HumanQuestion, 'requestId'> {
  schemaVersion: 1;
  requestId: string;
  createdAt: string;
  status: 'pending' | 'answered';
  answeredAt?: string;
  answerSha256?: string;
}
export interface HumanReply {
  requestId: string;
  answer: string;
  answeredAt: string;
  source: 'human';
  /** Wall-clock time spent awaiting this invocation, separately recorded from model/tool work. */
  waitMs: number;
}
const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const encoded = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
function safeId(id: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(id)) throw new Error('Human request ID must be a safe filename');
  return id;
}
function sameQuestion(record: HumanRecord, request: HumanQuestion) {
  return record.question === request.question && record.stageId === request.stageId && record.agentId === request.agentId
    && JSON.stringify(record.context) === JSON.stringify(request.context);
}

/** Host-owned durable inbox. Agents receive human answers through the controller, not inbox file access. */
export class HumanInbox {
  readonly root: string;
  private readonly requests: string;
  private readonly replies: string;
  constructor(root: string, private readonly options: { pollIntervalMs?: number; onPending?: (record: HumanRecord) => void } = {}) {
    this.root = resolve(root);
    assertArtifactPathNoLinks(this.root);
    this.requests = join(this.root,'requests'); this.replies = join(this.root,'replies');
    mkdirSync(this.requests,{recursive:true}); mkdirSync(this.replies,{recursive:true});
    if (options.pollIntervalMs !== undefined && (!Number.isSafeInteger(options.pollIntervalMs) || options.pollIntervalMs < 10 || options.pollIntervalMs > 60000)) {
      throw new Error('Human inbox polling interval must be between10ms and60s');
    }
  }
  private path(directory: string, id: string) {
    const path=join(directory,safeId(id)+'.json'); assertArtifactPathNoLinks(path); return path;
  }
  private write(path:string,value:unknown) {
    const temporary=path+'.'+randomUUID()+'.tmp';
    try {writeFileSync(temporary,encoded(value),{flag:'wx',mode:0o600});renameSync(temporary,path);}
    finally {if(existsSync(temporary))unlinkSync(temporary);}
  }
  private locked<T>(id:string,fn:()=>T):T {
    const lock=join(this.requests,safeId(id)+'.lock'); assertArtifactPathNoLinks(lock);
    const fd=openSync(lock,'wx',0o600);
    try{return fn();}finally{closeSync(fd);unlinkSync(lock);}
  }
  private record(id:string):HumanRecord {
    const value=JSON.parse(readFileSync(this.path(this.requests,id),'utf8')) as HumanRecord;
    if(value.schemaVersion!==1 || value.requestId!==id || !['pending','answered'].includes(value.status)
      || typeof value.question!=='string' || !value.question.trim() || !Number.isFinite(Date.parse(value.createdAt)))throw new Error('Invalid stored human request');
    return value;
  }
  private reply(id:string):HumanReply|undefined {
    const path=this.path(this.replies,id);
    if(!existsSync(path))return undefined;
    const value=JSON.parse(readFileSync(path,'utf8')) as HumanReply;
    if(value.requestId!==id || value.source!=='human' || typeof value.answer!=='string' || !value.answer.trim()
      || value.answer.length>100000 || !Number.isFinite(Date.parse(value.answeredAt))) throw new Error('Invalid human reply; request remains pending');
    const record=this.record(id);
    if(record.answerSha256!==undefined && record.answerSha256!==digest(value.answer))throw new Error('Previously accepted human answer changed');
    return {...value,waitMs:0};
  }
  private log(requestId:string,waitId:string,event:string,elapsedMs:number) {
    const path=join(this.root,'wait-events.jsonl'); assertArtifactPathNoLinks(path);
    appendFileSync(path,JSON.stringify({schemaVersion:1,requestId,waitId,event,at:new Date().toISOString(),elapsedMs})+'\n',{mode:0o600});
  }
  pending():HumanRecord[] {
    return readdirSync(this.requests).filter(name=>name.endsWith('.json'))
      .map(name=>this.record(name.slice(0,-5))).filter(record=>record.status==='pending');
  }
  /** This method is invoked by the host only after a real user response, never by a model tool. */
  answer(requestId:string,answer:string):HumanReply {
    safeId(requestId);
    if(typeof answer!=='string'||!answer.trim()||answer.length>100000)throw new Error('A nonempty bounded human answer is required');
    return this.locked(requestId,()=>{
      const record=this.record(requestId); const existing=this.reply(requestId);
      if(existing) {
        if(existing.answer!==answer)throw new Error('Human request already answered; create an explicit follow-up request');
        if(record.status==='pending')this.write(this.path(this.requests,requestId),{...record,status:'answered',answeredAt:existing.answeredAt,answerSha256:digest(existing.answer)});
        return existing;
      }
      const value:HumanReply={requestId,answer,answeredAt:new Date().toISOString(),source:'human',waitMs:0};
      this.write(this.path(this.replies,requestId),value);
      this.write(this.path(this.requests,requestId),{...record,status:'answered',answeredAt:value.answeredAt,answerSha256:digest(answer)});
      return value;
    });
  }
  async request(question:HumanQuestion,signal?:AbortSignal):Promise<HumanReply> {
    signal?.throwIfAborted();
    if(typeof question.question!=='string'||!question.question.trim()||question.question.length>100000)throw new Error('A bounded actual human question is required');
    const requestId=safeId(question.requestId??randomUUID());
    const record=this.locked(requestId,()=>{
      const path=this.path(this.requests,requestId);
      if(existsSync(path)) {
        const previous=this.record(requestId);
        if(!sameQuestion(previous,question))throw new Error('Request ID reused with different question or context');
        return previous;
      }
      const value:HumanRecord={schemaVersion:1,requestId,question:question.question,
        ...(question.stageId?{stageId:question.stageId}:{}),...(question.agentId?{agentId:question.agentId}:{}),
        ...(question.context?{context:structuredClone(question.context)}:{}),createdAt:new Date().toISOString(),status:'pending'};
      this.write(path,value);return value;
    });
    const started=performance.now(); const waitId=randomUUID();
    this.log(requestId,waitId,'started',0);
    try {
      let reply=this.reply(requestId);
      if(!reply)this.options.onPending?.(structuredClone(record));
      while(!reply) {
        await delay(this.options.pollIntervalMs??1000,undefined,{signal});
        reply=this.reply(requestId);
      }
      // The host may still hold the short answer-write lock after publishing the reply.
      // Wait for that atomic operation instead of converting a real reply into a tool failure.
      let acknowledged=false;
      while(!acknowledged) {
        signal?.throwIfAborted();
        try {
          this.locked(requestId,()=>{
            const current=this.record(requestId);
            if(current.answerSha256!==undefined && current.answerSha256!==digest(reply!.answer))throw new Error('Previously accepted human answer changed');
            if(current.status==='pending')this.write(this.path(this.requests,requestId),{...current,status:'answered',answeredAt:reply!.answeredAt,answerSha256:digest(reply!.answer)});
          });
          acknowledged=true;
        } catch(error) {
          if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;
          await delay(this.options.pollIntervalMs??1000,undefined,{signal});
        }
      }
      const waitMs=performance.now()-started;
      this.log(requestId,waitId,'answered',waitMs);
      return {...reply,waitMs};
    }catch(error){
      this.log(requestId,waitId,signal?.aborted?'cancelled':'failed',performance.now()-started);
      throw error;
    }
  }
  async ask(question:HumanQuestion,signal?:AbortSignal){return (await this.request(question,signal)).answer;}
  asResponder(context:Record<string,unknown>={}):HumanResponder {
    return request=>this.ask({question:request.text,stageId:request.stageId,agentId:request.agentId,context},request.signal);
  }
}
