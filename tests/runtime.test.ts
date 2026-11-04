import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { test } from 'node:test';
import { Type } from '@sinclair/typebox';
import { emptyUsage, type AgentDefinition, type RuntimeConfig } from '../src/core/contracts.js';
import { PiRuntime } from '../src/runtime/pi-runtime.js';
import { createMockStream } from '../src/runtime/mock-stream.js';

const definition: AgentDefinition = { id: 'worker', capabilities: ['text'], systemPrompt: 'Use available tools when useful.' };
const config: RuntimeConfig = {
  provider: 'mock', model: 'mock-fixture', maxTurns: 4, maxOutputTokens: 128,
  timeoutMs: 3000, temperature: 0, contextWindow: 8192,
};
const task = { id: 'count', prompt: 'hello 世界 🙂' };
const noOp = () => {};

test('offline fixture transport stays inside Pi tool execution', async () => {
  let fixtures = 0;
  const runtime = new PiRuntime(config, { createMockStream: (_agent, input) => { fixtures++; return createMockStream(input); } });
  const result = await runtime.execute(definition, task, { shared: {}, emit: noOp });
  assert.equal(fixtures, 1);
  assert.equal(result.usage.modelCalls, 2);
  assert.equal(result.usage.toolCalls, 1);
});

test('a live provider cannot be replaced by the offline fixture option', async () => {
  await withServer((_request, response) => sendText(response, 'live-local-server'), async (baseUrl) => {
    const runtime = new PiRuntime({ ...config, provider: 'ust', baseUrl, apiKey: 'synthetic-local-key' }, {
      createMockStream: () => { throw new Error('Offline override must not run'); },
    });
    const result = await runtime.execute(definition, task, { shared: {}, emit: noOp });
    assert.equal(result.status, 'success');
    assert.equal(result.answer, 'live-local-server');
  });
});

test('request telemetry records SDK progress and elapsed time without response content', async () => {
  await withServer((_request, response) => sendText(response, 'private-response-marker'), async (baseUrl) => {
    const events: { type: string; data: Record<string, unknown> }[] = [];
    const runtime = new PiRuntime({ ...config, provider: 'ust', baseUrl, apiKey: 'synthetic-telemetry-key' });
    const result = await runtime.execute(definition, task, { shared: {}, emit: (type, data) => events.push({ type, data }) });
    assert.equal(result.status, 'success');
    const requests = events.filter((event) => event.type.startsWith('pi.model_request.'));
    assert.equal(requests.filter((event) => event.type.endsWith('.started')).length, 1);
    assert.equal(requests.filter((event) => event.type.endsWith('.completed')).length, 1);
    assert.equal(requests.filter((event) => event.type.endsWith('.first_update')).length, 1);
    assert.ok(!JSON.stringify(requests).includes('private-response-marker'));
  });
});

test('request telemetry retains an interrupted wait with no invented usage', async () => {
  await withServer(noOp, async (baseUrl) => {
    const events: { type: string; data: Record<string, unknown> }[] = [];
    const result = await new PiRuntime({ ...config, provider: 'ust', baseUrl, apiKey: 'synthetic-telemetry-key', timeoutMs: 30 })
      .execute(definition, task, { shared: {}, emit: (type, data) => events.push({ type, data }) });
    assert.equal(result.status, 'failed');
    const interrupted = events.find((event) => event.type === 'pi.model_request.interrupted');
    assert.ok(interrupted);
    assert.ok(Number(interrupted.data.elapsedMs) > 0);
    assert.equal(interrupted.data.firstUpdateMs, null);
    assert.equal(result.usage.modelCalls, 1);
  });
});

test('pure decision phases can disable built-ins without changing the default tool set', async () => {
  let sent: { tools?: unknown[] } | undefined;
  await withServer((request, response) => {
    let body = ''; request.on('data', (chunk) => { body += String(chunk); });
    request.on('end', () => { sent = JSON.parse(body); sendText(response, 'decision-only'); });
  }, async (baseUrl) => {
    const result = await new PiRuntime({ ...config, provider: 'ust', baseUrl, apiKey: 'synthetic-decision-key' }, { includeBuiltInTools: false })
      .execute(definition, task, { shared: {}, emit: noOp });
    assert.equal(result.answer, 'decision-only');
    assert.ok(!sent?.tools?.length);
  });
});

test('mock uses the real Pi tool loop and records lifecycle without fabricated tokens', async () => {
  const events: { type: string; data: Record<string, unknown> }[] = [];
  const result = await new PiRuntime(config).execute(definition, task, {
    shared: {}, emit: (type, data) => events.push({ type, data }),
  });
  assert.equal(result.status, 'success');
  assert.match(result.answer, /MOCK/);
  assert.match(result.answer, /"characters":10,"words":3/);
  assert.equal(result.usage.modelCalls, 2);
  assert.equal(result.usage.toolCalls, 1);
  assert.equal(result.usage.totalTokens, 0);
  assert.ok(events.some((event) => event.type === 'pi.tool_execution_end' && event.data.isError === false));
  assert.equal(events.at(-1)?.type, 'pi.agent_end');
});

test('a separate Pi agent can read a previous shared task result', async () => {
  const previous = {
    taskId: 'previous', agentId: 'other-worker', status: 'success' as const,
    answer: 'previous-result-marker', elapsedMs: 0, usage: emptyUsage(),
  };
  const result = await new PiRuntime(config).execute(definition, { ...task, dependsOn: ['previous'] }, {
    shared: { previous }, emit: noOp,
  });
  assert.equal(result.status, 'success');
  assert.match(result.answer, /previous-result-marker/);
  assert.equal(result.usage.toolCalls, 2);
});

test('turn limit stops before dispatching an additional model call', async () => {
  const result = await new PiRuntime({ ...config, maxTurns: 1 }).execute(definition, task, { shared: {}, emit: noOp });
  assert.equal(result.status, 'failed');
  assert.match(result.error ?? '', /Model call limit/);
  assert.equal(result.usage.modelCalls, 1);
});

test('remaining run budget clamps the task model call limit, including zero', async () => {
  for (const maxModelCalls of [0, 1]) {
    const result = await new PiRuntime(config).execute(definition, task, { shared: {}, emit: noOp, maxModelCalls });
    assert.equal(result.status, 'failed');
    assert.equal(result.usage.modelCalls, maxModelCalls);
  }
});

test('pre-cancelled tasks make no model calls', async () => {
  const result = await new PiRuntime(config).execute(definition, task, { shared: {}, emit: noOp, signal: AbortSignal.abort() });
  assert.equal(result.status, 'failed');
  assert.match(result.error ?? '', /cancelled/);
  assert.equal(result.usage.modelCalls, 0);
});

type Handler = (request: IncomingMessage, response: ServerResponse) => void;
async function withServer(handler: Handler, body: (baseUrl: string) => Promise<void>) {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  try {
    await body(`http://127.0.0.1:${address.port}/v1`);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

function sendText(response: ServerResponse, text: string, finishReason = 'stop') {
  response.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const chunk = {
    id: 'local-test', object: 'chat.completion.chunk', created: 1, model: 'ust-model-test',
    choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }],
  };
  response.write(`data: ${JSON.stringify(chunk)}\n\n`);
  response.write(`data: ${JSON.stringify({ ...chunk,
    choices: [{ index: 0, delta: {}, finish_reason: finishReason }],
    usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13, prompt_tokens_details: { cached_tokens: 2 } },
  })}\n\n`);
  response.end('data: [DONE]\n\n');
}

test('UST adapter sends configured endpoint, key, model and max_tokens to a local streaming server', async () => {
  const requests: { path: string | undefined; auth: string | undefined; body: Record<string, unknown> }[] = [];
  await withServer((request, response) => {
    let body = '';
    request.on('data', (part: Buffer) => { body += part.toString(); });
    request.on('end', () => {
      requests.push({ path: request.url, auth: request.headers.authorization, body: JSON.parse(body) });
      sendText(response, 'local streaming reply');
    });
  }, async (baseUrl) => {
    const events: unknown[] = [];
    const result = await new PiRuntime({
      ...config, provider: 'ust', baseUrl, apiKey: 'local-test-secret', model: 'ust-model-test',
      supportsUsageInStreaming: true,
    }).execute(definition, task, { shared: {}, emit: (type, data) => events.push({ type, data }) });
    assert.equal(result.status, 'success', result.error);
    assert.equal(result.answer, 'local streaming reply');
    assert.deepEqual(result.usage, { inputTokens: 10, outputTokens: 3, totalTokens: 13, modelCalls: 1, toolCalls: 0 });
    assert.equal(requests.length, 1);
    assert.equal(requests[0]?.path, '/v1/chat/completions');
    assert.equal(requests[0]?.auth, 'Bearer local-test-secret');
    assert.equal(requests[0]?.body.model, 'ust-model-test');
    assert.equal(requests[0]?.body.max_tokens, 128);
    assert.equal(requests[0]?.body.temperature, 0);
    assert.equal(requests[0]?.body.store, undefined);
    assert.equal(requests[0]?.body.reasoning_effort, undefined);
    assert.deepEqual(requests[0]?.body.stream_options, { include_usage: true });
    assert.ok(Array.isArray(requests[0]?.body.tools));
    assert.ok(!JSON.stringify(events).includes('local-test-secret'));
  });
});

test('provider failures are marked failed and redact the configured key', async () => {
  await withServer((_request, response) => {
    response.writeHead(401, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: { message: 'Invalid key local-test-secret', type: 'authentication_error' } }));
  }, async (baseUrl) => {
    const result = await new PiRuntime({ ...config, provider: 'ust', baseUrl, apiKey: 'local-test-secret' })
      .execute(definition, task, { shared: {}, emit: noOp });
    assert.equal(result.status, 'failed');
    assert.match(result.error ?? '', /Invalid key/);
    assert.ok(!result.error?.includes('local-test-secret'));
    assert.equal(result.usage.modelCalls, 1);
  });
});

test('UST streaming custom-tool arguments execute in Pi and return on the next model turn', async () => {
  const requests: Record<string, unknown>[] = [];
  let factoryCalls = 0;
  let toolCalls = 0;
  await withServer((request, response) => {
    let body = '';
    request.on('data', (part: Buffer) => { body += part.toString(); });
    request.on('end', () => {
      requests.push(JSON.parse(body) as Record<string, unknown>);
      if (requests.length > 1) {
        sendText(response, 'The custom tool returned TWO WORDS.');
        return;
      }
      response.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const envelope = { id: 'local-tool-test', object: 'chat.completion.chunk', created: 1, model: 'ust-model-test' };
      const write = (data: Record<string, unknown>) => response.write(`data: ${JSON.stringify({ ...envelope, ...data })}\n\n`);
      write({ choices: [{ index: 0, delta: {
        role: 'assistant', tool_calls: [{ index: 0, id: 'call_stats', type: 'function',
          function: { name: 'uppercase_text', arguments: '{"te' } }],
      }, finish_reason: null }] });
      write({ choices: [{ index: 0, delta: {
        tool_calls: [{ index: 0, function: { arguments: 'xt":"two words"}' } }],
      }, finish_reason: null }] });
      write({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
        usage: { prompt_tokens: 12, completion_tokens: 5, total_tokens: 17 } });
      response.end('data: [DONE]\n\n');
    });
  }, async (baseUrl) => {
    const result = await new PiRuntime({
      ...config, provider: 'ust', baseUrl, apiKey: 'local-test-secret', model: 'ust-model-test',
      maxTurns: 2, supportsUsageInStreaming: true,
    }, {
      createTools: (agent, currentTask, context) => {
        factoryCalls += 1;
        assert.equal(agent, definition);
        assert.equal(currentTask, task);
        assert.equal(context.maxModelCalls, 2);
        return [{
          name: 'uppercase_text', label: 'Uppercase text', description: 'Convert text to uppercase.',
          parameters: Type.Object({ text: Type.String() }),
          execute: async (_id, params, signal) => {
            toolCalls += 1;
            assert.equal(signal?.aborted, false);
            const upper = (params as { text: string }).text.toUpperCase();
            return { content: [{ type: 'text', text: JSON.stringify({ upper }) }], details: {} };
          },
        }];
      },
    }).execute(definition, task, { shared: {}, emit: noOp, maxModelCalls: 2 });
    assert.equal(result.status, 'success', result.error);
    assert.match(result.answer, /TWO WORDS/);
    assert.equal(factoryCalls, 1);
    assert.equal(toolCalls, 1);
    assert.equal(requests.length, 2);
    assert.deepEqual(result.usage, { inputTokens: 22, outputTokens: 8, totalTokens: 30, modelCalls: 2, toolCalls: 1 });
    const messages = requests[1]?.messages as { role: string; content: unknown; tool_call_id?: string; tool_calls?: unknown[] }[];
    const toolResult = messages.find((message) => message.role === 'tool');
    assert.ok(toolResult);
    assert.equal(toolResult.tool_call_id, 'call_stats');
    assert.equal(toolResult.content, '{"upper":"TWO WORDS"}');
    const assistantCall = messages.find((message) => message.role === 'assistant' && message.tool_calls);
    assert.ok(assistantCall, 'The next request preserves the assistant tool call alongside its result');
    assert.deepEqual(assistantCall.tool_calls, [{ id: 'call_stats', type: 'function',
      function: { name: 'uppercase_text', arguments: '{"text":"two words"}' } }]);
  });
});

test('tool extensions cannot overwrite built-ins or register duplicate names', async () => {
  for (const names of [['text_stats'], ['custom', 'custom']]) {
    const runtime = new PiRuntime(config, {
      createTools: () => names.map((name) => ({
        name, label: name, description: name, parameters: Type.Object({}),
        execute: async () => ({ content: [{ type: 'text', text: 'unused' }], details: {} }),
      })),
    });
    const result = await runtime.execute(definition, task, { shared: {}, emit: noOp });
    assert.equal(result.status, 'failed');
    assert.match(result.error ?? '', /Duplicate tool name/);
    assert.equal(result.usage.modelCalls, 0);
  }
});

test('tool factory failures are returned before any model call with secrets redacted', async () => {
  const runtime = new PiRuntime({ ...config, apiKey: 'test-factory-secret' }, {
    createTools: () => { throw new Error('Factory failed with test-factory-secret'); },
  });
  const result = await runtime.execute(definition, task, { shared: {}, emit: noOp });
  assert.equal(result.status, 'failed');
  assert.equal(result.error, 'Factory failed with [REDACTED]');
  assert.equal(result.usage.modelCalls, 0);
});

test('timeout aborts a live request that never responds', async () => {
  await withServer(noOp, async (baseUrl) => {
    const result = await new PiRuntime({ ...config, provider: 'ust', baseUrl, apiKey: 'local-test-secret', timeoutMs: 50 })
      .execute(definition, task, { shared: {}, emit: noOp });
    assert.equal(result.status, 'failed');
    assert.match(result.error ?? '', /timed out/);
  });
});

test('external cancellation aborts an in-flight live request', async () => {
  const controller = new AbortController();
  await withServer(() => controller.abort(), async (baseUrl) => {
    const result = await new PiRuntime({ ...config, provider: 'ust', baseUrl, apiKey: 'local-test-secret' })
      .execute(definition, task, { shared: {}, emit: noOp, signal: controller.signal });
    assert.equal(result.status, 'failed');
    assert.match(result.error ?? '', /cancelled/);
  });
});

test('a length-limited response does not masquerade as a completed answer', async () => {
  await withServer((_request, response) => sendText(response, 'partial', 'length'), async (baseUrl) => {
    const result = await new PiRuntime({ ...config, provider: 'ust', baseUrl, apiKey: 'local-test-secret' })
      .execute(definition, task, { shared: {}, emit: noOp });
    assert.equal(result.status, 'failed');
    assert.match(result.error ?? '', /token limit/);
  });
});

test('missing live credentials fail before creating a model request', async () => {
  const result = await new PiRuntime({ ...config, provider: 'ust' }).execute(definition, task, { shared: {}, emit: noOp });
  assert.equal(result.status, 'failed');
  assert.equal(result.usage.modelCalls, 0);
});
