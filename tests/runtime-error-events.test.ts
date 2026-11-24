import assert from 'node:assert/strict';
import test from 'node:test';
import { Type } from '@sinclair/typebox';
import { PiRuntime } from '../src/runtime/pi-runtime.js';
import { call, script } from './fixtures/workspace-handoff.js';

test('default tool error events preserve bounded redacted diagnostics without successful tool contents', async () => {
  const secret = 'local-diagnostic-key';
  const events: { type: string; data: Record<string, unknown> }[] = [];
  let invalidExecuted = false;
  const runtime = new PiRuntime({ provider: 'mock', model: 'offline-errors', maxTurns: 4, maxOutputTokens: 128, timeoutMs: 3000, temperature: 0, contextWindow: 8192, apiKey: secret }, {
    stream: script([[call('invalid_plan', { agentId: 'too-long' })], [call('reject_plan'), call('private_result')], 'MOCK errors handled; no capability verdict.']),
    createTools: () => [
      { name: 'invalid_plan', label: 'Validate short ID', description: 'Offline schema rejection.', parameters: Type.Object({ agentId: Type.String({ maxLength: 3 }) }, { additionalProperties: false }), execute: async () => { invalidExecuted = true; return { content: [], details: {} }; } },
      { name: 'reject_plan', label: 'Reject plan', description: 'Offline tool error.', parameters: Type.Object({}), execute: async () => { throw new Error(`Unknown worker; credential=${secret}; ${'x'.repeat(4000)}`); } },
      { name: 'private_result', label: 'Private result', description: 'Successful output omitted from default tracing.', parameters: Type.Object({}), execute: async () => ({ content: [{ type: 'text', text: 'private-success-marker' }], details: {} }) },
    ],
  });
  const result = await runtime.execute({ id: 'worker', capabilities: ['text'], systemPrompt: 'Offline error fixture.' }, { id: 'errors', prompt: 'Exercise validation and recovery.' }, { shared: {}, emit: (type, data) => events.push({ type, data }) });
  assert.equal(result.status, 'success', result.error);
  assert.equal(result.usage.modelCalls, 3); assert.equal(result.usage.toolCalls, 3); assert.equal(invalidExecuted, false);
  const ends = events.filter(event => event.type === 'pi.tool_execution_end');
  assert.equal(ends.length, 3);
  const schemaError = ends.find(event => event.data.toolName === 'invalid_plan')!;
  assert.equal(schemaError.data.isError, true); assert.match(String(schemaError.data.errorDetail), /validation|must|length/i);
  const toolError = ends.find(event => event.data.toolName === 'reject_plan')!;
  assert.equal(String(toolError.data.errorDetail).length, 2000); assert.match(String(toolError.data.errorDetail), /Unknown worker/); assert.match(String(toolError.data.errorDetail), /\[REDACTED\]/);
  assert.ok(ends.every(event => !('args' in event.data) && !('result' in event.data) && !('error' in event.data)));
  assert.equal(ends.find(event => event.data.toolName === 'private_result')!.data.errorDetail, undefined);
  assert.ok(!JSON.stringify(events).includes(secret)); assert.ok(!JSON.stringify(events).includes('private-success-marker'));
});
