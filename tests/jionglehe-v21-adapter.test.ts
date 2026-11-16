import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test, { type TestContext } from 'node:test';
import { emptyUsage } from '../src/core/contracts.js';
import type { StageContext, ExecutionView } from '../src/scenarios/contracts.js';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import type { WorkOrder } from '../src/strategies/jionglehe/protocol.js';
import { createJiongleHeV21Adapter } from '../src/strategies/jionglehe/v21/adapter.js';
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
  memory: unknown[]; assistance: {helper:string}[]; view?: ExecutionView;
  evidence: {path:string}[];
  observations: {path:string;content:string;truncated:boolean;omitted?:boolean}[];
  reviewScope?: {kind:string;currentOrderId:string;stageGate:string;acceptedOrders:{id:string;owner:string}[];pendingOrders:WorkOrder[]};
  suppliedCheckIds: string[]; prompt: string;
}
function fixture(t: TestContext) {
  const root=mkdtempSync(join(tmpdir(),'jionglehe-v21-adapter-'));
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
      const encoded=/\nJIONGLEHE_V21_REQUEST\n([^\n]+)\nEND_JIONGLEHE_V21_REQUEST/u.exec(prompt)?.[1];assert.ok(encoded);
      const r:Request={...JSON.parse(encoded),agent,view,prompt};calls.push(r);
      let reply=hook?.(r);
      if(reply&&typeof reply==='object'&&'status' in reply)return reply as Awaited<ReturnType<StageContext['execute']>>;
      if(reply===undefined){
        if(r.mode==='plan')reply={summary:'Four original roles',orders};
        if(r.mode==='help')reply={advice:'Check the documented booking boundary'};
        if(r.mode==='review')reply={verdict:'accept',reason:'Fixture evidence inspected',helpAssessments:[]};
        if(r.mode==='work'){
          const path=r.order.owner==='dev'?(stageId==='task-1'?'booking-v1.mjs':'usage-v2.mjs')
            :r.order.owner==='release'?(stageId==='task-1'?'booking-usage.md':'usage.md'):`${stageId}-${r.order.id}.md`;
          workspace.write(path,stageId==='task-1'&&r.order.owner==='dev'?'// MOCK controller gate only':`# MOCK ${r.order.id}\nThis is a scripted controller plumbing artifact; independent task correctness is not scored.`);
          reply={action:'done',summary:'Actual fixture artifact',evidence:[path],lesson:'Check evidence before acceptance'};
        }
      }
      return {taskId:`invoke-${calls.length}`,agentId:agent,status:'success',answer:typeof reply==='string'?reply:JSON.stringify(reply),elapsedMs:0,usage:{...emptyUsage(),modelCalls:1}};
    }});
  const board=(stage:string)=>JSON.parse(readFileSync(join(root,'jionglehe-v21',stage,'board.json'),'utf8'));
  return {root,workspace,calls,validations,verify,context,board};
}

test('v2.1 independent rejection goes to the original owner before peer acceptance and stage memory',async t=>{
  const f=fixture(t);const adapter=createJiongleHeV21Adapter({verify:f.verify});
  await adapter.runStage(f.context('task-1',r=>{
    if(r.mode==='work'&&r.order.owner==='dev'&&r.attempt===1){f.workspace.write('booking-v1.mjs','BROKEN');return{action:'done',summary:'Bad candidate',evidence:['booking-v1.mjs']};}
    if(r.mode==='work'&&r.order.owner==='dev'&&r.attempt===2)assert.match(r.feedback,/mock-core/);
    return undefined;
  }));
  const review=f.calls.findIndex(r=>r.mode==='review');
  assert.equal(f.calls.slice(0,review).filter(r=>r.mode==='work'&&r.order.owner==='dev').length,2);
  assert.equal(f.board('task-1').state,'validated');
  assert.equal(f.board('task-1').accepted.length,4);
  assert.ok(f.validations.some(v=>v.content==='BROKEN'));
  const before=f.workspace.list().find(x=>x.path==='booking-v1.mjs')!.sha256;
  await adapter.runStage(f.context('task-2',r=>{if(r.mode==='work')assert.equal(r.memory.length,1);return undefined;}));
  assert.equal(f.workspace.list().find(x=>x.path==='booking-v1.mjs')!.sha256,before);
  assert.equal(f.board('task-2').state,'validated');
});

test('peer review sees current-order scope and future release responsibility without waiving real candidate errors',async t=>{
  const f=fixture(t);let realRevisions=0;
  const planned=orders.map(order=>order.owner==='dev'?{...order,goal:'Deliver booking-v1.mjs only',acceptance:'Booking module satisfies its public API'}
    :order.owner==='release'?{...order,goal:'Write booking-usage.md after the module and audits',acceptance:'Runnable usage and limitations are delivered'}:order);
  await createJiongleHeV21Adapter({verify:f.verify}).runStage(f.context('task-1',r=>{
    if(r.mode==='plan'){
      assert.match(r.prompt,/numeric inputs in setup statements inside executable fences; expected outputs must be checked with assertions/);
      assert.match(r.prompt,/Do not require all numeric inputs to be inside assertions/);
      return{summary:'Separate module ownership from later release documentation',orders:planned};
    }
    if(r.mode==='work'&&r.order.owner==='dev'&&r.attempt===1){
      f.workspace.write('booking-v1.mjs','// MOCK module with a real peer inspection issue: PEER-DEFECT');
      return{action:'done',summary:'Candidate requires peer inspection',evidence:['booking-v1.mjs']};
    }
    if(r.mode==='work'&&r.order.owner==='dev'&&r.attempt===2)assert.match(r.feedback,/actual module inspection issue/);
    if(r.mode==='work'&&r.order.owner==='qa'){
      assert.deepEqual(r.suppliedCheckIds,['mock-core']);
      assert.match(r.prompt,/"suppliedCheckIds":\["mock-core"\]/);
      assert.match(r.prompt,/Never guess a check name/);
    }
    if(r.mode==='review'){
      assert.ok(r.reviewScope);assert.equal(r.reviewScope.kind,'work-order');assert.equal(r.reviewScope.currentOrderId,r.order.id);
      assert.equal(r.reviewScope.stageGate,'after-all-work-orders');
      assert.ok(!r.reviewScope.pendingOrders.some(order=>order.id===r.order.id));
      assert.equal(r.observations[0]?.path,r.evidence[0]?.path,'Current candidate preview precedes canonical context');
      if(r.order.owner==='dev'){
        assert.deepEqual(r.suppliedCheckIds,['mock-core']);
        assert.equal(f.workspace.list().some(file=>file.path==='booking-usage.md'),false,'Future release has not delivered usage yet');
        assert.ok(r.reviewScope.pendingOrders.some(order=>order.owner==='release'&&order.goal.includes('booking-usage.md')));
        assert.deepEqual(r.reviewScope.acceptedOrders,[]);
        if(f.workspace.read('booking-v1.mjs').includes('PEER-DEFECT')){
          realRevisions++;return{verdict:'revise',reason:'Fix the actual module inspection issue; later release documentation is separately assigned',helpAssessments:[]};
        }
        return{verdict:'accept',reason:'Current module requirement is satisfied; the later release order owns usage',helpAssessments:[]};
      }
      if(r.order.owner==='qa')assert.ok(r.reviewScope.acceptedOrders.some(order=>order.owner==='dev'));
    }
    return undefined;
  }));
  assert.equal(realRevisions,1);assert.equal(f.calls.filter(r=>r.mode==='work'&&r.order.owner==='dev').length,2);
  assert.equal(f.board('task-1').state,'validated');assert.equal(f.board('task-1').accepted.length,4);
  assert.equal(f.board('task-1').decisions.filter((event:{type:string})=>event.type==='review.revise').length,1);
});

test('preview exhaustion explicitly marks selected files omitted rather than silently hiding their missing content',async t=>{
  const f=fixture(t);const adapter=createJiongleHeV21Adapter({verify:f.verify});
  await adapter.runStage(f.context('task-1',r=>{
    if(r.mode==='work'&&(r.order.owner==='dev'||r.order.owner==='release')){
      const path=r.order.owner==='dev'?'booking-v1.mjs':'booking-usage.md';
      f.workspace.write(path,'x'.repeat(9000));
      return{action:'done',summary:'Large MOCK context fixture, not semantic validation',evidence:[path]};
    }
    return undefined;
  }));
  f.workspace.write('usage.md','x'.repeat(9000));f.workspace.write('usage-v2.mjs','x'.repeat(9000));
  await adapter.runStage(f.context('task-2',r=>{
    if(r.mode==='plan'){
      const omitted=r.observations.find(item=>item.omitted===true);
      assert.ok(omitted);assert.equal(omitted.content,'');assert.equal(omitted.truncated,true);
      assert.ok(r.observations.reduce((count,item)=>count+Array.from(item.content).length,0)<=20000);
    }
    return undefined;
  }));
  assert.equal(f.board('task-2').state,'validated');
});

test('known execution exhaustion resumes draft files once without losing failed call usage',async t=>{
  const f=fixture(t);const adapter=createJiongleHeV21Adapter({verify:f.verify});let failed=false;
  await adapter.runStage(f.context('task-1',r=>{
    if(r.mode==='work'&&r.order.owner==='dev'&&!failed){failed=true;f.workspace.write('draft.md','Checkpoint');return{taskId:'failed-6',agentId:r.agent,status:'failed',answer:'',error:'Model call limit reached (6)',elapsedMs:5,usage:{...emptyUsage(),modelCalls:6}};}
    if(r.recoveryContext){assert.match(r.recoveryContext.error,/limit/);assert.ok(r.view?.artifactPaths.includes('draft.md'));}
    return undefined;
  }));
  assert.equal(f.board('task-1').recoveries['work-dev'],1);
  const returned=f.board('task-1').decisions.filter((d:{type:string})=>d.type==='model.returned');
  assert.equal(returned.reduce((n:number,d:{detail:{usage:{modelCalls:number}}})=>n+d.detail.usage.modelCalls,0),15);
});

test('unknown/authentication errors and cancellation cannot be recovered or commit memory',async t=>{
  for(const kind of ['unknown','auth','auth-contains-limit','cancel']){
    const f=fixture(t);const adapter=createJiongleHeV21Adapter({verify:f.verify});const controller=new AbortController();
    const context=f.context('task-1',r=>{if(r.mode==='work'){if(kind==='unknown')throw Error('Usage unknown');if(kind==='cancel')controller.abort();return{taskId:'failed',agentId:r.agent,status:'failed',answer:'',error:kind==='auth'?'401 Unauthorized':kind==='auth-contains-limit'?'401 Unauthorized: Model call limit reached (6)':'Model call limit reached (6)',elapsedMs:0,usage:{...emptyUsage(),modelCalls:1}};}return undefined;});
    await assert.rejects(adapter.runStage({...context,signal:controller.signal}));
    assert.equal(f.calls.filter(r=>r.mode==='work').length,1);
    assert.deepEqual(f.board('task-1').recoveries,{});
    const before=f.calls.length;await assert.rejects(adapter.runStage(f.context('task-2')),/not validated/);assert.equal(f.calls.length,before);
  }
});

test('a work order has one shared recovery and at most four rejected candidate rounds',async t=>{
  const f=fixture(t);
  await assert.rejects(createJiongleHeV21Adapter({verify:f.verify}).runStage(f.context('task-1',r=>{
    if(r.mode==='work')return{taskId:'failed',agentId:r.agent,status:'failed',answer:'',error:'Model output token limit reached before completion',elapsedMs:0,usage:{...emptyUsage(),modelCalls:1}};
    return undefined;
  })),/execution failed/);
  assert.equal(f.calls.filter(r=>r.mode==='work').length,2);
  const g=fixture(t);
  await assert.rejects(createJiongleHeV21Adapter({verify:g.verify}).runStage(g.context('task-1',r=>{
    if(r.mode==='work'){g.workspace.write('booking-v1.mjs','BROKEN');return{action:'done',summary:'Still invalid',evidence:['booking-v1.mjs']};}return undefined;
  })),/work turn limit/);
  assert.equal(g.calls.filter(r=>r.mode==='work').length,4);
  assert.equal(g.calls.filter(r=>r.mode==='review').length,0);
  assert.equal(g.board('task-1').accepted.length,0);
});

test('format repair is shared across a work order and cannot reset after verification rejection',async t=>{
  const f=fixture(t);
  await assert.rejects(createJiongleHeV21Adapter({verify:f.verify}).runStage(f.context('task-1',r=>{
    if(r.mode==='work'){
      if(!r.repairContext)return{action:'done',summary:'Missing evidence',evidence:[]};
      if(r.attempt===1){f.workspace.write('booking-v1.mjs','BROKEN');return{action:'done',summary:'Invalid domain candidate',evidence:['booking-v1.mjs']};}
    }return undefined;
  })),/at least one evidence path/);
  assert.equal(f.calls.filter(r=>r.repairContext).length,1);
});

test('all three existing switches retain observable v2.1 control paths with validated cooperation',async t=>{
  for(const enabled of [true,false]){
    const f=fixture(t);const adapter=createJiongleHeV21Adapter({verify:f.verify,dynamicPlan:enabled,scopedContext:enabled,cooperationRouting:enabled});
    const hook=(r:Request):unknown=>{
      if(r.mode==='work'&&r.order.id==='work-dev'&&r.attempt===1)return{action:'help',summary:'Need boundary help',evidence:[],to:r.stageId==='task-1'?'release':'auto',question:'How do booking boundaries work?'};
      if(r.mode==='help'&&r.stageId==='task-2')assert.equal(r.agent,enabled?'release':'lead');
      if(r.mode==='review'&&r.order.owner==='dev')return{verdict:'accept',reason:'Useful applied advice',helpAssessments:[{helper:r.assistance[0]!.helper,outcome:'useful',reason:'Advice supported the boundary check'}]};
      if(enabled&&r.stageId==='task-1'&&r.mode==='work'&&r.order.id==='work-qa'&&r.attempt===1)return{action:'context',summary:'Need inputs',evidence:[],query:'booking'};
      if(enabled&&r.stageId==='task-1'&&r.mode==='work'&&r.order.id==='work-lead'&&r.attempt===1)return{action:'replan',summary:'Need prerequisite note',reason:'Remaining release handoff needs preparation',evidence:[]};
      if(r.mode==='replan')return{summary:'Insert prerequisite while preserving accepted code',orders:r.pending.map(o=>o.id==='work-lead'?{...o,dependsOn:['prerequisite']}:o).concat({id:'prerequisite',owner:'qa',reviewer:'release',goal:'Prepare booking note',acceptance:'Note exists',dependsOn:['work-qa']})};
      return undefined;
    };
    await adapter.runStage(f.context('task-1',hook));await adapter.runStage(f.context('task-2',hook));
    const events=f.board('task-1').decisions.map((d:{type:string})=>d.type);
    assert.equal(events.filter((e:string)=>e==='plan.revised').length,enabled?1:0);
    assert.equal(events.filter((e:string)=>e==='context.requested').length,enabled?1:0);
    assert.ok(f.calls.every(r=>enabled?Boolean(r.view):r.view===undefined));
  }
});

test('changed accepted evidence and a failed stage gate cannot become committed experience',async t=>{
  const f=fixture(t);
  const verifier:ArtifactVerifier=async r=>{const result=await f.verify(r);if(r.scope==='stage')return{...result,passed:false,checks:[{id:'stage-failure',passed:false,message:'Public stage requirement violated'}]};return result;};
  await assert.rejects(createJiongleHeV21Adapter({verify:verifier}).runStage(f.context('task-1')),/work turn limit/);
  assert.equal(f.board('task-1').state,'failed');
  const g=fixture(t);
  await assert.rejects(createJiongleHeV21Adapter({verify:g.verify}).runStage(g.context('task-1',r=>{
    if(r.mode==='work'&&r.order.owner==='qa')g.workspace.write('booking-v1.mjs','Tampered accepted code');return undefined;
  })),/Accepted evidence changed/);
});

test('required documents are checked before any owner can freeze a defective draft',async t=>{
  const f=fixture(t);const adapter=createJiongleHeV21Adapter({verify:f.verify});
  await adapter.runStage(f.context('task-1',r=>{
    if(r.mode==='work'&&r.order.owner==='dev'&&r.attempt===1){
      f.workspace.write('booking-v1.mjs','// MOCK controller gate only');f.workspace.write('booking-usage.md','Too short');
      return{action:'done',summary:'Draft with incomplete usage',evidence:['booking-v1.mjs']};
    }
    if(r.mode==='work'&&r.order.owner==='dev'&&r.attempt===2){assert.match(r.feedback,/documentation.booking-usage.md/);f.workspace.write('booking-usage.md','# MOCK usage\nThis is a substantive offline fixture document, not a capability result.');}
    return undefined;
  }));
  assert.equal(f.calls.filter(r=>r.mode==='work'&&r.order.owner==='dev').length,2);
  assert.equal(f.board('task-1').state,'validated');
});

test('all prior accepted artifacts stay protected and public stage failure invalidates session experience',async t=>{
  const f=fixture(t);const adapter=createJiongleHeV21Adapter({verify:f.verify});
  await adapter.runStage(f.context('task-1'));
  await adapter.runStage(f.context('task-2',r=>{assert.ok(r.protectedPaths.includes('task-1-work-qa.md'));return undefined;}));
  const g=fixture(t);const other=createJiongleHeV21Adapter({verify:g.verify});
  await other.runStage(g.context('task-1'));
  const before=g.calls.length;
  await assert.rejects(other.runStage({...g.context('task-2'),history:[{sequence:1,stageId:'task-1',role:'submission',text:'[failed] Artifact snapshot failed'}]}),/not validated/);
  assert.equal(g.calls.length,before);assert.equal(g.board('task-1').state,'invalidated');
});

test('citing only another role or original input is not meaningful completed work',async t=>{
  const f=fixture(t);
  await assert.rejects(createJiongleHeV21Adapter({verify:f.verify}).runStage(f.context('task-1',r=>r.mode==='work'
    ?{action:'done',summary:'Read the original input',evidence:['validation-brief.md']}:undefined)),/work turn limit/);
  assert.equal(f.board('task-1').accepted.length,0);
  assert.equal(f.calls.filter(r=>r.mode==='review').length,0);
});

test('release can finish a handoff in a new owned artifact without editing already accepted usage',async t=>{
  const f=fixture(t);let usageHash='';
  await createJiongleHeV21Adapter({verify:f.verify}).runStage(f.context('task-1',r=>{
    if(r.mode==='work'&&r.order.owner==='dev'){
      f.workspace.write('booking-v1.mjs','// MOCK controller gate only');
      f.workspace.write('booking-usage.md','# MOCK immutable usage\nThis fixture describes the API and limitations; no capability score is claimed.');
      usageHash=f.workspace.list().find(file=>file.path==='booking-usage.md')!.sha256;
      return{action:'done',summary:'Code and initial usage delivered',evidence:['booking-v1.mjs','booking-usage.md']};
    }
    if(r.mode==='work'&&r.order.owner==='release'){
      if(r.attempt===1)return{action:'done',summary:'Reviewed existing usage',evidence:['booking-usage.md']};
      const feedback=JSON.parse(r.feedback);assert.equal(typeof feedback.suggestedPath,'string');
      f.workspace.write(feedback.suggestedPath,'# MOCK release verification\nInspected the accepted API, package instructions and limitations without changing the original usage.');
      return{action:'done',summary:'New release handoff evidence',evidence:[feedback.suggestedPath,'booking-usage.md']};
    }
    return undefined;
  }));
  assert.equal(f.board('task-1').state,'validated');
  assert.equal(f.workspace.list().find(file=>file.path==='booking-usage.md')!.sha256,usageHash);
  assert.equal(f.calls.filter(r=>r.mode==='work'&&r.order.owner==='release').length,2);
});

test('a recorded done-with-reason failure is repaired once using concrete action-specific diagnostics',async t=>{
  const f=fixture(t);
  await createJiongleHeV21Adapter({verify:f.verify}).runStage(f.context('task-1',r=>{
    if(r.mode==='work'&&r.order.owner==='dev'){
      if(!r.repairContext){f.workspace.write('booking-v1.mjs','// MOCK controller gate only');return{action:'done',summary:'Code exists',evidence:['booking-v1.mjs'],reason:'Wrong field from real failure'};}
      assert.match(r.repairContext.validationError,/Remove unexpected fields for done: reason/);
      assert.match(r.repairContext.validationError,/Allowed keys: action, summary, evidence, lesson/);
      return{action:'done',summary:'Code exists; correct fields only',evidence:['booking-v1.mjs']};
    }return undefined;
  }));
  assert.equal(f.calls.filter(r=>r.repairContext).length,1);
  assert.equal(f.board('task-1').state,'validated');
});

test('a rejected owner-written usage draft remains editable until a real independent gate accepts its correction',async t=>{
  const f=fixture(t);
  const reference=(name:string)=>readFileSync(`examples/jionglehe-v21-offline-fixtures/${name}`,'utf8');
  const booking=reference('booking-reference.mjs'), usage=reference('usage-reference.mjs');
  const bookingDocs=reference('booking-usage-reference.md'), usageDocs=reference('usage-reference.md');
  const badUsageDocs=usageDocs.replace('reservedMinutes: 120','reservedMinutes: 135');
  assert.notEqual(badUsageDocs,usageDocs);
  const gates:{stage:string;scope:string;passed:boolean;failed:string[]}[]=[];
  const verify:ArtifactVerifier=async request=>{
    const result=await verifyArtifacts(request);
    gates.push({stage:request.stageId,scope:request.scope!,passed:result.passed,failed:result.checks.filter(check=>!check.passed).map(check=>check.id)});
    return result;
  };
  const adapter=createJiongleHeV21Adapter({verify});
  const hook=(r:Request):unknown=>{
    if(r.mode==='review')assert.deepEqual(r.editableDraftPaths,[],'Review mode never grants editable paths');
    if(r.mode!=='work')return undefined;
    if(r.stageId==='task-2'){
      for(const path of ['booking-v1.mjs','booking-usage.md']){
        assert.ok(r.protectedPaths.includes(path));assert.ok(!r.editableDraftPaths.includes(path));
      }
    }
    if(r.order.owner==='dev'){
      const path=r.stageId==='task-1'?'booking-v1.mjs':'usage-v2.mjs';
      f.workspace.write(path,r.stageId==='task-1'?booking:usage);
      return{action:'done',summary:'Synthetic offline reference module, not a live model result',evidence:[path]};
    }
    if(r.order.owner==='release'){
      const path=r.stageId==='task-1'?'booking-usage.md':'usage.md';
      if(r.stageId==='task-2'&&r.attempt===2){
        assert.ok(r.editableDraftPaths.includes(path),'Existing failed own draft must stay editable');
        assert.ok(!r.protectedPaths.includes(path),'Rejected canonical usage must not be declared accepted');
        assert.ok(r.protectedPaths.includes('usage-v2.mjs'),'Previously accepted statistics code stays protected');
        const feedback=JSON.parse(r.feedback);
        assert.equal(feedback.acceptanceState,'not-accepted');
        assert.ok(feedback.editableDraftPaths.includes(path));
        assert.ok(!feedback.protectedPaths.includes(path));
        assert.match(feedback.nextAction,/Use write_artifact to correct/);
        assert.ok(feedback.failures.some((failure:{id:string})=>failure.id.startsWith('documentation.usage.md')));
      }
      const content=r.stageId==='task-1'?bookingDocs:r.attempt===1?badUsageDocs:usageDocs;
      f.workspace.write(path,content);
      return{action:'done',summary:'Synthetic standalone usage assertions; controller independently executes them',evidence:[path]};
    }
    return undefined;
  };
  await adapter.runStage(f.context('task-1',hook));
  const stageOne=f.workspace.list().filter(file=>['booking-v1.mjs','booking-usage.md'].includes(file.path));
  await adapter.runStage(f.context('task-2',hook));
  assert.equal(f.board('task-2').state,'validated');
  assert.equal(f.calls.filter(r=>r.stageId==='task-2'&&r.mode==='work'&&r.order.owner==='release').length,2);
  assert.ok(gates.some(gate=>gate.stage==='task-2'&&gate.scope==='stage'&&!gate.passed&&gate.failed.some(id=>id.startsWith('documentation.usage.md'))));
  assert.ok(gates.filter(gate=>gate.stage==='task-2'&&gate.scope==='stage'&&gate.passed).length>=1);
  assert.equal(f.workspace.read('usage.md'),usageDocs);
  for(const baseline of stageOne)assert.equal(f.workspace.list().find(file=>file.path===baseline.path)?.sha256,baseline.sha256);
});
