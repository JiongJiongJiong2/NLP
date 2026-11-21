import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import { Type } from '@sinclair/typebox';
import { loadScenarioPack } from '../src/scenarios/pack.js';
import type { RuntimeConfig } from '../src/core/contracts.js';
import type { AgentSandbox } from '../src/strategies/jionglehe/teacher-full/sandbox.js';
import type { ResearchBroker } from '../src/strategies/jionglehe/teacher-full/research.js';
import type { BrowserBroker } from '../src/strategies/jionglehe/teacher-full/browser.js';
import { finalQaReviewRecoveryFirstTool, type TeacherRequest, AgentToolEvidence, createTeacherFullRuntime, type TeacherRuntimeTools } from '../src/strategies/jionglehe/teacher-full/runtime.js';
import { missingAgentTestActions } from '../src/strategies/jionglehe/teacher-full/requirements.js';

const config: RuntimeConfig = { provider: 'mock', model: 'teacher-tool-plumbing', maxTurns: 6,
  maxOutputTokens: 512, timeoutMs: 3000, temperature: 0, contextWindow: 8192 };
const pack = loadScenarioPack('benchmarks/mid-test/pack.json').pack;
const qa = pack.scenarios.find(scenario => scenario.id === 'software')!.agents.find(agent => agent.id === 'qa')!;

for(const variant of ['valid','mixed','failed','unverified','retry-publish','lost-publish','wrong-role','wrong-order','prior-review','wrong-command','dangling','stale','failed-exec','unknown-key','unsupported-status','write-failure','publish-failure'])test('MOCK typed QA report submission '+variant,async t=>{
  const f=fixture(t);const files=new Map<string,string>();
  const candidate={...f.sourceInfo,owner:'dev',version:2,publicationId:'candidate-B'};
  let artifacts=[candidate];let writes=0,publishes=0;
  const info=(path:string,content:string)=>({path,sha256:createHash('sha256').update(content).digest('hex'),bytes:Buffer.byteLength(content)});
  const sandbox=f.dependencies.sandboxes.get('qa')!;
  sandbox.listFiles=async()=>[f.sourceInfo,...[...files].map(([path,content])=>info(path,content))];
  sandbox.writeFile=async(path,content)=>{writes++;if(variant==='write-failure')throw new Error('MOCK write unavailable');files.set(path,content);return info(path,content);};
  f.dependencies.collaboration={view:()=>({artifacts}),tools:()=>[{
    name:'publish_artifacts',label:'MOCK publish',description:'Offline only',parameters:Type.Object({paths:Type.Array(Type.String())}),execute:async()=>{
      publishes++;if(variant==='publish-failure'||variant==='retry-publish'&&publishes===1)throw new Error('MOCK publish unavailable');
      if(variant==='lost-publish')return {content:[],details:[]};
      const artifact={...info('acceptance/task-1.json',files.get('acceptance/task-1.json')!),owner:'qa',version:1,publicationId:'matrix-1'};
      artifacts=[candidate,artifact];return {content:[],details:[artifact]};
    }
  }]};
  const acceptedExecution=f.evidence.add({agentId:'qa',taskId:'accepted-review',stageId:'task-1',orderId:'dev-order',mode:'review',toolName:'sandbox_exec',arguments:{argv:['node','qa/range-total.test.mjs'],cwd:'.'},publishedBefore:[candidate],privateFilesBefore:[f.sourceInfo],result:{details:{exitCode:0,timedOut:false}}});
  const execution=f.evidence.add({agentId:'qa',taskId:'earlier-current-work',stageId:'task-1',orderId:variant==='wrong-order'?'other':'qa-functional',mode:variant==='prior-review'?'review':'work',toolName:'sandbox_exec',arguments:{argv:['node',variant==='wrong-command'?'other.mjs':'qa/range-total.test.mjs'],cwd:'.'},publishedBefore:[candidate],privateFilesBefore:[f.sourceInfo],result:{details:{exitCode:['failed-exec','failed','unverified'].includes(variant)?1:0,timedOut:false}}});
  if(variant==='stale')artifacts=[{...candidate,sha256:'0'.repeat(64)}];
  const payload={executionReceiptId:variant==='dangling'?'tool-missing':execution.id,status:variant==='unsupported-status'?'certified':variant==='failed'||variant==='unverified'?variant:'passed',message:'MOCK explicit QA judgment',...(variant==='unknown-key'?{correctnessScore:100}:{})};
  const runtime=createTeacherFullRuntime(config,f.dependencies,stream((_context,turn)=>turn===1||variant==='retry-publish'&&turn===2?[call('submit_work',{qaReport:payload,...(variant==='mixed'?{workAction:{action:'done',summary:'MOCK wrong combination',evidence:[]}}:{})})]:[{type:'text',text:'MOCK finished'}]));
  const prompt=`TEACHER_FULL_REQUEST\n${JSON.stringify({mode:'work',stageId:'task-1',developmentProfile:'bounded-handoff-v1',qaPublicationReportPath:'acceptance/task-1.json',workContract:{acceptedExecution:{receiptId:acceptedExecution.id}},priorQaReview:{currentVerification:{acceptedReviewReceiptId:acceptedExecution.id,privateTest:f.sourceInfo,candidate}},order:{id:'qa-functional',owner:variant==='wrong-role'?'dev':'qa'}})}\nEND_TEACHER_FULL_REQUEST`;
  await runtime.execute(qa,{id:'typed-report',prompt},{shared:{},emit:()=>{}});
  const accepted=f.evidence.records().filter(r=>r.toolName==='submit_work'&&!r.error);
  const valid=['valid','failed','unverified','retry-publish'].includes(variant);
  assert.equal(accepted.length,valid?1:0);
  if(variant==='mixed')assert.match(f.evidence.records().find(r=>r.toolName==='submit_work')!.error!,/Send ONLY.*qaReport/);
  if(valid){
    assert.equal(writes,variant==='retry-publish'?2:1);assert.equal(publishes,variant==='retry-publish'?2:1);
    const matrix=JSON.parse(files.get('acceptance/task-1.json')!);
    assert.equal(matrix.author,'qa');assert.equal(matrix.checks[0].status,payload.status);
    assert.deepEqual(matrix.checks[0].evidence,['receipt:'+execution.id]);
    const tools=f.evidence.records().filter(r=>r.taskId==='typed-report').map(r=>r.toolName);
    assert.deepEqual(tools,variant==='retry-publish'?['sandbox_write','publish_artifacts','submit_work','sandbox_write','publish_artifacts','submit_work']:['sandbox_write','publish_artifacts','submit_work']);
  }
});
const call = (name: string, args: Record<string, unknown>) => ({ type: 'toolCall' as const, id: 'mock-' + name, name, arguments: args });
function stream(respond: (context: Parameters<StreamFn>[1], turn: number) => AssistantMessage['content']): StreamFn {
  let turn = 0;
  return (model, context) => {
    const content = respond(context, ++turn); const reason = content.some(part => part.type === 'toolCall') ? 'toolUse' : 'stop';
    const message: AssistantMessage = { role: 'assistant', content, api: model.api, provider: model.provider, model: model.id,
      stopReason: reason, timestamp: Date.now(), usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0,
        totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    const result = createAssistantMessageEventStream();
    result.push({ type: 'start', partial: message }); result.push({ type: 'done', reason, message }); result.end(); return result;
  };
}
function fixture(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'teacher-agent-receipts-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const executions: string[][] = []; const brokerCallers: string[] = [];
  const source = '# MOCK source used only to fingerprint a tool-plumbing test\n';
  const sourceInfo = { path: 'fixture_test.py', bytes: Buffer.byteLength(source), sha256: createHash('sha256').update(source).digest('hex') };
  const evidence = new AgentToolEvidence(directory, ['sensitive-fixture-string']);
  const sandbox = { id: 'qa', listFiles: async () => [{ ...sourceInfo }], execute: async (argv: string[]) => {
    executions.push([...argv]);
    if (argv.includes('fail-fixture')) throw new Error('Actual MOCK backend failure');
    return { exitCode: 0, stdout: 'MOCK backend observed output', stderr: '', timedOut: false,
      truncated: false, argv, elapsedMs: 0 };
  } } as unknown as AgentSandbox;
  const dependencies: TeacherRuntimeTools = { sandboxes: new Map([['qa', sandbox]]), evidence,
    research: { tools: (caller: string) => { brokerCallers.push('research:' + caller); return []; } } as unknown as ResearchBroker,
    browser: { tools: (caller: string) => {
      brokerCallers.push('browser:' + caller);
      return [{ name: 'browser_run', label: 'MOCK browser fixture', description: 'Scripted browser observation for plumbing only',
        parameters: Type.Object({ actions: Type.Array(Type.Any()) }),
        execute: async (_id: string, args: unknown) => {
          const actions = (args as { actions: { kind: string }[] }).actions;
          const assertions = actions.filter(action => action.kind.startsWith('assert_')).length;
          const details = { agentId: caller, execution: 'completed', assertions, passed: assertions ? true : null };
          return { content: [{ type: 'text' as const, text: JSON.stringify(details) }], details };
        } }];
    } } as unknown as BrowserBroker,
    collaboration: { view: () => ({ artifacts: [{ ...sourceInfo }] }), tools: (caller: string) => {
      brokerCallers.push('collaboration:' + caller);
      return [{ name: 'read_messages', label: 'Read fixture messages', description: 'MOCK private message plumbing only',
        parameters: Type.Object({}), execute: async () => ({ content: [{ type: 'text', text: '[]' }], details: {} }) }];
    } },
  };
  const prompt = (mode = 'work', owner = 'qa') => `TEACHER_FULL_REQUEST\n${JSON.stringify({ mode, stageId: 'task-1', order: { id: 'qa-functional', owner } })}\nEND_TEACHER_FULL_REQUEST`;
  return { directory, evidence, executions, brokerCallers, dependencies, prompt, sourceInfo };
}

test('real Pi invokes the original QA tool closure and records caller, task, stage, order and actual exit status', async t => {
  const f = fixture(t);
  const runtime = createTeacherFullRuntime(config, f.dependencies, stream((context, turn) => {
    assert.ok(context.systemPrompt?.includes(qa.systemPrompt));
    if (turn === 1) return [call('sandbox_exec', { argv: ['python3', '-m', 'unittest'] })];
    const result = context.messages.find(message => message.role === 'toolResult');
    assert.ok(result && result.role === 'toolResult' && !result.isError);
    assert.match(JSON.stringify(result.content), /receipt:tool-/);
    return [{ type: 'text', text: 'MOCK receipt observed; this is tool plumbing, not a teacher task result.' }];
  }));
  const result = await runtime.execute(qa, { id: 'task-1-7', prompt: f.prompt() }, { shared: {}, emit: () => {} });
  assert.equal(result.status, 'success', result.error); assert.equal(result.usage.modelCalls, 2);
  assert.deepEqual(f.executions, [['python3', '-m', 'unittest']]);
  assert.ok(f.brokerCallers.every(caller => caller.endsWith(':qa')));
  const [receipt] = f.evidence.records(); assert.ok(receipt);
  assert.equal(receipt.agentId, 'qa'); assert.equal(receipt.taskId, 'task-1-7');
  assert.equal(receipt.stageId, 'task-1'); assert.equal(receipt.orderId, 'qa-functional'); assert.equal(receipt.mode, 'work');
  assert.equal(receipt.toolName, 'sandbox_exec');
  assert.equal((receipt.result as { details: { exitCode: number } }).details.exitCode, 0);
  assert.deepEqual(receipt.arguments, { argv: ['python3', '-m', 'unittest'] });
  assert.deepEqual(receipt.privateFilesBefore, [f.sourceInfo]);
  assert.deepEqual(receipt.publishedBefore, [f.sourceInfo]);
  const saved = JSON.parse(readFileSync(join(f.directory, receipt.id + '.json'), 'utf8'));
  assert.deepEqual(saved, receipt);
  (receipt.result as { details: { exitCode: number } }).details.exitCode = 999;
  assert.equal((f.evidence.get(receipt.id)!.result as { details: { exitCode: number } }).details.exitCode, 0);
});

test('work-owner mismatch and missing private sandbox fail before model transport or tool dispatch', async t => {
  const f = fixture(t); let turns = 0;
  const runtime = createTeacherFullRuntime(config, f.dependencies, stream(() => { turns++; return []; }));
  const mismatch = await runtime.execute(qa, { id: 'task-1-1', prompt: f.prompt('work', 'dev') }, { shared: {}, emit: () => {} });
  assert.equal(mismatch.status, 'failed'); assert.equal(mismatch.usage.modelCalls, 0);
  const absent = await runtime.execute({ ...qa, id: 'not-registered' }, { id: 'task-1-2', prompt: f.prompt('work', 'not-registered') }, { shared: {}, emit: () => {} });
  assert.equal(absent.status, 'failed'); assert.equal(absent.usage.modelCalls, 0);
  assert.equal(turns, 0); assert.equal(f.executions.length, 0); assert.equal(f.evidence.records().length, 0);
  for (const id of ['', undefined, 123]) {
    const prompt = `TEACHER_FULL_REQUEST\n${JSON.stringify({ mode: 'work', stageId: 'task-1', order: { id, owner: 'qa' } })}\nEND_TEACHER_FULL_REQUEST`;
    const invalid = await runtime.execute(qa, { id: 'task-1-3', prompt }, { shared: {}, emit: () => {} });
    assert.equal(invalid.status, 'failed'); assert.equal(invalid.usage.modelCalls, 0);
  }
  assert.equal(turns, 0);
});

test('minimum action evidence consumes actual Pi-generated QA receipts while inspection remains untested', async t => {
  const f = fixture(t);
  const runtime = createTeacherFullRuntime(config, f.dependencies, stream((_context, turn) => turn === 1 ? [
    call('sandbox_exec', { argv: ['python3', '-m', 'unittest'] }),
    call('browser_run', { actions: [{ kind: 'assert_visible', selector: '#fixture' }] }),
  ] : [{ type: 'text', text: 'MOCK tool actions observed; domain task quality remains unscored.' }]));
  await runtime.execute(qa, { id: 'task-1-5', prompt: f.prompt() }, { shared: {}, emit: () => {} });
  assert.equal(f.evidence.records().length, 2);
  assert.deepEqual(missingAgentTestActions('software', 'task-1', f.evidence.records()), []);
  const inspect = createTeacherFullRuntime(config, f.dependencies, stream((_context, turn) => turn === 1
    ? [call('browser_run', { actions: [{ kind: 'text', selector: '#fixture' }] })]
    : [{ type: 'text', text: 'MOCK inspection only.' }]));
  await inspect.execute(qa, { id: 'task-1-6', prompt: f.prompt() }, { shared: {}, emit: () => {} });
  const latest = f.evidence.records().at(-1)!;
  assert.equal((latest.result as { details: { passed: unknown } }).details.passed, null);
  assert.ok(missingAgentTestActions('software', 'task-1', [latest]).some(message => message.includes('browser')));
});

test('planning mode actually removes execution tools and blocked attempts cannot become QA receipts', async t => {
  const f = fixture(t);
  const runtime = createTeacherFullRuntime(config, f.dependencies, stream((context, turn) => {
    if (turn === 1) {
      assert.deepEqual(context.tools?.map(tool => tool.name), ['read_messages']);
      return [call('sandbox_exec', { argv: ['python3', '-m', 'unittest'] })];
    }
    assert.deepEqual(context.tools, []);
    const result = context.messages.find(message => message.role === 'toolResult');
    assert.ok(result && result.role === 'toolResult' && result.isError);
    return [{ type: 'text', text: 'MOCK blocked invocation retained; no test was executed.' }];
  }));
  const result = await runtime.execute(qa, { id: 'task-1-3', prompt: f.prompt('plan') }, { shared: {}, emit: () => {} });
  assert.equal(result.status, 'success'); assert.equal(result.usage.toolCalls, 1);
  assert.equal(f.executions.length, 0); assert.equal(f.evidence.records().length, 0);
  assert.equal(readdirSync(f.directory).length, 0);
});

test('actual tool failures persist error receipts and are never rewritten as successful execution', async t => {
  const f = fixture(t);
  const runtime = createTeacherFullRuntime(config, f.dependencies, stream((_context, turn) => turn === 1
    ? [call('sandbox_exec', { argv: ['fail-fixture'] })] : [{ type: 'text', text: 'MOCK failure observed.' }]));
  await runtime.execute(qa, { id: 'task-1-4', prompt: f.prompt() }, { shared: {}, emit: () => {} });
  const [receipt] = f.evidence.records(); assert.ok(receipt);
  assert.match(receipt.error!, /Actual MOCK backend failure/); assert.equal(receipt.result, undefined);
});

test('a tool finishing after a Pi invocation timeout cannot append a successful teacher execution receipt', async t => {
  const f = fixture(t);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let started = false;
  f.dependencies.browser = { tools: () => [{ name: 'browser_run', label: 'Delayed MOCK tool',
    description: 'Timeout plumbing only; no browser or teacher task is executed.', parameters: Type.Object({}),
    execute: async () => { started = true; await pending;
      return { content: [{ type: 'text', text: 'MOCK late assertion result' }], details: { agentId: 'qa', execution: 'completed', assertions: 1, passed: true } };
    } }] } as unknown as BrowserBroker;
  const runtime = createTeacherFullRuntime({ ...config, timeoutMs: 100 }, f.dependencies,
    stream((_context, turn) => turn === 1 ? [call('browser_run', {})] : [{ type: 'text', text: 'MOCK late answer' }]));
  const result = await runtime.execute(qa, { id: 'task-1-10', prompt: f.prompt() }, { shared: {}, emit: () => {} });
  assert.ok(started); assert.equal(result.status, 'failed'); assert.match(result.error!, /timed out/);
  assert.equal(result.usage.modelCalls, 1); assert.equal(f.evidence.records().length, 0);
  release();
  await new Promise<void>(resolve => setTimeout(resolve, 20));
  const [receipt] = f.evidence.records(); assert.ok(receipt);
  assert.ok(receipt.error); assert.equal(receipt.result, undefined);
  assert.ok(missingAgentTestActions('software', 'task-1', [receipt]).some(message => message.includes('browser')));
  const blocked = await runtime.execute(qa, { id: 'task-2-1', prompt: f.prompt() }, { shared: {}, emit: () => {} });
  assert.equal(blocked.status, 'failed'); assert.equal(blocked.usage.modelCalls, 0); assert.match(blocked.error!, /Runtime poisoned/);
  assert.equal(f.evidence.records().length, 1);
});

test('evidence files redact configured sensitive values in arguments and errors', t => {
  const f = fixture(t);
  const receipt = f.evidence.add({ agentId: 'qa', taskId: 'task-1-9', stageId: 'task-1', orderId: 'qa-functional', mode: 'work',
    toolName: 'sandbox_exec', arguments: { value: 'sensitive-fixture-string' }, error: 'sensitive-fixture-string' });
  const saved = readFileSync(join(f.directory, receipt.id + '.json'), 'utf8');
  assert.ok(!saved.includes('sensitive-fixture-string')); assert.match(saved, /REDACTED/);
});

test('native work submission records original action and closes later tools without synthesizing success', async t => {
  const f = fixture(t);
  const workAction = { action: 'continue', summary: 'MOCK plumbing progress', evidence: [] };
  const runtime = createTeacherFullRuntime(config, f.dependencies, stream((context, turn) => {
    if (turn === 1) {
      assert.ok(context.tools?.some(tool => tool.name === 'submit_work'));
      return [call('submit_work', { workAction }), call('sandbox_exec', { argv: ['must-not-run'] })];
    }
    return [{ type: 'text', text: '' }];
  }));
  const result = await runtime.execute(qa, { id: 'native-submit', prompt: f.prompt() }, { shared: {}, emit: () => {} });
  assert.equal(result.status, 'failed');
  assert.equal(result.error, 'Agent produced no text answer');
  assert.deepEqual(f.executions, []);
  const receipts = f.evidence.records();
  const receipt = receipts.find(item => item.toolName === 'submit_work')!;
  assert.equal(receipt.agentId, 'qa'); assert.equal(receipt.taskId, 'native-submit');
  assert.equal(receipt.orderId, 'qa-functional'); assert.equal(receipt.mode, 'work');
  assert.deepEqual(receipt.arguments, { workAction });
  assert.deepEqual((receipt.result as { details: unknown }).details, { workAction });
  assert.match(receipts.find(item => item.toolName === 'sandbox_exec')!.error!, /already submitted/);
});

test('malformed native work action is rejected and does not close valid tools', async t => {
  const f = fixture(t);
  const runtime = createTeacherFullRuntime(config, f.dependencies, stream((_context, turn) => {
    if (turn === 1) return [call('submit_work', { workAction: { action: 'done', summary: 'invalid', evidence: [], reason: 'forbidden' } }), call('sandbox_exec', { argv: ['fixture'] })];
    return [{ type: 'text', text: 'MOCK only' }];
  }));
  const result = await runtime.execute(qa, { id: 'bad-submit', prompt: f.prompt() }, { shared: {}, emit: () => {} });
  assert.equal(result.status, 'success');
  assert.deepEqual(f.executions, [['fixture']]);
  assert.ok(!f.evidence.records().some(item => item.toolName === 'submit_work' && !item.error));
});

test('native submission performs only explicit handoff operations and retains partial failure scope', async t => {
  const f = fixture(t); const publications: unknown[] = []; const deliveries: unknown[] = []; let failGit = true;
  const original = f.dependencies.collaboration.tools;
  f.dependencies.collaboration.tools = agentId => [...original(agentId), { name: 'publish_artifacts', label: 'Publish fixture', description: 'Offline fixture', parameters: Type.Object({ paths: Type.Array(Type.String()) }), execute: async (_id, args) => { publications.push(args); return { content: [], details: {} }; } }];
  f.dependencies.delivery = { tools: () => [{ name: 'request_github_delivery', label: 'Git fixture', description: 'Offline fixture', parameters: Type.Object({ paths: Type.Array(Type.String()), message: Type.String() }), execute: async (_id, args) => { deliveries.push(args); if (failGit) throw new Error('MOCK Git failure'); return { content: [], details: {} }; } }] };
  const workAction = { action: 'continue', summary: 'MOCK handoff', evidence: [] };
  const runtime = createTeacherFullRuntime(config, f.dependencies, stream((_context, turn) => {
    if (turn === 1) return [call('submit_work', { workAction, publishPaths: ['exact.txt'], githubDelivery: { paths: ['exact.txt'], message: 'Explicit commit' } })];
    if (turn === 2) { failGit = false; return [call('submit_work', { workAction, publishPaths: ['retry.txt'] })]; }
    return [{ type: 'text', text: 'MOCK only' }];
  }));
  await runtime.execute(qa, { id: 'explicit-submit', prompt: f.prompt() }, { shared: {}, emit: () => {} });
  assert.deepEqual(publications, [{ paths: ['exact.txt'] }, { paths: ['retry.txt'] }]);
  assert.deepEqual(deliveries, [{ paths: ['exact.txt'], message: 'Explicit commit' }]);
  const receipts = f.evidence.records();
  assert.equal(receipts.filter(receipt => receipt.toolName === 'publish_artifacts' && !receipt.error).length, 2);
  assert.ok(receipts.filter(receipt => receipt.toolName === 'publish_artifacts').every(receipt => receipt.parentToolCallId === 'mock-submit_work' && receipt.orderId === 'qa-functional'));
  assert.equal(receipts.filter(receipt => receipt.toolName === 'submit_work' && !receipt.error).length, 1);
  assert.match(receipts.find(receipt => receipt.toolName === 'request_github_delivery')!.error!, /MOCK Git failure/);
});

test('controlled delivery rejects unreviewed and stale queues, allowing the accepted exact owner version', async t => {
  for(const variant of ['unreviewed','stale','republished','accepted'] as const){
    const f=fixture(t);let queued=0;
    f.dependencies.requirePeerAcceptedDelivery=true;
    f.dependencies.collaboration.view=()=>({artifacts:[{...f.sourceInfo,owner:'qa',version:2,publicationId:'new-publication'}]});
    f.dependencies.delivery={tools:()=>[{name:'request_github_delivery',label:'Queue fixture',description:'Offline queue fixture',parameters:Type.Object({paths:Type.Array(Type.String()),message:Type.String()}),execute:async()=>{queued++;return {content:[{type:'text',text:'pending-not-pushed'}],details:{status:'pending-not-pushed',artifacts:[f.sourceInfo]}};}}]};
    const request={mode:'work',stageId:'task-1',order:{id:'qa-functional',owner:'qa'},...(variant==='unreviewed'?{}:{acceptedDelivery:{orderId:'qa-functional',artifacts:[{...f.sourceInfo,...(variant==='stale'?{sha256:'stale'}:{}),...(variant==='republished'?{owner:'qa',version:1,publicationId:'old-publication'}:{})}]}})};
    const runtime=createTeacherFullRuntime(config,f.dependencies,stream((_context,turn)=>turn===1?[call('request_github_delivery',{paths:[f.sourceInfo.path],message:'fixture'})]:[{type:'text',text:'fixture complete'}]));
    await runtime.execute(qa,{id:'queue-'+variant,prompt:`TEACHER_FULL_REQUEST\n${JSON.stringify(request)}\nEND_TEACHER_FULL_REQUEST`},{shared:{},emit:()=>{}});
    assert.equal(queued,variant==='accepted'?1:0);
    const receipt=f.evidence.records().find(item=>item.toolName==='request_github_delivery');
    if(variant==='unreviewed')assert.equal(receipt,undefined);
    else {assert.ok(receipt);assert.equal(Boolean(receipt.error),variant!=='accepted');}
  }
});


for(const changed of [false,true]) test(`MOCK bounded submit reuses exact explicit publication only while private bytes unchanged: ${changed}`,async t=>{
  const f=fixture(t); let version=0; let privateFile={...f.sourceInfo};
  let published={...privateFile,owner:'dev',version:0,publicationId:'none'};
  f.dependencies.sandboxes=new Map([['dev',{listFiles:async()=>[privateFile]} as unknown as AgentSandbox]]);
  f.dependencies.collaboration={view:()=>({artifacts:[published]}),tools:()=>[{
    name:'publish_artifacts',label:'MOCK publish',description:'MOCK only',parameters:Type.Object({paths:Type.Array(Type.String())}),
    execute:async()=>{published={...privateFile,owner:'dev',version:++version,publicationId:`publication-${version}`};return {content:[],details:{artifacts:[published]}};}
  }]};
  const action={action:'done',summary:'MOCK draft',evidence:[privateFile.path]};
  const runtime=createTeacherFullRuntime(config,f.dependencies,stream((_context,turn)=>{
    if(turn===1)return [call('publish_artifacts',{paths:[privateFile.path]})];
    if(turn===2){
      if(changed)privateFile={...privateFile,sha256:'f'.repeat(64),bytes:999};
      return [call('submit_work',{workAction:action,publishPaths:[privateFile.path]})];
    }
    return [{type:'text',text:JSON.stringify(action)}];
  }));
  const prompt=`TEACHER_FULL_REQUEST\n${JSON.stringify({mode:'work',stageId:'task-1',developmentProfile:'bounded-handoff-v1',order:{id:'dev-draft',owner:'dev'}})}\nEND_TEACHER_FULL_REQUEST`;
  const result=await runtime.execute({...qa,id:'dev'},{id:'bounded-submit',prompt},{shared:{},emit:()=>{}});
  assert.equal(result.status,'success',result.error);
  assert.equal(version,changed?2:1);
  assert.equal(published.publicationId,changed?'publication-2':'publication-1');
  assert.equal(f.evidence.records().filter(r=>r.toolName==='publish_artifacts'&&!r.error).length,changed?2:1);
});


for(const bounded of [false,true])test(`MOCK only bounded dev QA review has five-call tool window: ${bounded}`,async t=>{
  const f=fixture(t); let calls=0; let toolTurns=0;
  const runtime=createTeacherFullRuntime({...config,maxTurns:8},f.dependencies,stream((context,turn)=>{
    calls=turn;
    if(context.tools?.some(tool=>tool.name==='read_messages')){
      toolTurns++; return [call('read_messages',{})];
    }
    return [{type:'text',text:'MOCK observations complete'}];
  }));
  const request={mode:'review',stageId:'task-1',order:{id:'dev-review',owner:'dev',reviewer:'qa'},...(bounded?{developmentProfile:'bounded-handoff-v1'}:{})};
  const prompt=`TEACHER_FULL_REQUEST\n${JSON.stringify(request)}\nEND_TEACHER_FULL_REQUEST`;
  await runtime.execute(qa,{id:'review-window',prompt},{shared:{},emit:()=>{}});
  assert.equal(calls,bounded?5:3);
  assert.equal(toolTurns,bounded?4:2);
});


test('MOCK accepted native queue followed by redundant composite cannot create second durable request',async t=>{
 const f=fixture(t);let queues=0;
 f.dependencies.delivery={tools:()=>[{name:'request_github_delivery',label:'MOCK queue',description:'MOCK durable request',parameters:Type.Object({paths:Type.Array(Type.String()),message:Type.String()}),execute:async()=>{
  queues++;requireWrite();return {content:[],details:{status:'pending-not-pushed'}};
 }}]};
 function requireWrite(){writeFileSync(join(f.directory,`mock-request-${queues}.json`),JSON.stringify({mock:true,queues}));}
 const action={action:'done',summary:'MOCK queued',evidence:[f.sourceInfo.path]};
 const delivery={paths:[f.sourceInfo.path],message:'MOCK supplied by Agent fixture'};
 const runtime=createTeacherFullRuntime(config,f.dependencies,stream((_context,turn)=>{
  if(turn===1)return [call('request_github_delivery',delivery)];
  if(turn===2)return [call('submit_work',{workAction:action,githubDelivery:delivery})];
  if(turn===3)return [call('submit_work',{workAction:action})];
  return [{type:'text',text:JSON.stringify(action)}];
 }));
 const request={mode:'work',stageId:'task-1',order:{id:'qa-functional',owner:'qa'},acceptedDelivery:{orderId:'qa-functional',artifacts:[f.sourceInfo]}};
 const prompt=`TEACHER_FULL_REQUEST\n${JSON.stringify(request)}\nEND_TEACHER_FULL_REQUEST`;
 const result=await runtime.execute(qa,{id:'duplicate-queue',prompt},{shared:{},emit:()=>{}});
 assert.equal(result.status,'success',result.error);assert.equal(queues,1);
 assert.equal(readdirSync(f.directory).filter(p=>p.startsWith('mock-request-')).length,1);
 assert.equal(f.evidence.records().filter(r=>r.toolName==='request_github_delivery'&&!r.error).length,1);
 assert.match(f.evidence.records().find(r=>r.toolName==='request_github_delivery'&&r.error)!.error!,/already queued/);
});

 test('runtime preserves legacy delivery scope and authenticates explicit vnext identities', async t => {
 const f=fixture(t);
 const scopes: import('../src/strategies/jionglehe/teacher-full/delivery.js').GitDeliveryScope[]=[];
 f.dependencies.delivery={tools:(_agent,scope)=>{scopes.push(scope);return [];}};
 const accepted={orderId:'qa-functional',artifacts:[f.sourceInfo]};
 const invoke=async(extra:Record<string,unknown>)=>{
 const runtime=createTeacherFullRuntime(config,f.dependencies,stream(()=>[{type:'text',text:'MOCK scope plumbing'}]));
 return runtime.execute(qa,{id:'task-1-scope',prompt:`TEACHER_FULL_REQUEST\n${JSON.stringify({mode:'work',stageId:'task-1',order:{id:'qa-functional',owner:'qa'},acceptedDelivery:{...accepted,...extra}})}\nEND_TEACHER_FULL_REQUEST`},{shared:{},emit:()=>{}});
 };
 await invoke({}); assert.ok(scopes.length);assert.ok(scopes.every(scope=>scope.acceptedDelivery===undefined));
 scopes.length=0;
 await invoke({acceptanceId:'accepted-one',originalTaskId:'task-1-original'});
 assert.ok(scopes.length);assert.ok(scopes.every(scope=>scope.acceptedDelivery?.acceptanceId==='accepted-one'&&scope.acceptedDelivery.originalTaskId==='task-1-original'));
 for(const malformed of [{acceptanceId:'partial'},{originalTaskId:'partial'},{acceptanceId:'',originalTaskId:'valid'}]){
 scopes.length=0; await invoke(malformed);assert.equal(scopes.length,0);
 }
 });

test('scoped QA submission rejects stale private report and permits explicit atomic republication', async t => {
  for (const variant of ['stale', 'current', 'repair']) {
    const current = variant === 'current';
    const f = fixture(t);
    const report = { ...f.sourceInfo, path: 'acceptance/task-1.json', owner: 'qa' };
    let published = { ...report, sha256: current ? report.sha256 : 'old' };
    f.dependencies.sandboxes.get('qa')!.listFiles = async () => [report];
    f.dependencies.collaboration.view = () => ({ artifacts: [published] });
    f.dependencies.collaboration.tools = () => [{ name: 'publish_artifacts', label: 'MOCK publish', description: 'Offline plumbing', parameters: Type.Object({ paths: Type.Array(Type.String()) }), execute: async () => { published = { ...report }; return { content: [], details: {} }; } }];
    const action = { action: 'done', summary: 'MOCK only', evidence: [report.path] };
    const runtime = createTeacherFullRuntime(config, f.dependencies, stream((_context, turn) => {
      if (turn === 1) return [call('submit_work', { workAction: action })];
      if (turn === 2 && !current) return [call('submit_work', { workAction: action, publishPaths: [report.path] })];
      return [{ type: 'text', text: JSON.stringify(action) }];
    }));
    const prompt = f.prompt().replace('"mode":"work"', (variant === 'repair' ? '"repair":{"error":"format","previousReply":"bad"},' : '') + '"qaPublicationReportPath":"acceptance/task-1.json","mode":"work"');
    await runtime.execute(qa, { id: 'qa-publication', prompt }, { shared: {}, emit: () => {} });
    const receipts = f.evidence.records();
    assert.equal(receipts.filter(r => r.toolName === 'submit_work' && !r.error).length, 1);
    assert.equal(receipts.filter(r => r.toolName === 'submit_work' && r.error?.includes('stale')).length, current ? 0 : 1);
    assert.equal(receipts.filter(r => r.toolName === 'publish_artifacts').length, current ? 0 : 1);
  }
});

for(const role of ['qa','release','lead'])for(const changed of [false,true]) for(const wrongOwner of [false,true]) test(`MOCK scoped ${role} submit reuses exact explicit publication only while private bytes unchanged: ${changed}, foreign owner ${wrongOwner}`,async t=>{
  const f=fixture(t); let version=0; let privateFile={...f.sourceInfo};
  let published={...privateFile,owner:'qa',version:0,publicationId:'none'};
  f.dependencies.sandboxes=new Map([[role,{listFiles:async()=>[privateFile]} as unknown as AgentSandbox]]);
  f.dependencies.collaboration={view:()=>({artifacts:[published]}),tools:()=>[{
    name:'publish_artifacts',label:'MOCK publish',description:'MOCK only',parameters:Type.Object({paths:Type.Array(Type.String())}),
    execute:async()=>{published={...privateFile,owner:role,version:++version,publicationId:`publication-${version}`};return {content:[],details:{artifacts:[published]}};}
  }]};
  const action={action:'done',summary:'MOCK draft',evidence:[privateFile.path]};
  const runtime=createTeacherFullRuntime(config,f.dependencies,stream((_context,turn)=>{
    if(turn===1)return [call('publish_artifacts',{paths:[privateFile.path]})];
    if(turn===2){
      if(wrongOwner)published={...published,owner:'foreign-owner'};
      if(changed)privateFile={...privateFile,sha256:'f'.repeat(64),bytes:999};
      return [call('submit_work',{workAction:action,publishPaths:[privateFile.path]})];
    }
    return [{type:'text',text:JSON.stringify(action)}];
  }));
  const prompt=`TEACHER_FULL_REQUEST\n${JSON.stringify({mode:'work',stageId:'task-1',developmentProfile:'bounded-handoff-v1',workContract:{},...(role==='qa'?{qaPublicationReportPath:privateFile.path}:{}),order:{id:'role-report',owner:role}})}\nEND_TEACHER_FULL_REQUEST`;
  const result=await runtime.execute({...qa,id:role},{id:'bounded-submit',prompt},{shared:{},emit:()=>{}});
  const submission=f.evidence.records().find(r=>r.toolName==='submit_work'&&!r.error);
  if(role==='qa')assert.deepEqual(submission?.privateFilesBefore,[privateFile]);
  assert.equal(((submission?.result as {details?:{reusedPublications?:unknown[]}})?.details?.reusedPublications??[]).length,role==='qa'&&!changed&&!wrongOwner?1:0);
  assert.equal(result.status,'success',result.error);
  assert.equal(version,changed||wrongOwner?2:1);
  assert.equal(published.publicationId,changed||wrongOwner?'publication-2':'publication-1');
  assert.equal(f.evidence.records().filter(r=>r.toolName==='publish_artifacts'&&!r.error).length,changed||wrongOwner?2:1);
});

test('native final review recovery constrains only a trusted stalled observation', () => {
 const native: RuntimeConfig={...config,provider:'ust',baseUrl:'https://api.deepseek.com',thinkingMode:'disabled'};
 const request: TeacherRequest={mode:'review',stageId:'task-1',developmentProfile:'bounded-handoff-v1',order:{id:'qa-final',owner:'qa',reviewer:'lead'},finalQaReview:{report:{path:'acceptance/task-1.json',owner:'qa',version:1,publicationId:'pub-1',sha256:'a'.repeat(64),bytes:2},acceptedB:[],evidence:[],duty:'Inspect'},finalQaReviewRecoveryTool:'import_artifacts'};
 assert.equal(finalQaReviewRecoveryFirstTool(native,'lead',request),'import_artifacts');
 assert.equal(finalQaReviewRecoveryFirstTool(native,'lead',{...request,finalQaReviewRecoveryTool:'sandbox_read'}),'sandbox_read');
 for(const delta of [{finalQaReviewRecoveryTool:undefined},{finalQaReview:undefined},{mode:'work' as const},{mode:'plan' as const},{repair:{error:'x',previousReply:'x'}},{developmentProfile:undefined},{order:{id:'qa-final',owner:'dev',reviewer:'lead'}}]) assert.equal(finalQaReviewRecoveryFirstTool(native,'lead',{...request,...delta}),undefined);
 assert.equal(finalQaReviewRecoveryFirstTool(native,'qa',request),undefined);
 assert.equal(finalQaReviewRecoveryFirstTool(config,'lead',request),undefined);
 assert.equal(finalQaReviewRecoveryFirstTool({...native,thinkingMode:undefined},'lead',request),undefined);
 assert.equal(finalQaReviewRecoveryFirstTool({...native,baseUrl:'https://example.com'},'lead',request),undefined);
});

for(const variant of ['partial','stale','write-retry'])test('MOCK itemized checklist '+variant,async t=>{
  const f=fixture(t);let artifacts=[f.sourceInfo];let writes=0;let content='';
  const sandbox=f.dependencies.sandboxes.get('qa')!;
  sandbox.writeFile=async(path,text)=>{writes++;if(variant==='write-retry'&&writes===1)throw new Error('MOCK write failure');content=text;return {path,sha256:createHash('sha256').update(text).digest('hex'),bytes:Buffer.byteLength(text)};};
  f.dependencies.collaboration={view:()=>({artifacts}),tools:()=>[{name:'publish_artifacts',label:'MOCK publication',description:'offline',parameters:Type.Object({paths:Type.Array(Type.String())}),execute:async()=>{artifacts=[...artifacts,{path:'acceptance/task-1.json',sha256:createHash('sha256').update(content).digest('hex'),bytes:Buffer.byteLength(content),owner:'qa'} as typeof f.sourceInfo];return {content:[],details:[]};}}]};
  const ids=(await import('../src/strategies/jionglehe/teacher-full/requirements.js')).currentRequirements('software','task-1').map(r=>r.id);
  const check=(id:string)=>({id,status:'passed',message:'MOCK explicit judgment',evidence:[f.sourceInfo.path]});
  const runtime=createTeacherFullRuntime(config,f.dependencies,stream((_context,turn)=>{
    if(turn===1)return [call('acceptance_checklist',{checks:variant==='write-retry'?ids.map(check):[check(ids[0]!),{...check('unknown')}]})];
    if(turn===2){if(variant==='stale')artifacts=[{...f.sourceInfo,sha256:'f'.repeat(64)}];return [call('acceptance_checklist',{checks:variant==='write-retry'?[]:ids.slice(1).map(check)})];}
    return [{type:'text',text:'MOCK complete'}];
  }));
  const prompt=`TEACHER_FULL_REQUEST\n${JSON.stringify({mode:'work',stageId:'task-1',order:{id:'qa-functional',owner:'qa'},acceptanceChecklist:{scenarioId:'software',testerId:'qa',requirementIds:ids}})}\nEND_TEACHER_FULL_REQUEST`;
  await runtime.execute(qa,{id:'checklist-'+variant,prompt},{shared:{},emit:()=>{}});
  if(variant==='stale'){assert.equal(writes,0);const last=f.evidence.records().filter(r=>r.toolName==='acceptance_checklist').at(-1)!;assert.deepEqual((last.result as {details:{remaining:string[]}}).details.remaining,[ids[0]]);}
  else {assert.equal(writes,variant==='write-retry'?2:1);assert.deepEqual(JSON.parse(content).checks.map((c:{id:string})=>c.id),ids);assert.ok(f.evidence.records().some(r=>r.toolName==='sandbox_write'&&!r.error&&r.parentToolCallId));assert.ok(f.evidence.records().some(r=>r.toolName==='publish_artifacts'&&!r.error&&r.parentToolCallId));}
});

for(const blocked of [false,true])test('MOCK original closeout native private publication '+(blocked?'blocked':'exact version'),async t=>{
 const f=fixture(t);let published=false;
 const info={...f.sourceInfo,path:'candidate.py'};
 f.dependencies.collaboration={view:()=>({artifacts:published?[info]:[]}),tools:()=>[{
  name:'publish_artifacts',label:'MOCK publication',description:'Offline publication boundary',parameters:Type.Object({paths:Type.Array(Type.String())}),
  execute:async(_id,args)=>{assert.deepEqual(args,{paths:['candidate.py']});if(blocked)throw new Error('Concrete blocker: private candidate absent');published=true;return {content:[],details:[info]};}
 }]};
 const action=blocked?{action:'human',summary:'Concrete missing candidate',evidence:[],question:'Recover missing private candidate'}:{action:'done',summary:'Exact draft with known issues; correctness pending',evidence:['candidate.py']};
 const runtime=createTeacherFullRuntime(config,f.dependencies,stream((_context,turn)=>turn===1?[call('submit_work',{workAction:action,...(blocked?{}:{publishPaths:['candidate.py']})})]:[{type:'text',text:'MOCK stopped'}]));
 const prompt=`TEACHER_FULL_REQUEST\n${JSON.stringify({mode:'work',stageId:'task-1',orderCloseout:{taskId:'exhausted-private-work',receiptIds:['prior-native-write']},order:{id:'dev-order',owner:'qa'}})}\nEND_TEACHER_FULL_REQUEST`;
 await runtime.execute(qa,{id:'native-closeout',prompt},{shared:{},emit:()=>{}});
 const receipt=f.evidence.records().find(r=>r.toolName==='submit_work');assert(receipt);assert.equal(receipt.error,undefined);
 assert.equal(published,!blocked);assert.equal((receipt.result as {details:{workAction:{action:string}}}).details.workAction.action,blocked?'human':'done');
});

test('MOCK original closeout packages existing findings once without new research or execution',async t=>{
 const f=fixture(t);const findings='Agent gathered findings: source A disagrees with B; unresolved date, no pass claimed.';let written='';let published=false;
 const sandbox=f.dependencies.sandboxes.get('qa')!;
 sandbox.writeFile=async(path,text)=>{assert.equal(path,'findings.md');written=text;return {...f.sourceInfo,path};};
 f.dependencies.collaboration={view:()=>({artifacts:[]}),tools:()=>[{
  name:'publish_artifacts',label:'MOCK publication',description:'Offline',parameters:Type.Object({paths:Type.Array(Type.String())}),execute:async(_id,args)=>{assert.deepEqual(args,{paths:['findings.md']});assert.equal(written,findings);published=true;return {content:[],details:[{...f.sourceInfo,path:'findings.md'}]};}
 }]};
 const runtime=createTeacherFullRuntime(config,f.dependencies,stream((_context,turn)=>turn===1?[call('sandbox_write',{path:'findings.md',content:findings})]:[call('submit_work',{workAction:{action:'done',summary:'Existing findings packaged with unresolved issues',evidence:['findings.md']},publishPaths:['findings.md']})]));
 const prompt=`TEACHER_FULL_REQUEST\n${JSON.stringify({mode:'work',stageId:'task-1',orderCloseout:{taskId:'exhausted-research',receiptIds:['source-A','source-B']},order:{id:'findings-order',owner:'qa'}})}\nEND_TEACHER_FULL_REQUEST`;
 await runtime.execute(qa,{id:'findings-closeout',prompt},{shared:{},emit:()=>{}});
 assert(published);assert.equal(written,findings);
 assert.deepEqual(f.evidence.records().filter(r=>r.taskId==='findings-closeout').map(r=>r.toolName),['sandbox_write','publish_artifacts','submit_work']);
 assert(f.evidence.records().every(r=>!r.error));
});
