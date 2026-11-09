import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseConfig} from '../src/config.js';
import {loadTextTask} from '../evaluation/adapters/text-evidence.js';
import {runEvidenceAttemptV2} from '../evaluation/need-evidence-run.js';
import {inspectAttemptV2} from '../evaluation/need-evidence-audit.js';
import {parse,AnswerSchema} from '../src/strategies/bounty/text-evidence/contracts.js';

test('independent single-question smoke can search/read/validate/finalize through local SSE within four calls',{timeout:30000},async t=>{
 const dir=mkdtempSync(join(tmpdir(),'single-smoke-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const loaded=loadTextTask('evaluation/data/need-evidence-v2/public/ne2-oauth-evidence-01-task.json','evaluation/data/need-evidence-v2/public/oauth-evidence-corpus.json');
 loaded.task={...loaded.task,targets:[{id:'t1',question:'RFC 6750 permits multiple bearer-token transmission methods in one request.'}],limits:{logicalCalls:4,wallTimeMs:120000}};
 let requests=0;const received:string[]=[];
 const server=createServer((req,res)=>{let raw='';req.on('data',b=>raw+=b);req.on('end',()=>{
  received.push(raw);const body=JSON.parse(raw);requests++;
  const read=body.messages.filter((m:any)=>m.role==='tool').map((m:any)=>{try{return JSON.parse(m.content);}catch{return {};}}).find((m:any)=>m.passages);
  const answer={version:'text-evidence-answer-v1',taskId:loaded.task.id,corpusSha256:loaded.task.corpusSha256,targets:[{targetId:'t1',label:'refuted',evidenceRefs:read?[read.passages[0].reference]:[],explanation:'The supplied excerpt says clients MUST NOT use more than one method to transmit the token in each request.'}]};
  const {version:_,...input}=answer;
  const call=requests===1?{name:'search_corpus',arguments:{targetId:'t1',query:'bearer token methods'}}:requests===2?{name:'read_passage',arguments:{targetId:'t1',references:[{docId:'rfc6750',passageId:'p1'}]}}:requests===3?{name:'validate_answer',arguments:input}:null;
  const delta=call?{tool_calls:[{index:0,id:`step-${requests}`,type:'function',function:{name:call.name,arguments:JSON.stringify(call.arguments)}}]}:{content:JSON.stringify(answer)};
  res.writeHead(200,{'content-type':'text/event-stream'});res.write('data: '+JSON.stringify({choices:[{delta,finish_reason:call?'tool_calls':'stop'}],usage:{prompt_tokens:100,completion_tokens:20,total_tokens:120}})+'\n\n');res.end('data: [DONE]\n\n');
 });});
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>{server.closeAllConnections();server.close();});
 const config=parseConfig(JSON.parse(readFileSync('configs/bounty/need-evidence-mock-v2.json','utf8')),{});
 config.agents=config.agents.filter(a=>a.id==='A');config.maxTasks=1;
 config.runtime={...config.runtime,provider:'ust',model:'local-smoke-only',apiKey:'synthetic-smoke-key',baseUrl:`http://127.0.0.1:${(server.address() as any).port}/v1`,maxOutputTokens:2048,contextWindow:32768};
 const {output}=await runEvidenceAttemptV2({...loaded,config,method:'S',directory:dir});
 assert.equal(requests,4);assert.ok(output.answer);assert.equal(output.phases.length,1);assert.equal(output.phases[0]!.kind,'final');
 assert.equal(parse(AnswerSchema,output.answer).targets[0]!.label,'refuted');assert.equal(output.audit.requests.length,0);assert.equal(output.usage.tokenAvailability,'complete');
 const audit=inspectAttemptV2(dir);assert.equal(audit.valid,true,JSON.stringify(audit.issues));
 assert.deepEqual(audit.events.filter((e:any)=>e.type==='member.bounty.text_evidence_v2.wire_projection').map((e:any)=>e.data.body),received);
 assert.ok(received.some(body=>body.includes('RFC 6750: OAuth 2.0 Bearer Token Usage')));
});
