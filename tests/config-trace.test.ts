import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseConfig, parseTasks, readJson } from '../src/config.js';
import { readTrace, TraceRecorder } from '../src/trace.js';

test('mock configuration works without credentials and UST fails closed until configured', () => {
  assert.equal(parseConfig(readJson('configs/mock.json'), {}).runtime.provider, 'mock');
  const ust = readJson('configs/ust.example.json');
  assert.throws(() => parseConfig(ust, {}), /UST_MODEL/);
  const env = { UST_MODEL: 'test-model', UST_API_KEY: 'fake-secret', UST_BASE_URL: 'https://example.test/v1' };
  assert.equal(parseConfig(ust, env).runtime.baseUrl, 'https://example.test/v1');
  assert.throws(() => parseConfig(ust, { ...env, UST_BASE_URL: 'https://example.test/v1/chat/completions' }), /API root/);
  assert.throws(() => parseConfig(ust, { ...env, UST_BASE_URL: 'http://example.test/v1' }), /HTTPS/);
  assert.throws(() => parseConfig(ust, { ...env, UST_BASE_URL: 'https://example.test/?key=secret' }), /without credentials/);
});

test('invalid budgets and task identifiers are rejected', () => {
  const raw = readJson('configs/mock.json') as Record<string, unknown>;
  assert.throws(() => parseConfig({ ...raw, maxModelCalls: 0 }, {}), /positive integer/);
  assert.throws(() => parseTasks([{ id: '__proto__', prompt: 'test' }]), /safe identifier/);
  assert.throws(() => parseTasks([{ id: 'a', prompt: '' }]), /non-empty/);
  assert.throws(() => parseConfig({ ...raw, runtime: { provider: 'mock', apiKey: 'bad' } }, {}), /credentials/);
});

test('thinking override is opt-in, validated and does not require credentials for offline configuration', () => {
  const raw = readJson('configs/mock.json') as Record<string, unknown>;
  const runtime = raw.runtime as Record<string, unknown>;
  assert.ok(!Object.hasOwn(parseConfig(raw, {}).runtime, 'thinkingMode'));
  const offline = parseConfig({ ...raw, runtime: { ...runtime, thinkingMode: 'disabled' } }, {});
  assert.equal(offline.runtime.provider, 'mock');
  assert.equal(offline.runtime.thinkingMode, 'disabled');
  assert.equal(offline.runtime.apiKey, undefined);
  for (const thinkingMode of ['enabled', 'off', false, null, {}, 0]) {
    assert.throws(() => parseConfig({ ...raw, runtime: { ...runtime, thinkingMode } }, {}), /thinkingMode/);
  }
  const env = { UST_MODEL: 'test-model', UST_API_KEY: 'fake-secret', UST_BASE_URL: 'https://example.test/v1' };
  const live = parseConfig({ ...raw, runtime: { ...runtime, provider: 'ust', thinkingMode: 'disabled' } }, env);
  assert.equal(live.runtime.thinkingMode, 'disabled');
});

test('trace round-trip preserves ordering and removes configured secrets', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nlp-trace-'));
  try {
    const trace = new TraceRecorder('test-run', dir, ['fake-secret']);
    trace.emit('task.started', { message: 'echo fake-secret', authorization: 'Bearer token' }, { taskId: 'a' });
    trace.emit('task.completed', { inputTokens: 4 });
    trace.writeJson('config.json', { apiKey: 'fake-secret', nested: { note: 'fake-secret' } });
    const events = readTrace(trace.path);
    assert.equal(events.length, 2);
    assert.equal(events[1]!.data.inputTokens, 4);
    assert.equal(events[0]!.data.message, 'echo [REDACTED]');
    assert.ok(!readFileSync(join(trace.directory, 'config.json'), 'utf8').includes('fake-secret'));
    assert.throws(() => new TraceRecorder('test-run', dir), /EEXIST/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
