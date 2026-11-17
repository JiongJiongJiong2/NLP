import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { ResearchBroker, htmlSource, rssResults } from '../src/strategies/jionglehe/teacher-full/research.js';
import { missingAgentTestActions } from '../src/strategies/jionglehe/teacher-full/requirements.js';

const page = '<html><head><title>Observed &amp; source</title><meta property="article:published_time" content="2026-11-17"></head>'
  + '<body><nav>irrelevant navigation</nav><main><h1>Observed event</h1><p>A sourced statement.</p>'
  + '<script>globalThis.untrustedSourceExecuted=true;</script><a href="/original?x=1&amp;y=2">Original source</a></main></body></html>';
function directory(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'teacher-research-'));
  t.after(() => rmSync(root, { recursive: true, force: true })); return root;
}
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

test('source observations retain original bytes, source text, actor and uncertain date metadata in independent evidence', async t => {
  const root = directory(t);
  const broker = new ResearchBroker({ evidenceRoot:root, allowLocalForTests:true,
    fetchImpl:async () => new Response(page, { headers:{'content-type':'text/html; charset=utf-8'} }) });
  const tools = broker.tools('reporter');
  const result = await tools.find(tool=>tool.name==='fetch_source')!.execute('read-1',{url:'https://example.test/story'});
  const value = JSON.parse((result.content[0] as {text:string}).text);
  assert.equal(value.ok,true); assert.equal(value.title,'Observed & source');
  assert.match(value.text,/Observed event/); assert.doesNotMatch(value.text,/untrustedSourceExecuted|irrelevant navigation/);
  assert.equal(value.sha256,digest(page)); assert.equal(value.status,200);
  assert.deepEqual(value.dateCandidates,[{value:'2026-11-17',origin:'article:published_time'}]);
  assert.equal(value.links[0].url,'https://example.test/original?x=1&y=2');
  assert.match(value.warning,/untrusted data/);
  const record=broker.records()[0]!; assert.equal(record.caller,'reporter');
  assert.equal(readFileSync(join(root,record.bodyFile),'utf8'),page);
  assert.equal(digest(readFileSync(join(root,record.textFile!),'utf8')),record.textSha256);
  assert.equal((globalThis as {untrustedSourceExecuted?:boolean}).untrustedSourceExecuted,undefined);
  const saved=JSON.parse(readFileSync(join(root,record.id+'.json'),'utf8'));
  assert.equal(saved.httpRequests,1); assert.equal(saved.resolvedUrl,'https://example.test/story');
});

test('source pagination exposes remaining text without claiming truncation is a complete page',async t=>{
  const broker=new ResearchBroker({evidenceRoot:directory(t),allowLocalForTests:true,maxTextChars:5,
    fetchImpl:async()=>new Response('abcdefghijk',{headers:{'content-type':'text/plain'}})});
  const first=await broker.fetchSource('https://example.test/long','editor');
  const second=await broker.fetchSource('https://example.test/long','editor',undefined,first.nextOffset);
  assert.equal(first.text,'abcde'); assert.equal(first.truncated,true); assert.equal(first.nextOffset,5);
  assert.equal(second.text,'fghij'); assert.equal(second.offset,5); assert.equal(second.sha256,first.sha256);
});

test('giant titles and anchors keep the complete tool response bounded while original source bytes remain intact',async t=>{
  const root=directory(t);
  const observedUrls=Array.from({length:90},(_,i)=>`https://example.test/observed-${i}?value=${'u'.repeat(2500)}`);
  const overlongUrl=`https://example.test/never-shorten?value=${'v'.repeat(4100)}`;
  const oversizedPage=`<html><title>${'Observed title '.repeat(5000)}</title><main>`
    +observedUrls.map((url,i)=>`<a href="${url}">${i===0?'Observed anchor '.repeat(3000):'Observed '+i}</a>`).join('')
    +`<a href="${overlongUrl}">Too long to return as a source URL</a></main></html>`;
  const broker=new ResearchBroker({evidenceRoot:root,allowLocalForTests:true,maxTextChars:5000,
    fetchImpl:async()=>new Response(oversizedPage,{headers:{'content-type':'text/html'}})});
  const result=await broker.tools('reporter')[1]!.execute('giant-source',{url:'https://example.test/index'});
  const value=JSON.parse((result.content[0] as {text:string}).text);
  assert(JSON.stringify(value).length<=24000);
  assert.deepEqual(result.details,value);
  assert(value.title.length<=500);assert(value.links.length<=40);assert(value.linksTruncated);
  assert(value.links.length>0);
  for(const link of value.links) {
    assert(link.title.length<=200);assert(link.url.length<=4000);
    assert(observedUrls.includes(link.url),'returned links must be complete URLs actually observed in the source');
  }
  assert.equal(value.truncated,true);assert.equal(value.nextOffset,value.text.length);
  assert.match(value.warning,/Links are a bounded selection/);
  assert.match(value.warning,/compare source\/text hashes/);
  const record=broker.records()[0]!;
  assert.equal(readFileSync(join(root,record.bodyFile),'utf8'),oversizedPage);
  assert.equal(value.sha256,digest(oversizedPage));
  const normalized=readFileSync(join(root,record.textFile!),'utf8');
  assert.equal(value.text,normalized.slice(0,value.nextOffset));
  const next=await broker.fetchSource('https://example.test/index','reporter',undefined,value.nextOffset);
  assert.equal(next.text,normalized.slice(value.nextOffset,value.nextOffset+next.text.length));
  assert.equal(next.textSha256,value.textSha256);
});

test('JSON escaping and large configured excerpts cannot exceed the complete source response budget',async t=>{
  const source='"\\'.repeat(30000);
  const broker=new ResearchBroker({evidenceRoot:directory(t),allowLocalForTests:true,maxTextChars:100000,
    fetchImpl:async()=>new Response(source,{headers:{'content-type':'text/plain'}})});
  const first=await broker.fetchSource('https://example.test/escaped');
  assert(JSON.stringify(first).length<=24000);assert(first.text.length>0);assert(first.truncated);
  assert.equal(first.text,source.slice(0,first.nextOffset));
});

test('actual source tool details are available to the Agent-first action-evidence check',async t=>{
  const broker=new ResearchBroker({evidenceRoot:directory(t),allowLocalForTests:true,
    fetchImpl:async()=>new Response('Observed offline source',{headers:{'content-type':'text/plain'}})});
  const result=await broker.tools('fact_checker')[1]!.execute('read',{url:'https://example.test/source'});
  const missing=missingAgentTestActions('newsroom','task-1',[{id:'tool-'+randomUUID(),agentId:'fact_checker',stageId:'task-1',
    taskId:'task-1-1',orderId:'verify-facts',mode:'work',toolName:'fetch_source',arguments:{url:'https://example.test/source'},result,observedAt:new Date().toISOString()}]);
  assert.deepEqual(missing,[]);
});

test('search callback receives the exact agent query and returns observed deduplicated URLs with actual provenance',async t=>{
  const root=directory(t);const queries:string[]=[];
  const broker=new ResearchBroker({evidenceRoot:root,allowLocalForTests:true,searchProvider:async(query,count)=>{
    queries.push(query);assert.equal(count,2);
    return {provider:'offline-observed-fixture',scope:'fixture sources only',results:[
      {title:'A',url:'https://example.test/a',snippet:'retrieved snippet'},
      {title:'A duplicate',url:'https://example.test/a',snippet:'same source'},
      {title:'B',url:'https://example.test/b',snippet:'second source'}]};
  }});
  const reply=await broker.search('HKUST AI campus exact query',2,'fact_checker');
  assert.deepEqual(queries,['HKUST AI campus exact query']);assert.equal(reply.results.length,2);
  assert.equal(reply.results[1]!.url,'https://example.test/b'); assert.equal(reply.scope,'fixture sources only');
  assert.equal(broker.records()[0]!.caller,'fact_checker');assert.equal(broker.records()[0]!.kind,'search');
  assert.equal(JSON.parse(readFileSync(join(root,reply.evidenceId+'.raw.txt'),'utf8')).results.length,2);
});

test('large search observations return bounded titles, snippets and complete observed URLs within the JSON budget',async t=>{
  const observedUrls=Array.from({length:6},(_,i)=>`https://example.test/actual-${i}?value=${'q'.repeat(3800)}`);
  const broker=new ResearchBroker({evidenceRoot:directory(t),allowLocalForTests:true,searchProvider:async()=>({
    provider:'offline-observed-fixture',scope:'fixture observations only',
    results:observedUrls.map(url=>({title:'Observed title '.repeat(1000),url,snippet:'Observed snippet '.repeat(2000)}))})});
  const value=await broker.search('unchanged original query');
  assert(JSON.stringify(value).length<=24000);assert(value.results.length>0);assert(value.results.length<6);
  for(const item of value.results) {
    assert(item.title.length<=300);assert(item.snippet.length<=1000);assert(item.url.length<=4000);
    assert(observedUrls.includes(item.url),'search must never shorten an observed URL into an invented source');
  }
  assert.match(value.notes!.join(' '),/omitted/);
});

test('irrelevant public search responses fall back to an explicitly scoped live official source index',async t=>{
  const requested:string[]=[];
  const broker=new ResearchBroker({evidenceRoot:directory(t),allowLocalForTests:true,fetchImpl:async input=>{
    const url=String(input);requested.push(url);
    if(url.includes('bing.com'))return new Response('<rss><channel><item><title>Unrelated sport</title><link>https://sport.example/item</link><description>Unrelated</description></item></channel></rss>',{headers:{'content-type':'text/xml'}});
    return new Response('<main><a href="/news/hkust-ai-event"><img alt="HKUST AI event"></a><a href="/news/listing">All</a></main>',{headers:{'content-type':'text/html'}});
  }});
  const results=await broker.search('HKUST AI campus',3,'reporter');
  assert.equal(results.provider,'live-official-source-index');assert.match(results.scope,/HKUST official/);
  assert.deepEqual(results.results.map(item=>item.url),['https://hkust.edu.hk/news/hkust-ai-event']);
  assert.equal(requested.length,2);assert.equal(broker.records().length,3);
  assert.match(results.notes!.join(' '),/scoped source index/);
});

test('private destinations, credentials and unsafe redirect targets are denied before an unsafe request',async t=>{
  let requests=0;const broker=new ResearchBroker({evidenceRoot:directory(t),fetchImpl:async()=>{
    requests++;return new Response(null,{status:302,headers:{location:'http://127.0.0.1/private'}});
  }});
  await assert.rejects(broker.fetchSource('http://127.0.0.1/private'),/Private network/);
  assert.equal(requests,0);
  await assert.rejects(broker.fetchSource('https://name:password@example.test/private'),/without credentials/);
  await assert.rejects(broker.fetchSource('https://example.test/private?api_key=synthetic-test-value'),/Credential-bearing/);
  await assert.rejects(broker.fetchSource('https://93.184.216.34/public'),/Private network/);
  assert.equal(requests,1);assert.equal(broker.records().at(-1)!.redirects![0]!.status,302);
});

test('HTTP failures remain observations, while unsupported formats and oversized responses fail with retained evidence',async t=>{
  const root=directory(t);
  const broker=new ResearchBroker({evidenceRoot:root,allowLocalForTests:true,maxBodyBytes:100,fetchImpl:async input=>{
    if(String(input).endsWith('/missing'))return new Response('Not found',{status:404,headers:{'content-type':'text/plain'}});
    if(String(input).endsWith('/pdf'))return new Response('not parsed',{headers:{'content-type':'application/pdf'}});
    return new Response('x'.repeat(101),{headers:{'content-type':'text/plain'}});
  }});
  const missing=await broker.fetchSource('https://example.test/missing');assert.equal(missing.ok,false);assert.equal(missing.status,404);
  await assert.rejects(broker.fetchSource('https://example.test/pdf'),/PDF/);
  await assert.rejects(broker.fetchSource('https://example.test/large'),/body limit/);
  assert.equal(broker.records().length,3);assert.equal(broker.records().filter(record=>record.error).length,2);
  assert.equal(readdirSync(root).filter(path=>path.endsWith('.json')).length,3);
});

test('cancellation and shared operation budget stop further retrieval without resetting across role tools',async t=>{
  let requests=0;
  const broker=new ResearchBroker({evidenceRoot:directory(t),allowLocalForTests:true,maxRequests:1,fetchImpl:async()=>{
    requests++;return new Response('source',{headers:{'content-type':'text/plain'}});
  }});
  await assert.rejects(broker.fetchSource('https://example.test/a','reporter',AbortSignal.abort()),/cancelled/);
  assert.equal(requests,0);
  await assert.rejects(broker.tools('fact_checker')[1]!.execute('read',{url:'https://example.test/b'}),/budget exhausted/);
  assert.equal(requests,0);assert.equal(broker.records().length,1);
});

test('native HTTP source tool can read a local offline fixture only under explicit test opt-in',async t=>{
  const server=createServer((_req,response)=>{response.writeHead(200,{'content-type':'text/plain'});response.end('offline fixture text');});
  await new Promise<void>(ready=>server.listen(0,'127.0.0.1',ready));
  t.after(async()=>{server.closeAllConnections();await new Promise<void>((ready,reject)=>server.close(error=>error?reject(error):ready()));});
  const address=server.address();assert(address&&typeof address==='object');
  const broker=new ResearchBroker({evidenceRoot:directory(t),allowLocalForTests:true});
  const result=await broker.fetchSource(`http://127.0.0.1:${address.port}/fixture`,'reporter');
  assert.equal(result.text,'offline fixture text');assert.equal(result.ok,true);
});

test('HTML and RSS extraction retain source URLs rather than inventing article content',()=>{
  const parsed=htmlSource(page,'https://example.test/article');assert.equal(parsed.links[0]!.title,'Original source');
  const rss=rssResults('<rss><item><title>A &amp; B</title><link>https://example.test/a</link><description>Observed</description></item><item><link>file:///private</link></item></rss>');
  assert.deepEqual(rss,[{title:'A & B',url:'https://example.test/a',snippet:'Observed'}]);
});
