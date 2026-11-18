import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { SessionReport } from '../src/scenarios/contracts.js';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import type { TeacherAcceptanceResult } from '../src/strategies/jionglehe/teacher-full/acceptance.js';
import { TEACHER_FULL_AUTHORIZATION_REF, TeacherFullBudgetLedger, type TeacherFullFreeze } from '../src/strategies/jionglehe/teacher-full/budget.js';
import { teacherSnapshotSha256 } from '../src/strategies/jionglehe/teacher-full/delivery.js';
import { buildTeacherSuiteReport, writeTeacherSuiteReport } from '../src/strategies/jionglehe/teacher-full/report.js';
import { currentRequirements, type TeacherScenarioId } from '../src/strategies/jionglehe/teacher-full/requirements.js';
import { AgentToolEvidence } from '../src/strategies/jionglehe/teacher-full/runtime.js';

// Synthetic evidence fixtures verify report plumbing and tamper detection only.
// No fixture is an actual teacher result, task answer, model call or real task test.
const encoded=(value:unknown)=>JSON.stringify(value,null,2)+'\n';
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const freeze:TeacherFullFreeze={candidateCommit:'a'.repeat(40),executionSha256:'b'.repeat(64),configurationSha256:'c'.repeat(64),taskPackSha256:'d'.repeat(64),modelConfigurationSha256:'e'.repeat(64),acceptanceSha256:'f'.repeat(64)};
const roles:Record<TeacherScenarioId,string[]>={software:['lead','dev','qa','release'],newsroom:['chief_editor','reporter','fact_checker','editor'],fund:['fund_manager','research','risk','marketing']};
const usage=(modelCalls:number)=>({modelCalls,inputTokens:modelCalls,outputTokens:modelCalls,totalTokens:2*modelCalls,toolCalls:modelCalls});
function fixture(t:TestContext){
  const root=mkdtempSync(join(tmpdir(),'teacher-suite-report-mock-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const ledger=TeacherFullBudgetLedger.initialize(join(root,'budget.json'),TEACHER_FULL_AUTHORIZATION_REF);
  ledger.beginFinalSuite({suiteId:'fixture-suite',freeze});
  const directories:Record<string,string>={};
  function add(scenarioId:TeacherScenarioId,attemptId:string=scenarioId,options:{mock?:boolean;unknown?:boolean;passed?:boolean}={}){
    const directory=join(root,attemptId);directories[attemptId]=directory;mkdirSync(directory,{recursive:true});
    const runDirectory=join(directory,'runs','fixture-run');mkdirSync(runDirectory,{recursive:true});
    const evidence=new AgentToolEvidence(join(directory,'evidence'));
    const stages:SessionReport['stages']=[];const qualityStages:(TeacherAcceptanceResult&{stageId:string})[]=[];
    ledger.reserve({attemptId,phase:'final',scenarioId,suiteId:'fixture-suite',freeze,maxCalls:12});
    for(const stageId of ['task-1','task-2']){
      const auditId='audit-'+randomUUID();const auditRoot=join(directory,'audit');const resultRoot=join(auditRoot,'attempts',auditId);
      const workspace=new ArtifactWorkspace(join(resultRoot,'snapshot'));workspace.write('deliverable.md','SYNTHETIC FIXTURE; no teacher answer');
      const artifacts=workspace.list();const snapshotSha256=teacherSnapshotSha256(artifacts);
      const actor=scenarioId==='software'?'qa':scenarioId==='newsroom'?'fact_checker':'risk';
      const addReceipt=(toolName:string,details:object)=>evidence.add({agentId:actor,taskId:stageId+'-2',stageId,orderId:'accepted-'+actor,mode:'work',toolName,
        arguments:{privateArgument:'PRIVATE-TOOL-ARGUMENT'},result:{details,content:[{type:'text',text:'PRIVATE-ARBITRARY-STDOUT'}]}});
      if(scenarioId==='software'||scenarioId==='fund'&&stageId==='task-2')addReceipt('browser_run',{execution:'completed',agentId:actor,passed:true,assertions:1});
      if(scenarioId==='software'||scenarioId==='fund'&&stageId==='task-1')addReceipt('sandbox_exec',{exitCode:0,timedOut:false});
      if(scenarioId==='newsroom')addReceipt('fetch_source',{ok:true,text:'SYNTHETIC source fixture, not real research'});
      const receipts=evidence.records().filter(receipt=>receipt.stageId===stageId);
      const checks=currentRequirements(scenarioId,stageId).map((requirement,index)=>({id:requirement.id,status:options.passed===false&&index===0?'failed' as const:'passed' as const,evidence:['deliverable.md','receipt:'+receipts[0]!.id],message:'SYNTHETIC fixture check',snapshotSha256}));
      const accepted=roles[scenarioId].map(owner=>({order:{id:'accepted-'+owner,owner,reviewer:roles[scenarioId].find(id=>id!==owner)!},evidence:artifacts}));
      const request={requireDeliveryManifest:true,schemaVersion:1,id:auditId,scenarioId,stageId,requirements:currentRequirements(scenarioId,stageId),snapshotRoot:workspace.root,snapshotSha256,artifacts,
        agentMatrix:{schemaVersion:1,scenarioId,stageId,author:actor,checks},receipts,receiptSha256:hash(encoded(receipts)),accepted,instructions:'SYNTHETIC audit fixture'};
      const requestText=encoded(request);mkdirSync(join(auditRoot,'requests'),{recursive:true});mkdirSync(join(auditRoot,'replies'),{recursive:true});
      writeFileSync(join(auditRoot,'requests',auditId+'.json'),requestText);writeFileSync(join(auditRoot,'requests',auditId+'.json.sha256'),hash(requestText)+'\n');
      writeFileSync(join(auditRoot,'replies',auditId+'.json'),encoded({requiredDeliveryPaths:['deliverable.md'],schemaVersion:1,id:auditId,requestSha256:hash(requestText),snapshotSha256,checks,reviewer:'SYNTHETIC fixture auditor',reviewedAt:'2026-11-18T00:00:00Z'}));
      const acceptance:TeacherAcceptanceResult={requiredDeliveryPaths:['deliverable.md'],passed:options.passed!==false,status:options.passed===false?'failed':'passed',checks,artifacts,missingAgentTestActions:[],evidenceFile:join(resultRoot,'result.json'),source:'independent-audit',auditId,snapshotSha256,auditWaitMs:100};
      writeFileSync(acceptance.evidenceFile,encoded(acceptance));qualityStages.push({...acceptance,stageId});
      stages.push({stageId,execution:options.passed===false?'failed':'completed',answer:'PRIVATE-TASK-ANSWER',artifacts,snapshot:'unused-fixture-snapshot',usage:usage(3),elapsedMs:450,humanWaitMs:50,quality:'pending'});
      const boardRoot=join(directory,'controller',stageId);mkdirSync(boardRoot,{recursive:true});
      writeFileSync(join(boardRoot,'board.json'),encoded({state:'validated',accepted:accepted.map(work=>({...work,summary:'PRIVATE-ACCEPTED-SUMMARY'})),pending:[],
        decisions:[{type:'plan.created',detail:{plan:{orders:[...accepted.map(work=>work.order),{id:'superseded',owner:actor,reviewer:roles[scenarioId][0]}]}}},
          {type:'model.returned',detail:{raw:'PRIVATE-MODEL-REPLY'}}]}));
    }
    const budget=ledger.settle(attemptId,{modelCalls:6,usageComplete:!options.unknown,passed:!options.mock&&!options.unknown&&options.passed!==false,runDirectory});
    const report:SessionReport={schemaVersion:1,kind:'scenario-session',runId:'fixture-run',systemId:'fixture-system',adapterId:'fixture-adapter',packId:'fixture-pack',packVersion:'1',packSha256:freeze.taskPackSha256,
      scenarioId,provider:options.mock?'mock':'ust',model:'SYNTHETIC-fixture-model',protocol:options.mock?'mock-plumbing':'live-human',informationCutoff:'2026-11-18',startedAt:'2026-11-18T00:00:00Z',
      elapsedMs:1000,humanWaitMs:100,execution:options.passed===false?'failed':'completed',usage:usage(6),usageComplete:!options.unknown,stages};
    writeFileSync(join(runDirectory,'session-report.json'),encoded(report));
    const saved={schemaVersion:1,kind:'original-teacher-full-session',attemptId,phase:'final',scenarioId,suiteId:'fixture-suite',freeze,state:'settled',protocol:report.protocol,directory:runDirectory,
      quality:{passed:!options.mock&&!options.unknown&&options.passed!==false,status:options.passed===false?'failed':'passed',stages:qualityStages},budget,cleanupErrors:[]};
    writeFileSync(join(directory,'session-state.json'),encoded(saved));
    return {directory,runDirectory,report,saved,qualityStages,budget};
  }
  const build=()=>buildTeacherSuiteReport({suiteId:'fixture-suite',ledger:ledger.snapshot(),attemptDirectories:directories,secrets:['CONFIGURED-SECRET-123']});
  return {root,ledger,directories,add,build};
}

test('synthetic finalized suite report reconciles six audit-bound checks, costs, timing and known work outcomes',t=>{
  const f=fixture(t);for(const scenario of ['software','newsroom','fund'] as const)f.add(scenario);
  const result=f.build();
  assert.equal(result.validation,'passed');assert.equal(result.officialTeacherGrade,'not-recorded');
  assert.equal(result.metrics.independentlyPassedTasks,6);assert.equal(result.metrics.taskCompletionRate,1);
  assert.equal(result.metrics.observedModelCalls,18);assert.equal(result.metrics.chargedModelCalls,18);
  assert.equal(result.metrics.elapsedMs,3000);assert.equal(result.metrics.humanWaitMs,300);assert.equal(result.metrics.elapsedExcludingHumanWaitMs,2700);
  assert.equal(result.metrics.auditWaitMs,600);assert.equal(result.metrics.usageComplete,true);
  assert.equal(result.metrics.knownWorkOrders,30);assert.equal(result.metrics.peerAcceptedWorkOrders,24);assert.equal(result.metrics.supersededWorkOrders,6);
  assert.equal(result.metrics.globalRemainingCalls,1006);
  assert(result.evidence.some(item=>item.agentId==='qa'&&item.toolName==='browser_run'));
  assert(result.evidence.every(item=>item.path.startsWith('attempts/')&&/^[a-f0-9]{64}$/u.test(item.sha256)));
});

test('indexes actual private broker attachment bytes without publishing contents',t=>{
  const f=fixture(t);const run=f.add('software');
  const browser=join(run.directory,'browser');const research=join(run.directory,'research');
  mkdirSync(browser);mkdirSync(research);
  const name='browser-'+randomUUID()+'.png';
  const content='PRIVATE-BROKER-CONTENT';
  writeFileSync(join(browser,name),content);
  writeFileSync(join(research,'source-001-1234abcd.raw.txt'),content);
  writeFileSync(join(research,'private-answer.txt'),content);
  const report=f.build();
  assert.equal(report.evidence.find(item=>item.path.endsWith('/'+name))?.sha256,hash(content));
  assert.equal(report.evidence.filter(item=>item.kind==='source-attachment').length,1);
  assert(!encoded(report).includes(content));
  const files=writeTeacherSuiteReport(report,join(f.root,'export'));
  assert(readFileSync(files.markdownFile,'utf8').includes('npm run jionglehe:teacher -- --report-suite fixture-suite'));
});

test('MOCK and execution completion alone never become validated teacher task passes',t=>{
  const f=fixture(t);f.add('software','mock-software',{mock:true});
  const result=f.build();
  assert.equal(result.validation,'unverified');assert.equal(result.metrics.completedExecutions,2);
  assert.equal(result.metrics.independentlyPassedTasks,0);assert.equal(result.metrics.mockTasks,2);assert.equal(result.metrics.unverifiedTasks,6);
  assert(result.stages[0]!.failureReasons.some(reason=>reason.includes('MOCK')));
});

test('a fatal execution without an independent verdict remains unverified rather than becoming a task grade',t=>{
  const f=fixture(t);const s=f.add('software','crashed',{passed:false});
  const saved={...s.saved,quality:{passed:false,status:'unverified',stages:[]}};
  writeFileSync(join(s.directory,'session-state.json'),encoded(saved));
  const result=f.build();
  assert.equal(result.metrics.completedExecutions,0);assert.equal(result.metrics.failedTasks,0);
  assert.equal(result.metrics.independentlyPassedTasks,0);assert.equal(result.stages[0]!.execution,'failed');
  assert.equal(result.stages[0]!.validation,'unverified');
});

test('newer failed attempt is selected explicitly while all retry costs and earlier evidence remain visible',t=>{
  const f=fixture(t);f.add('software','first');f.add('software','retry',{passed:false});
  const result=f.build();
  assert.equal(result.attempts[0]!.selected,false);assert.equal(result.attempts[1]!.selected,true);
  assert(result.stages.filter(stage=>stage.scenarioId==='software').every(stage=>stage.attemptId==='retry'&&stage.validation==='failed'));
  assert.equal(result.metrics.observedModelCalls,12);assert.equal(result.metrics.chargedModelCalls,12);assert.equal(result.metrics.finalizedAttempts,2);
  assert.equal(result.metrics.independentlyPassedTasks,0);assert.equal(result.metrics.failedTasks,2);
});

test('unknown usage keeps full durable charge and never invents unobserved calls or missing task results',t=>{
  const f=fixture(t);f.add('fund','unknown-fund',{unknown:true});
  const result=f.build();
  assert.equal(result.metrics.observedModelCalls,6);assert.equal(result.metrics.chargedModelCalls,12);assert.equal(result.metrics.usageComplete,false);
  assert.equal(result.validation,'unverified');assert.equal(result.metrics.globalRemainingCalls,1012);
  assert.equal(result.stages.filter(stage=>stage.scenarioId!=='fund'&&stage.execution==='not-recorded').length,4);
  assert(result.attempts[0]!.failureReasons.some(reason=>reason.includes('incomplete')));
});

test('real performance-clock fractional milliseconds remain measured values',t=>{
  const f=fixture(t);const s=f.add('software');
  s.report.elapsedMs=1000.75;s.report.humanWaitMs=100.25;
  s.report.stages[0]!.elapsedMs=450.125;s.report.stages[0]!.humanWaitMs=50.0625;
  writeFileSync(join(s.runDirectory,'session-report.json'),encoded(s.report));
  const result=f.build();
  assert.equal(result.metrics.elapsedMs,1000.75);assert.equal(result.metrics.humanWaitMs,100.25);
  assert.equal(result.metrics.elapsedExcludingHumanWaitMs,900.5);assert.equal(result.stages[0]!.elapsedMs,450.125);
  assert.equal(result.metrics.timingComplete,true);
});

test('tampered frozen output, missing original checks and altered actual tool receipt prevent a validation claim',t=>{
  const f=fixture(t);const s=f.add('software');
  const auditId=s.qualityStages[0]!.auditId!;const snapshot=join(s.directory,'audit','attempts',auditId,'snapshot','deliverable.md');
  writeFileSync(snapshot,'changed after independent audit');
  let result=f.build();assert.equal(result.stages[0]!.validation,'unverified');
  assert(result.stages[0]!.failureReasons.some(reason=>reason.includes('hash differs')));
  writeFileSync(snapshot,'SYNTHETIC FIXTURE; no teacher answer');
  const saved=JSON.parse(readFileSync(join(s.directory,'session-state.json'),'utf8'));saved.quality.stages[0].checks.pop();
  writeFileSync(join(s.directory,'session-state.json'),encoded(saved));
  result=f.build();assert.equal(result.stages[0]!.validation,'unverified');assert(result.stages[0]!.checks.some(check=>check.recordedStatus==='missing'));
  writeFileSync(join(s.directory,'session-state.json'),encoded(s.saved));
  const receiptFile=result.evidence.find(item=>item.kind==='tool-receipt'&&item.stageId==='task-1')!;
  const path=join(s.directory,...receiptFile.path.split('/').slice(2));const receipt=JSON.parse(readFileSync(path,'utf8'));receipt.result.details.passed=false;writeFileSync(path,encoded(receipt));
  result=f.build();assert.equal(result.stages[0]!.validation,'unverified');
  assert(result.stages[0]!.failureReasons.some(reason=>reason.includes('missing or changed')));
});

test('public JSON/Markdown omit private contents and redact actionable failure details',t=>{
  const f=fixture(t);const s=f.add('newsroom');
  const saved={...s.saved,error:'Request failed '+s.directory+' CONFIGURED-SECRET-123 Bearer private-token sk-'+'z'.repeat(32)};
  writeFileSync(join(s.directory,'session-state.json'),encoded(saved));
  const report=f.build();const written=writeTeacherSuiteReport(report,join(f.root,'public-report'));
  const json=readFileSync(written.jsonFile,'utf8');const md=readFileSync(written.markdownFile,'utf8');
  for(const text of [json,md]){
    for(const privateText of ['CONFIGURED-SECRET-123','private-token','z'.repeat(32),'PRIVATE-TASK-ANSWER','PRIVATE-ACCEPTED-SUMMARY','PRIVATE-TOOL-ARGUMENT','PRIVATE-ARBITRARY-STDOUT','PRIVATE-MODEL-REPLY'])assert(!text.includes(privateText));
    assert(text.includes('[REDACTED]'));assert(text.includes('not-recorded')||text.includes('not recorded'));
    assert(!text.includes(s.directory));
  }
  assert.equal(written.sha256,hash(json));assert.equal(written.markdownSha256,hash(md));
  assert.throws(()=>writeTeacherSuiteReport(report,join(f.root,'public-report')),/fresh directory/);
});

test('reserved or missing finalized evidence is reported as unknown and source/ledger mismatch fails closed',t=>{
  const f=fixture(t);const s=f.add('software');
  delete f.directories.software;
  let result=f.build();assert.equal(result.metrics.independentlyPassedTasks,0);assert.equal(result.metrics.timingComplete,false);assert.equal(result.metrics.observedModelCalls,0);
  f.directories.software=s.directory;
  f.ledger.reserve({attemptId:'pending-news',phase:'final',scenarioId:'newsroom',suiteId:'fixture-suite',freeze,maxCalls:10});
  result=f.build();assert.equal(result.metrics.pendingAttempts,1);assert.equal(result.validation,'unverified');assert.equal(result.metrics.chargedModelCalls,16);
  const saved={...s.saved,freeze:{...freeze,configurationSha256:'0'.repeat(64)}};writeFileSync(join(s.directory,'session-state.json'),encoded(saved));
  result=f.build();assert.equal(result.attempts[0]!.execution,'not-recorded');assert(result.attempts[0]!.failureReasons.some(reason=>reason.includes('does not match')));
});

test('passed synthetic audit requires matching frozen delivery manifest while historical failures remain reportable',t=>{
  const f=fixture(t);const run=f.add('software');
  const stage=run.saved.quality.stages[0]!;
  const requestFile=join(run.directory,'audit','requests',stage.auditId+'.json');
  const replyFile=join(run.directory,'audit','replies',stage.auditId+'.json');
  const request=JSON.parse(readFileSync(requestFile,'utf8'));
  const reply=JSON.parse(readFileSync(replyFile,'utf8'));
  for(const paths of [undefined,[],['deliverable.md','deliverable.md'],['unknown.md']]){
    stage.requiredDeliveryPaths=paths;
    reply.requiredDeliveryPaths=paths;
    const {stageId:_,...stored}=stage;
    writeFileSync(stage.evidenceFile,encoded(stored));
    writeFileSync(join(run.directory,'session-state.json'),encoded(run.saved));
    writeFileSync(replyFile,encoded(reply));
    assert.equal(f.build().stages[0]!.validation,'unverified');
  }
  stage.requiredDeliveryPaths=['deliverable.md'];reply.requiredDeliveryPaths=['unknown.md'];
  const {stageId:_,...stored}=stage;
  writeFileSync(stage.evidenceFile,encoded(stored));
  writeFileSync(join(run.directory,'session-state.json'),encoded(run.saved));
  writeFileSync(replyFile,encoded(reply));
  assert.equal(f.build().stages[0]!.validation,'unverified');
  reply.requiredDeliveryPaths=['deliverable.md'];delete request.requireDeliveryManifest;
  writeFileSync(requestFile,encoded(request));writeFileSync(requestFile+'.sha256',hash(encoded(request))+'\n');
  reply.requestSha256=hash(encoded(request));writeFileSync(replyFile,encoded(reply));
  assert.equal(f.build().stages[0]!.validation,'unverified');
  const failed=f.add('newsroom','historical-failed',{passed:false});
  assert.equal(f.build().stages.find(s=>s.attemptId==='historical-failed')!.validation,'failed');
});
