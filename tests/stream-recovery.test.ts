import assert from 'node:assert/strict';
import test from 'node:test';
import { Type } from '@sinclair/typebox';
import type { RuntimeConfig } from '../src/core/contracts.js';
import { PiRuntime } from '../src/runtime/pi-runtime.js';

const config: RuntimeConfig = {
  provider: 'ust', model: 'stream-fixture', apiKey: 'fixture-token', baseUrl: 'https://stream-fixture.invalid/v1',
  maxTurns: 8, maxOutputTokens: 256, timeoutMs: 2500, temperature: 0, contextWindow: 8192,
};
const agent = { id: 'worker', capabilities: [], systemPrompt: 'Complete the synthetic task.' };
const task = { id: 'stream-recovery', prompt: 'Produce the synthetic result.' };
type RequestBody = { messages: Array<{ role: string; content: unknown; tool_call_id?: string; tool_calls?: unknown }> };

const frame = (delta: Record<string, unknown>, finishReason: string | null = null) => 'data: ' + JSON.stringify({
  id: 'fixture', model: config.model, choices: [{ index: 0, delta, finish_reason: finishReason }],
}) + '\n\n';
const toolFrame = (id: string, args: string) => frame({ tool_calls: [
  { index: 0, id, type: 'function', function: { name: 'save_fixture', arguments: args } },
] });
const headers = { 'content-type': 'text/event-stream' };
const terminal = (wire: string, reason: string) => new Response(wire + frame({}, reason) + 'data: [DONE]\n\n', { headers });
const disconnected = (wire = '') => {
  let sent = false;
  return new Response(new ReadableStream<Uint8Array>({
    pull(controller) {
      if (wire && !sent) {
        sent = true;
        controller.enqueue(new TextEncoder().encode(wire));
      } else controller.error(new TypeError('terminated'));
    },
  }), { headers });
};
const waitForAbort = (signal: AbortSignal) => new Promise<Response>((_resolve, reject) => {
  if (signal.aborted) reject(signal.reason);
  else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
});

function capture() {
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  return { events, context: { shared: {}, emit: (type: string, data: Record<string, unknown>) => events.push({ type, data }) } };
}

test('a normal final frame without usage completes without a recovery attempt', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () =>
    new Response(frame({ content: 'Ready.' }) + frame({}, 'stop'), { headers }));
  const { events, context } = capture();
  const result = await new PiRuntime(config, { streamIdleTimeoutMs: 0 }).execute(agent, task, context);
  assert.equal(result.status, 'success', result.error);
  assert.equal(result.answer, 'Ready.');
  assert.equal(mock.mock.callCount(), 1);
  assert.deepEqual(events.find(e => e.type === 'runtime.model_usage')?.data,
    { modelCall: 1, inputTokens: null, completionTokens: null, cacheHitTokens: null, cacheMissTokens: null });
  assert.equal(events.some(e => e.type === 'runtime.model_call_retry'), false);
});

test('EOF cannot authorize a tool even when its arguments are valid JSON', async t => {
  const variants = [
    { label: 'incomplete arguments', args: '{"content":"unconfirmed"', ending: '' },
    { label: 'syntactically complete arguments', args: '{"content":"unconfirmed"}', ending: '' },
    { label: 'unframed finish reason', args: '{"content":"unconfirmed"}', ending: frame({}, 'tool_calls').trimEnd() },
  ];
  for (const { label, args, ending } of variants) {
    await t.test(label, async t => {
      const requests: RequestBody[] = [];
      const written: string[] = [];
      t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        requests.push(JSON.parse(String(init.body)));
        if (requests.length === 1) return terminal(toolFrame('committed', '{"content":"committed"}'), 'tool_calls');
        if (requests.length === 2) return new Response(toolFrame('unconfirmed', args) + ending, { headers });
        return terminal(frame({ content: 'Recovered.' }), 'stop');
      });
      const { events, context } = capture();
      const runtime = new PiRuntime(config, { streamIdleTimeoutMs: 0,
        createTools: () => [{ name: 'save_fixture', label: 'Save', description: 'Record a fixture mutation.',
          parameters: Type.Object({ content: Type.String() }), execute: async (_id, params) => {
            written.push((params as { content: string }).content);
            return { content: [{ type: 'text', text: 'committed receipt' }], details: {} };
          },
        }],
      });
      const result = await runtime.execute(agent, task, { ...context, callPolicy: 'record-only' });
      assert.equal(result.status, 'success', result.error);
      assert.equal(result.answer, 'Recovered.');
      assert.deepEqual(written, ['committed']);
      assert.equal(result.usage.toolCalls, 1);
      assert.equal(result.usage.modelCalls, 3);
      assert.deepEqual(requests[1]?.messages, requests[2]?.messages);
      assert.ok(requests[2]?.messages.some(m => m.role === 'tool' && m.tool_call_id === 'committed'));
      assert.ok(!JSON.stringify(requests[2]).includes('unconfirmed'));
      assert.deepEqual(events.find(e => e.type === 'runtime.stream_incomplete')?.data,
        { modelCall: 2, reason: 'missing_finish_reason' });
      const retry = events.find(e => e.type === 'runtime.model_call_retry');
      assert.equal(retry?.data.modelCall, 2);
      assert.equal(retry?.data.reason, 'missing_finish_reason');
      assert.deepEqual(events.find(e => e.type === 'runtime.stream_recovered')?.data, { modelCall: 3, retryOfModelCall: 2 });
    });
  }
});

test('a disconnected body before or after progress retries the model turn without the interrupted text', async t => {
  for (const wire of ['', frame({ content: 'discarded draft' })]) {
    await t.test(wire ? 'mid-text' : 'before first delta', async t => {
      const requests: RequestBody[] = [];
      t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
        requests.push(JSON.parse(String(init.body)));
        return requests.length === 1 ? disconnected(wire) : terminal(frame({ content: 'Fresh result.' }), 'stop');
      });
      const { context, events } = capture();
      const result = await new PiRuntime(config, { streamIdleTimeoutMs: 0 }).execute(agent, task, context);
      assert.equal(result.status, 'success', result.error);
      assert.equal(result.answer, 'Fresh result.');
      assert.equal(result.usage.modelCalls, 2);
      assert.ok(!JSON.stringify(requests[1]).includes('discarded draft'));
      assert.equal(events.find(e => e.type === 'runtime.model_call_retry')?.data.reason, 'body_disconnected');
      assert.equal(events.find(e => e.type === 'runtime.model_call_finished')?.data.idleInterrupted, false);
    });
  }
});

test('persistent disconnect stops after one transport recovery, including in record-only mode', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => disconnected(frame({ content: 'interrupted' })));
  const { events, context } = capture();
  const result = await new PiRuntime(config, { streamIdleTimeoutMs: 0 }).execute(agent, task, { ...context, callPolicy: 'record-only' });
  assert.equal(result.status, 'failed');
  assert.match(result.error!, /body_disconnected.*no further retry/);
  assert.equal(result.answer, '');
  assert.equal(mock.mock.callCount(), 2);
  assert.equal(result.usage.modelCalls, 2);
  assert.equal(events.filter(e => e.type === 'runtime.model_call_retry').length, 1);
  assert.equal(events.some(e => e.type === 'runtime.stream_recovered'), false);
});

test('transport recovery respects an exhausted call budget and cancellation at dispatch', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => disconnected());
  const { events, context } = capture();
  const runtime = new PiRuntime(config, { streamIdleTimeoutMs: 0 });
  const limited = await runtime.execute(agent, task, { ...context, maxModelCalls: 1 });
  assert.equal(limited.status, 'failed');
  assert.equal(limited.usage.modelCalls, 1);
  assert.equal(events.some(e => e.type === 'runtime.model_call_retry'), false);

  const controller = new AbortController();
  const cancelled = await runtime.execute(agent, task, { ...context, signal: controller.signal,
    emit: type => { if (type === 'runtime.model_call_retry') controller.abort(); },
  });
  assert.equal(cancelled.status, 'failed');
  assert.match(cancelled.error!, /Task cancelled/);
  assert.equal(cancelled.usage.modelCalls, 1);
  assert.equal(mock.mock.callCount(), 2);
});

test('a local idle timeout follows the existing idle recovery path', async t => {
  let attempts = 0;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    attempts++;
    return attempts === 1 ? waitForAbort(init.signal!) : terminal(frame({ content: 'Ready.' }), 'stop');
  });
  const { events, context } = capture();
  const result = await new PiRuntime(config, { streamIdleTimeoutMs: 40 }).execute(agent, task, context);
  assert.equal(result.status, 'success', result.error);
  assert.equal(result.usage.modelCalls, 2);
  assert.deepEqual(result.requestRecovery, { idleRetries: 1 });
  assert.equal(attempts, 2);
  assert.equal(events.find(e => e.type === 'runtime.model_call_finished')?.data.idleInterrupted, true);
  assert.equal(events.some(e => e.type === 'runtime.stream_recovered'), false);
});

test('a disconnected stream retry cannot extend the original task deadline', async t => {
  let attempts = 0;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    attempts++;
    return attempts === 1 ? disconnected(frame({ content: 'unfinished' })) : waitForAbort(init.signal!);
  });
  const { events, context } = capture();
  const result = await new PiRuntime({ ...config, timeoutMs: 350 }, { streamIdleTimeoutMs: 0 }).execute(agent, task, context);
  assert.equal(result.status, 'failed');
  assert.match(result.error!, /Task timed out after 350 ms/);
  assert.equal(result.usage.modelCalls, 2);
  assert.equal(attempts, 2);
  assert.equal(events.filter(e => e.type === 'runtime.model_call_retry').length, 1);
  assert.equal(events.find(e => e.type === 'runtime.model_call_interrupted')?.data.modelCall, 2);
});

test('a non-retryable HTTP error is not a stream interruption', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    error: { type: 'invalid_request_error', message: 'Unsupported request' },
  }), { status: 400, headers: { 'content-type': 'application/json' } }));
  const { events, context } = capture();
  const result = await new PiRuntime(config, { streamIdleTimeoutMs: 0 }).execute(agent, task, context);
  assert.equal(result.status, 'failed');
  assert.equal(result.usage.modelCalls, 1);
  assert.equal(mock.mock.callCount(), 1);
  assert.equal(events.some(e => e.type === 'runtime.model_call_retry'), false);
});
