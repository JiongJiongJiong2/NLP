import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test,{type TestContext} from 'node:test';
import type {StageContext} from '../src/scenarios/contracts.js';
import type {WorkOrder} from '../src/strategies/jionglehe/protocol.js';
import {ArtifactWorkspace} from '../src/scenarios/workspace.js';
import {createTeacherFullAdapter,type TeacherFullAdapterOptions} from '../src/strategies/jionglehe/teacher-full/adapter.js';
import {createTeacherCollaboration} from '../src/strategies/jionglehe/teacher-full/collaboration.js';
import {AgentToolEvidence,type AgentToolReceipt} from '../src/strategies/jionglehe/teacher-full/runtime.js';

// Explicitly MOCK plumbing: these synthetic Agent/tool responses do not grade teacher tasks.
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
class MockPrivatePeer {
  readonly files = new Map<string, string>();
  async listFiles() { return [...this.files].map(([path, content]) => ({ path, bytes: Buffer.byteLength(content), sha256: digest(content) })); }
  async exportFiles(paths: readonly string[]) {
    return paths.map(path => {
      const content = this.files.get(path); if (content === undefined) throw new Error('Missing MOCK private file');
      return { path, content, bytes: Buffer.byteLength(content), sha256: digest(content) };
    });
  }
  async importFiles(files: readonly { path: string; content: string }[]) {
    for (const file of files) this.files.set(file.path, file.content);
    return (await this.listFiles()).filter(file => files.some(incoming => incoming.path === file.path));
  }
  async deleteFile(path: string) { this.files.delete(path); return { deleted: path }; }
}
interface MockRequest {mode:'plan'|'work'|'review'|'help';stageId:string;requiredOrderPrefix?:string;order?:WorkOrder}
function fixture(t:TestContext){
 const root=mkdtempSync(join(tmpdir(),'original-peer-review-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const ids=['dev','release','qa','lead'];const peers=new Map(ids.map(id=>[id,new MockPrivatePeer()]));
 const workspace=new ArtifactWorkspace(join(root,'workspace'));
 const collaboration=createTeacherCollaboration({root:join(root,'private'),workspace,agentIds:ids,manager:{createAgent:async id=>peers.get(id)!}});
 const evidence=new AgentToolEvidence(join(root,'evidence'));let sequence=0;let qaReceipts:AgentToolReceipt[]=[];
 const calls:{request:MockRequest;prompt:string}[]=[];
 let review:((a:string,r:MockRequest,t:string)=>Promise<object>)|undefined;
 let work:((a:string,r:MockRequest,t:string)=>Promise<object|undefined>)|undefined;
 const context=():StageContext=>({stage:{id:'task-1',title:'Original fixture',prompt:'ORIGINAL TEACHER TASK'},agents:ids.map(id=>({id,systemPrompt:id,capabilities:[]})),workspace,history:[],askHuman:async()=>{throw Error('Unexpected human')},execute:async(agentId,prompt)=>{
 const r=JSON.parse(/TEACHER_FULL_REQUEST\n([^\n]+)\nEND_TEACHER_FULL_REQUEST/u.exec(prompt)![1]!) as MockRequest;
 calls.push({request:r,prompt});const taskId='task-1-'+(++sequence);let response:object;
 const add=(toolName:string,details:unknown)=>evidence.add({agentId,taskId,stageId:r.stageId,orderId:r.order!.id,mode:r.mode,toolName,arguments:{},result:{content:[],details},publishedBefore:workspace.list(),privateFilesBefore:[]});
 if(r.mode==='plan')response={summary:'Offline mock DAG',orders:ids.map((owner,i)=>({id:r.requiredOrderPrefix!+(i+1),owner,reviewer:owner==='dev'?'qa':owner==='lead'?'dev':'lead',goal:'Fixture evidence',acceptance:'Inspect fixture',dependsOn:i?[r.requiredOrderPrefix!+i]:[]}))};
 else if(r.mode==='review')response=await review!(agentId,r,taskId);
 else if(r.mode==='help')response={advice:'Fixture diagnosis only'};
 else {const custom=await work?.(agentId,r,taskId);if(custom)response=custom;else if(agentId==='qa'){
 qaReceipts=[add('sandbox_exec',{exitCode:0,timedOut:false}),add('browser_run',{execution:'completed',agentId,passed:true,assertions:1})];
 peers.get(agentId)!.files.set('qa-report.md','Fixture QA report');const artifacts=await collaboration.publish(agentId,['qa-report.md']);add('publish_artifacts',{artifacts});response={action:'done',summary:'Fixture final QA',evidence:['qa-report.md',...qaReceipts.map(r=>'receipt:'+r.id)]};
 }else{const path=agentId+'.md';peers.get(agentId)!.files.set(path,'Fixture '+agentId);const artifacts=await collaboration.publish(agentId,[path]);add('publish_artifacts',{artifacts});response={action:'done',summary:'Fixture doc',evidence:[path]}}}
 return {taskId,agentId,status:'success',answer:JSON.stringify(response),elapsedMs:0,usage:{inputTokens:1,outputTokens:1,totalTokens:2,modelCalls:1,toolCalls:0}};
 }});
 const options:TeacherFullAdapterOptions={scenarioId:'software',collaboration,evidence,services:()=>[],stateDirectory:join(root,'controller'),requirements:()=>[{id:'mock.required',description:'Fixture only'}],verifyStage:async()=>({checks:[]})};
 return {root,peers,workspace,collaboration,evidence,calls,options,context,get qaReceipts(){return qaReceipts},review(fn:NonNullable<typeof review>){review=fn},work(fn:NonNullable<typeof work>){work=fn},board(){return JSON.parse(readFileSync(join(root,'controller','task-1','board.json'),'utf8'))}};
}

import { spawnSync } from 'node:child_process';

for (const invalid of ['valid','stale','foreign','wrong-order','failed-browser'] as const) test(`OFFLINE MOCK original adapter ${invalid==='valid'?'accepts corrected':'refuses '+invalid} B observations`, async t => {
  const f=fixture(t);
  let generation=0, devReviews=0; const observed: {version:number;exitCode:number}[]=[];
  const add=(agentId:string,r:MockRequest,taskId:string,toolName:string,args:unknown,details:unknown)=>f.evidence.add({agentId:invalid==='foreign'&&toolName==='sandbox_exec'&&generation>1?'dev':agentId,taskId,stageId:r.stageId,orderId:invalid==='wrong-order'&&toolName==='sandbox_exec'&&generation>1?'foreign-order':r.order!.id,mode:r.mode,toolName:invalid==='failed-browser'&&toolName==='sandbox_exec'&&generation>1?'browser_run':toolName,arguments:args,result:{content:[],details:invalid==='failed-browser'&&toolName==='sandbox_exec'&&generation>1?{execution:'completed',passed:false,assertions:1}:details},publishedBefore:f.workspace.list(),privateFilesBefore:[...f.peers.get(agentId)!.files].map(([path,content])=>({path,sha256:invalid==='stale'&&toolName==='sandbox_exec'&&generation>1?digest('process.exit(1)'):digest(content),bytes:Buffer.byteLength(content)}))});
  f.work(async(agentId,r,taskId)=>{
    if(agentId!=='dev')return undefined;
    generation++;
    f.peers.get('dev')!.files.set('candidate.cjs',`process.exit(${generation===1?1:0})`);
    const artifacts=await f.collaboration.publish('dev',['candidate.cjs']);
    add(agentId,r,taskId,'publish_artifacts',{paths:['candidate.cjs']},{artifacts});
    return {action:'done',summary:'Offline fixture candidate',evidence:['candidate.cjs']};
  });
  f.review(async(agentId,r,taskId)=>{
    const files=f.collaboration.view(agentId).artifacts.filter(a=>r.order!.owner==='dev'?a.path==='candidate.cjs':a.owner===r.order!.owner);
    if(r.order!.owner==='dev')devReviews++;
    const imports=await f.collaboration.import(agentId,files.map(a=>({path:a.path,version:a.version})),{overwrite:true});
    add(agentId,r,taskId,'import_artifacts',{artifacts:files.map(a=>({path:a.path,version:a.version}))},imports);
    if(r.order!.owner==='dev'){
      const file=files[0]!;const content=f.peers.get(agentId)!.files.get(file.path)!;
      const run=spawnSync(process.execPath,['-e',content],{encoding:'utf8'});
      observed.push({version:file.version,exitCode:run.status!});
      add(agentId,r,taskId,'sandbox_exec',{argv:['node',file.path]},{exitCode:run.status,timedOut:false,stdout:run.stdout,stderr:run.stderr});
      return {verdict:run.status===0?'accept':'revise',reason:run.status===0?'Own imported B fixture exits zero':'Own imported A fixture exits one; fix executable',helpAssessments:[]};
    }
    if(files.length)add(agentId,r,taskId,'sandbox_read',{path:files[0]!.path},{content:f.peers.get(agentId)!.files.get(files[0]!.path)});
    return {verdict:'accept',reason:'Own current document inspection',helpAssessments:[]};
  });
  const outcome=createTeacherFullAdapter({...f.options,orderHandoff:true,maxModelCalls:40,verifyStage:async()=>({checks:[{id:"mock.required",status:"passed" as const,evidence:["candidate.cjs",`receipt:${f.qaReceipts[0]!.id}`,"qa-report.md"],message:"MOCK fixture only"}]})}).runStage(f.context());
  if(invalid==='valid'){
    await outcome;
    assert.equal(generation,2);assert.equal(devReviews,2);
    assert.deepEqual(observed,[{version:1,exitCode:1},{version:2,exitCode:0}]);
    assert.equal(f.board().state,'validated');
    const pubs=f.collaboration.view('qa').artifacts.filter(a=>a.path==='candidate.cjs');
    assert.equal(pubs[0]!.owner,'dev');assert.equal(pubs[0]!.sha256,digest('process.exit(0)'));
    const imports=f.collaboration.view('qa').imports.filter(a=>a.path==='candidate.cjs');
    assert(imports.some(a=>a.version===1&&a.sha256===digest('process.exit(1)')));
    assert(imports.some(a=>a.version===2&&a.sha256===digest('process.exit(0)')));
    const accepted=f.board().accepted;
    assert(JSON.stringify(accepted).includes('candidate.cjs'),'accepted peer manifest identifies candidate');
    for(const call of f.calls.filter(c=>c.request.mode==='review')){
      assert(!call.prompt.includes('must publish acceptance/task-1.json'),'peer prompt must exclude final matrix instruction');
      assert(!(call.request as unknown as Record<string,unknown>).acceptanceChecklist,'peer request excludes final checklist');
  }
  } else {
    await assert.rejects(outcome, /continuation|budget|progress/i);
    assert.notEqual(f.board().state,"validated");
  }
});
