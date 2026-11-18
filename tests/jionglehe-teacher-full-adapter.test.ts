import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { ExecutionView, StageContext } from '../src/scenarios/contracts.js';
import type { WorkOrder } from '../src/strategies/jionglehe/protocol.js';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import { createTeacherFullAdapter, parseTeacherReviewReply, parseTeacherWorkReply, type TeacherFullAdapterOptions, type TeacherStageVerification } from '../src/strategies/jionglehe/teacher-full/adapter.js';
import { createTeacherCollaboration } from '../src/strategies/jionglehe/teacher-full/collaboration.js';
import { AgentToolEvidence, type AgentToolReceipt } from '../src/strategies/jionglehe/teacher-full/runtime.js';
import type { TeacherScenarioId } from '../src/strategies/jionglehe/teacher-full/requirements.js';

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
    return this.listFiles();
  }
  async deleteFile(path: string) { this.files.delete(path); return { deleted: path }; }
}
const definitions: Record<TeacherScenarioId, { ids: string[]; execution: string[]; tester: string; coordinator: string }> = {
  software: { ids: ['lead', 'dev', 'qa', 'release'], execution: ['dev', 'release', 'qa', 'lead'], tester: 'qa', coordinator: 'lead' },
  newsroom: { ids: ['chief_editor', 'reporter', 'fact_checker', 'editor'], execution: ['reporter', 'editor', 'fact_checker', 'chief_editor'], tester: 'fact_checker', coordinator: 'chief_editor' },
  fund: { ids: ['fund_manager', 'research', 'risk', 'marketing'], execution: ['research', 'marketing', 'risk', 'fund_manager'], tester: 'risk', coordinator: 'fund_manager' },
};
interface MockRequest {
  mode: 'plan' | 'work' | 'review' | 'help'; stageId: string; requiredOrderPrefix?: string;
  order?: WorkOrder; feedback?: string; repair?: unknown; previousStages?: unknown[];
}
function fixture(t: TestContext, scenarioId: TeacherScenarioId = 'software') {
  const root = mkdtempSync(join(tmpdir(), 'teacher-adapter-mock-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const roles = definitions[scenarioId];
  const peers = new Map(roles.ids.map(id => [id, new MockPrivatePeer()]));
  const workspace = new ArtifactWorkspace(join(root, 'workspace'));
  const collaboration = createTeacherCollaboration({ root: join(root, 'private'), workspace,
    agentIds: roles.ids, manager: { createAgent: async (id: string) => peers.get(id)! } });
  const evidence = new AgentToolEvidence(join(root, 'receipts'));
  const calls: { agentId: string; request: MockRequest; view?: ExecutionView; prompt: string }[] = [];
  const verifications: TeacherStageVerification[] = [];
  let sequence = 0;
  let currentStage = 'task-1';
  let qaReceipts: AgentToolReceipt[] = [];
  let skipTests = false;
  let humanAsked = false;
  let humanEnabled = false;
  let malformedStage1 = false;
  let badPlanOnce = false;
  let changeSourceAfterQaOnce = false;
  let sourceChanged = false;
  let returnedChecksMissing = false;
  let publishMockMatrix = false;
  let publishMockReport = false;
  let customReview: ((agentId: string, request: MockRequest, taskId: string) => Promise<object>) | undefined;
  let customWork: ((agentId: string, request: MockRequest, taskId: string) => Promise<object | undefined>) | undefined;
  let answerHuman: (text: string) => Promise<string> = async () => { throw new Error('Unexpected MOCK human request'); };
  const add = (agentId: string, request: MockRequest, taskId: string, toolName: string, details: object) => evidence.add({
    agentId, taskId, stageId: request.stageId, orderId: request.order!.id, mode: request.mode, toolName,
    arguments: { fixture: 'MOCK-only' }, result: { content: [], details }, publishedBefore: workspace.list(), privateFilesBefore: [],
  });
  const plan = (request: MockRequest) => {
    const owners = badPlanOnce ? [roles.execution[0]!, roles.tester, roles.execution[1]!, roles.coordinator] : roles.execution;
    badPlanOnce = false;
    return { summary: 'MOCK plumbing graph', orders: owners.map((owner, i) => ({
      id: `${request.requiredOrderPrefix}${i + 1}`, owner, reviewer: roles.ids.find(id => id !== owner)!,
      goal: 'MOCK evidence flow', acceptance: 'MOCK only', dependsOn: i ? [`${request.requiredOrderPrefix}${i}`] : [],
    })) };
  };
  const context = (): StageContext => ({
    stage: { id: currentStage, title: 'Original task MOCK', prompt: 'ORIGINAL-TEACHER-PROMPT-UNCHANGED' },
    agents: roles.ids.map(id => ({ id, systemPrompt: `ORIGINAL-${id}`, capabilities: ['MOCK'] })), workspace,
    history: [
      { sequence: 1, stageId: currentStage, role: 'requester', text: 'Actual original instruction' },
      { sequence: 2, stageId: currentStage, role: 'agent', agentId: roles.execution[0], text: 'PRIVATE UNREQUESTED HISTORY' },
      { sequence: 3, stageId: currentStage, role: 'submission', text: 'Actual previous deterministic handoff' },
    ],
    askHuman: text => answerHuman(text),
    execute: async (agentId, prompt, view) => {
      const raw = /TEACHER_FULL_REQUEST\n([^\n]+)\nEND_TEACHER_FULL_REQUEST/u.exec(prompt)?.[1];
      assert(raw, 'one-line controller request exists');
      const request = JSON.parse(raw) as MockRequest;
      calls.push({ agentId, request, ...(view ? { view } : {}), prompt });
      const taskId = `${currentStage}-${++sequence}`;
      let response: object;
      if (malformedStage1 && currentStage === 'task-1') response = { invalid: 'MOCK repeated parse failure' };
      else if (request.mode === 'plan') response = plan(request);
      else if (request.mode === 'review') response = customReview ? await customReview(agentId, request, taskId) : { verdict: 'accept', reason: 'MOCK review accepted; not a task grade', helpAssessments: [] };
      else if (request.mode === 'help') response = { advice: 'MOCK bounded diagnosis; run missing system checks.' };
      else if (humanEnabled && !humanAsked && agentId === roles.execution[0]) {
        humanAsked = true; response = { action: 'human', summary: 'MOCK waiting for actual reply', evidence: [], question: 'Which exact scope did the real requester choose?' };
      } else {
        const customized = await customWork?.(agentId, request, taskId);
        if (customized) response = customized;
        else if (agentId === roles.tester && !skipTests) {
          qaReceipts = [];
          if (scenarioId === 'software' || scenarioId === 'fund' && currentStage === 'task-2') {
            qaReceipts.push(add(agentId, request, taskId, 'browser_run', { execution: 'completed', agentId, passed: true, assertions: 1 }));
          }
          if (scenarioId === 'software' || scenarioId === 'fund' && currentStage === 'task-1') {
            qaReceipts.push(add(agentId, request, taskId, 'sandbox_exec', { exitCode: 0, timedOut: false }));
          }
          if (scenarioId === 'newsroom') qaReceipts.push(add(agentId, request, taskId, 'fetch_source', { ok: true, text: 'MOCK source contents' }));
          const evidencePaths = qaReceipts.map(receipt => `receipt:${receipt.id}`);
          if (publishMockReport) {
            const path = 'qa-report.md';
            peers.get(agentId)!.files.set(path, 'MOCK actual report written after the completed test');
            const published = await collaboration.publish(agentId, [path]);
            add(agentId, request, taskId, 'publish_artifacts', published);
            evidencePaths.push(path);
          }
          if (publishMockMatrix) {
            const path = `acceptance/${currentStage}.json`;
            peers.get(agentId)!.files.set(path, JSON.stringify({ fixture: 'MOCK Agent-authored matrix after tests' }));
            const published = await collaboration.publish(agentId, [path]);
            add(agentId, request, taskId, 'publish_artifacts', published);
            evidencePaths.push(path);
          }
          response = { action: 'done', summary: 'RAW UNTRUSTED QA SUMMARY', evidence: evidencePaths };
        } else {
          const path = agentId === roles.execution[0] ? 'app.py' : `${request.order!.id}-${agentId}.md`;
          if (agentId === roles.coordinator && changeSourceAfterQaOnce && !sourceChanged) {
            sourceChanged = true;
            const producer = roles.execution[0]!;
            peers.get(producer)!.files.set('app.py', 'MOCK changed actual source');
            await collaboration.publish(producer, ['app.py']);
          }
          const peer = peers.get(agentId)!;
          peer.files.set(path, path === 'app.py' && sourceChanged ? 'MOCK changed actual source' : `MOCK actual private bytes ${agentId}`);
          const published = await collaboration.publish(agentId, [path]);
          add(agentId, request, taskId, 'publish_artifacts', { artifacts: published });
          response = { action: 'done', summary: 'RAW UNTRUSTED SUMMARY says everything passed', evidence: [path] };
        }
      }
      return { taskId, agentId, status: 'success', answer: JSON.stringify(response), elapsedMs: 0,
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2, modelCalls: 1, toolCalls: 0 } };
    },
  });
  const options: TeacherFullAdapterOptions = {
    scenarioId, collaboration, evidence, services: () => [], stateDirectory: join(root, 'controller'),
    requirements: () => [{ id: 'mock.required', description: 'MOCK fixture condition only; not a teacher grade' }],
    verifyStage: async request => {
      verifications.push(request);
      return { checks: returnedChecksMissing ? [] : [{ id: 'mock.required', status: 'passed', evidence: ['app.py', `receipt:${qaReceipts[0]!.id}`,
        ...(publishMockMatrix ? [`acceptance/${currentStage}.json`] : []), ...(publishMockReport ? ['qa-report.md'] : [])], message: 'MOCK verification injection only' }] };
    },
  };
  return { root, roles, peers, workspace, collaboration, evidence, calls, verifications, options, context,
    get qaReceipts() { return qaReceipts; }, setStage(value: string) { currentStage = value; },
    skipTests() { skipTests = true; }, human() { humanEnabled = true; }, malformedStage1() { malformedStage1 = true; },
    badPlanOnce() { badPlanOnce = true; }, changeSourceAfterQaOnce() { changeSourceAfterQaOnce = true; },
    missingChecks() { returnedChecksMissing = true; },
    matrix() { publishMockMatrix = true; },
    report() { publishMockReport = true; },
    review(fn: NonNullable<typeof customReview>) { customReview = fn; },
    work(fn: NonNullable<typeof customWork>) { customWork = fn; }, onHuman(fn: typeof answerHuman) { answerHuman = fn; },
    board(stage = currentStage) { return JSON.parse(readFileSync(join(root, 'controller', stage, 'board.json'), 'utf8')); },
  };
}

test('MOCK adapter supports all four actual role orders and receipt-only QA without leaking private histories', async t => {
  const f = fixture(t);
  const answer = await createTeacherFullAdapter(f.options).runStage(f.context());
  assert.equal(f.verifications.length, 1);
  assert.equal(f.verifications[0]!.accepted.length, 4);
  assert.equal(f.verifications[0]!.accepted.find(work => work.order.owner === 'qa')!.evidence.length, 0);
  assert.equal(f.verifications[0]!.accepted.find(work => work.order.owner === 'qa')!.receiptIds.length, 2);
  assert.equal(f.board().state, 'validated');
  assert.equal(f.calls.length, 9);
  for (const call of f.calls) {
    assert.deepEqual(call.view, { historySequences: [1, 3], sharedTaskIds: [], artifactPaths: [] });
    assert(!call.prompt.includes('PRIVATE UNREQUESTED HISTORY'));
  }
  assert(!answer.answer.includes('RAW UNTRUSTED'));
  assert(answer.answer.includes('SHA-256'));
  assert(answer.answer.includes('Public quality remains pending independent review'));
});

test('MOCK adapter refuses an implicit stage verifier and repairs an early predicted QA/lead graph', async t => {
  const f = fixture(t);
  assert.throws(() => createTeacherFullAdapter({ ...f.options, verifyStage: undefined! }), /explicit stage verifier/);
  f.badPlanOnce();
  await createTeacherFullAdapter(f.options).runStage(f.context());
  assert.equal(f.calls.filter(call => call.request.mode === 'plan').length, 2);
  assert.match(JSON.stringify(f.calls[1]!.request.repair), /w1-3/);
  assert.match(JSON.stringify(f.calls[1]!.request.repair), /Expected DAG order/);
  assert.equal(f.board().state, 'validated');
});

test('MOCK adapter never invokes independent auditing before system-Agent test actions exist', async t => {
  const f = fixture(t); f.skipTests();
  await assert.rejects(createTeacherFullAdapter({ ...f.options, maxModelCalls: 40 }).runStage(f.context()), /unchanged after diagnosis/);
  assert.equal(f.verifications.length, 0);
  assert.equal(f.board().state, 'failed');
  assert.equal(f.board().checks[0].id, 'execution.system-agent-tests');
  assert.equal(f.calls.filter(call => call.request.mode === 'help').length, 1);
});

test('MOCK incomplete verifier output remains unverified and cannot create a teacher pass', async t => {
  const f = fixture(t); f.missingChecks();
  await assert.rejects(createTeacherFullAdapter({ ...f.options, maxModelCalls: 14 }).runStage(f.context()), /budget exhausted/);
  assert.equal(f.verifications.length, 1);
  assert.equal(f.board().checks[0].id, 'mock.required');
  assert.equal(f.board().checks[0].status, 'unverified');
  assert.equal(f.board().state, 'failed');
});

test('MOCK human clarification checkpoints before waiting and consumes no model polling calls', async t => {
  const f = fixture(t); f.human();
  let provide!: (value: string) => void;
  let observed!: () => void;
  const waiting = new Promise<void>(resolve => { observed = resolve; });
  f.onHuman(async text => {
    assert(text.includes('Which exact scope'));
    observed(); return new Promise<string>(resolve => { provide = resolve; });
  });
  const pending = createTeacherFullAdapter(f.options).runStage(f.context());
  await waiting;
  assert.equal(f.calls.length, 2);
  assert.equal(f.board().state, 'waiting-human');
  assert.match(f.board().humanPending.requestId, /^[a-f0-9-]{36}$/u);
  await Promise.resolve(); await Promise.resolve();
  assert.equal(f.calls.length, 2);
  provide('MOCK manually supplied actual human reply');
  await pending;
  assert(f.calls.some(call => call.request.feedback?.includes('MOCK manually supplied actual human reply')));
  assert.equal(f.board().humanPending, undefined);
  assert.equal(f.board().state, 'validated');
});

test('MOCK changed formal source invalidates old QA proof; a new Agent test wave is required', async t => {
  const f = fixture(t); f.changeSourceAfterQaOnce();
  await createTeacherFullAdapter({ ...f.options, maxModelCalls: 30 }).runStage(f.context());
  assert.equal(f.verifications.length, 2);
  assert.equal(f.calls.filter(call => call.request.mode === 'plan').length, 2);
  assert.equal(f.board().state, 'validated');
  assert.equal(f.board().wave, 2);
  assert.equal(f.workspace.read('app.py'), 'MOCK changed actual source');
});

test('MOCK publishing a matrix after actual test receipts does not falsely change tested sources', async t => {
  const f = fixture(t); f.matrix();
  await createTeacherFullAdapter(f.options).runStage(f.context());
  assert.equal(f.verifications.length, 1);
  assert.equal(f.board().state, 'validated');
  assert(f.workspace.list().some(file => file.path === 'acceptance/task-1.json'));
});

test('MOCK a QA report written after execution is audited as output rather than mistaken for changed source', async t => {
  const f = fixture(t); f.report();
  await createTeacherFullAdapter(f.options).runStage(f.context());
  assert.equal(f.verifications.length, 1);
  assert.equal(f.board().state, 'validated');
  assert.match(f.workspace.read('qa-report.md'), /after the completed test/);
});

test('MOCK required private Git delivery cannot be replaced by a done claim with no actual queue receipt', async t => {
  const f = fixture(t);
  let first = true;
  f.work(async agentId => { if (agentId !== 'dev') return undefined; if (first) { first = false; return undefined; } return { action: 'done', summary: 'MOCK same unqueued published file', evidence: ['app.py'] }; });
  await assert.rejects(createTeacherFullAdapter({ ...f.options, requireGitDelivery: true }).runStage(f.context()), /unchanged failure|no new execution progress/);
  assert.equal(f.verifications.length, 0);
  assert.equal(f.board().state, 'failed');
});

test('MOCK identical continue actions get one diagnosis before clear failure', async t => {
  const f = fixture(t);
  f.work(async agentId => agentId === 'dev' ? { action: 'continue', summary: 'MOCK no actual progress', evidence: [] } : undefined);
  await assert.rejects(createTeacherFullAdapter(f.options).runStage(f.context()), /Repeated unchanged failure after one diagnosis/);
  assert.equal(f.calls.filter(call => call.request.mode === 'help').length, 1);
  assert.equal(f.verifications.length, 0);
});

test('MOCK public human replies remain visible while another actor private conversation is filtered', async t => {
  const f = fixture(t);
  const original = f.context();
  await createTeacherFullAdapter(f.options).runStage({ ...original, history: [...original.history,
    { sequence: 4, stageId: 'task-1', role: 'human', text: 'Public actual requester reply' },
    { sequence: 5, stageId: 'task-1', role: 'human', agentId: 'dev', text: 'Private actual dev reply' },
  ] });
  for (const call of f.calls) {
    assert(call.view!.historySequences.includes(4));
    assert.equal(call.view!.historySequences.includes(5), call.agentId === 'dev');
  }
});

test('MOCK failed original fund stage does not suppress the second original task', async t => {
  const f = fixture(t, 'fund'); f.malformedStage1();
  const adapter = createTeacherFullAdapter(f.options);
  await assert.rejects(adapter.runStage(f.context()), /Repeated identical structured-response failure/);
  assert.equal(f.board().state, 'failed');
  f.setStage('task-2');
  await adapter.runStage(f.context());
  assert.equal(f.board().state, 'validated');
  assert.equal(f.verifications.length, 1);
  assert.equal(f.verifications[0]!.stageId, 'task-2');
  assert.equal(f.calls.find(call => call.request.stageId === 'task-2')!.request.previousStages?.length, 1);
});

test('MOCK a different actor receipt cannot stand in for the actual order owner work', async t => {
  const f = fixture(t);
  f.work(async (agentId, request, taskId) => {
    if (agentId !== 'dev') return undefined;
    const receipt = f.evidence.add({ agentId: 'qa', taskId, stageId: request.stageId, orderId: request.order!.id,
      mode: 'work', toolName: 'send_message', arguments: {}, result: { details: { delivered: true } } });
    return { action: 'done', summary: 'MOCK improperly borrowed actor evidence', evidence: [`receipt:${receipt.id}`] };
  });
  await assert.rejects(createTeacherFullAdapter(f.options).runStage(f.context()), /no new execution progress/);
  assert.equal(f.verifications.length, 0);
  assert.equal(f.board().accepted.length, 0);
  assert.equal(f.calls.filter(call => call.request.mode === 'help').length, 0);
});

for (const repeated of [false, true]) {
  test(`MOCK blank response ${repeated ? 'fails on repetition without new tools' : 'recovers using retained receipts'}`, async t => {
    const f = fixture(t);
    const context = f.context();
    const execute = context.execute;
    let blanked = false;
    let receiptCount = 0;
    context.execute = async (agentId, prompt, view) => {
      const isQaWork = agentId === 'qa' && prompt.includes('"mode":"work"');
      if (isQaWork && blanked) {
        const request = JSON.parse(/TEACHER_FULL_REQUEST\n([^\n]+)\nEND_TEACHER_FULL_REQUEST/u.exec(prompt)![1]!);
        assert.equal(f.evidence.records().length, receiptCount);
        assert.equal(request.recentOwnReceipts.length, 2);
        if (repeated) return { taskId: 'blank-again', agentId, status: 'failed', answer: '', error: 'Agent produced no text answer', elapsedMs: 0,
          usage: { inputTokens: 1, outputTokens: 0, totalTokens: 1, modelCalls: 1, toolCalls: 0 } };
        return { taskId: 'recovered', agentId, status: 'success', answer: JSON.stringify({action:'done',summary:'MOCK retained receipts',evidence:f.qaReceipts.map(r=>`receipt:${r.id}`)}), elapsedMs:0,
          usage:{inputTokens:1,outputTokens:1,totalTokens:2,modelCalls:1,toolCalls:0} };
      }
      const result = await execute(agentId, prompt, view);
      if (isQaWork) {
        blanked = true; receiptCount = f.evidence.records().length;
        return {...result,status:'failed',answer:'',error:'Agent produced no text answer'};
      }
      return result;
    };
    const run = createTeacherFullAdapter(f.options).runStage(context);
    if (repeated) {
      await assert.rejects(run, /Repeated identical structured-response failure/);
      assert.equal(f.board().state, 'failed');
      assert.equal(f.verifications.length, 0);
      assert.equal(f.evidence.records().length, receiptCount);
    } else {
      await run;
      assert.equal(f.board().state, 'validated');
      assert.deepEqual(f.verifications[0]!.accepted.find(w=>w.order.owner==='qa')!.receiptIds, f.qaReceipts.map(r=>r.id));
    }
  });
}

test('MOCK varied pseudo-tool replies receive only one structured repair', async t => {
  const f = fixture(t);
  let attempts = 0;
  f.work(async () => ({ tool: 'sandbox_exec', arguments: { command: `MOCK-${++attempts}` } }));
  await assert.rejects(createTeacherFullAdapter(f.options).runStage(f.context()), /Structured-response repair exhausted/);
  assert.equal(attempts, 2);
  assert.equal(f.evidence.records().length, 0);
  assert.equal(f.verifications.length, 0);
});

test('MOCK varied continuation prose cannot consume the full scenario budget', async t => {
  const f = fixture(t);
  let attempts = 0;
  f.work(async () => ({action:'continue',summary:`MOCK next step ${++attempts}`,evidence:[]}));
  await assert.rejects(createTeacherFullAdapter(f.options).runStage(f.context()), /continuation made no new execution progress/);
  assert.equal(attempts, 5);
  assert.equal(f.verifications.length, 0);
});

test('MOCK genuine new tool results reset continuation stagnation', async t => {
  const f = fixture(t);
  let attempts = 0;
  f.work(async (agentId, request, taskId) => {
    if(agentId!=='dev'||++attempts>7)return undefined;
    f.evidence.add({agentId,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'work',toolName:'sandbox_exec',
      arguments:{command:'MOCK iterative check'},result:{details:{exitCode:0,observation:attempts}},publishedBefore:f.workspace.list(),privateFilesBefore:[]});
    return {action:'continue',summary:'MOCK real changing observations',evidence:[]};
  });
  await createTeacherFullAdapter(f.options).runStage(f.context());
  assert.equal(attempts,8);
  assert.equal(f.board().state,'validated');
});

test('MOCK teacher work permits 24 references and validates every reference', () => {
  const evidence=Array.from({length:24},(_,i)=>`file-${i}.md`);
  assert.equal(parseTeacherWorkReply(JSON.stringify({action:'done',summary:'MOCK',evidence}),definitions.software.ids).evidence.length,24);
  assert.throws(()=>parseTeacherWorkReply(JSON.stringify({action:'done',summary:'MOCK',evidence:[...evidence.slice(0,23),' file-0.md ']}),definitions.software.ids), /duplicate entries/);
  assert.throws(()=>parseTeacherWorkReply(JSON.stringify({action:'done',summary:'MOCK',evidence:[...evidence,'extra']}),definitions.software.ids), /24 references/);
  assert.throws(()=>parseTeacherWorkReply(JSON.stringify({action:'done',summary:'MOCK',evidence:[...evidence.slice(0,23),42]}),definitions.software.ids));
});

test('MOCK native submit_work receipt recovers a blank answer without fabricating work evidence', async t => {
  const f=fixture(t); const context=f.context(); const execute=context.execute;
  context.execute=async(agentId,prompt,view)=>{
    const result=await execute(agentId,prompt,view);
    if(agentId==='dev'&&prompt.includes('"mode":"work"')){
      const request=JSON.parse(/TEACHER_FULL_REQUEST\n([^\n]+)\nEND_TEACHER_FULL_REQUEST/u.exec(prompt)![1]!);
      f.evidence.add({agentId,taskId:result.taskId,stageId:request.stageId,orderId:request.order.id,mode:'work',toolName:'submit_work',
        arguments:JSON.parse(result.answer),result:{details:{workAction:JSON.parse(result.answer)}}});
      return {...result,status:'failed',answer:'',error:'Agent produced no text answer'};
    }
    return result;
  };
  await createTeacherFullAdapter(f.options).runStage(context);
  assert.equal(f.board().state,'validated');
  assert.equal(f.board().decisions.filter((d:{type:string})=>d.type==='work.native-submission').length,1);
});

for(const mismatch of ['agentId','taskId','stageId','orderId','mode']){
  test(`MOCK native submission rejects mismatched ${mismatch}`,async t=>{
    const f=fixture(t);const context=f.context();const execute=context.execute;
    context.execute=async(agentId,prompt,view)=>{
      const result=await execute(agentId,prompt,view);
      if(agentId==='dev'&&prompt.includes('"mode":"work"')){
        const request=JSON.parse(/TEACHER_FULL_REQUEST\n([^\n]+)\nEND_TEACHER_FULL_REQUEST/u.exec(prompt)![1]!);
        const identity={agentId,taskId:result.taskId,stageId:request.stageId,orderId:request.order.id,mode:'work' as const};
        f.evidence.add({...identity,[mismatch]:mismatch==='mode'?'review':mismatch==='agentId'?'qa':'wrong',toolName:'submit_work',arguments:{},result:{details:{workAction:JSON.parse(result.answer)}}});
        return {...result,status:'failed',answer:'',error:'Agent produced no text answer'};
      }
      return result;
    };
    await assert.rejects(createTeacherFullAdapter(f.options).runStage(context),/Repeated identical structured-response failure/);
    assert.equal(f.verifications.length,0);
  });
}

for(const prior of [true,false]){
  test(`MOCK call-limit work recovery requires matching prior progress (${prior})`,async t=>{
    const f=fixture(t);const context=f.context();const execute=context.execute;let failed=false;let recovered=false;
    context.execute=async(agentId,prompt,view)=>{
      if(agentId==='dev'&&prompt.includes('"mode":"work"')){
        if(failed){
          recovered=true;
          assert.match(prompt,/model-call limit after actual work/);
          assert.match(prompt,/recentOwnReceipts/);
          const request=JSON.parse(/TEACHER_FULL_REQUEST\n([^\n]+)\nEND_TEACHER_FULL_REQUEST/u.exec(prompt)![1]!);
          assert(request.repair);
          return {taskId:'limit-repair',agentId,status:'success',answer:JSON.stringify({action:'done',summary:'MOCK recovered',evidence:['app.py']}),elapsedMs:0,
            usage:{inputTokens:1,outputTokens:1,totalTokens:2,modelCalls:1,toolCalls:0}};
        }
        failed=true;
        if(prior){const result=await execute(agentId,prompt,view);return {...result,status:'failed',answer:'',error:'Model call limit reached (6)'};}
        return {taskId:'no-progress',agentId,status:'failed',answer:'',error:'Model call limit reached (6)',elapsedMs:0,
          usage:{inputTokens:1,outputTokens:0,totalTokens:1,modelCalls:1,toolCalls:0}};
      }
      return execute(agentId,prompt,view);
    };
    const run=createTeacherFullAdapter(f.options).runStage(context);
    if(prior){await run;assert(recovered);assert.equal(f.board().state,'validated');}
    else {await assert.rejects(run,/System Agent execution failed/);assert(!recovered);}
  });
}

test('MOCK successive progressed work invocations each receive their own call-limit repair', async t=>{
  const f=fixture(t);const context=f.context();const execute=context.execute;
  let execution=0;let repairs=0;
  context.execute=async(agentId,prompt,view)=>{
    if(agentId!=='dev'||!prompt.includes('"mode":"work"'))return execute(agentId,prompt,view);
    const request=JSON.parse(/TEACHER_FULL_REQUEST\n([^\n]+)\nEND_TEACHER_FULL_REQUEST/u.exec(prompt)![1]!);
    if(request.repair){
      repairs++;
      const workAction=repairs===1?{action:'continue',summary:'MOCK further check needed',evidence:[]}:{action:'done',summary:'MOCK completed',evidence:['app.py']};
      const taskId=`repair-${repairs}`;
      f.evidence.add({agentId,taskId,stageId:request.stageId,orderId:request.order.id,mode:'work',toolName:'submit_work',arguments:{workAction},result:{details:{workAction}}});
      return {taskId,agentId,status:'success',answer:'',elapsedMs:0,usage:{inputTokens:1,outputTokens:1,totalTokens:2,modelCalls:1,toolCalls:1}};
    }
    const result=await execute(agentId,prompt,view);
    execution++;
    f.evidence.add({agentId,taskId:result.taskId,stageId:request.stageId,orderId:request.order.id,mode:'work',toolName:'sandbox_exec',arguments:{check:execution},result:{details:{exitCode:0,observation:execution}}});
    return {...result,status:'failed',answer:'',error:'Model call limit reached (6)'};
  };
  await createTeacherFullAdapter(f.options).runStage(context);
  assert.equal(execution,2);assert.equal(repairs,2);assert.equal(f.board().state,'validated');
});

test('MOCK bare genuine own receipt IDs retain strict order ownership validation',async t=>{
  const f=fixture(t);const context=f.context();const execute=context.execute;
  context.execute=async(agentId,prompt,view)=>{
    const result=await execute(agentId,prompt,view);
    if(agentId==='dev'&&prompt.includes('"mode":"work"')){
      const receipt=f.evidence.records().find(r=>r.taskId===result.taskId&&r.agentId===agentId)!;
      return {...result,answer:JSON.stringify({action:'done',summary:'MOCK bare receipt',evidence:[receipt.id]})};
    }
    return result;
  };
  await createTeacherFullAdapter(f.options).runStage(context);
  assert.equal(f.board().state,'validated');
  assert.equal(f.verifications[0]!.accepted.find(w=>w.order.owner==='dev')!.receiptIds.length,1);
});

test('MOCK private evidence rejection names the path and exact publication step',async t=>{
  const f=fixture(t);
  f.work(async()=>({action:'done',summary:'MOCK private file',evidence:['private-report.md']}));
  await assert.rejects(createTeacherFullAdapter(f.options).runStage(f.context()),/Repeated unchanged failure after one diagnosis/);
  const rejected=f.board().decisions.find((d:{type:string})=>d.type==='work.evidence-rejected');
  assert.match(rejected.detail.reason,/private-report.md/);
  assert.match(rejected.detail.reason,/publish_artifacts/);
  assert.match(rejected.detail.reason,/request_github_delivery/);
});


test('MOCK reviewer continuation is strict and never inferred as acceptance', () => {
  assert.equal(parseTeacherReviewReply('{"verdict":"continue","reason":"Inspect remaining file"}', ['qa']).verdict, 'continue');
  assert.throws(()=>parseTeacherReviewReply('{"verdict":"continue","reason":"Inspect","accepted":true}', ['qa']));
  assert.throws(()=>parseTeacherReviewReply('{"verdict":"continue","reason":""}', ['qa']));
});

test('MOCK reviewer continues its inspection without restarting owner; concrete revision restarts owner', async t => {
  const f=fixture(t); let turns=0;
  f.review(async (_agent, request)=> {
    if(request.order!.id==='w1-1') {
      turns++;
      if(turns===1)return {verdict:'continue',reason:'Need own inspection'};
      if(turns===2)return {verdict:'revise',reason:'Owner must repair concrete issue'};
    }
    return {verdict:'accept',reason:'MOCK directly inspected'};
  });
  await createTeacherFullAdapter(f.options).runStage(f.context());
  const calls=f.calls.filter(c=>c.request.order?.id==='w1-1');
  assert.deepEqual(calls.map(c=>c.request.mode),['work','review','review','work','review']);
  assert.equal(f.verifications.length,1);
});

test('MOCK fresh UUIDs and changing prose do not sustain reviewer continuation', async t => {
  const f=fixture(t); let turns=0;
  f.review(async (agentId,request,taskId)=> {
    turns++;
    f.evidence.add({agentId,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'review',toolName:'sandbox_read',
      arguments:{path:'app.py'},result:{details:{content:'same bytes',sha256:digest('same bytes'),message:'new prose '+turns,timestamp:String(turns)}},publishedBefore:[],privateFilesBefore:[]});
    return {verdict:'continue',reason:'Changing summary '+turns};
  });
  await assert.rejects(createTeacherFullAdapter(f.options).runStage(f.context()),/Reviewer continuation made no new execution progress/);
  assert.equal(turns,6);
  assert.equal(f.calls.filter(c=>c.request.mode==='work').length,1);
  assert.equal(f.verifications.length,0);
  const final=f.calls.filter(c=>c.request.mode==='review').at(-1)!;
  assert.match(final.prompt,/recentOwnReceipts/);
  assert.match(final.prompt,/same bytes/);
});

test('MOCK genuinely novel reviewer observations permit longer inspection', async t => {
  const f=fixture(t); let turns=0;
  f.review(async (agentId,request,taskId)=> {
    if(request.order!.id!=='w1-1')return {verdict:'accept',reason:'MOCK reviewed'};
    turns++;
    f.evidence.add({agentId,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'review',toolName:'sandbox_read',
      arguments:{path:'part-'+turns},result:{details:{content:'observed part '+turns}},publishedBefore:[],privateFilesBefore:[]});
    return {verdict:turns<7?'continue':'accept',reason:'MOCK inspection'};
  });
  await createTeacherFullAdapter(f.options).runStage(f.context());
  assert.equal(turns,7);
  assert.equal(f.calls.filter(c=>c.request.mode==='work'&&c.request.order?.id==='w1-1').length,1);
  assert.equal(f.verifications.length,1);
});

test('MOCK fund private evidence retries retain new owner work after the single diagnosis', async t => {
  const f=fixture(t,'fund');let attempts=0;
  f.work(async(agentId,request,taskId)=>{
    if(agentId!=='research')return undefined;
    attempts++;
    if(attempts>=4)return undefined; // Existing MOCK Agent fixture publishes via its actual collaboration tool.
    f.evidence.add({agentId,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'work',toolName:'sandbox_exec',
      arguments:{argv:['mock-inspection',String(attempts)]},result:{content:[],details:{exitCode:0,stdout:'MOCK observation '+attempts}},publishedBefore:f.workspace.list(),privateFilesBefore:[]});
    return {action:'done',summary:'MOCK private work',evidence:['private-unpublished.md']};
  });
  await createTeacherFullAdapter({...f.options,maxModelCalls:40}).runStage(f.context());
  assert.equal(attempts,4);
  assert.equal(f.calls.filter(call=>call.request.mode==='help').length,1);
  assert.equal(f.board().state,'validated');
  const retries=f.calls.filter(call=>call.agentId==='research'&&call.request.mode==='work');
  assert.match(retries[3]!.request.feedback!,/private-unpublished\.md/);
  assert.ok(!retries[3]!.request.feedback!.includes('Peer diagnosis'));
});

test('MOCK unchanged unpublished evidence terminates with one diagnosis', async t=>{
  const f=fixture(t,'fund');
  let attempts=0;
  f.work(async(agentId,request,taskId)=>{
    if(agentId!=='research')return undefined;
    f.evidence.add({agentId,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'work',toolName:'sandbox_exec',
      arguments:{argv:['same-inspection']},result:{content:[],details:{exitCode:0,stdout:'same observation',elapsedMs:++attempts}},publishedBefore:f.workspace.list(),privateFilesBefore:[]});
    f.evidence.add({agentId,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'work',toolName:'fetch_source',
      arguments:{url:'https://mock.invalid/unchanged'},result:{content:[],details:{status:200,content:'same source bytes',evidenceId:'source-'+attempts,retrievedAt:String(attempts)}},publishedBefore:f.workspace.list(),privateFilesBefore:[]});
    return {action:'done',summary:'MOCK unchanged',evidence:['private-unpublished.md']};
  });
  await assert.rejects(createTeacherFullAdapter({...f.options,maxModelCalls:40}).runStage(f.context()),/Repeated unchanged failure after one diagnosis/);
  assert.equal(f.calls.filter(call=>call.request.mode==='help').length,1);
});
