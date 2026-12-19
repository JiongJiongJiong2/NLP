import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer, type ServerResponse } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Type } from '@sinclair/typebox';
import { parseConfig, readJson, PiRuntime, type RuntimeConfig } from '../src/index.js';

const agent = { id: 'worker', capabilities: ['text'], systemPrompt: 'Complete the request.' };
const task = { id: 'delivery', prompt: 'Create the requested deliverable and report its path.' };
const config: RuntimeConfig = { provider: 'ust', model: 'local-test', apiKey: 'local-secret', maxTurns: 8,
  maxOutputTokens: 16384, maxOutputContinuations: 2, contextWindow: 32768, timeoutMs: 3000,
  temperature: 0, supportsUsageInStreaming: true };
type Reply = { text?: string; reasoning?: string; finish?: string; calls?: { id: string; name: string; arguments: string }[]; input?: number; output?: number };
type WireMessage = { role: string; content: string | { type: string; text?: string }[]; tool_call_id?: string; tool_calls?: unknown[] };
type ApiRequest = { max_tokens: number; messages: WireMessage[] };
const wireText = (message: WireMessage) => typeof message.content === 'string' ? message.content : message.content.map((part) => part.text ?? '').join('');
function reply(response: ServerResponse, value: Reply) {
  response.writeHead(200, { 'content-type': 'text/event-stream' });
  const chunk = (delta: unknown, finish_reason: string | null, usage?: unknown) => response.write(`data: ${JSON.stringify({
    id: 'recovery-test', object: 'chat.completion.chunk', model: 'local-test', created: 1,
    choices: [{ index: 0, delta, finish_reason }], ...(usage ? { usage } : {}),
  })}\n\n`);
  chunk({ role: 'assistant', ...(value.text ? { content: value.text } : {}),
    ...(value.reasoning ? { reasoning_content: value.reasoning } : {}),
    ...(value.calls ? { tool_calls: value.calls.map((call, index) => ({ index, id: call.id, type: 'function', function: { name: call.name, arguments: call.arguments } })) } : {}) }, null);
  const input = value.input ?? 10, output = value.output ?? 3;
  chunk({}, value.finish ?? 'stop', { prompt_tokens: input, completion_tokens: output, total_tokens: input + output });
  response.end('data: [DONE]\n\n');
}
async function withApi(handler: (index: number, response: ServerResponse) => void, run: (runtime: RuntimeConfig, requests: ApiRequest[]) => Promise<void>) {
  const requests: ApiRequest[] = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (part) => { body += part; });
    request.on('end', () => { requests.push(JSON.parse(body)); handler(requests.length, response); });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); assert.ok(address && typeof address === 'object');
  try { await run({ ...config, baseUrl: `http://127.0.0.1:${address.port}/v1` }, requests); }
  finally { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
}

test('live output defaults and optional environment overrides validate without changing mock output', () => {
  const raw = readJson('configs/ust.example.json');
  const env = { UST_MODEL: 'local-test', UST_API_KEY: 'local-secret', UST_BASE_URL: 'https://example.test/v1' };
  const live = parseConfig(raw, env).runtime;
  assert.equal(live.maxOutputTokens, 16384);
  assert.equal(live.maxOutputContinuations, 2);
  assert.equal(parseConfig(readJson('configs/mock.json'), {}).runtime.maxOutputTokens, 1024);
  const overridden = parseConfig(raw, { ...env, UST_MAX_OUTPUT_TOKENS: '24576', UST_MAX_OUTPUT_CONTINUATIONS: '0' }).runtime;
  assert.equal(overridden.maxOutputTokens, 24576);
  assert.equal(overridden.maxOutputContinuations, 0);
  for (const value of ['-1', '6', '1.5', 'invalid']) assert.throws(() => parseConfig(raw, { ...env, UST_MAX_OUTPUT_CONTINUATIONS: value }), /maxOutputContinuations/);
  for (const value of ['0', '32769', 'invalid']) assert.throws(() => parseConfig(raw, { ...env, UST_MAX_OUTPUT_TOKENS: value }), /maxOutputTokens/);
});

test('truncated text continues in the same conversation and accounts for both calls', async () => {
  await withApi((index, response) => reply(response, { text: index === 1 ? 'The deli' : 'very is ready.', finish: index === 1 ? 'length' : 'stop' }), async (runtime, requests) => {
    const events: { type: string; data: Record<string, unknown> }[] = [];
    const result = await new PiRuntime(runtime).execute(agent, task, { shared: {}, emit: (type, data) => events.push({ type, data }) });
    assert.equal(result.status, 'success', result.error);
    assert.equal(result.answer, 'The delivery is ready.');
    assert.deepEqual(result.outputRecovery, { truncations: 1, continuations: 1 });
    assert.deepEqual(result.usage, { inputTokens: 20, outputTokens: 6, totalTokens: 26, modelCalls: 2, toolCalls: 0 });
    assert.equal(requests[0]!.max_tokens, 16384);
    assert.ok(requests[1]!.messages.some((message) => message.role === 'assistant' && wireText(message) === 'The deli'));
    assert.match(wireText(requests[1]!.messages.at(-1)!), /Continue exactly/);
    assert.equal(events.filter((event) => event.type === 'runtime.output_continuation').length, 1);
    assert.ok(events.some((event) => event.type === 'runtime.output_recovered'));
    assert.ok(!JSON.stringify(events).includes('local-secret'));
  });
});

test('repeated truncation fails at the configured cap and retains incomplete text', async () => {
  await withApi((index, response) => reply(response, { text: `part${index}`, finish: 'length' }), async (runtime, requests) => {
    const result = await new PiRuntime(runtime).execute(agent, task, { shared: {}, emit: () => {} });
    assert.equal(result.status, 'failed');
    assert.equal(result.answer, '');
    assert.equal(result.partialAnswer, 'part1part2part3');
    assert.match(result.error ?? '', /continuation limit/);
    assert.equal(requests.length, 3);
    assert.equal(result.usage.modelCalls, 3);
    assert.deepEqual(result.outputRecovery, { truncations: 3, continuations: 2 });
  });
});

test('continuations respect disabling, task call limits and remaining run budget', async () => {
  for (const limits of [{ maxOutputContinuations: 0 }, { maxTurns: 1 }, { maxModelCalls: 1 }]) {
    await withApi((_index, response) => reply(response, { text: 'partial', finish: 'length' }), async (runtime, requests) => {
      const result = await new PiRuntime({ ...runtime, ...limits }).execute(agent, task, { shared: {}, emit: () => {},
        ...('maxModelCalls' in limits ? { maxModelCalls: limits.maxModelCalls } : {}) });
      assert.equal(result.status, 'failed');
      assert.equal(result.partialAnswer, 'partial');
      assert.equal(result.usage.modelCalls, 1);
      assert.equal(requests.length, 1);
      assert.equal(result.outputRecovery?.continuations, 0);
    });
  }
});

test('completed writes are retained and executed once when the delivery text is truncated', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'output-recovery-'));
  let writes = 0;
  try {
    await withApi((index, response) => reply(response, index === 1
      ? { calls: [{ id: 'save-1', name: 'save_artifact', arguments: '{"content":"saved artifact"}' }], finish: 'tool_calls' }
      : { text: index === 2 ? 'Saved index.' : 'html.', finish: index === 2 ? 'length' : 'stop' }), async (runtime, requests) => {
      const result = await new PiRuntime(runtime, { createTools: () => [{ name: 'save_artifact', label: 'Save', description: 'Save a fixture file.',
        parameters: Type.Object({ content: Type.String() }), execute: async (_id, params) => {
          writes++; writeFileSync(join(directory, 'index.html'), (params as { content: string }).content);
          return { content: [{ type: 'text', text: 'Saved index.html' }], details: {} };
        } }] }).execute(agent, task, { shared: {}, emit: () => {} });
      assert.equal(result.status, 'success', result.error);
      assert.equal(result.answer, 'Saved index.html.');
      assert.equal(readFileSync(join(directory, 'index.html'), 'utf8'), 'saved artifact');
      assert.equal(writes, 1);
      assert.equal(result.usage.toolCalls, 1);
      assert.equal(result.usage.modelCalls, 3);
      assert.ok(requests[2]!.messages.some((message) => message.role === 'tool' && message.tool_call_id === 'save-1'));
    });
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('a truncated tool batch executes nothing and is regenerated with complete arguments', async () => {
  let executed = 0;
  await withApi((index, response) => {
    if (index <= 2) reply(response, { calls: [
      { id: `save-${index}`, name: 'save_artifact', arguments: '{"content":"complete but possibly truncated"}' },
      ...(index === 1 ? [{ id: 'incomplete', name: 'save_artifact', arguments: '{"content":"incomplete' }] : []),
    ], finish: index === 1 ? 'length' : 'tool_calls' });
    else reply(response, { text: 'Artifact ready.' });
  }, async (runtime, requests) => {
    const result = await new PiRuntime(runtime, { createTools: () => [{ name: 'save_artifact', label: 'Save', description: 'Count execution.',
      parameters: Type.Object({ content: Type.String() }), execute: async () => { executed++; return { content: [{ type: 'text', text: 'Saved.' }], details: {} }; } }] })
      .execute(agent, task, { shared: {}, emit: () => {} });
    assert.equal(result.status, 'success', result.error);
    assert.equal(result.answer, 'Artifact ready.');
    assert.equal(executed, 1);
    assert.equal(result.usage.toolCalls, 1);
    assert.equal(requests.length, 3);
    assert.ok(!requests[1]!.messages.some((message) => message.tool_calls));
    assert.match(wireText(requests[1]!.messages.at(-1)!), /NO tools/);
  });
});

test('cancellation after truncation starts no continuation call', async () => {
  const controller = new AbortController();
  await withApi((_index, response) => reply(response, { text: 'partial', finish: 'length' }), async (runtime, requests) => {
    const result = await new PiRuntime(runtime).execute(agent, task, { shared: {}, signal: controller.signal,
      emit: (type) => { if (type === 'runtime.output_truncated') controller.abort(); } });
    assert.equal(result.status, 'failed');
    assert.match(result.error ?? '', /cancelled/);
    assert.equal(result.partialAnswer, 'partial');
    assert.equal(requests.length, 1);
  });
});

test('continuation uses the original task timeout and retains completed usage', async () => {
  await withApi((index, response) => { if (index === 1) reply(response, { text: 'partial', finish: 'length' }); }, async (runtime, requests) => {
    const result = await new PiRuntime({ ...runtime, timeoutMs: 200 }).execute(agent, task, { shared: {}, emit: () => {} });
    assert.equal(result.status, 'failed');
    assert.match(result.error ?? '', /timed out/);
    assert.equal(requests.length, 2);
    assert.equal(result.usage.modelCalls, 2);
    assert.ok(result.usage.totalTokens >= 13);
    assert.equal(result.partialAnswer, 'partial');
  });
});

test('continuation reduces output allowance to leave input context headroom', async () => {
  await withApi((index, response) => reply(response, { text: index === 1 ? 'part' : ' done', finish: index === 1 ? 'length' : 'stop', input: 900, output: 500 }), async (runtime, requests) => {
    const result = await new PiRuntime({ ...runtime, contextWindow: 2048, maxOutputTokens: 1024 }).execute(agent, task, { shared: {}, emit: () => {} });
    assert.equal(result.status, 'success', result.error);
    assert.ok(requests[1]!.max_tokens > 0 && requests[1]!.max_tokens < 1024);
  });
});

test('context exhaustion stops before another request and leaves a failed partial result', async () => {
  await withApi((_index, response) => reply(response, { text: 'partial', finish: 'length', input: 1800, output: 200 }), async (runtime, requests) => {
    const result = await new PiRuntime({ ...runtime, contextWindow: 2048, maxOutputTokens: 1024 }).execute(agent, task, { shared: {}, emit: () => {} });
    assert.equal(result.status, 'failed');
    assert.match(result.error ?? '', /context space/);
    assert.equal(result.partialAnswer, 'partial');
    assert.equal(result.usage.modelCalls, 1);
    assert.equal(requests.length, 1);
  });
});

test('long output continues with bounded context while retaining the entire delivered text and actual usage', async () => {
  const prefix = '开头必须保留。' + '正文内容🙂'.repeat(3000) + '从这里续写';
  await withApi((index, response) => reply(response, index === 1
    ? { text: prefix, finish: 'length', input: 1200, output: 7400 }
    : { text: '，完成。', input: 1600, output: 3 }), async (runtime, requests) => {
    const events: { type: string; data: Record<string, unknown> }[] = [];
    const result = await new PiRuntime({ ...runtime, contextWindow: 8192, maxOutputTokens: 4096 })
      .execute(agent, task, { shared: {}, emit: (type, data) => events.push({ type, data }) });
    assert.equal(result.status, 'success', result.error);
    assert.equal(result.answer, prefix + '，完成。');
    assert.equal(requests.length, 2);
    const previous = requests[1]!.messages.find(message => message.role === 'assistant');
    assert.ok(previous);
    assert.ok(wireText(previous).length < 3000);
    assert.ok(wireText(previous).endsWith('从这里续写'));
    assert.ok(!wireText(previous).includes('开头必须保留'));
    assert.ok(requests[1]!.messages.some(message => message.role === 'user' && wireText(message).includes(task.prompt)));
    assert.deepEqual(result.usage, { inputTokens: 2800, outputTokens: 7403, totalTokens: 10203, modelCalls: 2, toolCalls: 0 });
    assert.ok(events.some(event => event.type === 'runtime.context_recovered'));
    assert.ok(!JSON.stringify(events).includes('开头必须保留'));
  });
});

test('long tool-call drafts are discarded without replaying prior successful writes', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'compact-tools-'));
  let writes = 0;
  try {
    await withApi((index, response) => reply(response, index === 1
      ? { calls: [{ id: 'saved', name: 'save_artifact', arguments: '{"content":"original"}' }], finish: 'tool_calls' }
      : index === 2 ? { text: 'unfinished draft '.repeat(3000), calls: [{ id: 'cut', name: 'save_artifact', arguments: '{"content":"partial' }], finish: 'length', input: 1300, output: 8000 }
      : { text: 'Saved original file.', input: 1600, output: 4 }), async (runtime, requests) => {
      const result = await new PiRuntime({ ...runtime, contextWindow: 8192, maxOutputTokens: 4096 }, {
        createTools: () => [{ name: 'save_artifact', label: 'Save', description: 'Save once.', parameters: Type.Object({ content: Type.String() }),
          execute: async (_id, params) => { writes++; writeFileSync(join(directory, 'result.txt'), (params as { content: string }).content);
            return { content: [{ type: 'text', text: 'Saved result.txt' }], details: {} }; } }],
      }).execute(agent, task, { shared: {}, emit: () => {} });
      assert.equal(result.status, 'success', result.error);
      assert.equal(result.answer, 'Saved original file.');
      assert.equal(writes, 1);
      assert.equal(readFileSync(join(directory, 'result.txt'), 'utf8'), 'original');
      assert.equal(result.usage.modelCalls, 3); assert.equal(result.usage.toolCalls, 1);
      assert.equal(requests.length, 3);
      assert.ok(requests[2]!.messages.some(message => message.role === 'tool' && message.tool_call_id === 'saved'));
      assert.ok(!JSON.stringify(requests[2]).includes('unfinished draft'));
      assert.ok(!JSON.stringify(requests[2]).includes('"id":"cut"'));
    });
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('uncommitted long planning output regenerates its terminal tool within the original call budget', async () => {
  let published = 0;
  await withApi((index, response) => reply(response, index === 1
    ? { text: 'Uncommitted planning draft. '.repeat(2000), finish: 'length', input: 1500, output: 9000 }
    : { calls: [{ id: 'published', name: 'publish_plan', arguments: '{"plan":"complete"}' }], finish: 'tool_calls' }), async (runtime, requests) => {
    const result = await new PiRuntime({ ...runtime, contextWindow: 8192, maxOutputTokens: 4096, maxTurns: 2 }, {
      completeAfterTool: () => ({ toolName: 'publish_plan', answer: 'Plan committed.' }),
      createTools: () => [{ name: 'publish_plan', label: 'Publish plan', description: 'Commit a valid plan.', parameters: Type.Object({ plan: Type.String() }),
        execute: async () => { published++; return { content: [{ type: 'text', text: 'Committed.' }], details: {} }; } }],
    }).execute(agent, task, { shared: {}, emit: () => {} });
    assert.equal(result.status, 'success', result.error); assert.equal(result.answer, 'Plan committed.');
    assert.equal(published, 1); assert.equal(requests.length, 2); assert.equal(result.usage.modelCalls, 2);
    assert.ok(!JSON.stringify(requests[1]).includes('Uncommitted planning draft'));
    assert.match(wireText(requests[1]!.messages.at(-1)!), /publish_plan/);
  });
});

test('context recovery without provider usage uses the compact request rather than the discarded output', async () => {
  const prefix = 'large response '.repeat(4000);
  await withApi((index, response) => reply(response, { text: index === 1 ? prefix : 'done', finish: index === 1 ? 'length' : 'stop', input: 0, output: 0 }), async (runtime, requests) => {
    const result = await new PiRuntime({ ...runtime, contextWindow: 8192, maxOutputTokens: 4096 })
      .execute(agent, task, { shared: {}, emit: () => {} });
    assert.equal(result.status, 'success', result.error); assert.equal(result.answer, prefix + 'done');
    assert.equal(requests.length, 2); assert.equal(result.usage.totalTokens, 0);
    assert.ok(JSON.stringify(requests[1]).length < 10000);
  });
});

test('context recovery cannot evict an oversized original request', async () => {
  await withApi((_index, response) => reply(response, { text: 'draft '.repeat(3000), finish: 'length', input: 8100, output: 2000 }), async (runtime, requests) => {
    const result = await new PiRuntime({ ...runtime, contextWindow: 8192, maxOutputTokens: 4096 })
      .execute(agent, { ...task, prompt: 'Do not drop this requirement.' }, { shared: {}, emit: () => {} });
    assert.equal(result.status, 'failed'); assert.match(result.error!, /context space/);
    assert.equal(requests.length, 1); assert.equal(result.usage.modelCalls, 1);
    assert.equal(result.partialAnswer, 'draft '.repeat(3000));
  });
});

test('continuation tail adapts to the remaining space when original input occupies most of the window', async () => {
  for (const repetitions of [20, 400]) {
    const prefix = '必须保留的长正文。'.repeat(repetitions);
    await withApi((index, response) => reply(response, index === 1
      ? { text: prefix, finish: 'length', input: 7200, output: 992 }
      : { text: '结束。', input: 7800, output: 3 }), async (runtime, requests) => {
      const result = await new PiRuntime({ ...runtime, contextWindow: 8192, maxOutputTokens: 4096 })
        .execute(agent, task, { shared: {}, emit: () => {} });
      assert.equal(result.status, 'success', result.error); assert.equal(result.answer, prefix + '结束。');
      assert.equal(requests.length, 2); assert.ok(requests[1]!.max_tokens > 0);
      const tail = requests[1]!.messages.find(message => message.role === 'assistant');
      assert.ok(tail); assert.ok(wireText(tail).length < 512);
      assert.ok(prefix.endsWith(wireText(tail)));
    });
  }
});

test('a terminal-tool recovery cannot succeed with only a plain text response', async () => {
  let published = 0;
  await withApi((index, response) => reply(response, { text: index === 1 ? 'Uncommitted draft. '.repeat(2000) : 'Plan ready.', finish: index === 1 ? 'length' : 'stop', input: 1500, output: index === 1 ? 9000 : 3 }), async (runtime, requests) => {
    const result = await new PiRuntime({ ...runtime, contextWindow: 8192, maxOutputTokens: 4096 }, {
      completeAfterTool: () => ({ toolName: 'publish_plan', answer: 'Plan committed.' }),
      createTools: () => [{ name: 'publish_plan', label: 'Publish plan', description: 'Commit a valid plan.', parameters: Type.Object({ plan: Type.String() }),
        execute: async () => { published++; return { content: [{ type: 'text', text: 'Committed.' }], details: {} }; } }],
    }).execute(agent, task, { shared: {}, emit: () => {} });
    assert.equal(result.status, 'failed'); assert.match(result.error!, /terminal tool/);
    assert.equal(result.answer, ''); assert.equal(published, 0); assert.equal(requests.length, 2);
  });
});

test('a later truncation without usage retains the prior measured request input estimate', async () => {
  const parts = ['第一段'.repeat(1000), '中'.repeat(2800), '完成'];
  await withApi((index, response) => reply(response, { text: parts[index - 1], finish: index < 3 ? 'length' : 'stop',
    input: index === 1 ? 3800 : 0, output: index === 1 ? 3900 : 0 }), async (runtime, requests) => {
    const result = await new PiRuntime({ ...runtime, contextWindow: 8192, maxOutputTokens: 4096 })
      .execute(agent, { ...task, prompt: '的'.repeat(4000) }, { shared: {}, emit: () => {} });
    assert.equal(result.status, 'success', result.error); assert.equal(result.answer, parts.join(''));
    assert.equal(requests.length, 3); assert.equal(result.usage.inputTokens, 3800); assert.equal(result.usage.outputTokens, 3900);
    assert.ok(requests[2]!.messages.some(message => message.role === 'user' && wireText(message).includes('的'.repeat(4000))));
  });
});

test('a deadline warning cannot bypass output recovery or its disabled continuation limit', async () => {
  for (const maxOutputContinuations of [0, 2]) {
    await withApi((index, response) => {
      if (index === 1) setTimeout(() => reply(response, { text: 'THE PREFIX', finish: 'length' }), 850);
      else reply(response, { text: ' done' });
    }, async (runtime, requests) => {
      const events: string[] = [];
      const result = await new PiRuntime({ ...runtime, timeoutMs: 1000, maxOutputContinuations })
        .execute(agent, task, { shared: {}, emit: type => events.push(type) });
      assert.ok(events.includes('runtime.time_budget_warning'));
      assert.equal(result.outputRecovery?.truncations, 1);
      if (maxOutputContinuations === 0) {
        assert.equal(result.status, 'failed'); assert.equal(result.partialAnswer, 'THE PREFIX'); assert.equal(requests.length, 1);
      } else {
        assert.equal(result.status, 'success', result.error); assert.equal(result.answer, 'THE PREFIX done'); assert.equal(requests.length, 2);
        assert.match(wireText(requests[1]!.messages[0]!), /Budget is nearly exhausted/);
      }
    });
  }
});

test('a reasoning-only truncated response frees context without leaking a placeholder into the answer', async () => {
  await withApi((index, response) => reply(response, index === 1
    ? { reasoning: 'internal draft '.repeat(4000), finish: 'length', input: 1200, output: 9000 }
    : { text: 'Verified deliverable ready.' }), async (runtime, requests) => {
    const result = await new PiRuntime({ ...runtime, contextWindow: 8192, maxOutputTokens: 4096 })
      .execute(agent, task, { shared: {}, emit: () => {} });
    assert.equal(result.status, 'success', result.error); assert.equal(result.answer, 'Verified deliverable ready.');
    assert.equal(requests.length, 2);
    assert.ok(!JSON.stringify(requests[1]).includes('internal draft'));
    assert.ok(!JSON.stringify(requests[1]).includes('[Response truncated;'));
  });
});

test('multiple long truncations retain every text fragment within the existing continuation cap', async () => {
  const parts = ['first '.repeat(3000), 'second '.repeat(3000), 'done'];
  await withApi((index, response) => reply(response, { text: parts[index - 1], finish: index < 3 ? 'length' : 'stop', input: 1200 + index * 100, output: index < 3 ? 9000 : 3 }), async (runtime, requests) => {
    const result = await new PiRuntime({ ...runtime, contextWindow: 8192, maxOutputTokens: 4096 })
      .execute(agent, task, { shared: {}, emit: () => {} });
    assert.equal(result.status, 'success', result.error); assert.equal(result.answer, parts.join(''));
    assert.equal(requests.length, 3); assert.equal(result.usage.modelCalls, 3);
    assert.deepEqual(result.outputRecovery, { truncations: 2, continuations: 2 });
    assert.ok(JSON.stringify(requests[2]).length < 10000);
    assert.equal(result.usage.outputTokens, 18003);
  });
});

test('an idle continuation retry retains the compact context accounting and original output', async () => {
  const prefix = 'retained response '.repeat(3000);
  await withApi((index, response) => {
    if (index === 2) return;
    reply(response, { text: index === 1 ? prefix : 'done', finish: index === 1 ? 'length' : 'stop', input: 1200, output: index === 1 ? 9000 : 3 });
  }, async (runtime, requests) => {
    const result = await new PiRuntime({ ...runtime, contextWindow: 8192, maxOutputTokens: 4096 }, { streamIdleTimeoutMs: 40 })
      .execute(agent, task, { shared: {}, emit: () => {} });
    assert.equal(result.status, 'success', result.error); assert.equal(result.answer, prefix + 'done');
    assert.equal(requests.length, 3); assert.equal(result.usage.modelCalls, 3);
    assert.equal(result.requestRecovery?.idleRetries, 1);
    assert.ok(JSON.stringify(requests[2]).length < 10000);
  });
});

test('a verified live context-window override permits a larger request without changing mock configuration', () => {
  const raw = readJson('configs/ust.example.json');
  const env = { UST_MODEL: 'local-test', UST_API_KEY: 'local-secret', UST_BASE_URL: 'https://example.test/v1', UST_CONTEXT_WINDOW: '131072', UST_MAX_OUTPUT_TOKENS: '65536' };
  const live = parseConfig(raw, env).runtime;
  assert.equal(live.contextWindow, 131072); assert.equal(live.maxOutputTokens, 65536);
  assert.equal(parseConfig(readJson('configs/mock.json'), env).runtime.contextWindow, 32768);
  for (const value of ['0', '-1', '1.5', 'invalid']) assert.throws(() => parseConfig(raw, { ...env, UST_CONTEXT_WINDOW: value }), /contextWindow/);
  assert.throws(() => parseConfig(raw, { ...env, UST_CONTEXT_WINDOW: '32768' }), /maxOutputTokens/);
});

test('an idle model stream retries once within the original call and time budgets', async () => {
  await withApi((index, response) => { if (index === 2) reply(response, { text: 'Recovered.' }); }, async (runtime, requests) => {
    const events: { type: string; data: Record<string, unknown> }[] = [];
    const result = await new PiRuntime({ ...runtime, timeoutMs: 1000 }, { streamIdleTimeoutMs: 40 })
      .execute(agent, task, { shared: {}, emit: (type, data) => events.push({ type, data }) });
    assert.equal(result.status, 'success', result.error); assert.equal(result.answer, 'Recovered.');
    assert.equal(result.usage.modelCalls, 2); assert.equal(requests.length, 2);
    assert.deepEqual(result.requestRecovery, { idleRetries: 1 });
    assert.equal(events.filter((event) => event.type === 'runtime.model_call_retry').length, 1);
    assert.ok(events.some((event) => event.type === 'runtime.model_call_finished' && event.data.idleInterrupted === true));
  });
});

test('persistent stream inactivity fails after one retry without exhausting the run budget', async () => {
  await withApi(() => {}, async (runtime, requests) => {
    const result = await new PiRuntime({ ...runtime, timeoutMs: 1000 }, { streamIdleTimeoutMs: 40 })
      .execute(agent, task, { shared: {}, emit: () => {} });
    assert.equal(result.status, 'failed'); assert.match(result.error!, /idle timeout/);
    assert.equal(requests.length, 2); assert.equal(result.usage.modelCalls, 2);
    assert.deepEqual(result.requestRecovery, { idleRetries: 1 });
  });
});

test('incomplete tool calls from an idle stream never execute or enter the retry context', async () => {
  let executed = 0;
  await withApi((index, response) => {
    if (index === 1) {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.write(`data: ${JSON.stringify({ id: 'idle-tool', object: 'chat.completion.chunk', model: 'local-test', created: 1,
        choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [{ index: 0, id: 'unfinished', type: 'function', function: { name: 'save_artifact', arguments: '{"content":"incomplete' } }] }, finish_reason: null }] })}\n\n`);
    } else if (index === 2) reply(response, { calls: [{ id: 'complete', name: 'save_artifact', arguments: '{"content":"complete"}' }], finish: 'tool_calls' });
    else reply(response, { text: 'Ready.' });
  }, async (runtime, requests) => {
    const result = await new PiRuntime({ ...runtime, timeoutMs: 1000 }, { streamIdleTimeoutMs: 40,
      createTools: () => [{ name: 'save_artifact', label: 'Save', description: 'Count execution.', parameters: Type.Object({ content: Type.String() }),
        execute: async () => { executed++; return { content: [{ type: 'text', text: 'Saved.' }], details: {} }; } }] })
      .execute(agent, task, { shared: {}, emit: () => {} });
    assert.equal(result.status, 'success', result.error); assert.equal(executed, 1);
    assert.equal(requests.length, 3);
    assert.ok(!requests[1]!.messages.some((message) => message.tool_calls));
  });
});

test('ongoing stream progress does not extend the original deadline after a retry', async () => {
  await withApi((index, response) => {
    if (index === 1) return;
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    const progress = () => response.write(`data: ${JSON.stringify({ id: 'progress', object: 'chat.completion.chunk', model: 'local-test', created: 1,
      choices: [{ index: 0, delta: { role: 'assistant', content: 'more ' }, finish_reason: null }] })}\n\n`);
    progress();
    const interval = setInterval(progress, 10);
    response.on('close', () => clearInterval(interval));
  }, async (runtime, requests) => {
    const events: { type: string; data: Record<string, unknown> }[] = [];
    // Once the first idle retry starts, the remaining task lifetime is shorter
    // than another full idle interval. Only the original deadline may end it.
    const result = await new PiRuntime({ ...runtime, timeoutMs: 300 }, { streamIdleTimeoutMs: 150 })
      .execute(agent, task, { shared: {}, emit: (type, data) => events.push({ type, data }) });
    assert.equal(result.status, 'failed'); assert.match(result.error!, /timed out after 300/);
    assert.equal(requests.length, 2); assert.equal(result.usage.modelCalls, 2);
    assert.ok(events.some((event) => event.type === 'runtime.model_call_interrupted' && Number(event.data.streamedCharacters) > 0));
  });
});
