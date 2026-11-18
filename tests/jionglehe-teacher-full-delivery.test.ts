import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import test, { type TestContext } from 'node:test';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import type { TeacherAcceptanceResult } from '../src/strategies/jionglehe/teacher-full/acceptance.js';
import type { TeacherFullFreeze } from '../src/strategies/jionglehe/teacher-full/budget.js';
import { commitTeacherDeliverables, createGitDeliveryBroker, exportTeacherDeliverables, teacherSnapshotSha256,
  type AcceptedDeliveryStage, type DeliveryGitRunner } from '../src/strategies/jionglehe/teacher-full/delivery.js';
import { currentRequirements, type TeacherScenarioId } from '../src/strategies/jionglehe/teacher-full/requirements.js';
import { AgentToolEvidence } from '../src/strategies/jionglehe/teacher-full/runtime.js';

// All Agent commits, acceptance results and remote Git commands below are MOCK plumbing.
// No paid model calls, real teacher grading, network requests or actual pushes occur.
const encoded = (value: unknown) => JSON.stringify(value,null,2)+'\n';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const originalRoles: Record<TeacherScenarioId,string[]> = {
  software:['lead','dev','qa','release'],newsroom:['chief_editor','reporter','fact_checker','editor'],fund:['fund_manager','research','risk','marketing'],
};
const freeze: TeacherFullFreeze = { candidateCommit:'a'.repeat(40), executionSha256:'b'.repeat(64),configurationSha256:'c'.repeat(64),
  taskPackSha256:'d'.repeat(64),modelConfigurationSha256:'e'.repeat(64),acceptanceSha256:'f'.repeat(64) };
class MockPrivateGit {
  files = new Map<string,string>();
  commands: readonly string[][] = [];
  commitExit = 0;
  dirty = '';
  async exportFiles(paths: readonly string[]) { return paths.map(path=>{
    const content=this.files.get(path);if(content===undefined)throw new Error('MOCK missing private file');
    return {path,content,bytes:Buffer.byteLength(content),sha256:hash(content)};
  }); }
  result(stdout='',exitCode=0) { return {exitCode,stdout,stderr:'',timedOut:false,truncated:false,argv:[],elapsedMs:0}; }
  async gitCommit(_message:string) { return this.result(this.commitExit?'nothing to commit':'MOCK committed',this.commitExit); }
  async execute(args:readonly string[]) {
    this.commands=[...this.commands,[...args]];
    return this.result(args[1]==='rev-parse'?'1'.repeat(40)+'\n':args[1]==='status'?this.dirty:'');
  }
}
function base(t:TestContext) {
  const root=mkdtempSync(join(tmpdir(),'teacher-delivery-mock-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return root;
}
async function stageFixture(root:string,scenarioId:TeacherScenarioId,stageId:string) {
  const directory=join(root,scenarioId,stageId);
  const workspace=new ArtifactWorkspace(join(directory,'workspace'));
  workspace.write('artifact.md',`MOCK exact Agent bytes for ${scenarioId}/${stageId}\n`);
  const peer=new MockPrivateGit();peer.files.set('artifact.md',workspace.read('artifact.md'));
  const brokerRoot=join(directory,'delivery');
  const broker=createGitDeliveryBroker({root:brokerRoot,workspace,manager:{createAgent:async()=>peer},agentIds:originalRoles[scenarioId],
    scenarioId,attemptId:`mock-${scenarioId}`,phase:'final',suiteId:'mock-suite'});
  const agentId=originalRoles[scenarioId][0]!;
  const scope={stageId,taskId:stageId+'-4',orderId:'work-final'};
  const args={paths:['artifact.md'],message:'MOCK deliver exact accepted source'};
  const tool=broker.tools(agentId,scope)[0]!;
  const result=await tool.execute('mock-actual-pi-call',args);
  const details=result.details as {requestId:string;requestSha256:string};
  const receiptDirectory=join(directory,'receipts');
  const evidence=new AgentToolEvidence(receiptDirectory);
  const receipt=evidence.add({agentId,...scope,mode:'work',toolName:'request_github_delivery',arguments:args,result});
  workspace.write('auxiliary.txt','MOCK supporting audit evidence, deliberately not queued');
  const artifacts=workspace.list();const snapshotSha256=teacherSnapshotSha256(artifacts);
  const acceptance:TeacherAcceptanceResult={passed:true,status:'passed',checks:currentRequirements(scenarioId,stageId).map(requirement=>({
    snapshotSha256,id:requirement.id,status:'passed',evidence:['artifact.md'],message:'MOCK fixture only; not an actual teacher grade'})),
    requiredDeliveryPaths:['artifact.md'],artifacts,missingAgentTestActions:[],evidenceFile:join(directory,'audit','attempts','mock-audit','result.json'),source:'independent-audit',auditId:'mock-audit',snapshotSha256,auditWaitMs:0};
  mkdirSync(join(directory,'audit','attempts','mock-audit'),{recursive:true});
  mkdirSync(join(directory,'audit','requests'),{recursive:true});
  const audit=encoded({schemaVersion:1,id:'mock-audit',scenarioId,stageId,snapshotSha256,requireDeliveryManifest:true,artifacts,receipts:[receipt],receiptSha256:hash(encoded([receipt]))});
  const auditPath=join(directory,'audit','requests','mock-audit.json');writeFileSync(auditPath,audit);writeFileSync(auditPath+'.sha256',hash(audit)+'\n');
  mkdirSync(join(directory,'audit','replies'),{recursive:true});
  writeFileSync(join(directory,'audit','replies','mock-audit.json'),encoded({schemaVersion:1,id:'mock-audit',requestSha256:hash(audit),snapshotSha256,checks:acceptance.checks.map(check=>({...check,snapshotSha256})),requiredDeliveryPaths:['artifact.md']}));
  writeFileSync(acceptance.evidenceFile,encoded(acceptance));
  const stage:AcceptedDeliveryStage={scenarioId,stageId,snapshotRoot:workspace.root,snapshotSha256,acceptance,
    receipts:[receipt],receiptDirectory,requests:[{brokerRoot,requestId:details.requestId,requestSha256:details.requestSha256}]};
  return {stage,workspace,peer,broker,tool,result,details,receipt};
}
async function suiteFixture(t:TestContext) {
  const root=base(t);const stages:Awaited<ReturnType<typeof stageFixture>>[]=[];
  for(const scenario of ['software','newsroom','fund'] as const)for(const stage of ['task-1','task-2'])stages.push(await stageFixture(root,scenario,stage));
  const options={repositoryRoot:join(root,'repository'),suiteId:'mock-suite',freeze,stages:stages.map(value=>value.stage)};
  return {root,stages,options};
}

test('MOCK request returns pending-not-pushed and gracefully verifies an existing real-shaped private HEAD',async t=>{
  const root=base(t);const f=await stageFixture(root,'software','task-1');
  f.peer.commitExit=1;
  const again=await f.tool.execute('mock-second-call',{paths:['artifact.md'],message:'MOCK already committed delivery'});
  const details=again.details as {status:string;privateCommitCreated:boolean;privateCommit:string;message:string};
  assert.equal(details.status,'pending-not-pushed');assert.equal(details.privateCommitCreated,false);
  assert.equal(details.privateCommit,'1'.repeat(40));assert.match(details.message,/No GitHub push/);
  assert.equal(f.broker.pending().length,2);
  assert(!f.peer.commands.some(args=>args.includes('push')));
});

test('MOCK six independent stage snapshots export unchanged selected bytes and bounded provenance only',async t=>{
  const f=await suiteFixture(t);const result=exportTeacherDeliverables(f.options);
  assert.equal(result.files.length,7);
  for(const stage of f.stages)assert.equal(readFileSync(join(result.directory,stage.stage.scenarioId,stage.stage.stageId,'artifact.md'),'utf8'),stage.workspace.read('artifact.md'));
  const provenance=JSON.parse(readFileSync(result.provenanceFile,'utf8'));
  assert.equal(provenance.status,'exported-not-pushed');assert.equal(provenance.stages.length,6);
  assert.equal(provenance.files[0].privateCommit,'1'.repeat(40));
  assert(!readFileSync(result.provenanceFile,'utf8').includes('MOCK fixture only'));
  assert.throws(()=>exportTeacherDeliverables(f.options),/fresh directory/);
});

test('MOCK export rejects missing stages, altered queue SHA and altered frozen source bytes',async t=>{
  const f=await suiteFixture(t);
  assert.throws(()=>exportTeacherDeliverables({...f.options,stages:f.options.stages.slice(1)}),/all six/);
  const first=f.stages[0]!;const reference=first.stage.requests[0]!;
  const queuePath=join(reference.brokerRoot,'requests',reference.requestId+'.json');
  const original=readFileSync(queuePath,'utf8');writeFileSync(queuePath,original+' ');
  assert.throws(()=>exportTeacherDeliverables(f.options),/request SHA changed/);
  writeFileSync(queuePath,original);
  first.workspace.write('artifact.md','MOCK changed after acceptance');
  assert.throws(()=>exportTeacherDeliverables(f.options),/snapshot SHA changed/);
});

test('MOCK exported request must match actual runtime caller and immutable receipt, not host assertion',async t=>{
  const f=await suiteFixture(t);const first=f.stages[0]!;
  first.stage.receipts=[{...first.receipt,agentId:'dev'}];
  assert.throws(()=>exportTeacherDeliverables(f.options),/actual matching system-Agent tool receipt/);
  first.stage.receipts=[first.receipt];
  writeFileSync(join(first.stage.receiptDirectory,first.receipt.id+'.json'),encoded({...first.receipt,arguments:{paths:[],message:'changed'}}));
  assert.throws(()=>exportTeacherDeliverables(f.options),/tool receipt changed/);
});

test('MOCK no dev request or incomplete independent acceptance can export a final suite',async t=>{
  const f=await suiteFixture(t);const first=f.stages[0]!;
  first.stage.acceptance.source='agent-prerequisites';
  assert.throws(()=>exportTeacherDeliverables(f.options),/independently passed/);
  first.stage.acceptance.source='independent-audit';
  const reference=first.stage.requests[0]!;const path=join(reference.brokerRoot,'requests',reference.requestId+'.json');
  const request=JSON.parse(readFileSync(path,'utf8'));request.phase='dev';const bytes=encoded(request);
  writeFileSync(path,bytes);writeFileSync(path+'.sha256',hash(bytes)+'\n');
  first.stage.requests=[{...reference,requestSha256:hash(bytes)}];
  assert.throws(()=>exportTeacherDeliverables(f.options),/accepted final suite and stage/);
});

test('MOCK delivery refuses private conversations, binary text, secrets and unpublished/private mismatches',async t=>{
  const root=base(t);const f=await stageFixture(root,'fund','task-2');
  for(const [path,text] of [['transcript.json','{}'],['binary.txt','text\0binary'],['key.txt','sk-'+'x'.repeat(40)]] as const){
    f.workspace.write(path,text);f.peer.files.set(path,text);
    await assert.rejects(f.tool.execute('mock-invalid-'+path,{paths:[path],message:'MOCK invalid candidate'}),/private conversations|binary\/control/);
  }
  await assert.rejects(f.tool.execute('mock-unpublished',{paths:['missing.md'],message:'MOCK missing'}),/already be published/);
  f.peer.files.set('artifact.md','MOCK private differs');
  await assert.rejects(f.tool.execute('mock-mismatch',{paths:['artifact.md'],message:'MOCK mismatch'}),/match the exact/);
});

test('MOCK controlled Git is argv-only origin/JiongleHe and never reports an injected push as real',async t=>{
  const f=await suiteFixture(t);const exported=exportTeacherDeliverables(f.options);
  const commands:string[][]=[];let head=freeze.candidateCommit;
  const origin='https://github.com/Example/Existing.git';
  const runGit:DeliveryGitRunner=async args=>{
    commands.push([...args]);
    let stdout='';
    if(args[0]==='rev-parse')stdout=args[1]==='--show-toplevel'?f.options.repositoryRoot:head;
    if(args[0]==='branch')stdout='JiongleHe';
    if(args[0]==='remote')stdout=origin;
    if(args[0]==='status')stdout='?? '+exported.relativeDirectory+'/provenance.json';
    if(args[0]==='commit')head='2'.repeat(40);
    if(args[0]==='ls-tree')stdout=exported.files.map(file=>{
      const bytes=readFileSync(join(exported.directory,...file.path.split('/')));
      const blob=createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
      return `100644 blob ${blob}\t${exported.relativeDirectory}/${file.path}\0`;
    }).join('');
    return {stdout,stderr:''};
  };
  const result=await commitTeacherDeliverables({repositoryRoot:f.options.repositoryRoot,exportDirectory:exported.directory,
    expectedExportSha256:exported.sha256,expectedOriginUrl:origin,message:'MOCK controlled delivery',push:true,mock:{protocol:'mock-plumbing',runGit}});
  assert.equal(result.status,'mock-plumbing');assert.equal(result.pushed,false);
  assert.deepEqual(commands.at(-1),['push','origin','HEAD:refs/heads/JiongleHe']);
  assert(commands.some(args=>args[0]==='add'&&args[1]==='--'&&args[2]===exported.relativeDirectory));
  assert(!commands.some(args=>args.includes('--force')||args.includes('--all')));
  head=freeze.candidateCommit;
  await assert.rejects(commitTeacherDeliverables({repositoryRoot:f.options.repositoryRoot,exportDirectory:exported.directory,
    expectedExportSha256:exported.sha256,expectedOriginUrl:origin,message:'MOCK reject missing Git blobs',push:false,
    mock:{protocol:'mock-plumbing',runGit:async(args,cwd)=>args[0]==='ls-tree'?{stdout:'',stderr:''}:runGit(args,cwd)}}),/exact exported file bytes/);
});

test('MOCK Git refuses another branch, unrelated changes, changed output and altered frozen HEAD',async t=>{
  const f=await suiteFixture(t);const exported=exportTeacherDeliverables(f.options);const origin='https://github.com/Example/Existing.git';
  const options={repositoryRoot:f.options.repositoryRoot,exportDirectory:exported.directory,expectedExportSha256:exported.sha256,expectedOriginUrl:origin,message:'MOCK delivery',push:false};
  let branch='main';let status='';let head=freeze.candidateCommit;
  const runGit:DeliveryGitRunner=async args=>({stdout:args[0]==='rev-parse'?(args[1]==='--show-toplevel'?f.options.repositoryRoot:head)
    :args[0]==='branch'?branch:args[0]==='remote'?origin:args[0]==='status'?status:'',stderr:''});
  await assert.rejects(commitTeacherDeliverables({...options,mock:{protocol:'mock-plumbing',runGit}}),/branch differs/);
  branch='JiongleHe';status='?? unrelated.md';
  await assert.rejects(commitTeacherDeliverables({...options,mock:{protocol:'mock-plumbing',runGit}}),/Unrelated/);
  status='?? '+exported.relativeDirectory+'/provenance.json';head='3'.repeat(40);
  await assert.rejects(commitTeacherDeliverables({...options,mock:{protocol:'mock-plumbing',runGit}}),/frozen final candidate/);
  status='R  '+exported.relativeDirectory+'/new-name.md\0unrelated-original.md\0';
  await assert.rejects(commitTeacherDeliverables({...options,mock:{protocol:'mock-plumbing',runGit}}),/Unrelated/);
  status='R  '+exported.relativeDirectory+'/new-name.md\0'+exported.relativeDirectory+'/old-name.md\0';
  await assert.rejects(commitTeacherDeliverables({...options,mock:{protocol:'mock-plumbing',runGit}}),/frozen final candidate/);
  writeFileSync(join(exported.directory,'software','task-1','artifact.md'),'MOCK modified');
  await assert.rejects(commitTeacherDeliverables({...options,mock:{protocol:'mock-plumbing',runGit}}),/Export changed/);
});

test('MOCK final export rejects a missing or tampered independent delivery manifest', async t => {
  const f=await suiteFixture(t); const stage=f.options.stages[0]!;
  const replyPath=join(stage.acceptance.evidenceFile,'..','..','..','replies','mock-audit.json');
  const reply=JSON.parse(readFileSync(replyPath,'utf8'));
  delete reply.requiredDeliveryPaths; writeFileSync(replyPath,encoded(reply));
  assert.throws(()=>exportTeacherDeliverables(f.options),/manifest or reply changed/);
  reply.requiredDeliveryPaths=['unreviewed-dependency.js'];writeFileSync(replyPath,encoded(reply));
  assert.throws(()=>exportTeacherDeliverables(f.options),/manifest or reply changed/);
});

test('MOCK audited dependency omitted from Agent queues blocks all export writes', async t => {
  const f=await suiteFixture(t);const stage=f.options.stages[0]!;
  const replyPath=join(stage.acceptance.evidenceFile,'..','..','..','replies','mock-audit.json');
  const reply=JSON.parse(readFileSync(replyPath,'utf8'));
  stage.acceptance.requiredDeliveryPaths=['artifact.md','auxiliary.txt'];
  reply.requiredDeliveryPaths=stage.acceptance.requiredDeliveryPaths;
  writeFileSync(replyPath,encoded(reply));writeFileSync(stage.acceptance.evidenceFile,encoded(stage.acceptance));
  assert.throws(()=>exportTeacherDeliverables(f.options),/not covered by actual queued/);
});

// Offline broker protocol tests only; these do not establish teacher task correctness.
async function acceptedFixture(t:TestContext) {
  const root=mkdtempSync(join(tmpdir(),'accepted-broker-mock-'));
  t.after(()=>{assert.ok(resolve(root).startsWith(resolve(tmpdir())+sep+'accepted-broker-mock-'));rmSync(root,{recursive:true,force:true});});
  const workspace=new ArtifactWorkspace(join(root,'public'));workspace.write('one.md','MOCK one');workspace.write('two.md','MOCK two');
  const peer=new MockPrivateGit();for(const f of workspace.list())peer.files.set(f.path,workspace.read(f.path));
  let commits=0;peer.gitCommit=async()=>{commits++;return peer.result('MOCK committed');};
  const options={root:join(root,'queue'),workspace,manager:{createAgent:async()=>peer},agentIds:originalRoles.software,scenarioId:'software' as const,attemptId:'mock-attempt',phase:'dev' as const};
  const broker=createGitDeliveryBroker(options);
  const scope={stageId:'task-1',taskId:'task-1-3',orderId:'work-one',acceptedDelivery:{acceptanceId:'actual-event-mock',originalTaskId:'task-1-2',artifacts:workspace.list().map(f=>({...f,owner:'dev',version:1,publicationId:'mock-publication-'+f.path}))}};
  return {root,options,broker,scope,peer,commits:()=>commits};
}
test('accepted broker reuses verified lost acknowledgement across new task and invocation with one side effect',async t=>{
  const f=await acceptedFixture(t);const first=await f.broker.request('dev',f.scope,['one.md','two.md'],'MOCK commit','invocation-one');
  const restarted=createGitDeliveryBroker(f.options);const scope={...f.scope,taskId:'task-1-99'};
  assert.equal(restarted.reconcile('dev',scope).status,'exact-confirmed');
  const next=await restarted.request('dev',scope,['two.md','one.md'],'MOCK retry','invocation-two');
  assert.equal(next.requestId,first.requestId);assert.equal(f.commits(),1);
});
test('accepted broker rejects partial sets before Git and serializes competing callers',async t=>{
  const f=await acceptedFixture(t);
  await assert.rejects(f.broker.request('dev',f.scope,['one.md'],'MOCK partial','partial'),/entire approved/);assert.equal(f.commits(),0);
  const other=createGitDeliveryBroker(f.options);
  const results=await Promise.allSettled([f.broker.request('dev',f.scope,['one.md','two.md'],'MOCK full','a'),other.request('dev',f.scope,['one.md','two.md'],'MOCK full','b')]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(f.commits(),1);
});
test('accepted broker differentiates acceptance occurrences and publication versions despite identical bytes',async t=>{
  const f=await acceptedFixture(t);await f.broker.request('dev',f.scope,['one.md','two.md'],'MOCK first','a');
  const changed={...f.scope,acceptedDelivery:{...f.scope.acceptedDelivery,acceptanceId:'different-real-event-mock',artifacts:f.scope.acceptedDelivery.artifacts.map(a=>({...a,version:2}))}};
  assert.equal(f.broker.reconcile('dev',changed).status,'absent-safe');
  await f.broker.request('dev',changed,['one.md','two.md'],'MOCK second','b');assert.equal(f.commits(),2);
});
test('accepted broker missing sidecar or incomplete operation is ambiguous and never recommits',async t=>{
  const f=await acceptedFixture(t);const result=await f.broker.request('dev',f.scope,['one.md','two.md'],'MOCK first','a');
  const sidecar=join(f.options.root,'requests',result.requestId+'.json.sha256');rmSync(sidecar);
  assert.equal(f.broker.reconcile('dev',f.scope).status,'ambiguous');
  await assert.rejects(f.broker.request('dev',f.scope,['one.md','two.md'],'MOCK retry','b'),/consistent verified/);assert.equal(f.commits(),1);
  writeFileSync(sidecar,'corrupt');assert.equal(f.broker.reconcile('dev',f.scope).status,'ambiguous');
  rmSync(join(f.options.root,'requests',result.requestId+'.json'));assert.equal(f.broker.reconcile('dev',f.scope).status,'ambiguous');
});

test('accepted broker private read mismatch stays retryable until a real commit is attempted',async t=>{
  const f=await acceptedFixture(t);f.peer.files.set('one.md','MOCK changed private bytes');
  await assert.rejects(f.broker.request('dev',f.scope,['one.md','two.md'],'MOCK mismatch','a'),/Private Git source/);
  assert.equal(f.commits(),0);assert.equal(f.broker.reconcile('dev',f.scope).status,'absent-safe');
  f.peer.files.set('one.md','MOCK one');
  await f.broker.request('dev',f.scope,['one.md','two.md'],'MOCK corrected','b');assert.equal(f.commits(),1);
});
test('accepted broker orphan request with missing journal is ambiguous and cannot recommit',async t=>{
  const f=await acceptedFixture(t);const result=await f.broker.request('dev',f.scope,['one.md','two.md'],'MOCK first','a');
  rmSync(join(f.options.root,'accepted-operations',result.requestId.slice('accepted-'.length)+'.json'));
  assert.equal(f.broker.reconcile('dev',f.scope).status,'ambiguous');
  await assert.rejects(f.broker.request('dev',f.scope,['one.md','two.md'],'MOCK retry','b'),/without its operation journal/);
  assert.equal(f.commits(),1);
});
