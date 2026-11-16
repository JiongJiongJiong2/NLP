import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseConfig, readJson } from '../src/config.js';
import { loadScenarioPack } from '../src/scenarios/pack.js';
import { runScenario } from '../src/scenarios/runner.js';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import type { WorkOrder } from '../src/strategies/jionglehe/protocol.js';
import { createJiongleHeV22Adapter, type V22Checkpoint } from '../src/strategies/jionglehe/v22/adapter.js';
import { createJiongleHeV22Runtime } from '../src/strategies/jionglehe/v22/runtime.js';
import { createJiongleHeV22DemoStream } from '../src/strategies/jionglehe/v22/demo-stream.js';
import type { V22CheckpointManifest } from '../src/strategies/jionglehe/v22/checkpoints.js';
import { createV22SoftwareScenario, validateV22Run } from '../examples/jionglehe-v22-run.js';
import { runV22OfflineDemo } from '../examples/jionglehe-v22-demo.js';

test('offline run validator checks actual two-stage submission and detects replaced handoff prose', async t => {
  const directory=mkdtempSync(join(tmpdir(),'v22-run-check-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const result=await runV22OfflineDemo({outputDir:directory});
  const validation=await validateV22Run(result.directory,result.report,'dev','runner-independent-check');
  assert.equal(validation.passed,true,JSON.stringify(validation.stages.map(stage=>({state:stage.state,handoff:stage.handoffMatchesRecordedEvidence,failed:stage.independent.checks.filter(c=>!c.passed)}))));
  assert.deepEqual([validation.completedRoleWork,validation.roleWorkDenominator,validation.publicQuality],[8,8,'pending']);
  const altered=structuredClone(result.report);altered.stages[1]!.answer+='\nUnverified arbitrary model claim.';
  const rejected=await validateV22Run(result.directory,altered,'dev','runner-handoff-rejection');
  assert.equal(rejected.passed,false);assert.equal(rejected.stages[1]!.handoffMatchesRecordedEvidence,false);
});

test('paired runner validates only a synthetic repair suffix and real owner patch after helper, not a fresh workflow',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'v22-paired-runner-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const materials=new ArtifactWorkspace(join(directory,'prefix'));
  materials.write('validation-brief.md',readFileSync('benchmarks/jionglehe-v21/materials/validation-brief.md','utf8'));
  materials.write('booking-v1.mjs',readFileSync('examples/jionglehe-v21-offline-fixtures/booking-reference.mjs','utf8'));
  materials.write('booking-usage.md',readFileSync('examples/jionglehe-v21-offline-fixtures/booking-usage-reference.md','utf8').replace("assert.equal(first.id, 'booking-1');","assert.equal(first.id, 'booking-999');"));
  materials.write('qa.md','MOCK independent edge-case inspection; synthetic offline accepted-prefix note.');
  materials.write('lead.md','MOCK integration inspection; synthetic offline accepted-prefix note.');
  const owners=['dev','qa','lead','release'];
  const orders:WorkOrder[]=owners.map((owner,i)=>({id:`work-${owner}`,owner,reviewer:owners[(i+1)%4]!,goal:`Deliver ${owner} evidence`,acceptance:'Required artifact and independent checks',dependsOn:i?[`work-${owners[i-1]}`]:[]}));
  const paths:Record<string,string>={dev:'booking-v1.mjs',qa:'qa.md',lead:'lead.md',release:'booking-usage.md'};
  const checkpoint:V22Checkpoint={stageId:'task-1',order:orders[3]!,attemptsUsed:2,stalled:true,
    ownFiles:Object.fromEntries(owners.map(owner=>[owner,[paths[owner]!]])),accepted:orders.slice(0,3).map(order=>({order,summary:'MOCK accepted prefix',reason:'Offline prefix only',evidence:materials.list().filter(file=>file.path===paths[order.owner])}))};
  const manifest:V22CheckpointManifest={schemaVersion:1,id:'a5-stalled',caseId:'final-a',checkpoint,artifacts:materials.list(),initialFailureIds:['documentation.booking-usage.md.example-1.execution'],
    source:{runId:'mock-equivalent-not-authentic-A5',taskId:'synthetic-prefix',cutoffSequence:0,eventSha256:'0'.repeat(64),boardSha256:'0'.repeat(64),verifierSha256:'0'.repeat(64),targetWriteHashes:[],prefixSha256:'0'.repeat(64)}};
  const config=parseConfig(readJson('configs/mock.json'),{});config.maxTasks=40;config.maxModelCalls=6;config.runtime.maxTurns=6;config.outputDir=join(directory,'runs');
  const {pack,hash}=loadScenarioPack('benchmarks/mid-test/pack.json');const scenario=createV22SoftwareScenario(pack.scenarios.find(s=>s.id==='software')!);scenario.stages=scenario.stages.slice(0,1);
  const result=await runScenario(config,scenario,createJiongleHeV22Adapter({caseId:'final-a',maxModelCalls:6,checkpoint}),{systemId:'offline-paired-suffix',packId:pack.id,packVersion:pack.version,packSha256:hash,
    informationCutoff:'2026-11-16',protocol:'mock-plumbing',materials:materials.root,human:async()=>{throw new Error('No human fixture');},
    runtimeFactory:tools=>createJiongleHeV22Runtime(config.runtime,tools,createJiongleHeV22DemoStream())});
  const validation=await validateV22Run(result.directory,result.report,'final-a','suffix-independent-check',manifest);
  assert.equal(validation.passed,true,JSON.stringify(validation.stages));assert.equal(validation.recoveryWitness,true);assert.equal(validation.notEndToEnd,true);assert.equal(validation.roleWorkDenominator,null);
  assert.equal(result.report.usage.modelCalls,4);assert.equal(existsSync(join(result.directory,'jionglehe-v22/task-1/memory.json')),false);
});
