import assert from 'node:assert/strict';
import test from 'node:test';
import { PiRuntime } from '../src/runtime/pi-runtime.js';
import type { RuntimeConfig } from '../src/core/contracts.js';

const config: RuntimeConfig = {
  provider: 'ust', model: 'offline-deepseek-fixture', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'offline-test-token',
  maxTurns: 5, maxOutputTokens: 256, timeoutMs: 6000, temperature: 0, contextWindow: 8192,
};
const actor = { id: 'fixture', capabilities: [], systemPrompt: 'Exercise the synthetic tool fixture.' };
const task = { id: 'roundtrip', prompt: 'Inspect a synthetic label.' };
type ChatRequest = { model: string; thinking?: { type: string }; reasoning_effort?: string; temperature?: number;
  messages: Array<{ role: string; content: unknown; tool_call_id?: string; reasoning_content?: string }> };

function sse(deltas: Record<string, unknown>[], finish: string, usage?: Record<string, unknown>) {
  const data = [...deltas.map(delta => ({ delta, finish_reason: null })), { delta: {}, finish_reason: finish }]
    .map(choice => 'data: ' + JSON.stringify({ id: 'synthetic', model: config.model, choices: [{ index: 0, ...choice }] }) + '\n\n').join('');
  const meter = usage ? 'data: ' + JSON.stringify({ id: 'synthetic', model: config.model, choices: [], usage }) + '\n\n' : '';
  return new Response(data + meter + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
}
const call = (id: string) => ({ tool_calls: [{ index: 0, id, type: 'function', function: { name: 'text_stats', arguments: '{"text":"AB"}' } }] });
const runtime = () => new PiRuntime(config, { deepseekThinking: { effort: 'low' }, streamIdleTimeoutMs: 0 });
const capture = () => {
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  return { events, context: { shared: {}, emit: (type: string, data: Record<string, unknown>) => { events.push({ type, data }); } } };
};

test('the pinned Pi loop submits thinking and precisely replays each tool-call history without tracing private content', async t => {
  const wires: ChatRequest[] = [];
  const first = 'PRIVATE_FIXTURE_A  ', second = '\nPRIVATE_FIXTURE_B', third = 'PRIVATE_FIXTURE_C';
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(String(url), 'https://api.deepseek.com/v1/chat/completions');
    wires.push(JSON.parse(String(init.body)) as ChatRequest);
    if (wires.length === 1) return sse([{ reasoning_content: first }, { content: 'Checking.' }, { reasoning_content: second }, call('a')], 'tool_calls');
    if (wires.length === 2) return sse([{ reasoning_content: third }, call('b')], 'tool_calls');
    return sse([{ reasoning_content: 'FINAL_FIXTURE_ONLY' }, { content: 'Fixture completed.' }], 'stop');
  });
  const { events, context } = capture();
  const result = await runtime().execute(actor, task, context);
  assert.equal(result.status, 'success', result.error);
  assert.equal(result.answer, 'Fixture completed.');
  assert.equal(result.usage.toolCalls, 2);
  assert.equal(wires.length, 3);
  for (const wire of wires) {
    assert.deepEqual(wire.thinking, { type: 'enabled' });
    assert.equal(wire.reasoning_effort, 'low');
    assert.equal(wire.temperature, undefined);
    assert.ok(wire.messages.filter(m => m.role === 'user').every(m => typeof m.content === 'string'));
  }
  const turns = wires[2]!.messages.filter(m => m.role === 'assistant');
  assert.deepEqual(turns.map(m => m.reasoning_content), [first + second, third]);
  assert.deepEqual(turns.map(m => m.content), ['Checking.', null]);
  assert.deepEqual(wires[2]!.messages.filter(m => m.role === 'tool').map(m => m.tool_call_id), ['a', 'b']);
  const starts = events.filter(e => e.type === 'runtime.model_call_started');
  const closed = events.filter(e => e.type === 'runtime.model_call_finished');
  assert.equal(closed.length, 3);
  assert.ok(starts.every(e => e.data.thinkingRequested === true && e.data.requestedReasoningEffort === 'low'));
  assert.deepEqual(closed.map(e => e.data.thinkingCharacters), [first.length + second.length, third.length, 'FINAL_FIXTURE_ONLY'.length]);
  for (const event of closed) {
    assert.equal(typeof event.data.firstThinkingMs, 'number');
    assert.ok(Number(event.data.firstVisibleOrToolMs) >= Number(event.data.firstThinkingMs));
  }
  assert.equal(typeof closed[0]!.data.firstTextMs, 'number');
  assert.equal(typeof closed[1]!.data.firstToolMs, 'number');
  assert.equal(closed[1]!.data.firstTextMs, undefined);
  for (const secret of [first.trim(), second.trim(), third, 'FINAL_FIXTURE_ONLY', config.apiKey!])
    assert.ok(!JSON.stringify({ result, events }).includes(secret));
});

test('live usage distinguishes native and compatible cache counts, missing fields and inconsistent totals', async t => {
  const meters = [
    { prompt_tokens: 10, completion_tokens: 2, prompt_cache_hit_tokens: 6, prompt_cache_miss_tokens: 4 },
    { prompt_tokens: 12, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 0 } },
    { prompt_tokens: 8, completion_tokens: 2 },
    { prompt_tokens: 5, completion_tokens: 2, prompt_cache_hit_tokens: 5, prompt_cache_miss_tokens: 5 },
  ];
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    const meter = meters[calls++];
    return calls < meters.length ? sse([call('usage-' + calls)], 'tool_calls', meter) : sse([{ content: 'Done.' }], 'stop', meter);
  });
  const { context, events } = capture();
  const result = await runtime().execute(actor, task, context);
  assert.equal(result.status, 'success', result.error);
  assert.equal(result.usage.inputTokens, 35);
  assert.deepEqual(result.usage.promptCache, { hitTokens: 6, missTokens: 16, reportedCalls: 2 });
  assert.deepEqual(events.filter(e => e.type === 'runtime.model_usage').map(({ data }) =>
    [data.modelCall, data.inputTokens, data.cacheHitTokens, data.cacheMissTokens]),
    [[1, 10, 6, 4], [2, 12, 0, 12], [3, 8, null, null], [4, 5, null, null]]);
});

test('idle zero waits past the default inactivity threshold and retains the original task timeout', async t => {
  let shouldFinish = true;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const signal = init.signal!;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, shouldFinish ? 1150 : 5000);
      signal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('Aborted')); }, { once: true });
    });
    return sse([{ content: 'Fixture completed.' }], 'stop');
  });
  const live = (timeoutMs: number) => new PiRuntime({ ...config, timeoutMs }, { streamIdleTimeoutMs: 0, deepseekThinking: { effort: 'low' } });
  const { events, context } = capture();
  const result = await live(3000).execute(actor, task, context);
  assert.equal(result.status, 'success', result.error);
  assert.equal(result.usage.modelCalls, 1);
  assert.equal(events.find(e => e.type === 'runtime.model_call_finished')?.data.thinkingCharacters, 0);
  shouldFinish = false;
  const expired = await live(65).execute(actor, task, context);
  assert.equal(expired.status, 'failed');
  assert.match(expired.error!, /timed out after 65 ms/);
  assert.equal(expired.usage.modelCalls, 1);
  assert.equal(events.some(e => e.type === 'runtime.model_call_retry'), false);
});

test('a length continuation preserves all assistant reasoning in order across intervening user and tool turns', async t => {
  const sent: ChatRequest[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)) as ChatRequest);
    if (sent.length === 1) return sse([{ reasoning_content: 'TOKEN_A' }, { content: 'Part ' }], 'length');
    if (sent.length === 2) return sse([{ reasoning_content: 'TOKEN_B' }, call('first-tool')], 'tool_calls');
    if (sent.length === 3) return sse([{ reasoning_content: 'TOKEN_C' }, { content: 'middle ' }], 'length');
    return sse([{ content: 'end.' }], 'stop');
  });
  const { context, events } = capture();
  const result = await runtime().execute(actor, task, context);
  assert.equal(result.status, 'success', result.error);
  assert.equal(result.answer, 'Part middle end.');
  assert.deepEqual(sent.map(r => r.messages.filter(m => m.role === 'assistant').map(m => m.reasoning_content)),
    [[], ['TOKEN_A'], ['TOKEN_A', 'TOKEN_B'], ['TOKEN_A', 'TOKEN_B', 'TOKEN_C']]);
  assert.deepEqual(sent[3]!.messages.map(m => m.role), ['system', 'user', 'assistant', 'user', 'assistant', 'tool', 'assistant', 'user']);
  assert.ok(!/TOKEN_[ABC]/.test(JSON.stringify({ result, events })));
});

test('rejected destinations make zero requests and API errors cannot echo history or keys', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    error: { message: 'PRIVATE_FIXTURE_ECHO ' + config.apiKey, type: 'invalid_request_error' },
  }), { status: 400, headers: { 'content-type': 'application/json' } }));
  const { events, context } = capture();
  for (const baseUrl of ['https://example.com/v1', 'http://api.deepseek.com', 'https://api.deepseek.com/other']) {
    const rejected = await new PiRuntime({ ...config, baseUrl }, { deepseekThinking: { effort: 'low' } }).execute(actor, task, context);
    assert.equal(rejected.status, 'failed');
    assert.equal(rejected.usage.modelCalls, 0);
  }
  assert.equal(mock.mock.callCount(), 0);
  const result = await runtime().execute(actor, task, context);
  assert.equal(result.status, 'failed');
  assert.match(result.error!, /HTTP 400/);
  assert.ok(!JSON.stringify({ events, result }).includes('PRIVATE_FIXTURE_ECHO'));
  assert.ok(!JSON.stringify({ events, result }).includes(config.apiKey!));
});

test('record-only compaction shortens the wire transcript while retaining reasoning, tool pairs and final text', async t => {
  const requests: ChatRequest[] = [];
  const prefix = 'x'.repeat(3200);
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    if (requests.length === 1) return sse([{ reasoning_content: 'PRIVATE_A' }, { content: prefix }], 'length');
    if (requests.length === 2) return sse([{ reasoning_content: 'PRIVATE_B' }, call('work')], 'tool_calls');
    return sse([{ content: 'done' }], 'stop');
  });
  const { context, events } = capture();
  const pi = new PiRuntime({ ...config, contextWindow: 512, maxTurns: 1, maxOutputContinuations: 0 },
    { deepseekThinking: { effort: 'low' }, streamIdleTimeoutMs: 0 });
  const result = await pi.execute(actor, task, { ...context, callPolicy: 'record-only' });
  assert.equal(result.status, 'success', result.error);
  assert.equal(result.answer, prefix + 'done');
  const sent = requests[2]!.messages;
  assert.deepEqual(sent.filter(m => m.role === 'assistant').map(m => m.reasoning_content), ['PRIVATE_A', 'PRIVATE_B']);
  assert.deepEqual(sent.filter(m => m.role === 'tool').map(m => m.tool_call_id), ['work']);
  assert.ok(!JSON.stringify(sent).includes(prefix));
  assert.ok(events.some(e => e.type === 'runtime.context_compacted'));
  assert.ok(!JSON.stringify(events).includes('PRIVATE_'));
});
