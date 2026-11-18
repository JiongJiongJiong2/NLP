import { handoffScenario, HANDOFF_PACK_ID, HANDOFF_FIXTURE } from '../src/strategies/jionglehe/teacher-full/handoff-fixture.js';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import type { RunConfig } from '../src/core/contracts.js';
import { loadScenarioPack } from '../src/scenarios/pack.js';
import { TEACHER_FULL_AUTHORIZATION_REF, TeacherFullBudgetLedger } from '../src/strategies/jionglehe/teacher-full/budget.js';
import { HumanInbox, type HumanRecord } from '../src/strategies/jionglehe/teacher-full/human.js';
import { currentRequirements } from '../src/strategies/jionglehe/teacher-full/requirements.js';
import { createTeacherFullRuntime } from '../src/strategies/jionglehe/teacher-full/runtime.js';
import type { AgentSandbox } from '../src/strategies/jionglehe/teacher-full/sandbox.js';
import type { TeacherAcceptedWork } from '../src/strategies/jionglehe/teacher-full/adapter.js';
import { runTeacherFullSession, TeacherFullSessionError, type TeacherFullSessionDependencies, type TeacherFullSessionOptions } from '../src/strategies/jionglehe/teacher-full/session.js';

const loaded = loadScenarioPack('benchmarks/mid-test/pack.json');
const software = loaded.pack.scenarios.find(scenario => scenario.id === 'software')!;
const config: RunConfig = { name: 'MOCK session plumbing; no teacher score', runtime: { provider: 'mock', model: 'offline-fixture',
  maxTurns: 6, maxOutputTokens: 1000, timeoutMs: 3000, temperature: 0, contextWindow: 32000 },
  strategy: 'single', agents: [], maxTasks: 16, maxModelCalls: 64, outputDir: 'unused-by-session' };
const info = (path: string, content: string) => ({ path, bytes: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex') });
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'teacher-full-session-plumbing-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const ledger = TeacherFullBudgetLedger.initialize(join(root, 'budget.json'), TEACHER_FULL_AUTHORIZATION_REF);
  const stateRoot = join(root, 'attempt');
  const options: TeacherFullSessionOptions = { config: structuredClone(config), scenario: structuredClone(software),
    pack: { id: loaded.pack.id, version: loaded.pack.version, hash: loaded.hash }, attemptId: 'offline-session', phase: 'dev',
    ledger, maxCalls: 64, stateRoot, informationCutoff: '2026-11-18' };
  const events: string[] = [];
  const files = new Map<string, Map<string, string>>();
  const peers = new Map<string, AgentSandbox>();
  const dependencies: TeacherFullSessionDependencies = {
    createManager: () => ({ ensureReady: async () => ({ image: 'MOCK-no-image', imageId: 'sha256:' + 'a'.repeat(64), dockerVersion: 'MOCK' }),
      createAgent: async id => {
        if (peers.has(id)) return peers.get(id)!;
        events.push('create:' + id); const privateFiles = new Map<string, string>(); files.set(id, privateFiles);
        const peer = { id,
          listFiles: async () => [...privateFiles].map(([path, content]) => info(path, content)),
          writeFile: async (path: string, content: string) => { privateFiles.set(path, content); return info(path, content); },
          exportFiles: async (paths: string[]) => paths.map(path => {
            const content = privateFiles.get(path); if (content === undefined) throw new Error('Missing private MOCK file');
            return { ...info(path, content), content };
          }),
          importFiles: async (incoming: { path: string; content: string }[]) => incoming.map(file => {
            privateFiles.set(file.path, file.content); return info(file.path, file.content);
          }),
          deleteFile: async (path: string) => { privateFiles.delete(path); },
        } as unknown as AgentSandbox;
        peers.set(id, peer); return peer;
      }, listServices: () => [], destroy: async () => { events.push('docker-cleanup'); } }),
    createBrowser: () => ({ tools: () => [], close: async () => { events.push('browser-cleanup'); } }),
    createResearch: settings => { assert.equal(typeof settings.searchProvider, 'function'); assert.equal(settings.maxTextChars, 5000); return { tools: () => [] }; },
  };
  return { root, options, dependencies, events, files, peers, ledger, stateRoot };
}
function scriptedStream(contents: AssistantMessage['content'][]): StreamFn {
  let turn = 0;
  return model => {
    const content = contents[turn++]; assert.ok(content, 'Unexpected MOCK transport turn');
    const reason = content.some(part => part.type === 'toolCall') ? 'toolUse' : 'stop';
    const message: AssistantMessage = { role: 'assistant', content, api: model.api, provider: model.provider, model: model.id,
      stopReason: reason, timestamp: Date.now(), usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0,
        totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    const result = createAssistantMessageEventStream(); result.push({ type: 'start', partial: message });
    result.push({ type: 'done', reason, message }); result.end(); return result;
  };
}
const call = (name: string, args: Record<string, unknown>): AssistantMessage['content'] => [{ type: 'toolCall', id: 'mock-' + name, name, arguments: args }];

test('offline session connects original roles, two unchanged prompts, real Pi tool receipts and a durable human reply without claiming a teacher pass', async t => {
  const f = fixture(t); const original = structuredClone(f.options.scenario);
  // CLI invocation provenance may already exist in the attempt directory.
  const human = () => new HumanInbox(join(f.stateRoot, 'human'));
  const seenStages: string[] = []; const seenCalls: string[] = []; const audits: string[] = [];
  f.options.onProgress = event => {
    if (event.type === 'human-pending') human().answer((event.detail as HumanRecord).requestId, 'MOCK actual fixture human reply');
  };
  f.dependencies.createRuntime = (runtimeConfig, tools) => ({ execute: async (agent, task, context) => {
    const stage = task.id.startsWith('task-1-') ? 'task-1' : 'task-2';
    seenCalls.push(stage + ':' + agent.id);
    const path = `${stage}-${agent.id}.txt`;
    const transcript = [call('sandbox_write', { path, content: 'MOCK plumbing only: ' + path }),
      call('publish_artifacts', { paths: [path] }), [{ type: 'text' as const, text: 'MOCK fixture done' }]];
    return createTeacherFullRuntime(runtimeConfig, tools, scriptedStream(transcript)).execute(agent, task, context);
  } });
  f.dependencies.createAcceptance = () => ({ verifyStage: async input => {
    audits.push(input.stageId);
    assert.ok(input.receipts.some(receipt => receipt.agentId === 'qa' && receipt.toolName === 'publish_artifacts'));
    return { passed: false, status: 'unverified', checks: [], artifacts: input.workspace.list(),
      missingAgentTestActions: ['MOCK fixtures are not teacher task tests'], evidenceFile: 'MOCK', source: 'agent-prerequisites', auditWaitMs: 0 };
  } });
  f.dependencies.createAdapter = settings => ({ id: 'explicit-mock-session-adapter', runStage: async context => {
    seenStages.push(context.stage.prompt);
    if (context.stage.id === 'task-1') assert.equal(await context.askHuman('MOCK fixture question, not a task conclusion'), 'MOCK actual fixture human reply');
    for (const agent of context.agents) {
      const result = await context.execute(agent.id,
        `TEACHER_FULL_REQUEST\n${JSON.stringify({ mode: 'work', stageId: context.stage.id, order: { id: 'fixture-' + agent.id, owner: agent.id } })}\nEND_TEACHER_FULL_REQUEST`);
      assert.equal(result.status, 'success');
    }
    assert.equal(context.workspace.list().length, context.stage.id === 'task-1' ? 4 : 8);
    assert.ok(settings.evidence.records().every(receipt => receipt.error === undefined));
    await settings.verifyStage({ workspace: context.workspace, scenarioId: 'software', stageId: context.stage.id,
      requirements: currentRequirements('software', context.stage.id), receipts: settings.evidence.records().filter(receipt => receipt.stageId === context.stage.id), accepted: [] });
    return { answer: 'MOCK plumbing complete; no teacher correctness claim' };
  } });
  const result = await runTeacherFullSession(f.options, f.dependencies);
  assert.deepEqual(f.options.scenario, original);
  assert.deepEqual(seenStages, original.stages.map(stage => stage.prompt));
  assert.deepEqual(seenCalls, ['task-1', 'task-2'].flatMap(stage => original.agents.map(agent => stage + ':' + agent.id)));
  assert.equal(f.peers.size, 4);
  for (const [id, privateFiles] of f.files) {
    assert.deepEqual([...privateFiles.keys()].sort(), [`task-1-${id}.txt`, `task-2-${id}.txt`]);
  }
  assert.equal(result.report.execution, 'completed'); assert.equal(result.report.protocol, 'mock-plumbing');
  assert.equal(result.report.usage.modelCalls, 24); assert.equal(result.report.usageComplete, true);
  assert.equal(result.budget.modelCalls, 24); assert.equal(result.budget.status, 'settled'); assert.equal(result.budget.passed, false);
  assert.equal(result.quality.passed, false); assert.equal(result.quality.status, 'unverified'); assert.deepEqual(audits, ['task-1', 'task-2']);
  assert.equal(readdirSync(join(f.stateRoot, 'evidence')).filter(name => name.endsWith('.json')).length, 16);
  assert.deepEqual(f.events.slice(-2), ['browser-cleanup', 'docker-cleanup']);
  assert.equal(human().pending().length, 0);
  const saved = JSON.parse(readFileSync(join(f.stateRoot, 'session-state.json'), 'utf8')) as { state: string; budget: { modelCalls: number } };
  assert.equal(saved.state, 'settled'); assert.equal(saved.budget.modelCalls, 24);
  assert.ok(existsSync(join(result.directory, 'session-report.json')));
  await assert.rejects(runTeacherFullSession(f.options, f.dependencies), /already exists/);
});

test('environment preparation failure settles zero known calls and cleans only its manager', async t => {
  const f = fixture(t);
  f.dependencies.createManager = () => ({ ensureReady: async () => { throw new Error('MOCK daemon unavailable'); },
    createAgent: async () => { throw new Error('must not create'); }, listServices: () => [], destroy: async () => { f.events.push('cleanup'); } });
  await assert.rejects(runTeacherFullSession(f.options, f.dependencies), error => error instanceof TeacherFullSessionError && /daemon unavailable/.test(error.message));
  assert.deepEqual(f.events, ['cleanup']);
  const attempt = f.ledger.snapshot().attempts[0]!;
  assert.equal(attempt.status, 'settled'); assert.equal(attempt.modelCalls, 0); assert.equal(attempt.usageComplete, true);
  assert.equal(f.ledger.remaining(), 1024);
});

test('unexpected runtime throw retains the full reservation and blocks automatic further admission', async t => {
  const f = fixture(t);
  f.dependencies.createRuntime = () => ({ execute: async () => { throw new Error('MOCK unknown transport usage'); } });
  f.dependencies.createAdapter = () => ({ id: 'mock-unknown-usage', runStage: async context => {
    await context.execute('lead', 'MOCK fixture runtime invocation'); return { answer: 'unreachable' };
  } });
  const result = await runTeacherFullSession(f.options, f.dependencies);
  assert.equal(result.report.execution, 'failed'); assert.equal(result.report.usageComplete, false);
  assert.equal(result.budget.status, 'unknown'); assert.equal(result.budget.modelCalls, 0);
  assert.equal(f.ledger.remaining(), 1024 - 64);
  assert.throws(() => f.ledger.reserve({ attemptId: 'no-automatic-retry', phase: 'dev', maxCalls: 1 }), /unknown/);
  assert.deepEqual(f.events.slice(-2), ['browser-cleanup', 'docker-cleanup']);
});

test('incomplete original roles, reordered stages and live dependency overrides are rejected before budget reservation', async t => {
  const f = fixture(t);
  await assert.rejects(runTeacherFullSession({ ...f.options, scenario: { ...software, agents: software.agents.slice(0, 3) } }, f.dependencies), /four-role/);
  await assert.rejects(runTeacherFullSession({ ...f.options, scenario: { ...software, stages: [...software.stages].reverse() } }, f.dependencies), /original order/);
  await assert.rejects(runTeacherFullSession({ ...f.options, config: { ...config, runtime: { ...config.runtime, provider: 'ust' } } }, f.dependencies), /mock-plumbing/);
  assert.equal(f.ledger.snapshot().attempts.length, 0);
});

test('frozen Docker image mismatch admits no model work and records a known zero-call failure', async t => {
  const f = fixture(t);
  f.options.freeze = { candidateCommit: 'a'.repeat(40), executionSha256: 'b'.repeat(64), configurationSha256: 'c'.repeat(64),
    taskPackSha256: 'd'.repeat(64), modelConfigurationSha256: 'e'.repeat(64), acceptanceSha256: 'f'.repeat(64), dockerImageSha256: 'b'.repeat(64) };
  f.options.phase = 'final'; f.options.suiteId = 'offline-final-fixture';
  f.ledger.beginFinalSuite({ suiteId: f.options.suiteId, freeze: f.options.freeze });
  await assert.rejects(runTeacherFullSession(f.options, f.dependencies), /Docker image differs/);
  assert.equal(f.peers.size, 0); assert.equal(f.ledger.snapshot().attempts[0]!.modelCalls, 0);
  assert.deepEqual(f.events, ['docker-cleanup']);
});


test('offline bounded development routes trusted audit and seeds only dev without a teacher pass', async t => {
  const f = fixture(t);
  f.options.developmentProfile = 'bounded-handoff-v1';
  f.options.scenario = handoffScenario();
  f.options.pack.id = HANDOFF_PACK_ID;
  let gateCalled = false;
  f.dependencies.createRuntime = (_config, tools) => {
    assert.equal(tools.requirePeerAcceptedDelivery, true);
    return { execute: async () => { throw new Error('No model calls in route smoke'); } };
  };
  f.dependencies.createAcceptance = () => ({ verifyStage: async () => { throw new Error('Must not invoke original teacher acceptance'); } });
  f.dependencies.createAdapter = settings => ({ id: 'mock bounded route; no controller proof', runStage: async context => {
    assert.deepEqual(settings.requirements?.('task-1').map(item => item.id), ['private-qa-repair-retest']);
    assert.deepEqual(settings.missingAgentTestActions?.([], 'task-1'), []);
    const boardRoot = join(settings.stateDirectory, context.stage.id);
    mkdirSync(boardRoot, { recursive: true });
    writeFileSync(join(boardRoot, 'board.json'), JSON.stringify({ decisions: [] }));
    const result = await settings.verifyStage({ workspace: context.workspace, scenarioId: 'software', stageId: 'task-1', requirements: settings.requirements!('task-1'), receipts: [], accepted: [] });
    assert.ok('checks' in result && result.checks.every(item => item.status === 'unverified' && !item.evidence.length));
    gateCalled = true;
    return { answer: 'MOCK route only; no scenario success claim' };
  } });
  const result = await runTeacherFullSession(f.options, f.dependencies);
  assert.equal(gateCalled, true);
  assert.equal(f.files.get('dev')!.get(HANDOFF_FIXTURE.path), HANDOFF_FIXTURE.content);
  for (const role of ['lead', 'qa', 'release']) assert.equal(f.files.get(role)!.size, 0);
  assert.equal(result.quality.passed, false);
  const audit = JSON.parse(readFileSync(join(f.stateRoot, 'handoff-audit.json'), 'utf8'));
  assert.equal(audit.originalTeacherFull, false);
  assert.equal(audit.taskCorrectness, 'unscored');
  assert.equal(audit.status, 'unverified');
});


test('bounded early controller failure retains read-only unverified protocol audit', async t => {
  const f = fixture(t);
  f.options.developmentProfile = 'bounded-handoff-v1';
  f.options.scenario = handoffScenario(); f.options.pack.id = HANDOFF_PACK_ID;
  f.dependencies.createAdapter = () => ({ id: 'early-stop', runStage: async () => { throw new Error('controller stopped before verification'); } });
  try { await runTeacherFullSession(f.options, f.dependencies); } catch { /* The session outcome remains independently failed. */ }
  const audit = JSON.parse(readFileSync(join(f.stateRoot, 'handoff-audit.json'), 'utf8'));
  assert.equal(audit.status, 'unverified');
  assert.equal(audit.taskCorrectness, 'unscored');
  assert.equal(audit.sessionOutcome.quality.passed, false);
  assert.deepEqual(audit.evidenceIds, []);
});

test('offline work-contract session keeps historical protocol success separate from current accepted four-role completion',async t=>{
  const f=fixture(t);f.options.developmentProfile='bounded-handoff-v1';f.options.scenario=handoffScenario();f.options.pack.id=HANDOFF_PACK_ID;
  f.options.workContracts=true;f.options.vnextDeliveryReconciliation=true;
  let gateCalled=false;
  f.dependencies.createAdapter=settings=>({id:'MOCK current-contract validation branch',runStage:async context=>{
    const candidatePath=HANDOFF_FIXTURE.path,testPath='qa/range-total.test.mjs',testBytes='MOCK PRIVATE TEST; NEVER EXECUTED';
    const snapshot=()=>settings.collaboration.view('qa').artifacts;
    const privateFiles=(content:string)=>[info(candidatePath,content),info(testPath,testBytes)];
    const add=(toolName:string,agentId:string,taskId:string,details:unknown,args:unknown={},source?:string,orderId='dev-order',mode=agentId==='qa'?'review':'work')=>settings.evidence.add({
      stageId:'task-1',orderId,mode:mode as 'work'|'review',toolName,agentId,taskId,arguments:args,result:{details},
      publishedBefore:snapshot(),...(source?{privateFilesBefore:privateFiles(source)}:{}),
    });
    const publish=async(owner:string,path:string,content:string,taskId:string,orderId:string)=>{
      f.files.get(owner)!.set(path,content);const files=await settings.collaboration.publish(owner,[path]);
      add('publish_artifacts',owner,taskId,files,{paths:[path]},undefined,orderId,'work');return files;
    };
    await publish('dev',candidatePath,HANDOFF_FIXTURE.content,'dev-a','dev-order');
    const importA=add('import_artifacts','qa','qa-a',await settings.collaboration.import('qa',[{path:candidatePath,version:snapshot().find(p=>p.path===candidatePath)!.version}]));
    add('sandbox_write','qa','qa-a',info(testPath,testBytes),{path:testPath,content:testBytes});
    const fail=add('sandbox_exec','qa','qa-a',{exitCode:1,timedOut:false},{argv:['node','--test',testPath]},HANDOFF_FIXTURE.content);
    const candidateB='MOCK REPAIRED B; NEVER EXECUTED';
    const devFiles=await publish('dev',candidatePath,candidateB,'dev-b','dev-order');
    add('import_artifacts','qa','qa-b',await settings.collaboration.import('qa',[{path:candidatePath,version:devFiles[0]!.version}]));
    const pass=add('sandbox_exec','qa','qa-b',{exitCode:0,timedOut:false},{argv:['node','--test',testPath]},candidateB);
    const delivery=add('request_github_delivery','dev','delivery',{status:'pending-not-pushed',requestId:'MOCK-delivery',artifacts:devFiles});
    const decision=(taskId:string,verdict:string)=>({taskId,verdict,receiptIds:settings.evidence.records().filter(r=>r.taskId===taskId).map(r=>r.id),orderId:'dev-order',stageId:'task-1',owner:'dev',reviewer:'qa'});
    const events=[{sequence:1,type:'review.decision',detail:decision('qa-a','revise')},
      {sequence:2,type:'model.returned',detail:{taskId:'dev-b',agentId:'dev',mode:'work'}},
      {sequence:3,type:'review.decision',detail:decision('qa-b','accept')},
      {sequence:4,type:'work.accepted',detail:{orderId:'dev-order'}},
      {sequence:5,type:'model.returned',detail:{taskId:'delivery',agentId:'dev',mode:'work'}},
      {sequence:6,type:'work.delivery-queued',detail:{orderId:'dev-order',status:'pending-not-pushed',artifacts:devFiles}}];
    const boardRoot=join(settings.stateDirectory,'task-1');mkdirSync(boardRoot,{recursive:true});writeFileSync(join(boardRoot,'board.json'),JSON.stringify({decisions:events}));
    const qaCheck=add('sandbox_exec','qa','qa-final',{exitCode:0,timedOut:false},{argv:['node','--test',testPath]},candidateB,'qa-order','work');
    const matrixPath='acceptance/task-1.json',matrix=JSON.stringify({schemaVersion:1,scenarioId:'software',stageId:'task-1',author:'qa',checks:[{id:'private-qa-repair-retest',status:'passed',evidence:['receipt:'+qaCheck.id],message:'MOCK only'}]});
    const qaFiles=await publish('qa',matrixPath,matrix,'qa-final','qa-order');
    const releaseFiles=await publish('release','agent-selected/release-notes.txt','MOCK notes','release-final','release-order');
    const leadFiles=await publish('lead','agent-selected/final_summary.md','MOCK agent-authored final summary','lead-final','lead-order');
    const accepted:TeacherAcceptedWork[]=[['dev',devFiles],['release',releaseFiles],['qa',qaFiles],['lead',leadFiles]].map(([owner,files])=>{
      const id=owner as string,reviewer=id==='dev'?'qa':'dev';
      return {order:{id:id+'-order',owner:id,reviewer,goal:'MOCK',acceptance:'MOCK',dependsOn:[]},summary:'MOCK peer-reviewed '+id,evidence:files as typeof devFiles,receiptIds:id==='qa'?[qaCheck.id]:[],review:{agentId:reviewer,reason:'MOCK peer acceptance'}};
    });
    const verify=async(work:TeacherAcceptedWork[])=>{
      const result=await settings.verifyStage({workspace:context.workspace,scenarioId:'software',stageId:'task-1',requirements:settings.requirements!('task-1'),receipts:settings.evidence.records(),accepted:work});
      return 'checks' in result?result.checks:result;
    };
    assert.ok((await verify(accepted)).every(check=>check.status==='passed'));
    const leadMessage=add('send_message','lead','lead-summary',{from:'lead',to:'group',text:'MOCK checked the current dependencies and supplied final review summary'},{to:'group',text:'MOCK checked the current dependencies and supplied final review summary'},undefined,'lead-order','work');
    const summaryOnly=structuredClone(accepted);
    const lead=summaryOnly.find(work=>work.order.owner==='lead')!;
    lead.evidence=[...devFiles,...releaseFiles,...qaFiles];lead.receiptIds=[leadMessage.id];
    lead.summary='MOCK substantive agent-authored peer-reviewed final submission describing observed coverage and limitations';
    assert.ok((await verify(summaryOnly)).every(check=>check.status==='passed'));
    const idle=add('submit_work','lead','lead-idle',{workAction:{action:'done'}},{},undefined,'lead-order','work');
    lead.receiptIds=[idle.id];
    assert.ok((await verify(summaryOnly)).every(check=>check.status==='unverified'));
    const stalePrior=structuredClone(accepted.find(work=>work.order.owner==='qa')!);
    (stalePrior.evidence[0] as typeof qaFiles[number]).publicationId='superseded-MOCK-publication';
    assert.ok((await verify([...accepted,stalePrior])).every(check=>check.status==='passed'));
    for(const owner of ['dev','release','qa','lead'])assert.ok((await verify(accepted.filter(work=>work.order.owner!==owner))).every(check=>check.status==='unverified'));
    const missingMatrix=structuredClone(accepted);missingMatrix.find(work=>work.order.owner==='qa')!.evidence=[];
    assert.ok((await verify(missingMatrix)).every(check=>check.status==='unverified'));
    // A new QA publication with identical bytes supersedes the actual accepted matrix version.
    await publish('qa',matrixPath,matrix,'qa-later','qa-order');
    assert.ok((await verify(accepted)).every(check=>check.status==='unverified'));
    assert.ok((await verify(accepted.filter(work=>work.order.owner!=='qa'))).every(check=>check.status==='unverified'));
    assert.equal(importA.agentId,'qa');assert.equal(fail.toolName,'sandbox_exec');assert.equal(pass.mode,'review');assert.equal(delivery.agentId,'dev');
    gateCalled=true;return {answer:'MOCK branch verification only'};
  }});
  const result=await runTeacherFullSession(f.options,f.dependencies);assert.equal(gateCalled,true);assert.equal(result.quality.passed,false);
  const audit=JSON.parse(readFileSync(join(f.stateRoot,'handoff-audit.json'),'utf8'));
  assert.equal(audit.status,'verified');assert.equal(audit.sessionOutcome.quality.stages[0].passed,false);
  assert.equal(audit.taskCorrectness,'unscored');
});
