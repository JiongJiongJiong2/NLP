import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test, { type TestContext } from 'node:test';
import { emptyUsage } from '../src/core/contracts.js';
import type { StageContext, ExecutionView } from '../src/scenarios/contracts.js';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import type { WorkOrder } from '../src/strategies/jionglehe/protocol.js';
import { createJiongleHeV22Adapter } from '../src/strategies/jionglehe/v22/adapter.js';
import type { ArtifactVerifier } from '../src/strategies/jionglehe/v21/contracts.js';
import { verifyArtifacts } from '../src/strategies/jionglehe/v21/verification/index.js';

const ids = ['lead', 'dev', 'qa', 'release'];
const orderOwners = ['dev', 'qa', 'lead', 'release'];
const orders: WorkOrder[] = orderOwners.map((owner, i) => ({ id: `work-${owner}`, owner,
  reviewer: owner === 'lead' || owner === 'dev' ? 'qa' : 'lead', goal: `Produce the ${owner} booking handoff`,
  acceptance: 'Actual fixture file with peer and independent gate', dependsOn: i ? [`work-${orderOwners[i-1]}`] : [] }));
interface Request {
  mode: string; stageId: string; agents: {id:string}[]; agent: string; order: WorkOrder; attempt: number;
  feedback: string; recoveryContext?: {error:string}; repairContext?: {validationError:string};
  flags: {dynamicPlan:boolean;scopedContext:boolean}; pending: WorkOrder[]; protectedPaths:string[]; editableDraftPaths:string[];
  memory: unknown[]; draftHashes: {path:string;sha256:string}[]; writablePaths:string[]; assistance: {helper:string}[]; view?: ExecutionView;
  evidence: {path:string}[];
  observations: {path:string;content:string;truncated:boolean;omitted?:boolean}[];
  reviewScope?: {kind:string;currentOrderId:string;stageGate:string;acceptedOrders:{id:string;owner:string}[];pendingOrders:WorkOrder[]};
  suppliedCheckIds: string[]; prompt: string;
}
function fixture(t: TestContext) {
  const root=mkdtempSync(join(tmpdir(),'jionglehe-v22-adapter-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const workspace=new ArtifactWorkspace(join(root,'workspace'));
  workspace.write('validation-brief.md','Offline controller gate fixture; not a domain correctness score.');
  const calls:Request[]=[]; const validations:{scope:string;content:string}[]=[];
  const verify:ArtifactVerifier=async request=>{
    const content=workspace.list().some(f=>f.path==='booking-v1.mjs') ? workspace.read('booking-v1.mjs') : '';
    validations.push({scope:request.scope!,content});
    const passed=Boolean(content)&&!content.includes('BROKEN');
    return {verifierId:'mock-controller-gate',passed,checks:[{id:'mock-core',passed,message:'Implement the public booking contract'}],
      artifacts:workspace.list(),elapsedMs:0,evidenceFile:join(request.outputDirectory,'mock-evidence.json')};
  };
  const context=(stageId:string, hook?:(r:Request)=>unknown):StageContext=>({stage:{id:stageId,title:stageId,prompt:'Offline fixture'},
    agents:ids.map(id=>({id,systemPrompt:`Offline ${id}`,capabilities:[]})),history:[],workspace,
    askHuman:async()=> 'Controlled fixture clarification',
    async execute(agent,prompt,view){
      const encoded=/\nJIONGLEHE_V22_REQUEST\n([^\n]+)\nEND_JIONGLEHE_V22_REQUEST/u.exec(prompt)?.[1];assert.ok(encoded);
      const r:Request={...JSON.parse(encoded),agent,view,prompt};calls.push(r);
      let reply=hook?.(r);
      if(reply&&typeof reply==='object'&&'status' in reply)return reply as Awaited<ReturnType<StageContext['execute']>>;
      if(reply===undefined){
        if(r.mode==='plan')reply={summary:'Four original roles',orders};
        if(r.mode==='help')reply={advice:'Check the documented booking boundary'};
        if(r.mode==='review')reply={verdict:'accept',reason:'Fixture evidence inspected',helpAssessments:[]};
        if(r.mode==='work'){
          const path=r.order.owner==='dev'?(stageId==='task-1'?'booking-v1.mjs':'usage-v2.mjs')
            :r.order.owner==='release'?(stageId==='task-1'?'booking-usage.md':'usage.md'):r.writablePaths[0]!;
          workspace.write(path,stageId==='task-1'&&r.order.owner==='dev'?'// MOCK controller gate only':`# MOCK ${r.order.id}\nThis is a scripted controller plumbing artifact; independent task correctness is not scored.`);
          reply={action:'done',summary:'Actual fixture artifact',evidence:[path],lesson:'Check evidence before acceptance'};
        }
      }
      return {taskId:`invoke-${calls.length}`,agentId:agent,status:'success',answer:typeof reply==='string'?reply:JSON.stringify(reply),elapsedMs:0,usage:{...emptyUsage(),modelCalls:1}};
    }});
  const board=(stage:string)=>JSON.parse(readFileSync(join(root,'jionglehe-v22',stage,'board.json'),'utf8'));
  return {root,workspace,calls,validations,verify,context,board};
}


test('v2.2 controller diagnoses identical rejected bytes once and original owner repairs before review', async t => {
  const f = fixture(t);
  await createJiongleHeV22Adapter({verify:f.verify}).runStage(f.context('task-1', r => {
    if (r.mode === 'help') {
      assert.notEqual(r.agent, 'dev');
      assert.notEqual(r.agent, 'qa');
      assert.equal(f.calls.filter(c => c.mode === 'work').length, 2);
      return {advice:'MOCK diagnosis: replace BROKEN in booking-v1.mjs'};
    }
    if (r.mode === 'work' && r.order.owner === 'dev' && r.attempt <= 2) {
      f.workspace.write('booking-v1.mjs','BROKEN');
      return {action:'done',summary:'Claimed fixed, but bytes unchanged',evidence:['booking-v1.mjs']};
    }
    if (r.mode === 'work' && r.order.owner === 'dev' && r.attempt === 3) {
      assert.match(r.feedback,/bytes and failure checks are unchanged/);
      assert.match(r.feedback,/Controller-assigned peer diagnosis/);
      assert.equal(r.draftHashes[0]!.sha256,f.workspace.list().find(file=>file.path==='booking-v1.mjs')!.sha256);
    }
    return undefined;
  }));
  const b=f.board('task-1');
  assert.equal(b.state,'validated');
  assert.equal(b.decisions.filter((d:{type:string})=>d.type==='repair.diagnosis-started').length,1);
  assert.equal(f.calls.filter(r=>r.mode==='help').length,1);
  assert.equal(b.accepted.find((a:{order:WorkOrder})=>a.order.owner==='dev').order.reviewer,'qa');
});

test('v2.2 changing rejected bytes does not trigger identical-candidate diagnosis and cannot pass', async t => {
  const f=fixture(t);
  await assert.rejects(createJiongleHeV22Adapter({verify:f.verify}).runStage(f.context('task-1',r=>{
    if(r.mode==='work'&&r.order.owner==='dev'){
      f.workspace.write('booking-v1.mjs','BROKEN-'+r.attempt);
      return {action:'done',summary:'Changed but still incorrect',evidence:['booking-v1.mjs']};
    }
    return undefined;
  })),/work turn limit/);
  assert.equal(f.calls.filter(r=>r.mode==='help').length,0);
  assert.equal(f.board('task-1').accepted.length,0);
});

test('v2.2 wrong peer advice remains bounded and independently rejected', async t => {
  const f=fixture(t);
  await assert.rejects(createJiongleHeV22Adapter({verify:f.verify}).runStage(f.context('task-1',r=>{
    if(r.mode==='help') return {advice:'MOCK incorrect: leave the BROKEN module unchanged'};
    if(r.mode==='work'&&r.order.owner==='dev'){
      f.workspace.write('booking-v1.mjs','BROKEN');
      return {action:'done',summary:'Unfounded success',evidence:['booking-v1.mjs']};
    }
    return undefined;
  })),/work turn limit/);
  assert.equal(f.calls.filter(r=>r.mode==='help').length,1);
  assert.equal(f.board('task-1').state,'failed');
  assert.equal(f.board('task-1').accepted.length,0);
});

test('v2.2 control arm and budget boundary prevent automatic diagnosis', async t => {
  for(const options of [{autoPeerDiagnosis:false},{maxModelCalls:3}]){
    const f=fixture(t);
    await assert.rejects(createJiongleHeV22Adapter({...options,verify:f.verify}).runStage(f.context('task-1',r=>{
      if(r.mode==='work'&&r.order.owner==='dev'){
        f.workspace.write('booking-v1.mjs','BROKEN');
        return {action:'done',summary:'Still wrong',evidence:['booking-v1.mjs']};
      }
      return undefined;
    })),/work turn limit/);
    assert.equal(f.calls.filter(r=>r.mode==='help').length,0);
  }
});

test('v2.2 successful normal path performs no diagnosis and publishes only verified evidence',async t=>{
  const f=fixture(t);
  const output=await createJiongleHeV22Adapter({verify:f.verify}).runStage(f.context('task-1'));
  assert.equal(f.calls.filter(r=>r.mode==='help').length,0);
  assert.equal(f.calls.length,9);
  assert.doesNotMatch(output.answer,/Actual fixture artifact|Fixture evidence inspected/);
  assert.match(output.answer,/booking-v1.mjs/);
});

test('v2.2 changed validation inputs prevent a stale identical-rejection trigger', async t => {
  const f=fixture(t);
  await assert.rejects(createJiongleHeV22Adapter({verify:f.verify}).runStage(f.context('task-1',r=>{
    if(r.mode==='work'&&r.order.owner==='dev'){
      f.workspace.write('booking-v1.mjs','BROKEN');
      f.workspace.write('external-input.txt','Changed external input '+r.attempt);
      return {action:'done',summary:'Still incorrect under changed inputs',evidence:['booking-v1.mjs']};
    }
    return undefined;
  })),/work turn limit/);
  assert.equal(f.calls.filter(r=>r.mode==='help').length,0);
  assert.equal(f.board('task-1').accepted.length,0);
});

test('v2.2 contradictory provenance is returned to its original author before peer acceptance', async t => {
  const f=fixture(t);
  await createJiongleHeV22Adapter({verify:f.verify}).runStage(f.context('task-1',r=>{
    if(r.mode==='work'&&r.order.owner==='qa'&&r.attempt===1){
      assert.ok(r.suppliedCheckIds.length);
      const path=r.writablePaths[0]!;
      f.workspace.write(path,'Controller-supplied check IDs were not provided to this order.');
      return {action:'done',summary:'Wrong metadata',evidence:[path]};
    }
    if(r.mode==='work'&&r.order.owner==='qa'&&r.attempt===2) assert.match(r.feedback,/check-id-denial/);
    return undefined;
  }));
  assert.equal(f.calls.filter(r=>r.mode==='work'&&r.order.owner==='qa').length,2);
  assert.equal(f.board('task-1').state,'validated');
  assert.equal(f.board('task-1').decisions.filter((d:{type:string})=>d.type==='work.metadata-rejected').length,1);
});
