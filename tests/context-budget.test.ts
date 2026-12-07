import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseConfig, PiRuntime, readJson, type RuntimeConfig } from '../src/index.js';

const agent = { id: 'worker', capabilities: ['text'], systemPrompt: 'Complete the task.' };
const config: RuntimeConfig = {
  provider: 'mock', model: 'budget-fixture', maxTurns: 4, maxOutputTokens: 512,
  timeoutMs: 5000, temperature: 0, contextWindow: 2048,
};
const longPrompt = { id: 'protected-input', prompt: '不可删除的用户请求。'.repeat(400) };

test('the configured provider limit is optional and independent of the local threshold', () => {
  const raw = readJson('configs/ust.example.json');
  const env = { UST_MODEL: 'local-test', UST_API_KEY: 'local-secret', UST_BASE_URL: 'https://example.test/v1' };
  assert.equal(parseConfig(raw, env).runtime.providerContextWindow, undefined);
  const settings = parseConfig(raw, { ...env, UST_PROVIDER_CONTEXT_WINDOW: '1048576' }).runtime;
  assert.equal(settings.contextWindow, 32768);
  assert.equal(settings.providerContextWindow, 1048576);
  assert.throws(() => parseConfig(raw, { ...env, UST_PROVIDER_CONTEXT_WINDOW: '16384' }), /leave room for input/);
});

test('going over only the soft threshold is observable and still reaches the runtime', async () => {
  const events: { type: string; data: Record<string, unknown> }[] = [];
  const result = await new PiRuntime(config).execute(agent, longPrompt, {
    shared: {}, callPolicy: 'record-only', emit: (type, data) => events.push({ type, data }),
  });
  assert.equal(result.status, 'success', result.error);
  assert.equal(result.usage.modelCalls, 2);
  const over = events.find(({ type }) => type === 'runtime.context_over_target');
  assert.ok(over);
  assert.equal(over.data.shortened, 0);
});

test('protected input that exceeds an explicitly configured provider budget is never dispatched', async () => {
  const events: string[] = [];
  const result = await new PiRuntime({ ...config, providerContextWindow: 4096 }).execute(agent, longPrompt, {
    shared: {}, callPolicy: 'record-only', emit: type => events.push(type),
  });
  assert.equal(result.status, 'failed');
  assert.match(result.error ?? '', /configured provider context/i);
  assert.equal(result.usage.modelCalls, 0);
  assert.ok(events.includes('runtime.context_limit_reached'));
  assert.ok(!events.includes('runtime.model_call_started'));
});
