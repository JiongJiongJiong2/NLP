import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync,rmSync,readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseConfig } from '../src/config.js';
import { loadTextTask } from '../evaluation/adapters/text-evidence.js';
import { needEvidenceFixture } from '../evaluation/fixtures/need-evidence-scripted.js';
import { runEvidenceAttemptV2 } from '../evaluation/need-evidence-run.js';
import { inspectAttemptV2 } from '../evaluation/need-evidence-audit.js';
import { CorpusStore } from '../src/strategies/bounty/text-evidence/corpus.js';
import { digest } from '../src/strategies/bounty/text-evidence/contracts.js';
import {pilotProtocolV3} from '../src/strategies/bounty/text-evidence/pilot-v3.js';
for(const protocol of [undefined,pilotProtocolV3])test(`${protocol?'pilot':'v2'} complete protocol runs through local SSE with exact wire projections and signed blind handoff`,{timeout:30000},async t=>{
 // A local scripted SSE server, never HKGAI/DeepSeek and never performance evidence.
 const directory=mkdtempSync(join(tmpdir(),'need-evidence-wire-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const factories=new Map<string,any>();let requests=0;const receivedBodies:string[]=[];
 const http=createServer((req,res)=>{
  let raw='';req.on('data',b=>raw+=b);req.on('end',()=>{void(async()=>{
   assert.equal(req.headers.authorization,'Bearer local-test-only');receivedBodies.push(raw);
   const body=JSON.parse(raw),user=body.messages.find((m:any)=>m.role==='user'),text=typeof user.content==='string'?user.content:user.content.map((c:any)=>c.text??'').join('');
   const id=text.match(/\n\nTask ID: ([^\n]+)/)![1],packet=text.split('TEXT_EVIDENCE_PACKET\n')[1].split('\n\nTask ID:')[0];
   if(!factories.has(id))factories.set(id,needEvidenceFixture()({id:'scripted',capabilities:[],systemPrompt:''},{id,prompt:'TEXT_EVIDENCE_PACKET\n'+packet}));
   const context:any={messages:body.messages.filter((m:any)=>m.role==='tool').map((m:any)=>({role:'toolResult',content:[{type:'text',text:m.content}]}))};
   const stream=await factories.get(id)({api:'openai-completions',provider:'ust',id:body.model},context);let message:any;
   for await(const event of stream)if(event.type==='done')message=event.message;
   const calls=message.content.filter((c:any)=>c.type==='toolCall'),content=message.content.filter((c:any)=>c.type==='text').map((c:any)=>c.text).join('');
   const delta=calls.length?{tool_calls:calls.map((c:any,index:number)=>({index,id:c.id,type:'function',function:{name:c.name,arguments:JSON.stringify(c.arguments)}}))}:{content};
   res.writeHead(200,{'content-type':'text/event-stream'});requests++;
   res.write('data: '+JSON.stringify({choices:[{delta,finish_reason:null}]})+'\n\n');
   res.write('data: '+JSON.stringify({choices:[{delta:{},finish_reason:calls.length?'tool_calls':'stop'}],usage:{prompt_tokens:100,completion_tokens:20,total_tokens:120}})+'\n\n');res.end('data: [DONE]\n\n');
  })().catch(error=>{res.writeHead(500);res.end(String(error));});});
 });
 await new Promise<void>(resolve=>http.listen(0,'127.0.0.1',resolve));t.after(()=>{http.closeAllConnections();http.close();});
 const config=parseConfig(JSON.parse(readFileSync('configs/bounty/need-evidence-mock-v2.json','utf8')),{});
 config.runtime={...config.runtime,provider:'ust',model:'local-scripted-only',baseUrl:`http://127.0.0.1:${(http.address() as any).port}/v1`,apiKey:'local-test-only'};
 const loaded=loadTextTask('evaluation/fixtures/text-evidence-v1/complement-task.json','evaluation/fixtures/text-evidence-v1/complement-corpus.json');
 // Reproduce the live RFC interaction: public Bearer prose enters tool results,
 // the next wire request, and later phase packets. It is not an auth header.
 const snapshot=loaded.corpus.snapshot();snapshot.documents[1]!.title='RFC 6750: OAuth 2.0 Bearer Token Usage';
 loaded.corpus=new CorpusStore(snapshot);loaded.task={...loaded.task,corpusSha256:loaded.corpus.sha256};
 const {output}=await runEvidenceAttemptV2({...loaded,config,method:'W',directory,protocol});assert.ok(output.answer);assert.equal(output.audit.deliveries.length,1);
 const audit=inspectAttemptV2(directory);assert.equal(audit.valid,true,JSON.stringify(audit.issues));assert.equal(requests,output.usage.actualLogicalCalls);
 assert.equal(audit.events.filter((e:any)=>e.type==='member.bounty.text_evidence_v2.wire_projection').length,requests);
 const projections=audit.events.filter((e:any)=>e.type==='member.bounty.text_evidence_v2.wire_projection');
 assert.deepEqual(projections.map((e:any)=>e.data.body),receivedBodies);
 assert.ok(receivedBodies.some(body=>body.includes('RFC 6750: OAuth 2.0 Bearer Token Usage')));
 assert.ok(projections.every((e:any)=>digest(e.data.body)===e.data.bodySha256));
 assert.equal(output.usage.tokenAvailability,'complete');assert.ok(!JSON.stringify(audit.events).includes('local-test-only'));
});
