import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { test } from 'node:test';
import { Type } from '@sinclair/typebox';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import { emptyUsage, type AgentDefinition, type RuntimeConfig } from '../src/core/contracts.js';
import { PiRuntime } from '../src/runtime/pi-runtime.js';

const definition: AgentDefinition = { id: 'worker', capabilities: ['text'], systemPrompt: 'Use available tools when useful.' };
const config: RuntimeConfig = {
  provider: 'mock', model: 'mock-fixture', maxTurns: 4, maxOutputTokens: 128,
  timeoutMs: 3000, temperature: 0, contextWindow: 8192,
};
const task = { id: 'count', prompt: 'hello 世界 🙂' };
const noOp = () => {};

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

test('an explicit thinking override keeps the default mock tool loop offline', async () => {
  const result = await new PiRuntime({ ...config, thinkingMode: 'disabled' }).execute(definition, task, { shared: {}, emit: noOp });
  assert.equal(result.status, 'success', result.error);
  assert.match(result.answer, /MOCK/);
  assert.equal(result.usage.modelCalls, 2);
  assert.equal(result.usage.toolCalls, 1);
  assert.equal(result.usage.totalTokens, 0);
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
    assert.equal(requests[0]?.body.thinking, undefined);
    assert.deepEqual(requests[0]?.body.stream_options, { include_usage: true });
    assert.ok(Array.isArray(requests[0]?.body.tools));
    assert.ok(!JSON.stringify(events).includes('local-test-secret'));
  });
});

test('opt-in thinking override reaches the actual streaming HTTP payload without changing model or budgets', async () => {
  const requests: Record<string, unknown>[] = [];
  await withServer((request, response) => {
    let body = '';
    request.on('data', (part: Buffer) => { body += part.toString(); });
    request.on('end', () => {
      requests.push(JSON.parse(body) as Record<string, unknown>);
      sendText(response, 'non-thinking local reply');
    });
  }, async (baseUrl) => {
    const result = await new PiRuntime({
      ...config, provider: 'ust', baseUrl, apiKey: 'local-test-secret', model: 'ust-model-test',
      thinkingMode: 'disabled', supportsUsageInStreaming: true,
    }).execute(definition, task, { shared: {}, emit: noOp, maxModelCalls: 1 });
    assert.equal(result.status, 'success', result.error);
    assert.equal(result.answer, 'non-thinking local reply');
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0]?.thinking, { type: 'disabled' });
    assert.equal(requests[0]?.reasoning_effort, undefined);
    assert.equal(requests[0]?.model, 'ust-model-test');
    assert.equal(requests[0]?.max_tokens, config.maxOutputTokens);
    assert.equal(requests[0]?.temperature, config.temperature);
    assert.deepEqual(requests[0]?.stream_options, { include_usage: true });
    assert.deepEqual(result.usage, { inputTokens: 10, outputTokens: 3, totalTokens: 13, modelCalls: 1, toolCalls: 0 });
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
      thinkingMode: 'disabled',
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
    assert.ok(requests.every(request => (request.thinking as { type?: unknown })?.type === 'disabled'));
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

/** An offline transport fixture; its zero usage is not a claim about real model cost. */
function evidenceStream(onCall?: () => void): StreamFn {
  let calls = 0;
  return (model) => {
    onCall?.();
    calls += 1;
    const output: AssistantMessage = {
      role: 'assistant', api: model.api, provider: model.provider, model: model.id,
      timestamp: Date.now(), stopReason: calls === 1 ? 'toolUse' : 'stop',
      content: calls === 1 ? [{
        type: 'toolCall', id: 'evidence-call', name: 'collect_evidence',
        arguments: { text: 'Question evidence fixture-key', apiKey: 'unconfigured-value' },
      }] : [{ type: 'text', text: 'Answer evidence fixture-key' }],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    };
    const stream = createAssistantMessageEventStream();
    stream.push({ type: 'start', partial: output });
    stream.push({ type: 'done', reason: calls === 1 ? 'toolUse' : 'stop', message: output });
    stream.end();
    return stream;
  };
}

test('opt-in evidence captures real Pi messages and tool I/O with credentials redacted', async () => {
  const events: { type: string; data: Record<string, unknown> }[] = [];
  const result = await new PiRuntime({ ...config, apiKey: 'fixture-key' }, {
    captureMessages: true, stream: evidenceStream(),
    createTools: () => [{
      name: 'collect_evidence', label: 'Collect evidence', description: 'Return offline evidence.',
      parameters: Type.Object({ text: Type.String(), apiKey: Type.String() }),
      execute: async (_id, args) => {
        // Redaction applies to evidence, not to the actual tool input or the model context.
        const input = args as { text: string; apiKey: string };
        assert.equal(input.text, 'Question evidence fixture-key');
        assert.equal(input.apiKey, 'unconfigured-value');
        return { content: [{ type: 'text', text: 'Tool evidence fixture-key' }],
          details: { authorization: 'Bearer output-key', nested: { password: 'password-value' } } };
      },
    }],
  }).execute(definition, { ...task, prompt: 'User evidence fixture-key' }, {
    shared: {}, emit: (type, data) => events.push({ type, data }),
  });
  assert.equal(result.status, 'success', result.error);
  assert.equal(result.usage.modelCalls, 2);
  assert.equal(result.usage.toolCalls, 1);
  const messages = events.filter((event) => event.type === 'pi.message_end')
    .map((event) => event.data.message as { role: string; content: unknown });
  assert.deepEqual(messages.map((message) => message.role), ['user', 'assistant', 'toolResult', 'assistant']);
  assert.match(JSON.stringify(messages[0]), /User evidence \[REDACTED\]/);
  assert.match(JSON.stringify(messages[2]), /Tool evidence \[REDACTED\]/);
  assert.match(JSON.stringify(messages[3]), /Answer evidence \[REDACTED\]/);
  const start = events.find((event) => event.type === 'pi.tool_execution_start')!;
  const end = events.find((event) => event.type === 'pi.tool_execution_end')!;
  assert.equal(start.data.toolCallId, 'evidence-call');
  assert.deepEqual(start.data.args, { text: 'Question evidence [REDACTED]', apiKey: '[REDACTED]' });
  assert.equal(end.data.toolCallId, 'evidence-call');
  assert.deepEqual(end.data.result, {
    content: [{ type: 'text', text: 'Tool evidence [REDACTED]' }],
    details: { authorization: '[REDACTED]', nested: { password: '[REDACTED]' } },
  });
  for (const secret of ['fixture-key', 'unconfigured-value', 'output-key', 'password-value']) {
    assert.ok(!JSON.stringify(events).includes(secret), `Evidence leaked ${secret}`);
  }
});

test('default events retain metadata-only behavior', async () => {
  const events: { type: string; data: Record<string, unknown> }[] = [];
  await new PiRuntime(config).execute(definition, task, {
    shared: {}, emit: (type, data) => events.push({ type, data }),
  });
  assert.ok(events.every(({ data }) => !('message' in data) && !('args' in data) && !('result' in data)));
});

test('fixture streams cannot override UST and still obey mock call budgets', async () => {
  assert.throws(() => new PiRuntime({ ...config, provider: 'ust' }, { stream: evidenceStream() }), /only allowed with the mock provider/);
  let calls = 0;
  const result = await new PiRuntime(config, {
    stream: evidenceStream(() => { calls += 1; }),
  }).execute(definition, task, { shared: {}, emit: noOp, maxModelCalls: 1 });
  assert.equal(result.status, 'failed');
  assert.match(result.error ?? '', /Model call limit/);
  assert.equal(calls, 1);
  assert.equal(result.usage.modelCalls, 1);
});

test('timed-out tool completion does not append late runtime evidence', async () => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const events: string[] = [];
  let toolStarted = false;
  const result = await new PiRuntime({ ...config, timeoutMs: 30 }, {
    captureMessages: true, stream: evidenceStream(),
    createTools: () => [{
      name: 'collect_evidence', label: 'Collect evidence', description: 'Delayed offline tool.',
      parameters: Type.Object({ text: Type.String(), apiKey: Type.String() }),
      execute: async () => {
        toolStarted = true;
        await pending;
        return { content: [{ type: 'text', text: 'Late tool result' }], details: {} };
      },
    }],
  }).execute(definition, task, { shared: {}, emit: (type) => events.push(type) });
  assert.ok(toolStarted);
  assert.equal(result.status, 'failed');
  assert.match(result.error ?? '', /timed out/);
  const countAtReturn = events.length;
  release();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(events.length, countAtReturn);
  assert.equal(result.usage.modelCalls, 1);
});
