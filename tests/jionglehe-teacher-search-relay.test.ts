import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { FileSearchRelay, type SearchRelayRequest } from '../src/strategies/jionglehe/teacher-full/search-relay.js';
import type { SearchResponse } from '../src/strategies/jionglehe/teacher-full/research.js';

const observed:SearchResponse={provider:'offline-installed-search-fixture',scope:'Observed fixture results only',results:[
  {title:'Observed source',url:'https://example.test/source',snippet:'Actual fixture search snippet'}]};
const evidence=(query:string)=>({query,toolName:'offline.search_service',result:{content:[{type:'text',text:'Unmodified fixture service response'}]}});
function setup(t:TestContext,options:{timeoutMs?:number}={}){
  const root=mkdtempSync(join(tmpdir(),'teacher-search-relay-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  return {root,relay:new FileSearchRelay(root,{pollIntervalMs:10,timeoutMs:options.timeoutMs??1000})};
}

test('installed-service relay preserves the exact agent query and archives response identity plus untouched raw evidence',async t=>{
  const {root,relay}=setup(t);
  const query='"AI-writing detectors" HKUST — actual agent query';
  const waiting=relay.asProvider()(query,2);
  const request=relay.pending()[0]!;assert.equal(request.query,query);assert.equal(request.count,2);
  const requestBefore=readFileSync(join(root,'requests',request.id+'.json'),'utf8');
  const raw=evidence(query);
  const reply=new FileSearchRelay(root).answer(request.id,observed,raw);
  const result=await waiting;
  assert.deepEqual(result.results,observed.results);assert.equal(result.provider,observed.provider);
  assert.match(result.notes!.at(-1)!,/raw service evidence SHA-256/);
  const rawText=readFileSync(join(root,'raw',reply.rawFile),'utf8');assert.deepEqual(JSON.parse(rawText),raw);
  assert.equal(createHash('sha256').update(rawText).digest('hex'),reply.rawSha256);
  assert.equal(readFileSync(join(root,'requests',request.id+'.json'),'utf8'),requestBefore);
  assert.equal(relay.pending().length,0);
  assert.equal(JSON.parse(readFileSync(join(root,'terminal',request.id+'.json'),'utf8')).status,'consumed');
});

test('query substitution or changing the immutable request is rejected without inventing a search result',async t=>{
  const {root,relay}=setup(t);const waiting=relay.asProvider()('original query',1);
  const rejected=assert.rejects(waiting,/Immutable search request changed/);
  const request=relay.pending()[0]!;
  assert.throws(()=>relay.answer(request.id,observed,evidence('substituted query')),/Exact-query/);
  const path=join(root,'requests',request.id+'.json');
  const changed={...JSON.parse(readFileSync(path,'utf8')),query:'different topic'};
  writeFileSync(path,JSON.stringify(changed));
  await rejected;
});

test('raw search reply tampering is detected before its observations reach the system agent',async t=>{
  const {root,relay}=setup(t);const waiting=relay.asProvider()('query',1);
  const rejected=assert.rejects(waiting,/Raw search service evidence changed/);
  const request=relay.pending()[0]!;const reply=relay.answer(request.id,observed,evidence('query'));
  writeFileSync(join(root,'raw',reply.rawFile),'changed service data');
  await rejected;
});

test('reply query and request checksum must match even when a reply file exists',async t=>{
  const {root,relay}=setup(t);const waiting=relay.asProvider()('query',1);
  const rejected=assert.rejects(waiting,/identity/);
  const request=relay.pending()[0]!;const reply=relay.answer(request.id,observed,evidence('query'));
  writeFileSync(join(root,'replies',request.id+'.json'),JSON.stringify({...reply,query:'substituted'}));
  await rejected;
});

test('cancellation removes pending transport work and refuses a late host reply',async t=>{
  const {root,relay}=setup(t);const controller=new AbortController();
  const waiting=relay.asProvider()('cancelled query',1,controller.signal);
  const rejected=assert.rejects(waiting,error=>(error as Error).name==='AbortError');const request=relay.pending()[0]!;
  controller.abort();await rejected;
  assert.equal(relay.pending().length,0);
  assert.throws(()=>relay.answer(request.id,observed,evidence(request.query)),/cancelled or expired/);
  assert.equal(JSON.parse(readFileSync(join(root,'terminal',request.id+'.json'),'utf8')).status,'cancelled');
});

test('bounded timeout preserves request evidence and yields no fabricated answer',async t=>{
  const {root}=setup(t);
  let request:SearchRelayRequest|undefined;
  const relay=new FileSearchRelay(root,{timeoutMs:30,pollIntervalMs:10,onPending:value=>{request={...value};}});
  const waiting=relay.asProvider()('unanswered query',1);assert(request);
  const captured=request;
  await assert.rejects(waiting,/timed out/);assert.equal(relay.pending().length,0);
  assert.equal(JSON.parse(readFileSync(join(root,'terminal',captured.id+'.json'),'utf8')).status,'timed-out');
  assert.throws(()=>relay.answer(captured.id,observed,evidence(captured.query)),/cancelled or expired/);
});

test('same service observation is idempotent while replacement, oversized results and unsafe IDs are denied',async t=>{
  const {relay}=setup(t);const waiting=relay.asProvider()('query',1);const request=relay.pending()[0]!;
  assert.throws(()=>relay.answer('../outside',observed,evidence('query')),/request ID/);
  assert.throws(()=>relay.answer(request.id,{...observed,results:[...observed.results,...observed.results]},evidence('query')),/result count/);
  const first=relay.answer(request.id,observed,evidence('query'));const second=relay.answer(request.id,observed,evidence('query'));
  assert.deepEqual(first,second);
  assert.throws(()=>relay.answer(request.id,{...observed,results:[{...observed.results[0]!,title:'Invented replacement'}]},evidence('query')),/different observation/);
  await waiting;
});

test('independent simultaneous requests and new relay instances retain their query identity',async t=>{
  const {root,relay}=setup(t);const a=relay.asProvider()('first query',1);const b=relay.asProvider()('second query',1);
  const host=new FileSearchRelay(root);const pending=host.pending();assert.equal(pending.length,2);
  for(const request of pending)host.answer(request.id,{...observed,scope:request.query},evidence(request.query));
  const results=await Promise.all([a,b]);assert.deepEqual(results.map(item=>item.scope),['first query','second query']);
  assert.equal(host.pending().length,0);
});

test('a raw observation archived before a host interruption can finish only with the same evidence',async t=>{
  const {root,relay}=setup(t);const waiting=relay.asProvider()('query',1);const request=relay.pending()[0]!;
  const raw=evidence('query');writeFileSync(join(root,'raw',request.id+'.json'),JSON.stringify(raw,null,2)+'\n');
  assert.throws(()=>relay.answer(request.id,observed,{...raw,result:'different raw observation'}),/archived raw/);
  relay.answer(request.id,observed,raw);
  assert.deepEqual((await waiting).results,observed.results);
});

test('invalid wait limits and invalid queries fail before creating a pending request',async t=>{
  const {root,relay}=setup(t);
  assert.throws(()=>new FileSearchRelay(root,{timeoutMs:120001}),/wait limit/);
  for(const [query,count] of [['',1],['query\nwith linebreak',1],['query',7]] as const){
    await assert.rejects(relay.asProvider()(query,count),/Invalid exact-query/);
  }
  assert.equal(relay.pending().length,0);
});
