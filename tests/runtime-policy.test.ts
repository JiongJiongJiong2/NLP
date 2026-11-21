import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import test from 'node:test';
import type { AgentTool, StreamFn } from '@mariozechner/pi-agent-core';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import { Type } from '@sinclair/typebox';
import type { AgentDefinition, RuntimeConfig } from '../src/core/contracts.js';
import { PiRuntime, type RuntimeExecutionPolicy } from '../src/runtime/pi-runtime.js';

const config: RuntimeConfig = { provider: 'mock', model: 'policy-fixture', maxTurns: 6, maxOutputTokens: 256, timeoutMs: 3000, temperature: 0, contextWindow: 8192 };
const definition: AgentDefinition = { id: 'reader', systemPrompt: 'Inspect evidence and return the requested JSON.', capabilities: [] };
const task = { id: 'policy-task', prompt: 'Return JSON showing evidence or insufficiency. Do not invent verification.' };
const noOp = () => {};
type Content = AssistantMessage['content'];
const tool = (id: string, name: string, args: Record<string, unknown>) => ({ type: 'toolCall' as const, id, name, arguments: args });
const text = (value: string): Content => [{ type: 'text', text: value }];

function fixture(respond: (context: Parameters<StreamFn>[1], call: number) => Content): StreamFn {
  let calls = 0;
  return (model, context) => {
    const content = respond(context, ++calls);
    const reason = content.some(item => item.type === 'toolCall') ? 'toolUse' : 'stop';
    const message: AssistantMessage = { role: 'assistant', content, api: model.api, provider: model.provider, model: model.id,
      stopReason: reason, timestamp: Date.now(), usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    const stream = createAssistantMessageEventStream();
    stream.push({ type: 'start', partial: message });
    stream.push({ type: 'done', reason, message }); stream.end(); return stream;
  };
}

function tools(read: () => void, write: () => void): AgentTool[] {
  return [{ name: 'read_evidence', label: 'Read evidence', description: 'Read a fixture page.',
    parameters: Type.Object({ path: Type.String(), offset: Type.Optional(Type.Integer()) }),
    execute: async () => { read(); return { content: [{ type: 'text', text: 'observed evidence' }], details: {} }; },
  }, { name: 'write_artifact', label: 'Write artifact', description: 'Write a fixture.',
    parameters: Type.Object({ path: Type.String() }),
    execute: async () => { write(); return { content: [{ type: 'text', text: 'written' }], details: {} }; },
  }];
}

test('policy validates before transport and rejects unknown or mutable-invalid constraints', async () => {
  let calls = 0;
  const invalid: unknown[] = [undefined, null, [], { unknown: true }, { allowedToolNames: 'text_stats' },
    { allowedToolNames: ['missing'] }, { allowedToolNames: ['text_stats', 'text_stats'] },
    { maxModelCalls: 0 }, { maxModelCalls: Infinity }, { maxModelCalls: 1.5 },
    { maxToolCalls: 0 }, { maxToolCalls: Infinity }, { maxIdenticalToolCalls: -1 }, { concludeBeforeLimit: 1 }];
  for (const policy of invalid) {
    const result = await new PiRuntime(config, { policyForTask: () => policy as RuntimeExecutionPolicy,
      stream: fixture(() => { calls++; return text('unexpected'); }),
    }).execute(definition, task, { shared: {}, emit: noOp });
    assert.equal(result.status, 'failed'); assert.equal(result.usage.modelCalls, 0);
  }
  assert.equal(calls, 0);
});

test('read-only policy actually removes built-ins and writes while permitted reads still execute', async () => {
  let reads = 0; let writes = 0; let selected = 0;
  const allowed = ['read_evidence'];
  const result = await new PiRuntime(config, {
    captureMessages: true, createTools: () => tools(() => reads++, () => writes++),
    policyForTask: (agent, currentTask) => { selected++; assert.equal(agent, definition); assert.equal(currentTask, task); return { allowedToolNames: allowed }; },
    stream: fixture((context, call) => {
      assert.deepEqual(context.tools?.map(item => item.name), ['read_evidence']);
      if (call === 1) {
        allowed.push('write_artifact', 'text_stats'); // Caller mutation cannot broaden the already selected policy.
        return [tool('read', 'read_evidence', { path: 'a' }), tool('write', 'write_artifact', { path: 'a' }), tool('builtin', 'text_stats', { text: 'x' })];
      }
      const results = context.messages.filter(m => m.role === 'toolResult');
      assert.deepEqual(results.map(m => m.isError), [false, true, true]);
      return text('{"inspected":true,"writes":false}');
    }),
  }).execute(definition, task, { shared: {}, emit: noOp });
  assert.equal(result.status, 'success', result.error); assert.equal(selected, 1);
  assert.equal(reads, 1); assert.equal(writes, 0); assert.equal(result.usage.modelCalls, 2);
  assert.equal(result.usage.toolCalls, 3, 'Rejected tool attempts remain visible in usage');
});

test('identical read arguments are canonicalized while new pages and repeated writes remain available', async () => {
  let reads = 0; let writes = 0;
  const result = await new PiRuntime(config, {
    createTools: () => tools(() => reads++, () => writes++),
    policyForTask: () => ({ allowedToolNames: ['read_evidence', 'write_artifact'], maxIdenticalToolCalls: 1, maxToolCalls: 8, concludeBeforeLimit: true }),
    stream: fixture((context, call) => {
      if (call === 1) return [tool('r1', 'read_evidence', { path: 'a', offset: 0 }), tool('r2', 'read_evidence', { offset: 0, path: 'a' }),
        tool('r3', 'read_evidence', { path: 'a', offset: 10 }), tool('w1', 'write_artifact', { path: 'draft' }), tool('w2', 'write_artifact', { path: 'draft' })];
      const results = context.messages.filter(m => m.role === 'toolResult');
      assert.deepEqual(results.map(m => m.isError), [false, true, false, false, false]);
      assert.match(JSON.stringify(results[1]), /Identical read request already used/);
      return text('{"readPages":2}');
    }),
  }).execute(definition, task, { shared: {}, emit: noOp });
  assert.equal(result.status, 'success', result.error); assert.equal(reads, 2); assert.equal(writes, 2);
  assert.equal(result.usage.toolCalls, 5); assert.equal(result.usage.modelCalls, 2);
});

test('tool quota rejects excess batch calls and makes the next turn response-only before model limit', async () => {
  let reads = 0;
  const result = await new PiRuntime(config, {
    createTools: () => tools(() => reads++, noOp),
    policyForTask: () => ({ allowedToolNames: ['read_evidence'], maxToolCalls: 2, concludeBeforeLimit: true }),
    stream: fixture((context, call) => {
      if (call === 1) return Array.from({ length: 4 }, (_, i) => tool('batch-' + i, 'read_evidence', { path: String(i) }));
      assert.deepEqual(context.tools, []); assert.match(context.systemPrompt!, /5 model calls remain/);
      assert.match(context.systemPrompt!, /tool requests remaining: 0/);
      assert.deepEqual(context.messages.filter(m => m.role === 'toolResult').map(m => m.isError), [false, false, true, true]);
      return text('{"evidence":"partial","missing":true}');
    }),
  }).execute(definition, task, { shared: {}, emit: noOp });
  assert.equal(result.status, 'success', result.error); assert.equal(reads, 2);
  assert.equal(result.usage.toolCalls, 4); assert.equal(result.usage.modelCalls, 2);
});

test('a one-call invocation policy closes tools and forbids an extra request without lowering the runtime default', async () => {
  let reads = 0; let calls = 0;
  const result = await new PiRuntime(config, {
    createTools: () => tools(() => reads++, noOp), policyForTask: () => ({ allowedToolNames: ['read_evidence'], maxModelCalls: 1, concludeBeforeLimit: true }),
    stream: fixture(context => { calls++; assert.deepEqual(context.tools, []); return [tool('bad-final-tool', 'read_evidence', { path: 'a' })]; }),
  }).execute(definition, task, { shared: {}, emit: noOp });
  assert.equal(result.status, 'failed'); assert.match(result.error!, /Model call limit/);
  assert.equal(reads, 0); assert.equal(calls, 1); assert.equal(result.usage.modelCalls, 1);
});

test('invocation model cap is clamped by configured turns and remaining run allowance, including zero', async () => {
  for (const limits of [
    { configured: 6, remaining: 6, invocation: 2, expected: 2 },
    { configured: 6, remaining: 2, invocation: 5, expected: 2 },
    { configured: 2, remaining: 6, invocation: 5, expected: 2 },
    { configured: 6, remaining: 6, invocation: 1, expected: 1 },
    { configured: 6, remaining: 0, invocation: 5, expected: 0 },
  ]) {
    let calls = 0; let reads = 0;
    const result = await new PiRuntime({ ...config, maxTurns: limits.configured }, {
      createTools: () => tools(() => reads++, noOp),
      policyForTask: () => ({ allowedToolNames: ['read_evidence'], maxModelCalls: limits.invocation, concludeBeforeLimit: true }),
      stream: fixture(context => {
        calls++;
        if (context.tools?.length) return [tool('read-' + calls, 'read_evidence', { path: String(calls) })];
        return text('{"evidence":"observed or explicitly insufficient"}');
      }),
    }).execute(definition, task, { shared: {}, emit: noOp, maxModelCalls: limits.remaining });
    assert.equal(result.status, limits.expected ? 'success' : 'failed', result.error);
    assert.equal(calls, limits.expected); assert.equal(result.usage.modelCalls, limits.expected);
    assert.equal(reads, Math.max(0, limits.expected - 1));
  }
});

type Handler = (request: IncomingMessage, response: ServerResponse) => void;
async function withServer(handler: Handler, body: (url: string) => Promise<void>) {
  const server = createServer(handler); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); assert.ok(address && typeof address === 'object');
  try { await body(`http://127.0.0.1:${address.port}/v1`); }
  finally { server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}
function sse(response: ServerResponse, delta: Record<string, unknown>, reason: string) {
  const envelope = { id: 'policy-http', object: 'chat.completion.chunk', created: 1, model: 'local-policy-model' };
  response.writeHead(200, { 'Content-Type': 'text/event-stream' });
  response.write(`data: ${JSON.stringify({ ...envelope, choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`);
  response.write(`data: ${JSON.stringify({ ...envelope, choices: [{ index: 0, delta: {}, finish_reason: reason }], usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 } })}\n\n`);
  response.end('data: [DONE]\n\n');
}

test('HTTP final-turn JSON mode keeps the original role and observed tool result and disables further tools', async () => {
  const requests: Record<string, unknown>[] = []; let reads = 0;
  await withServer((request, response) => {
    let raw = ''; request.on('data', chunk => { raw += String(chunk); });
    request.on('end', () => {
      requests.push(JSON.parse(raw));
      if (requests.length === 1) sse(response, { role: 'assistant', tool_calls: [{ index: 0, id: 'http-read', type: 'function', function: { name: 'read_evidence', arguments: '{"path":"a"}' } }] }, 'tool_calls');
      else sse(response, { role: 'assistant', content: '{"observed":true}' }, 'stop');
    });
  }, async baseUrl => {
    const result = await new PiRuntime({ ...config, provider: 'ust', apiKey: 'local-policy-secret', baseUrl, model: 'local-policy-model',
      maxTurns: 6, thinkingMode: 'disabled', supportsUsageInStreaming: true }, {
      jsonOnResponseOnlyTurn: true,
      createTools: () => tools(() => reads++, noOp),
      policyForTask: () => ({ allowedToolNames: ['read_evidence'], maxModelCalls: 2, maxToolCalls: 8, concludeBeforeLimit: true }),
    }).execute(definition, task, { shared: {}, emit: noOp });
    assert.equal(result.status, 'success', result.error); assert.equal(result.answer, '{"observed":true}');
    assert.equal(requests.length, 2); assert.equal(reads, 1);
    const first = requests[0]!; const last = requests[1]!;
    assert.equal(first.response_format, undefined);
    assert.deepEqual(last.response_format, { type: 'json_object' });
    assert.deepEqual((first.tools as { function: { name: string } }[]).map(t => t.function.name), ['read_evidence']);
    assert.ok(last.tools === undefined || Array.isArray(last.tools) && last.tools.length === 0);
    const messages = last.messages as { role: string; content: string; tool_call_id?: string; tool_calls?: unknown[] }[];
    assert.ok(messages.some(m => m.role === 'tool' && m.tool_call_id === 'http-read' && m.content === 'observed evidence'));
    assert.ok(messages.some(m => m.role === 'assistant' && m.tool_calls));
    assert.match(messages[0]!.content, /Inspect evidence and return the requested JSON/);
    assert.match(messages[0]!.content, /1 model calls remain INCLUDING this call/);
    assert.match(messages[0]!.content, /response-only turn/);
    assert.ok(requests.every(r => (r.thinking as { type: string }).type === 'disabled'));
    assert.equal(result.usage.modelCalls, 2); assert.equal(result.usage.toolCalls, 1);
    assert.equal(result.usage.totalTokens, 26);
  });
});

test('policy preserves external cancellation and redacts callback errors before requests', async () => {
  const controller = new AbortController();
  await withServer(() => controller.abort(), async baseUrl => {
    const result = await new PiRuntime({ ...config, provider: 'ust', apiKey: 'local-policy-secret', baseUrl }, {
      policyForTask: () => ({ allowedToolNames: [], concludeBeforeLimit: true }),
    }).execute(definition, task, { shared: {}, emit: noOp, signal: controller.signal });
    assert.equal(result.status, 'failed'); assert.match(result.error!, /cancelled/); assert.equal(result.usage.modelCalls, 1);
  });
  const result = await new PiRuntime({ ...config, apiKey: 'policy-error-secret' }, {
    policyForTask: () => { throw Error('Failed policy-error-secret'); },
  }).execute(definition, task, { shared: {}, emit: noOp });
  assert.equal(result.status, 'failed'); assert.equal(result.error, 'Failed [REDACTED]'); assert.equal(result.usage.modelCalls, 0);
});

test('HTTP one-call policy enables JSON only when explicitly opted in', async () => {
  for (const enabled of [false, true]) {
    const requests: Record<string, unknown>[] = [];
    await withServer((request, response) => {
      let raw = ''; request.on('data', chunk => { raw += String(chunk); });
      request.on('end', () => {
        requests.push(JSON.parse(raw));
        sse(response, { role: 'assistant', content: '{"planned":true}' }, 'stop');
      });
    }, async baseUrl => {
      const result = await new PiRuntime({ ...config, provider: 'ust', apiKey: 'local-policy-secret', baseUrl,
        model: 'local-policy-model' }, {
        ...(enabled ? { jsonOnResponseOnlyTurn: true } : {}),
        policyForTask: () => ({ allowedToolNames: [], maxModelCalls: 1, concludeBeforeLimit: true }),
      }).execute(definition, task, { shared: {}, emit: noOp });
      assert.equal(result.status, 'success', result.error);
      assert.equal(requests.length, 1);
      assert.deepEqual(requests[0]!.response_format, enabled ? { type: 'json_object' } : undefined);
      assert.equal(requests[0]!.thinking, undefined);
      assert.equal(result.usage.modelCalls, 1);
    });
  }
});

test('HTTP terminal tool forces native submission once without a follow-up provider request', async () => {
  const requests: Record<string, unknown>[] = []; let invoked = 0; const handoffs: unknown[] = [];
  await withServer((request, response) => {
    let raw = ''; request.on('data', chunk => { raw += String(chunk); });
    request.on('end', () => {
      requests.push(JSON.parse(raw));
      sse(response, { role: 'assistant', tool_calls: [{ index: 0, id: 'terminal', type: 'function', function: { name: 'submit_fixture', arguments: '{"value":"actual"}' } }] }, 'tool_calls');
    });
  }, async baseUrl => {
    const result = await new PiRuntime({ ...config, provider: 'ust', apiKey: 'fixture', baseUrl, model: 'local-policy-model' }, {
      jsonOnResponseOnlyTurn: true,
      createTools: () => [{ name: 'submit_fixture', label: 'Submit', description: 'Offline submission fixture', parameters: Type.Object({ value: Type.String() }), execute: async (_id, args) => { invoked++; assert.deepEqual(args, { value: 'actual' }); return { content: [{ type: 'text', text: 'recorded' }], details: {} }; } }],
      policyForTask: () => ({ allowedToolNames: ['submit_fixture'], maxModelCalls: 1, concludeBeforeLimit: true, terminalToolName: 'submit_fixture' }),
    }).execute(definition, task, { shared: {}, emit: (type, data) => { if (type === 'pi.policy.terminal_handoff') handoffs.push(data); } });
    assert.equal(result.status, 'success', result.error);
    assert.equal(handoffs.length, 1);
    assert.deepEqual(handoffs[0], { toolName: 'submit_fixture', outboundRequest: false, modelCall: false, source: 'local-tool-arguments' });
    assert.equal(requests.length, 1); assert.equal(invoked, 1); assert.equal(result.usage.modelCalls, 1);
    assert.deepEqual(requests[0]!.tool_choice, { type: 'function', function: { name: 'submit_fixture' } });
    assert.equal(requests[0]!.response_format, undefined);
    assert.deepEqual((requests[0]!.tools as {function:{name:string}}[]).map(t => t.function.name), ['submit_fixture']);
  });
});


for(const cap of [1,4])test(`HTTP first native tool is forced only on first open turn; terminal wins cap ${cap}`,async()=>{
 const requests:Record<string,unknown>[]=[];
 await withServer((request,response)=>{
  let raw='';request.on('data',chunk=>{raw+=String(chunk);});request.on('end',()=>{
   requests.push(JSON.parse(raw));
   const name=cap===1||requests.length===3?'submit_fixture':'queue_fixture';
   sse(response,{role:'assistant',tool_calls:[{index:0,id:`actual-${requests.length}`,type:'function',function:{name,arguments:'{}'}}]},'tool_calls');
  });
 },async baseUrl=>{
  const result=await new PiRuntime({...config,provider:'ust',apiKey:'fixture',baseUrl,model:'local-policy-model',thinkingMode:'disabled',maxTurns:6},{
   jsonOnResponseOnlyTurn:true,
   createTools:()=>['queue_fixture','submit_fixture'].map(name=>({name,label:name,description:'MOCK policy fixture',parameters:Type.Object({}),execute:async()=>({content:[],details:{}})})),
   policyForTask:()=>({allowedToolNames:['queue_fixture','submit_fixture'],maxModelCalls:cap,concludeBeforeLimit:true,terminalToolName:'submit_fixture',firstToolName:'queue_fixture'})
  }).execute(definition,task,{shared:{},emit:noOp});
  assert.equal(result.status,'success',result.error);
  assert.deepEqual(requests[0]!.tool_choice,{type:'function',function:{name:cap===1?'submit_fixture':'queue_fixture'}});
  if(cap===1){assert.deepEqual((requests[0]!.tools as {function:{name:string}}[]).map(t=>t.function.name),['submit_fixture']);assert.equal(requests[0]!.response_format,undefined);}
  else {assert.equal(requests[1]!.tool_choice,undefined);assert.equal(requests[1]!.response_format,undefined);}
 });
});

test('scoped response-only interruption retry is bounded and excludes permanent failures', async () => {
  for (const scenario of [
    { error: 'terminated', optIn: true, budget: 2, expected: 'success', calls: 2 },
    { error: 'terminated', optIn: false, budget: 2, expected: 'failed', calls: 1 },
    { error: 'terminated', optIn: true, budget: 1, expected: 'failed', calls: 1 },
    { error: '401 Unauthorized', optIn: true, budget: 2, expected: 'failed', calls: 1 },
    { error: 'Task cancelled', optIn: true, budget: 2, expected: 'failed', calls: 1 },
  ]) {
    let calls = 0;
    const stream: StreamFn = (model, context) => {
      calls++;
      assert.equal(context.tools?.length ?? 0, 0);
      const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id,
        content: calls === 1 ? [] : text('observed decision'), stopReason: calls === 1 ? 'error' : 'stop',
        ...(calls === 1 ? { errorMessage: scenario.error } : {}), timestamp: Date.now(),
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
      const output = createAssistantMessageEventStream();
      if (calls === 1) output.push({ type: 'error', reason: 'error', error: message });
      else output.push({ type: 'done', reason: 'stop', message });
      output.end();
      return output;
    };
    const result = await new PiRuntime(config, { stream,
      policyForTask: () => ({ maxModelCalls: 1, concludeBeforeLimit: true }),
      recoverResponseOnlyError: () => scenario.optIn,
    }).execute(definition, task, { shared: {}, emit: noOp, maxModelCalls: scenario.budget });
    assert.equal(result.status, scenario.expected, JSON.stringify(scenario));
    assert.equal(calls, scenario.calls);
    assert.equal(result.usage.modelCalls, scenario.calls);
    assert.equal(result.usage.toolCalls, 0);
  }
});

test('review interruption preserves observed tool evidence and retries at most once after early tool closure', async () => {
  for (const failAgain of [false, true]) {
    let calls = 0;
    let reads = 0;
    let writes = 0;
    const stream: StreamFn = (model, context) => {
      calls++;
      if (calls > 1) {
        assert.equal(context.tools?.length ?? 0, 0);
        assert.ok(context.messages.some(message => message.role === 'toolResult' && JSON.stringify(message).includes('observed evidence')));
      }
      if (calls === 3) assert.ok(!JSON.stringify(context.messages).includes('partial-untrusted-verdict-marker'));
      const error = calls === 2 || (calls === 3 && failAgain);
      const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id,
        content: calls === 1 ? [tool('actual-read', 'read_evidence', { path: 'report.json' })] : error ? text('partial-untrusted-verdict-marker') : text('{"verdict":"revise","reason":"observed evidence does not establish acceptance"}'),
        stopReason: calls === 1 ? 'toolUse' : error ? 'error' : 'stop', ...(error ? { errorMessage: 'terminated' } : {}), timestamp: Date.now(),
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
      const output = createAssistantMessageEventStream();
      if (error) output.push({ type: 'error', reason: 'error', error: message });
      else if (calls === 1) output.push({ type: 'done', reason: 'toolUse', message });
      else output.push({ type: 'done', reason: 'stop', message });
      output.end();
      return output;
    };
    const result = await new PiRuntime(config, {
      stream, createTools: () => tools(() => reads++, () => writes++),
      policyForTask: () => ({ maxModelCalls: 5, maxToolCalls: 1 }),
      recoverResponseOnlyError: () => true,
    }).execute(definition, task, { shared: {}, emit: noOp });
    assert.equal(result.status, failAgain ? 'failed' : 'success', result.error);
    assert.equal(calls, 3);
    assert.equal(reads, 1);
    assert.equal(writes, 0);
    assert.equal(result.usage.toolCalls, 1);
    assert.equal(result.usage.modelCalls, 3);
    if (!failAgain) assert.equal(JSON.parse(result.answer).verdict, 'revise');
  }
});

test('observer cancellation at recovery prevents another model dispatch', async () => {
  const controller = new AbortController();
  let calls = 0;
  let recoveries = 0;
  const stream: StreamFn = model => {
    calls++;
    const message: AssistantMessage = {
      role: 'assistant', api: model.api, provider: model.provider, model: model.id,
      content: text('partial interrupted decision'), stopReason: 'error', errorMessage: 'terminated',
      timestamp: Date.now(),
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    };
    const output = createAssistantMessageEventStream();
    output.push({ type: 'error', reason: 'error', error: message });
    output.end();
    return output;
  };
  const result = await new PiRuntime(config, {
    stream,
    policyForTask: () => ({ maxModelCalls: 1, concludeBeforeLimit: true }),
    recoverResponseOnlyError: () => true,
  }).execute(definition, task, {
    shared: {}, signal: controller.signal,
    emit: type => {
      if (type === 'pi.response_only.recovery') {
        recoveries++;
        controller.abort();
      }
    },
  });
  assert.equal(result.status, 'failed');
  assert.match(result.error ?? '', /cancelled/i);
  assert.equal(recoveries, 1);
  assert.equal(calls, 1);
  assert.equal(result.usage.modelCalls, 1);
  assert.equal(result.usage.toolCalls, 0);
});
