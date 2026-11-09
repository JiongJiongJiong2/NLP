import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,rmSync,readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseConfig} from '../src/config.js';
import {loadTextTask} from '../evaluation/adapters/text-evidence.js';
import {runEvidenceAttemptV2} from '../evaluation/need-evidence-run.js';
import {inspectAttemptV2} from '../evaluation/need-evidence-audit.js';
import {isExplicitDeploymentError} from '../src/runtime/wire-stream.js';
import {pilotProtocolV3} from '../src/strategies/bounty/text-evidence/pilot-v3.js';

test('deployment classification requires explicit model evidence, including non-JSON provider failures',()=>{
 assert.equal(isExplicitDeploymentError({error:{code:'model_not_found',message:'Unavailable'}}),true);
 assert.equal(isExplicitDeploymentError('The deployment `alias` is not supported.'),true);
 assert.equal(isExplicitDeploymentError('HTTP 404: Not Found'),false);
 assert.equal(isExplicitDeploymentError({error:{message:'upstream request failed',code:404}}),false);
});

for(const scenario of ['http-after-tool','sse-error'] as const){
 test(`v2 local SSE ${scenario}: first explicit deployment error prevents every later request`,{timeout:30000},async t=>{
  const directory=mkdtempSync(join(tmpdir(),'need-deployment-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const key='synthetic-deployment-credential';let requests=0,reservations=0;const bodies:string[]=[];
  const server=createServer((req,res)=>{
   let raw='';req.on('data',b=>raw+=b);req.on('end',()=>{
    assert.equal(req.headers.authorization,`Bearer ${key}`);bodies.push(raw);requests++;
    const error={message:`The model \`different-server-alias\` does not exist. ${key}`,type:'NotFoundError',param:'model',code:404};
    if(scenario==='http-after-tool'&&requests>1){res.writeHead(404,{'content-type':'application/json'});res.end(JSON.stringify({error}));return;}
    res.writeHead(200,{'content-type':'text/event-stream'});
    if(scenario==='sse-error'){res.end('data: '+JSON.stringify({error})+'\n\n');return;}
    // One successful request before the deployment failure: this must not wait
    // for a failed-unit threshold or attempt another owner/helper/final phase.
    res.write('data: '+JSON.stringify({choices:[{delta:{tool_calls:[{index:0,id:'search-once',type:'function',function:{name:'search_corpus',arguments:JSON.stringify({targetId:'t1',query:'Aster sensor'})}}]},finish_reason:'tool_calls'}],usage:{prompt_tokens:100,completion_tokens:20,total_tokens:120}})+'\n\n');
    res.end('data: [DONE]\n\n');
   });
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>{server.closeAllConnections();server.close();});
  const config=parseConfig(JSON.parse(readFileSync('configs/bounty/need-evidence-mock-v2.json','utf8')),{});
  config.runtime={...config.runtime,provider:'ust',model:'requested-local-model',apiKey:key,baseUrl:`http://127.0.0.1:${(server.address() as any).port}/v1`};
  const loaded=loadTextTask('evaluation/fixtures/text-evidence-v1/complement-task.json','evaluation/fixtures/text-evidence-v1/complement-corpus.json');
  const {output}=await runEvidenceAttemptV2({...loaded,config,method:'W',directory,protocol:pilotProtocolV3,beforeModelCall:()=>{reservations++;}});
  const audit=inspectAttemptV2(directory),expected=scenario==='http-after-tool'?2:1;
  assert.equal(requests,expected);assert.equal(reservations,expected);assert.equal(output.usage.actualHttpAttempts,expected);
  assert.equal(output.phases.length,1);assert.equal(output.answer,null);
  assert.match(output.batchStopReason??'',/deployment/i);
  const failure=audit.events.filter((e:any)=>e.type==='pi.deployment_error');assert.equal(failure.length,1);
  assert.equal(failure[0]!.data.requestedModel,'requested-local-model');
  assert.equal(audit.valid,true,JSON.stringify(audit.issues));
  assert.ok(bodies.every(body=>JSON.parse(body).model==='requested-local-model'));
  const allFiles=(dir:string):string=>readdirSync(dir,{withFileTypes:true}).map(e=>e.isDirectory()?allFiles(join(dir,e.name)):readFileSync(join(dir,e.name),'utf8')).join('\n');
  assert.ok(!allFiles(directory).includes(key),'configured credential must not occur in any persisted attempt file');
  assert.equal(output.usage.tokenAvailability,'unavailable','error response usage is unknown, not zero cost');
 });
}
