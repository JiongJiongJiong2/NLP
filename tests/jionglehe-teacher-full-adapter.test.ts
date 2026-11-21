import { createGitDeliveryBroker } from '../src/strategies/jionglehe/teacher-full/delivery.js';
import { auditSavedQaReceipts, type QaReviewDecision } from '../src/strategies/jionglehe/teacher-full/qa-receipt-audit.js';
import { HANDOFF_FIXTURE, HANDOFF_REQUIREMENTS } from '../src/strategies/jionglehe/teacher-full/handoff-fixture.js';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { ExecutionView, StageContext } from '../src/scenarios/contracts.js';
import type { WorkOrder } from '../src/strategies/jionglehe/protocol.js';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import { createTeacherFullAdapter, inspectTeacherDeliveryIntents, parseTeacherReviewReply, parseTeacherWorkReply, type TeacherFullAdapterOptions, type TeacherStageVerification } from '../src/strategies/jionglehe/teacher-full/adapter.js';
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
    return (await this.listFiles()).filter(file => files.some(incoming => incoming.path === file.path));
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
  acceptedDelivery?: {orderId:string;artifacts:{path:string;sha256:string;bytes:number}[]};
  developmentProfile?: string; devOrderPhase?: string;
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
  let boundedPlan = false;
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
      id: `${request.requiredOrderPrefix}${i + 1}`, owner, reviewer: boundedPlan && owner === 'dev' ? 'qa' : roles.ids.find(id => id !== owner)!,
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
    boundedPlan() { boundedPlan = true; },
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
  await assert.rejects(createTeacherFullAdapter({ ...f.options, requireGitDelivery: true }).runStage(f.context()), /unchanged failure|no new execution progress|delivery remains pending/);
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
  assert.match(rejected.detail.reason,/Peer review uses published files before Git delivery/);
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


test('MOCK revised batch publication queues only peer-accepted B and resumes queue without repeating review',async t=>{
  const f=fixture(t);let version=0;let reviews=0;let attempts=0;const queued:string[]=[];
  f.work(async(agent,request,taskId)=>{
    if(request.acceptedDelivery){
      if(agent==='dev')assert.equal(request.acceptedDelivery.artifacts.length,2);
      attempts++;
      if(attempts>1){queued.push(...request.acceptedDelivery.artifacts.map(file=>file.sha256));
        f.evidence.add({agentId:agent,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'work',toolName:'request_github_delivery',arguments:{paths:request.acceptedDelivery.artifacts.map(file=>file.path)},result:{details:{status:'pending-not-pushed',artifacts:request.acceptedDelivery.artifacts}}});}
      return {action:'done',summary:'MOCK pending-not-pushed',evidence:request.acceptedDelivery.artifacts.map(file=>file.path)};
    }
    if(agent!=='dev')return undefined;
    version++;const paths=['app.py','extra.md'];for(const path of paths)f.peers.get(agent)!.files.set(path,'MOCK version '+version);
    const published=await f.collaboration.publish(agent,paths);
    const receipt=f.evidence.add({agentId:agent,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'work',toolName:'publish_artifacts',arguments:{paths},result:{details:published}});
    return {action:'done',summary:'MOCK batch',evidence:['app.py','receipt:'+receipt.id]};
  });
  f.review(async(_agent,request)=>{
    if(request.order!.owner!=='dev')return {verdict:'accept',reason:'MOCK'};
    reviews++;
    if(reviews===2)f.evidence.add({agentId:'dev',taskId:'historical-queue',stageId:request.stageId,orderId:request.order!.id,mode:'work',toolName:'request_github_delivery',arguments:{},result:{details:{status:'pending-not-pushed',artifacts:f.workspace.list()}}});
    return {verdict:reviews===1?'revise':'accept',reason:'MOCK explicit A/B review'};
  });
  await createTeacherFullAdapter({...f.options,requireGitDelivery:true}).runStage(f.context());
  assert.equal(version,2);assert.equal(reviews,2);assert.ok(attempts>=3);
  assert.ok(queued.includes(digest('MOCK version 2')));assert.ok(!queued.includes(digest('MOCK version 1')));
  const decisions=f.board().decisions.filter((item:{type:string})=>item.type==='review.decision');assert.equal(decisions[0].detail.verdict,'revise');assert.equal(decisions[1].detail.verdict,'accept');
});



test('MOCK actual controller normalizes A reject, owner repair, exact B QA acceptance and postreview git queue', async t => {
  // Synthetic infrastructure regression only: no subprocess, fixture tests, model API or course task runs.
  const f = fixture(t); f.boundedPlan();
  const candidatePath = HANDOFF_FIXTURE.path, testPath = 'qa/range-total.test.mjs';
  const syntheticTest = 'SYNTHETIC PRIVATE TEST BYTES; NEVER EXECUTED';
  let version = 0, verifierReached = false;
  const add = (agentId: string, request: MockRequest, taskId: string, toolName: string, details: unknown, args: unknown = {}, privateFilesBefore: {path:string;bytes:number;sha256:string}[] = []) => f.evidence.add({
    agentId, taskId, stageId: request.stageId, orderId: request.order!.id, mode: request.mode, toolName, arguments: args,
    result: { details }, publishedBefore: f.collaboration.view(agentId).artifacts, privateFilesBefore,
  });
  f.options.developmentProfile = 'bounded-handoff-v1';
  f.options.requireGitDelivery = true;
  f.options.requirements = () => HANDOFF_REQUIREMENTS;
  f.options.missingAgentTestActions = () => [];
  f.work(async (agentId, request, taskId) => {
    if (request.acceptedDelivery) {
      add(agentId, request, taskId, 'request_github_delivery', { status: 'pending-not-pushed', requestId: 'synthetic-' + taskId, artifacts: request.acceptedDelivery.artifacts });
      return { action: 'done', summary: 'MOCK git queue only; no actual push', evidence: request.acceptedDelivery.artifacts.map(file => file.path) };
    }
    const path = agentId === 'dev' ? candidatePath : `${agentId}-synthetic-report.md`;
    const content = agentId === 'dev' ? (++version === 1 ? 'SYNTHETIC VERSION A' : 'SYNTHETIC VERSION B') : 'SYNTHETIC REPORT';
    f.peers.get(agentId)!.files.set(path, content);
    const published = await f.collaboration.publish(agentId, [path]);
    add(agentId, request, taskId, 'publish_artifacts', published);
    return { action: 'done', summary: 'MOCK publication', evidence: [path] };
  });
  f.review(async (agentId, request, taskId) => {
    if (request.order!.owner !== 'dev') return { verdict: 'accept', reason: 'Synthetic ancillary review', helpAssessments: [] };
    assert.equal(agentId, 'qa');
    const artifact = f.collaboration.view(agentId).artifacts.find(file => file.path === candidatePath)!;
    const imported = await f.collaboration.import(agentId, [{ path: candidatePath, version: artifact.version }]);
    add(agentId, request, taskId, 'import_artifacts', imported);
    const peer = f.peers.get(agentId)!;
    if (!peer.files.has(testPath)) {
      peer.files.set(testPath, syntheticTest);
      add(agentId, request, taskId, 'sandbox_write', { path: testPath, sha256: digest(syntheticTest), bytes: Buffer.byteLength(syntheticTest) }, { path: testPath, content: syntheticTest });
    }
    const failed = version === 1;
    add(agentId, request, taskId, 'sandbox_exec', { exitCode: failed ? 1 : 0, timedOut: false }, { argv: ['node', '--test', testPath] }, await peer.listFiles());
    return { verdict: failed ? 'revise' : 'accept', reason: failed ? 'MOCK observed A failure' : 'MOCK same private test passes imported B', helpAssessments: [] };
  });
  f.options.verifyStage = async request => {
    verifierReached = true;
    const board = f.board();
    const audit = auditSavedQaReceipts({ receipts: request.receipts, decisions: board.decisions.filter((event: any) => event.type === 'review.decision').map((event: any) => event.detail as QaReviewDecision), boardEvents: board.decisions, candidatePath, testPath, candidateASha256: digest('SYNTHETIC VERSION A'), currentArtifacts: f.collaboration.view('dev').artifacts }, join(f.root, 'receipts'));
    assert.equal(audit.status, 'verified', audit.message);
    // Same normalization boundary as development session: historical fail/A IDs remain in audit,
    // current B publication is the only successful stage evidence reference.
    return { checks: audit.checks.map(check => ({ ...check, evidence: [candidatePath] })) };
  };
  await createTeacherFullAdapter(f.options).runStage(f.context());
  assert.equal(verifierReached, true);
  const board = f.board();
  assert.equal(board.state, 'validated');
  assert.equal(board.checks[0].status, 'passed');
  const decisions = board.decisions.filter((event: any) => event.type === 'review.decision' && event.detail.owner === 'dev');
  assert.deepEqual(decisions.map((event: any) => event.detail.verdict), ['revise', 'accept']);
  assert.equal(new Set(decisions.map((event: any) => event.detail.orderId)).size, 1);
  const queues = f.evidence.records().filter(receipt => receipt.agentId === 'dev' && receipt.toolName === 'request_github_delivery');
  assert.equal(queues.length, 1);
  assert.equal((queues[0]!.result as any).details.artifacts[0].sha256, digest('SYNTHETIC VERSION B'));
  assert.equal(version, 2);
});



for (const emptyInspection of [false, 'continue', 'accept', 'cap', 'missing-submit', 'stalled-report'] as const) test('MOCK opt-in work contracts authenticate current QA evidence; empty inspection=' + emptyInspection, async t => {
  // Synthetic receipts exercise controller plumbing only. No course-task test is executed.
  const f=fixture(t); f.boundedPlan();
  const candidatePath='src/mock-candidate.mjs',testPath='qa/mock.test.mjs',testBytes='MOCK PRIVATE TEST; NEVER EXECUTED';
  f.options.developmentProfile='bounded-handoff-v1';f.options.requireGitDelivery=true;f.options.workContracts=true;
  f.options.workContractAudit={candidatePath,testPath,candidateASha256:digest('MOCK A')};
  f.options.requirements=()=>[{id:'private-qa-repair-retest',description:'MOCK infrastructure provenance only'}];
  f.options.missingAgentTestActions=()=>[];
  let version=0,qaTurns=0,leadReviewTurns=0,currentCheck:AgentToolReceipt|undefined;
  const add=(agentId:string,request:MockRequest,taskId:string,toolName:string,details:unknown,args:unknown={},privateFilesBefore:{path:string;bytes:number;sha256:string}[]=[])=>f.evidence.add({
    agentId,taskId,stageId:request.stageId,orderId:request.order!.id,mode:request.mode,toolName,arguments:args,
    result:{details},publishedBefore:f.collaboration.view(agentId).artifacts,privateFilesBefore,
  });
  f.work(async(agentId,request,taskId)=>{
    if(request.acceptedDelivery){
      add(agentId,request,taskId,'request_github_delivery',{status:'pending-not-pushed',requestId:'mock-'+taskId,artifacts:request.acceptedDelivery.artifacts});
      return {action:'done',summary:'MOCK queued',evidence:request.acceptedDelivery.artifacts.map(file=>file.path)};
    }
    const peer=f.peers.get(agentId)!;
    if(agentId==='qa'){
      qaTurns++;
      const context=request as MockRequest & {priorQaReview:{status:string;historyOnly:{id:string;historyOnly:boolean}[]};recentOwnReceipts:{id:string}[]};
      assert.equal(context.priorQaReview.status,'verified');
      assert.equal(context.priorQaReview.historyOnly.length,5);
      assert.ok(context.priorQaReview.historyOnly.every(receipt=>receipt.historyOnly));
      const prior=f.evidence.records().find(receipt=>receipt.mode==='review'&&receipt.agentId==='qa'&&receipt.toolName==='sandbox_exec'&&(receipt.result as any).details.exitCode===0)!;
      assert.ok(!context.recentOwnReceipts.some(receipt=>receipt.id===prior.id));
      if(qaTurns===1){
        const action={action:'done',summary:'MOCK invalid historical claim',evidence:['receipt:'+prior.id]};
        f.evidence.add({agentId,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'work',toolName:'submit_work',arguments:{workAction:action},error:'MOCK stale private report preflight rejection'});
        return action;
      }
      if(qaTurns===2)currentCheck=add(agentId,request,taskId,'sandbox_exec',{exitCode:0,timedOut:false},{argv:['node','--test',testPath]},await peer.listFiles());
      if(qaTurns>=2 && (emptyInspection==='stalled-report'||qaTurns===2&&(emptyInspection==='cap'||emptyInspection==='missing-submit'))){
        if(emptyInspection==='cap')f.evidence.add({agentId,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'work',toolName:'sandbox_read',arguments:{path:candidatePath},result:{details:{path:candidatePath,content:peer.files.get(candidatePath)}}});
        if(emptyInspection==='missing-submit')f.evidence.add({agentId,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'work',toolName:'submit_work',
          arguments:{workAction:{action:'done',summary:'MOCK missing report',evidence:[`acceptance/${request.stageId}.json`]},publishPaths:[`acceptance/${request.stageId}.json`]},privateFilesBefore:await peer.listFiles(),error:"FileNotFoundError: '/workspace/acceptance/"+request.stageId+".json'"});
        return {action:'continue',summary:'MOCK report still missing after actual execution',evidence:['receipt:'+currentCheck!.id]};
      }
      if(qaTurns===3&&(emptyInspection==='cap'||emptyInspection==='missing-submit')){
        assert.deepEqual((request as unknown as {qaReportRecovery:unknown}).qaReportRecovery,{reportPath:`acceptance/${request.stageId}.json`,executionReceiptId:currentCheck!.id});
        assert.equal(request.repair,undefined,'report recovery keeps ordinary tools available');
      }
      const reportPath=`acceptance/${request.stageId}.json`;
      const matrix={schemaVersion:1,scenarioId:'software',stageId:request.stageId,author:'qa',
        checks:[{id:'private-qa-repair-retest',status:'passed',evidence:['receipt:'+(qaTurns===2?prior.id:currentCheck!.id)],message:'MOCK observation'}],
        history:[{evidence:['receipt:'+prior.id],message:'MOCK historical accepted review only'}]};
      const content=JSON.stringify(matrix);peer.files.set(reportPath,content);
      add(agentId,request,taskId,'sandbox_write',{path:reportPath,sha256:digest(content),bytes:Buffer.byteLength(content)},{path:reportPath,content});
      const published=await f.collaboration.publish(agentId,[reportPath]);
      add(agentId,request,taskId,'publish_artifacts',published);
      const workAction={action:'done',summary:'MOCK current QA submission',evidence:[reportPath,'receipt:'+currentCheck!.id]};
      add(agentId,request,taskId,'submit_work',{workAction},{workAction});
      return workAction;
    }
    const path=agentId==='dev'?candidatePath:agentId+'-mock.md';
    const content=agentId==='dev'?(++version===1?'MOCK A':'MOCK B'):'MOCK artifact';
    peer.files.set(path,content);const published=await f.collaboration.publish(agentId,[path]);
    add(agentId,request,taskId,'publish_artifacts',published);
    return {action:'done',summary:'MOCK published',evidence:[path]};
  });
  f.review(async(agentId,request,taskId)=>{
    if(request.order!.owner==='qa'){
      leadReviewTurns++;
      const packet=(request as unknown as {finalQaReview?:{report:{path:string}}}).finalQaReview;
      assert.ok(packet,'final QA reviewer receives concrete review packet');
      if((emptyInspection==='continue'||emptyInspection==='accept') && leadReviewTurns===1)return {verdict:emptyInspection,reason:'MOCK no observation yet'};
      const path=packet.report.path;
      const artifact=f.collaboration.view(agentId).artifacts.find(file=>file.path===path)!;
      add(agentId,request,taskId,'import_artifacts',await f.collaboration.import(agentId,[{path,version:artifact.version}]));
      const content=f.peers.get(agentId)!.files.get(path)!;
      add(agentId,request,taskId,'sandbox_read',{path,content,sha256:digest(content),bytes:Buffer.byteLength(content)},{path});
      return {verdict:'accept',reason:'MOCK inspected current matrix'};
    }
    if(request.order!.owner!=='dev')return {verdict:'accept',reason:'MOCK ancillary review'};
    const artifact=f.collaboration.view(agentId).artifacts.find(file=>file.path===candidatePath)!;
    add(agentId,request,taskId,'import_artifacts',await f.collaboration.import(agentId,[{path:candidatePath,version:artifact.version}]));
    const peer=f.peers.get(agentId)!;
    if(!peer.files.has(testPath)){
      peer.files.set(testPath,testBytes);
      add(agentId,request,taskId,'sandbox_write',{path:testPath,sha256:digest(testBytes),bytes:Buffer.byteLength(testBytes)},{path:testPath,content:testBytes});
    }
    add(agentId,request,taskId,'sandbox_exec',{exitCode:version===1?1:0,timedOut:false},{argv:['node','--test',testPath]},await peer.listFiles());
    return {verdict:version===1?'revise':'accept',reason:'MOCK observed result'};
  });
  f.options.verifyStage=async()=>[{id:'private-qa-repair-retest',status:'passed',evidence:[candidatePath],message:'MOCK infrastructure verification only'}];
  const stageContext=f.context();const originalExecute=stageContext.execute;
  stageContext.execute=async(agentId,prompt,view)=>{
    const result=await originalExecute(agentId,prompt,view);
    if(agentId==='qa'&&prompt.includes('"mode":"work"')&&(emptyInspection==='stalled-report'&&qaTurns>=2||qaTurns===2&&(emptyInspection==='cap'||emptyInspection==='missing-submit'))){
      return {...result,status:'failed',answer:'',error:emptyInspection==='missing-submit'?'Agent produced no text answer':'Model call limit reached (6)'};
    }
    return result;
  };
  if(emptyInspection==='stalled-report'){
    await assert.rejects(createTeacherFullAdapter(f.options).runStage(stageContext),/QA report recovery made no progress/);
    assert.equal(qaTurns,3);
    assert.equal(f.board().accepted.length,2);
    assert.equal(f.board().decisions.filter((event:any)=>event.type==='work-contract.qa-report-recovery').length,1);
    return;
  }
  await createTeacherFullAdapter(f.options).runStage(stageContext);
  assert.equal(qaTurns,3);assert.equal(version,2);assert.equal(f.board().state,'validated');
  assert.equal(leadReviewTurns,emptyInspection==='continue'||emptyInspection==='accept'?2:1);
  assert.ok(f.board().accepted.some((item:any)=>item.order.owner==='lead'));
  if(emptyInspection==='cap'||emptyInspection==='missing-submit')assert.equal(f.board().decisions.filter((event:any)=>event.type==='work-contract.qa-report-recovery').length,1);
  const rejects=f.board().decisions.filter((event:any)=>event.type==='work.evidence-rejected'&&event.detail.orderId==='w1-3');
  assert.equal(rejects.length,emptyInspection==='cap'||emptyInspection==='missing-submit'?0:1);
  if(rejects.length)assert.match(rejects[0].detail.reason,/submitted current QA/);
  const repairs=f.board().decisions.filter((event:any)=>event.type==='protocol.repair');
  const nativeRepair=repairs.find((event:any)=>/Scoped final QA requires native submit_work/.test(event.detail.error));
  assert.ok(nativeRepair,'a prose done action cannot replace actual QA native submission');
  assert.match(nativeRepair.detail.error,/submit_work\(\{qaReport:\{executionReceiptId:"actual-bare-tool-ID"/);
  assert.match(nativeRepair.detail.error,/qaReport as the only top-level key/);
  assert.equal(f.board().decisions.filter((event:any)=>event.type==='work-contract.qa-verified').length,1);
});

test('MOCK work contracts fail closed without trusted scope before executing an agent',t=>{
  const f=fixture(t);
  assert.throws(()=>createTeacherFullAdapter({...f.options,workContracts:true}),/trusted candidate\/test audit scope/);
  assert.equal(f.calls.length,0);
});

test('MOCK identical bytes republished while reviewer operates cannot inherit acceptance',async t=>{
  const f=fixture(t);
  f.review(async(_agent,request)=>{
    if(request.order!.owner==='dev')await f.collaboration.publish('dev',['app.py']);
    return {verdict:'accept',reason:'MOCK stale identity'};
  });
  await assert.rejects(createTeacherFullAdapter(f.options).runStage(f.context()),/publication changed during peer review/);
  assert.equal(f.board().accepted.length,0);
  assert.ok(!f.board().decisions.some((item:{type:string;detail:{verdict?:string}})=>item.type==='review.decision'&&item.detail.verdict==='accept'));
});


test('MOCK stale publication receipt cannot relabel identical bytes as a newer registered version',async t=>{
  const f=fixture(t);let calls=0;
  f.work(async(agent,request,taskId)=>{
    if(agent!=='dev')return undefined;
    calls++;f.peers.get(agent)!.files.set('app.py','MOCK identical bytes');
    const stale=await f.collaboration.publish(agent,['app.py']);
    const receipt=f.evidence.add({agentId:agent,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'work',toolName:'publish_artifacts',arguments:{paths:['app.py']},result:{details:stale}});
    await f.collaboration.publish(agent,['app.py']);
    return {action:'done',summary:'MOCK stale receipt with current explicit path',evidence:['app.py','receipt:'+receipt.id]};
  });
  await assert.rejects(createTeacherFullAdapter(f.options).runStage(f.context()));
  assert.ok(calls>0);assert.equal(f.board().accepted.length,0);
  assert.ok(f.board().decisions.some((item:{type:string;detail:{reason?:string}})=>item.type==='work.evidence-rejected'&&item.detail.reason?.includes('Publication receipt references stale')));
});


test('MOCK bounded published continuation delegates QA and requires fresh publication after revision', async t => {
  const f=fixture(t); f.boundedPlan(); f.options.developmentProfile='bounded-handoff-v1';
  let turns=0; let reviews=0;
  f.work(async (agent,request,taskId)=>{
    if(agent!=='dev')return;
    turns++;
    assert.equal(request.developmentProfile,'bounded-handoff-v1');
    assert.equal(request.devOrderPhase,turns===1?'awaiting-initial-review':'repairing-after-qa-revise');
    const path='app.py';
    if(turns!==2){
      f.peers.get(agent)!.files.set(path,`MOCK candidate ${turns}`);
      const artifacts=await f.collaboration.publish(agent,[path]);
      f.evidence.add({agentId:agent,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'work',toolName:'publish_artifacts',arguments:{paths:[path]},result:{content:[],details:{artifacts}},publishedBefore:[],privateFilesBefore:[]});
    }
    f.evidence.add({agentId:agent,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'work',toolName:'send_message',arguments:{to:'qa',text:`Please review ${path}`},result:{content:[],details:{ok:true}},publishedBefore:[],privateFilesBefore:[]});
    return {action:'continue',summary:'Published draft for QA',evidence:[path]};
  });
  f.review(async (_agent,request)=>{
    if(request.order!.owner==='dev'){
      reviews++;
      assert.equal(turns,reviews===1?1:3,'no stale candidate review and no polling before initial QA');
      return {verdict:reviews===1?'revise':'accept',reason:'MOCK concrete revision',helpAssessments:[]};
    }
    return {verdict:'accept',reason:'MOCK',helpAssessments:[]};
  });
  await createTeacherFullAdapter(f.options).runStage(f.context());
  assert.equal(reviews,2); assert.equal(turns,3);
});

for(const interruption of ['blank','throw','malformed','ambiguous']){
  test(`MOCK durable accepted delivery reconciles before retry (${interruption})`,async t=>{
    const f=fixture(t);f.report();const context=f.context();const execute=context.execute;
    const queued=new Map<string, ReturnType<NonNullable<TeacherFullAdapterOptions['deliveryReconcile']>>>();
    let deliveryCalls=0;
    const options:TeacherFullAdapterOptions={...f.options,requireGitDelivery:true,
      deliveryReconcile:(_agent,scope)=>queued.get(scope.acceptedDelivery!.acceptanceId)??{status:'absent-safe'}};
    context.execute=async(agentId,prompt,view)=>{
      const request=JSON.parse(/TEACHER_FULL_REQUEST\n([^\n]+)\nEND_TEACHER_FULL_REQUEST/u.exec(prompt)![1]!);
      if(!request.acceptedDelivery){
        const result=await execute(agentId,prompt,view);
        if(agentId==='qa'&&request.mode==='work'){
          const answer=JSON.parse(result.answer);answer.evidence.push('app.py');
          return {...result,answer:JSON.stringify(answer)};
        }
        return result;
      }
      if(agentId==='qa')assert.deepEqual(request.acceptedDelivery.artifacts.map((file:{path:string})=>file.path),['qa-report.md'],'QA citation does not transfer dev publication ownership');
      deliveryCalls++;
      const intent=f.board().deliveryIntents.find((item:{acceptanceId:string})=>item.acceptanceId===request.acceptedDelivery.acceptanceId);
      assert(intent,'acceptance intent persisted before owner side effect');
      assert(intent.originalTaskId);assert(intent.reviewTaskIds.length);
      queued.set(intent.acceptanceId,interruption==='ambiguous'?{status:'ambiguous',reason:'MOCK incomplete durable journal'}:
        {status:'exact-confirmed',requestId:'mock-durable-request',requestSha256:'a'.repeat(64),privateCommit:'b'.repeat(40),privateCommitCreated:true,artifacts:request.acceptedDelivery.artifacts,message:'MOCK durable boundary'});
      if(interruption==='throw')throw new Error('MOCK lost acknowledgement');
      return {taskId:'mock-delivery-'+deliveryCalls,agentId,status:interruption==='blank'?'failed':'success',answer:interruption==='blank'?'':'malformed',error:'Agent produced no text answer',elapsedMs:0,
        usage:{inputTokens:1,outputTokens:0,totalTokens:1,modelCalls:1,toolCalls:0}};
    };
    if(interruption==='ambiguous'){
      await assert.rejects(createTeacherFullAdapter(options).runStage(context),/storage ambiguous.*refusing duplicate/);
      assert.equal(deliveryCalls,1);assert.equal(f.verifications.length,0);
    }else{
      await createTeacherFullAdapter(options).runStage(context);
      assert.equal(deliveryCalls,4);assert.equal(f.board().state,'validated');
      const qaOrder=f.verifications[0]!.accepted.find(work=>work.order.owner==='qa')!.order.id;
      const qaQueued=f.board().decisions.find((event:{type:string;detail:{orderId:string}})=>event.type==='work.delivery-queued'&&event.detail.orderId===qaOrder);
      assert.deepEqual(qaQueued.detail.artifacts.map((file:{path:string})=>file.path),['qa-report.md'],'delivery event records only actual QA-owned queued files');
      assert.equal(f.board().decisions.filter((d:{type:string})=>d.type==='protocol.repair').length,0);
      assert.equal(f.calls.filter(call=>call.request.mode==='review').length,4);
      assert.equal(f.evidence.records().filter(receipt=>receipt.toolName==='request_github_delivery').length,0,'reconciliation never fabricates Agent receipts');
    }
  });
}

for(const lostAck of [true,false])test('MOCK real adapter and local broker reconcile durable request; lost ACK='+lostAck,async t=>{
  const f=fixture(t);const context=f.context();const execute=context.execute;
  let commits=0;let deliveryCalls=0;let sawContinuedWork=false;
  const brokerOptions:Parameters<typeof createGitDeliveryBroker>[0]={root:join(f.root,'broker'),workspace:f.workspace,
    manager:{createAgent:async agentId=>({
      exportFiles:async paths=>f.peers.get(agentId)!.exportFiles(paths),
      gitCommit:async()=>{commits++;return {argv:['git','commit'],elapsedMs:0,truncated:false,exitCode:0,timedOut:false,stdout:'MOCK private Git commit',stderr:''};},
      execute:async argv=>({argv:[...argv],elapsedMs:0,truncated:false,exitCode:0,timedOut:false,stdout:argv[1]==='rev-parse'?'b'.repeat(40)+'\n':'',stderr:''}),
    })} as Parameters<typeof createGitDeliveryBroker>[0]['manager'],
    agentIds:f.roles.ids,scenarioId:'software',attemptId:'mock-lost-ack',phase:'dev'};
  const broker=createGitDeliveryBroker(brokerOptions);
  context.execute=async(agentId,prompt,view)=>{
    const request=JSON.parse(/TEACHER_FULL_REQUEST\n([^\n]+)\nEND_TEACHER_FULL_REQUEST/u.exec(prompt)![1]!);
    if(!request.acceptedDelivery){
      if(deliveryCalls&&request.mode==='work')sawContinuedWork=true;
      return execute(agentId,prompt,view);
    }
    deliveryCalls++;
    assert.match(request.feedback,/then submit done/,'legacy profile preserves ordinary completion instruction');
    const intent=f.board().deliveryIntents.find((item:{acceptanceId:string})=>item.acceptanceId===request.acceptedDelivery.acceptanceId);
    assert(intent,'intent is on disk before real local broker invocation');
    const tool=broker.tools(agentId,intent.scope)[0]!;
    await tool.execute('mock-native-tool-'+deliveryCalls,{paths:request.acceptedDelivery.artifacts.map((file:{path:string})=>file.path),message:'MOCK private sandbox Git'},undefined);
    if(lostAck)throw new Error('MOCK lost provider ACK after durable broker files');
    return {taskId:'actual-queue-'+deliveryCalls,agentId,status:'success',answer:'',elapsedMs:0,usage:{inputTokens:1,outputTokens:1,totalTokens:2,modelCalls:1,toolCalls:1}};
  };
  await createTeacherFullAdapter({...f.options,...(!lostAck?{maxModelCalls:12}:{}),requireGitDelivery:true,deliveryReconcile:broker.reconcile}).runStage(context);
  assert.equal(f.board().state,'validated');assert(sawContinuedWork);
  if(!lostAck){assert.equal(f.board().modelCalls,12);assert.equal(f.verifications.length,1,'last-call durable queue leaves offline verifier runnable');}
  const intents=f.board().deliveryIntents;
  assert.equal(commits,intents.length);assert.equal(deliveryCalls,intents.length);
  assert.equal(readdirSync(join(f.root,'broker','requests')).filter(name=>name.endsWith('.json')).length,intents.length);
  assert.equal(f.evidence.records().filter(receipt=>receipt.toolName==='request_github_delivery').length,0,'MOCK adapter reconciliation fabricates no Agent receipt');
  assert.equal(f.board().decisions.filter((event:{type:string})=>event.type==='protocol.repair').length,0);
  const recreated=createGitDeliveryBroker(brokerOptions);
  const boardPath=join(f.root,'controller','task-1','board.json');
  const before=readdirSync(join(f.root,'broker','requests'));
  const inspected=inspectTeacherDeliveryIntents(boardPath,recreated.reconcile);
  assert.equal(inspected.length,intents.length);
  for(const item of inspected){
    assert.equal(item.reconciliation.status,'exact-confirmed');
    if(item.reconciliation.status!=='exact-confirmed')throw new Error('MOCK expected confirmed');
    const path=join(f.root,'broker','requests',item.reconciliation.requestId+'.json');
    assert.equal(digest(readFileSync(path,'utf8')),item.reconciliation.requestSha256);
    assert.equal(readFileSync(path+'.sha256','utf8').trim(),item.reconciliation.requestSha256);
  }
  assert.deepEqual(readdirSync(join(f.root,'broker','requests')),before,'inspection writes nothing');
  const first=inspected[0]!.reconciliation;
  if(first.status!=='exact-confirmed')throw new Error('MOCK expected confirmed');
  writeFileSync(join(f.root,'broker','requests',first.requestId+'.json'),'corrupt MOCK request');
  assert.equal(inspectTeacherDeliveryIntents(boardPath,recreated.reconcile)[0]!.reconciliation.status,'ambiguous');
  await assert.rejects(recreated.request(intents[0].owner,intents[0].scope,intents[0].scope.acceptedDelivery.artifacts.map((file:{path:string})=>file.path),'MOCK retry','mock-retry'),/consistent verified pending request/);
  assert.equal(commits,intents.length,'corrupt durable record blocks duplicate side effects');
});

for(const repairCitation of [true,false]){
  test(`MOCK governed current work receipt guide requires Agent resubmission (${repairCitation})`,async t=>{
    const f=fixture(t);f.boundedPlan();const context=f.context();const execute=context.execute;
    let historicalId='';let stalePublicationId='';let corrected=false;let qaWorkTurns=0;
    f.review(async(agentId,request,taskId)=>{
      if(agentId==='qa'&&!historicalId){
        historicalId=f.evidence.add({agentId,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'review',toolName:'sandbox_exec',arguments:{mock:true},publishedBefore:f.workspace.list(),result:{details:{exitCode:0}}}).id;
      }
      return {verdict:'accept',reason:'MOCK actual peer review',helpAssessments:[]};
    });
    context.execute=async(agentId,prompt,view)=>{
      const request=JSON.parse(/TEACHER_FULL_REQUEST\n([^\n]+)\nEND_TEACHER_FULL_REQUEST/u.exec(prompt)![1]!);
      if(agentId!=='qa'||request.mode!=='work')return execute(agentId,prompt,view);
      qaWorkTurns++;
      if(qaWorkTurns===1){
        const result=await execute(agentId,prompt,view);
        f.peers.get('qa')!.files.set('qa-note.md','MOCK unchanged bytes');
        const stale=await f.collaboration.publish('qa',['qa-note.md']);
        stalePublicationId=f.evidence.add({agentId,taskId:result.taskId,stageId:request.stageId,orderId:request.order.id,mode:'work',toolName:'publish_artifacts',arguments:{},result:{details:stale}}).id;
        await f.collaboration.publish('qa',['qa-note.md']);
        for(let i=0;i<15;i++)f.evidence.add({agentId,taskId:result.taskId,stageId:request.stageId,orderId:request.order.id,mode:'work',toolName:'sandbox_read',arguments:{mock:i},result:{details:{ok:true}}});
        assert(historicalId);const answer=JSON.parse(result.answer);answer.evidence=['receipt:'+historicalId];
        return {...result,answer:JSON.stringify(answer)};
      }
      assert.match(request.feedback,/historyOnlyOwnReceipts/);
      assert(request.workReceiptEvidence.historyOnlyOwnReceipts.some((receipt:{id:string})=>receipt.id===historicalId));
      const current=request.workReceiptEvidence.allowedCurrentOrderWorkReceipts.find((receipt:{toolName:string})=>receipt.toolName==='sandbox_exec');
      assert(!request.workReceiptEvidence.allowedCurrentOrderWorkReceipts.some((receipt:{id:string})=>receipt.id===stalePublicationId),'stale publication never advertised as allowed');
      assert(request.workReceiptEvidence.historyOnlyOwnReceipts.some((receipt:{id:string})=>receipt.id===stalePublicationId),'stale publication marked history-only');
      assert(current);assert.equal(current.observedStatus,'successful');assert.equal(current.mode,'work');
      assert(!request.recentOwnReceipts.some((receipt:{id:string})=>receipt.id===historicalId));
      corrected=repairCitation;
      return {taskId:'mock-qa-resubmit-'+qaWorkTurns,agentId,status:'success',answer:JSON.stringify({action:'done',summary:'MOCK Agent explicitly resubmitted evidence',evidence:['receipt:'+(repairCitation?current.id:historicalId)]}),elapsedMs:0,usage:{inputTokens:1,outputTokens:1,totalTokens:2,modelCalls:1,toolCalls:0}};
    };
    const run=createTeacherFullAdapter({...f.options,developmentProfile:'bounded-handoff-v1',deliveryReconcile:()=>({status:'absent-safe'})}).runStage(context);
    if(repairCitation){await run;assert(corrected);assert.equal(qaWorkTurns,2);assert.equal(f.board().state,'validated');}
    else {await assert.rejects(run,/Repeated unchanged failure|evidence repair made no new execution progress/);assert(!corrected);assert.equal(f.verifications.length,0);}
    assert(f.board().decisions.some((event:{type:string})=>event.type==='work.evidence-rejected'));
  });
}

for(const recover of [true,false])test(`MOCK reviewer operational recovery delegates diagnosis without granting acceptance (${recover})`,async t=>{
  const f=fixture(t);let turns=0;let diagnoses=0;let ownRetest=false;const helperReceipts:string[]=[];
  const context=f.context();const execute=context.execute;
  context.execute=async(agentId,prompt,view)=>{
    const request=JSON.parse(/TEACHER_FULL_REQUEST\n([^\n]+)\nEND_TEACHER_FULL_REQUEST/u.exec(prompt)![1]!);
    if(request.mode==='help'&&request.order?.id==='w1-1'){
      diagnoses++;assert.notEqual(agentId,'dev');assert.notEqual(agentId,'lead');
      assert.equal(f.verifications.length,0,'diagnosis cannot complete acceptance');
      const result=await execute(agentId,prompt,view);
      for(const toolName of ['browser_run','sandbox_exec'])helperReceipts.push(f.evidence.add({agentId,taskId:result.taskId,stageId:request.stageId,orderId:request.order.id,mode:'help',toolName,arguments:{mock:'actual helper tool invocation'},result:{details:{execution:'completed',passed:true,assertions:1,exitCode:0}}}).id);
      return result;
    }
    return execute(agentId,prompt,view);
  };
  f.review(async(agentId,request,taskId)=>{
    if(request.order!.id!=='w1-1')return {verdict:'accept',reason:'MOCK ordinary review'};
    turns++;assert.equal(agentId,'lead','original reviewer retains verdict responsibility');
    if(turns===2){
      const recovery=(request as MockRequest&{reviewRecovery:{serviceIds:string[]}}).reviewRecovery;
      assert.deepEqual(recovery.serviceIds,['latest']);assert.match(request.feedback!,/browser_run/);
    }
    if(recover&&turns===3){
      assert.equal(diagnoses,1);assert.match(request.feedback!,/Operational recovery|diagnosis/i);
      f.evidence.add({agentId,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'review',toolName:'browser_run',arguments:{url:'http://service.mock:9003/'},result:{details:{execution:'completed',passed:true,assertions:1}}});
      ownRetest=true;return {verdict:'accept',reason:'MOCK reviewer performed own retest'};
    }
    f.evidence.add({agentId,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'review',toolName:'sandbox_exec',arguments:{argv:['python','-c','fetch http://127.0.0.1:'+String(9000+turns)]},result:{details:{exitCode:turns%2,stdout:turns%2?'':'ConnectionRefusedError: [Errno 111] Connection refused',stderr:turns%2?'ConnectionRefusedError: [Errno 111] Connection refused':''}}});
    return {verdict:'continue',reason:'MOCK loopback probe failed'};
  });
  const run=createTeacherFullAdapter({...f.options,services:()=>[{id:'latest',url:'http://127.0.0.1:9001/',agentId:'lead'},{id:'latest2',url:'http://127.0.0.1:9002/',agentId:'lead'},{id:'latest3',url:'http://127.0.0.1:9003/',agentId:'lead'},{id:'latest4',url:'http://127.0.0.1:9004/',agentId:'lead'}]}).runStage(context);
  if(recover){await run;assert(ownRetest);assert.equal(f.verifications.length,1);
    assert(helperReceipts.length===2);assert(helperReceipts.every(id=>f.evidence.records().some(r=>r.id===id)));
    assert(!f.verifications[0]!.receipts.some(r=>helperReceipts.includes(r.id)),'advisory help receipts never enter final verification');
    assert(f.verifications[0]!.receipts.some(r=>r.agentId==='qa'&&r.mode==='work'&&r.toolName==='browser_run'),'QA independently tests afterwards');
  }
  else {await assert.rejects(run,/progress|recovery|block/i);assert.equal(f.verifications.length,0);}
  assert.equal(diagnoses,1,'one actual project Agent diagnosis');
});


test('MOCK prose-only review turns and failed peer diagnosis cannot erase an observed blocker',async t=>{
  const f=fixture(t);const context=f.context();const execute=context.execute;let turns=0;let diagnoses=0;
  context.execute=async(agentId,prompt,view)=>{
    const request=JSON.parse(/TEACHER_FULL_REQUEST\n([^\n]+)\nEND_TEACHER_FULL_REQUEST/u.exec(prompt)![1]!);
    if(request.mode==='help'){diagnoses++;throw new Error('MOCK helper unavailable');}
    return execute(agentId,prompt,view);
  };
  f.review(async(agentId,request,taskId)=>{
    turns++;
    if(turns===1)f.evidence.add({agentId,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'review',toolName:'sandbox_exec',arguments:{argv:['curl','http://127.0.0.1:9245/']},result:{details:{exitCode:1,stderr:'ECONNREFUSED'}}});
    if(turns===3)assert.match(request.feedback!,/Peer diagnosis failed/);
    return {verdict:'continue',reason:'MOCK changed prose without a native alternative '+turns};
  });
  await assert.rejects(createTeacherFullAdapter({...f.options,services:()=>[{id:'active',url:'http://127.0.0.1:9245/'}]}).runStage(context),/operational blocker persisted/);
  assert.equal(turns,4);assert.equal(diagnoses,1);assert.equal(f.verifications.length,0);
  assert(f.board().decisions.some((d:{type:string})=>d.type==='review.recovery-diagnosis-failed'));
});

test('MOCK targeted acceptance repairs only failed items with the original tester', async t => {
  const f=fixture(t);
  let runs=0;
  const original=f.options.verifyStage;
  f.options.targetedAcceptance=true;
  f.options.verifyStage=async request=>{
    const result=await original(request);
    if(++runs===1)return {checks:[{id:'mock.required',status:'unverified',evidence:[],message:'Missing current checklist evidence'}]};
    return result;
  };
  await createTeacherFullAdapter(f.options).runStage(f.context());
  const repairs=f.calls.filter(call=>call.request.mode==='work'&&call.request.order?.id.startsWith('gate-repair-'));
  assert.equal(repairs.length,1);
  assert.equal(repairs[0]!.agentId,f.roles.tester);
  assert.match(repairs[0]!.request.order!.goal,/mock.required.*Missing current checklist evidence/);
  assert.equal(f.calls.filter(call=>call.request.mode==='plan').length,1);
  assert.equal(f.verifications[1]!.accepted.length,5);
});


 test('MOCK targeted same-order paid continuation preserves receipt references and never repeats exhausted work',async t=>{
 const f=fixture(t);f.options.targetedAcceptance=true;
 const context=f.context();const execute=context.execute;let failed=false;let continued=false;
 context.execute=async(agentId,prompt,view)=>{
  if(agentId!=='dev'||!prompt.includes('"mode":"work"'))return execute(agentId,prompt,view);
  const request=JSON.parse(/TEACHER_FULL_REQUEST\n([^\n]+)\nEND_TEACHER_FULL_REQUEST/u.exec(prompt)![1]!);
  if(failed){
   assert(request.progressContinuation);assert(request.progressContinuation.receiptIds.length);
   assert.equal(request.repair,undefined);assert.match(prompt,/Do not repeat completed side effects/);
   continued=true;
   return {taskId:'paid-followup',agentId,status:'success',answer:JSON.stringify({action:'done',summary:'completed using existing sandbox publication',evidence:['app.py']}),elapsedMs:0,usage:{inputTokens:1,outputTokens:1,totalTokens:2,modelCalls:1,toolCalls:0}};
  }
  failed=true;const result=await execute(agentId,prompt,view);
  return {...result,status:'failed',answer:'',error:'Model call limit reached (6)'};
 };
 await createTeacherFullAdapter(f.options).runStage(context);
 assert(continued);assert.equal(f.board().state,'validated');
 });

test('MOCK partial native checklist resumes outstanding authoring while global verification remains explicit',async t=>{
 const f=fixture(t);f.options.targetedAcceptance=true;const context=f.context();const execute=context.execute;
 let recorded=false;let continued=false;let verifications=0;const original=f.options.verifyStage;
 context.execute=async(agentId,prompt,view)=>{
  const request=JSON.parse(/TEACHER_FULL_REQUEST\n([^\n]+)\nEND_TEACHER_FULL_REQUEST/u.exec(prompt)![1]!);
  if(agentId===f.roles.tester&&request.mode==='work'&&request.order.id.startsWith('gate-repair-')){
   continued=true;assert.deepEqual(request.checklistContinuation.outstandingRequirementIds,['mock.required']);
   assert.match(request.order.goal,/Global verification limitations/);assert.match(prompt,/not independently passed/);
  }
  const result=await execute(agentId,prompt,view);
  if(!recorded&&agentId===f.roles.tester&&request.mode==='work'){
   recorded=true;f.options.evidence.add({agentId,taskId:result.taskId,stageId:'task-1',orderId:request.order.id,mode:'work',toolName:'acceptance_checklist',arguments:{checks:[]},result:{details:{remaining:['mock.required'],invalid:[]}},});
  }
  return result;
 };
 f.options.verifyStage=async request=>++verifications===1?{checks:[{id:'mock.required',status:'unverified',evidence:[],message:'Global missing publication and role evidence'}]}:original(request);
 await createTeacherFullAdapter(f.options).runStage(context);assert(continued);
});

test('MOCK original opt-in gives owner one ordinary-tool closeout after published work exhausts',async t=>{
 const f=fixture(t);f.options.orderHandoff=true;f.options.targetedAcceptance=true;
 const context=f.context();const execute=context.execute;let exhausted=false;let closed=false;
 context.execute=async(agentId,prompt,view)=>{
  if(agentId!=='dev'||!prompt.includes('"mode":"work"'))return execute(agentId,prompt,view);
  const request=JSON.parse(/TEACHER_FULL_REQUEST\n([^\n]+)\nEND_TEACHER_FULL_REQUEST/u.exec(prompt)![1]!);
  if(exhausted){
   assert(request.orderCloseout.receiptIds.length);assert.equal(request.repair,undefined);
   assert.match(prompt,/known issues and actual receipts/);closed=true;
   return {taskId:'owner-closeout',agentId,status:'success',answer:JSON.stringify({action:'done',summary:'Owner hands off exact current candidate; independent quality pending',evidence:['app.py']}),elapsedMs:0,usage:{inputTokens:1,outputTokens:1,totalTokens:2,modelCalls:1,toolCalls:0}};
  }
  exhausted=true;const result=await execute(agentId,prompt,view);
  return {...result,status:'failed',answer:'',error:'Model call limit reached (6)'};
 };
 await assert.rejects(createTeacherFullAdapter(f.options).runStage(context),/Reviewer continuation made no new execution progress/);
 assert(closed);assert.notEqual(f.board().state,'validated');
});

test('MOCK original private work gets closeout after second substantive window without automatic success',async t=>{
 const f=fixture(t);f.options.orderHandoff=true;f.options.targetedAcceptance=true;
 f.review(async(agentId,request,taskId)=>{f.evidence.add({agentId,taskId,stageId:request.stageId,orderId:request.order!.id,mode:'review',toolName:'sandbox_read',arguments:{path:'app.py'},result:{content:[{type:'text',text:'MOCK inspected exact current version'}]}});return {verdict:'accept',reason:'MOCK scoped inspection'};});
 const context=f.context();const execute=context.execute;let windows=0;let closeouts=0;
 context.execute=async(agentId,prompt,view)=>{
  if(agentId!=='dev'||!prompt.includes('"mode":"work"'))return execute(agentId,prompt,view);
  const request=JSON.parse(/TEACHER_FULL_REQUEST\n([^\n]+)\nEND_TEACHER_FULL_REQUEST/u.exec(prompt)![1]!);
  if(request.orderCloseout){
   closeouts++;assert.equal(windows,2);assert.equal(f.workspace.list().some(a=>a.path==='app.py'),false);
   assert.equal(request.repair,undefined);
   const published=await f.collaboration.publish(agentId,['app.py']);
   const taskId='private-owner-closeout';const workAction={action:'done',summary:'Owner publishes exact partial with known missing cases',evidence:['app.py']};
   f.evidence.add({agentId,taskId,stageId:request.stageId,orderId:request.order.id,mode:'work',toolName:'publish_artifacts',arguments:{paths:['app.py']},result:{details:published}});
   f.evidence.add({agentId,taskId,stageId:request.stageId,orderId:request.order.id,mode:'work',toolName:'submit_work',arguments:{workAction},result:{details:{workAction}}});
   return {taskId,agentId,status:'failed',answer:'',error:'Agent produced no text answer',elapsedMs:0,usage:{inputTokens:1,outputTokens:1,totalTokens:2,modelCalls:1,toolCalls:2}};
  }
  windows++;const taskId='private-window-'+windows;f.peers.get(agentId)!.files.set('app.py','MOCK private candidate '+windows);
  f.evidence.add({agentId,taskId,stageId:request.stageId,orderId:request.order.id,mode:'work',toolName:'sandbox_write',arguments:{path:'app.py',content:'MOCK private candidate '+windows},result:{details:{path:'app.py',sha256:digest('MOCK private candidate '+windows)}}});
  return {taskId,agentId,status:'failed',answer:'',error:'Model call limit reached (6)',elapsedMs:0,usage:{inputTokens:1,outputTokens:1,totalTokens:2,modelCalls:6,toolCalls:1}};
 };
 await assert.rejects(createTeacherFullAdapter(f.options).runStage(context),/Reviewer continuation made no new execution progress/);assert.equal(closeouts,1);assert.equal(windows,2);
 assert.notEqual(f.board().state,'validated');assert.equal(f.verifications.length,0);
});
