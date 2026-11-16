import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import { scenarioTools } from '../src/scenarios/runner.js';
import { applyReplacements, createArtifactEditingTools, sha256, type EditingPolicy } from '../src/strategies/jionglehe/v22/editing.js';
import { createJiongleHeV22Runtime } from '../src/strategies/jionglehe/v22/runtime.js';
import type { RuntimeConfig } from '../src/core/contracts.js';

const config: RuntimeConfig = { provider: 'mock', model: 'v22-editing-fixture', maxTurns: 6, maxOutputTokens: 256, timeoutMs: 3000, temperature: 0, contextWindow: 8192 };
const owner = { id: 'release', systemPrompt: 'Edit your own draft and report observations.', capabilities: [] };

function fixture(respond: (context: Parameters<StreamFn>[1], call: number) => AssistantMessage['content']): StreamFn {
  let count = 0;
  return (model, context) => {
    const content = respond(context, ++count);
    const reason = content.some(item => item.type === 'toolCall') ? 'toolUse' : 'stop';
    const message: AssistantMessage = { role: 'assistant', content, api: model.api, provider: model.provider, model: model.id,
      stopReason: reason, timestamp: Date.now(), usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    const stream = createAssistantMessageEventStream();
    stream.push({ type: 'start', partial: message }); stream.push({ type: 'done', reason, message }); stream.end();
    return stream;
  };
}

function session(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'v22-editing-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const workspace = new ArtifactWorkspace(root, ['synthetic-secret-for-validation']);
  const content = "const first = 'booking-1';\nassert.equal(tiny.id, 'booking-1');\nconst frozen = true;\n";
  workspace.write('booking-usage.md', content);
  workspace.write('booking-v1.mjs', 'export const marker = true;');
  const policy: EditingPolicy = { mode: 'work', protectedPaths: ['booking-v1.mjs'], editableDraftPaths: ['booking-usage.md'], writablePaths: ['booking-usage.md', 'new.md'] };
  const baseTools = scenarioTools(workspace, async () => 'unused', ['booking-v1.mjs', 'booking-usage.md'], 17);
  const tools = createArtifactEditingTools(baseTools, policy);
  const invoke = async (name: string, args: unknown) => {
    const result = await tools.find(tool => tool.name === name)!.execute('test-edit', args as never);
    const text = result.content.find(block => block.type === 'text');
    assert.ok(text?.type === 'text'); return JSON.parse(text.text);
  };
  return { root, workspace, content, policy, baseTools, tools, invoke };
}

test('a rejected multi-replacement patch preserves the original draft and leaves no temporary file', async t => {
  const s = session(t);
  for (const replacements of [
    [{ oldText: "'booking-1'", newText: "'booking-2'" }],
    [{ oldText: 'tiny.id', newText: 'small.id' }, { oldText: "tiny.id, 'booking-1'", newText: "small.id, 'booking-2'" }],
    [{ oldText: 'tiny.id', newText: 'small.id' }, { oldText: 'missing content', newText: 'new' }],
  ]) {
    await assert.rejects(() => s.invoke('patch_artifact', { path: 'booking-usage.md', baseSha256: sha256(s.content), replacements }));
    assert.equal(s.workspace.read('booking-usage.md'), s.content);
    assert.equal(readdirSync(s.root).some(name => name.startsWith('.artifact-write-')), false);
  }
});

test('patching validates the original hash and all unique spans, then records actual multi-edit bytes', async t => {
  const s = session(t);
  const result = await s.invoke('patch_artifact', { path: 'booking-usage.md', baseSha256: sha256(s.content), replacements: [
    { oldText: "assert.equal(tiny.id, 'booking-1');", newText: "assert.equal(tiny.id, 'booking-2');" },
    { oldText: 'const frozen = true;', newText: 'const frozen = false;' },
  ] });
  const actual = s.workspace.read('booking-usage.md');
  assert.equal(result.beforeSha256, sha256(s.content)); assert.equal(result.afterSha256, sha256(actual));
  assert.equal(result.changed, true); assert.equal(result.change.line, 2);
  assert.match(actual, /tiny.id, 'booking-2'/); assert.match(actual, /frozen = false/);
  await assert.rejects(() => s.invoke('patch_artifact', { path: 'booking-usage.md', baseSha256: sha256(s.content), replacements: [{ oldText: 'tiny.id', newText: 'small.id' }] }), /Draft changed/);
  assert.equal(s.workspace.read('booking-usage.md'), actual);
});

test('whole-file receipts expose unchanged writes, while new files remain readable through the scenario view', async t => {
  const s = session(t);
  const unchanged = await s.invoke('write_artifact', { path: 'booking-usage.md', content: s.content });
  assert.equal(unchanged.changed, false); assert.equal(unchanged.change, null);
  assert.equal(unchanged.beforeSha256, unchanged.afterSha256);
  const created = await s.invoke('write_artifact', { path: 'new.md', content: 'New meaningful release note.' });
  assert.equal(created.beforeSha256, null); assert.equal(created.changed, true);
  assert.equal(created.afterSha256, sha256(s.workspace.read('new.md')));
});

test('patch ownership grants and protected aliases are enforced before touching any file', async t => {
  const s = session(t);
  for (const path of ['booking-v1.mjs', 'BOOKING-V1.MJS', '../booking-usage.md', 'new.md', 'unassigned.md']) {
    await assert.rejects(() => s.invoke('patch_artifact', { path, baseSha256: sha256(s.content), replacements: [{ oldText: 'tiny.id', newText: 'small.id' }] }));
  }
  for (const path of ['booking-v1.mjs', 'BOOKING-V1.MJS', 'unassigned.md']) {
    await assert.rejects(() => s.invoke('write_artifact', { path, content: 'forbidden' }));
  }
  const readonly = createArtifactEditingTools(s.baseTools, { ...s.policy, mode: 'help' });
  await assert.rejects(() => readonly.find(tool => tool.name === 'write_artifact')!.execute('readonly', { path: 'booking-usage.md', content: 'forbidden' } as never));
  assert.equal(s.workspace.read('booking-usage.md'), s.content);
  assert.equal(s.workspace.read('booking-v1.mjs'), 'export const marker = true;');
});

test('concurrent stale-base edits are serialized so one can never overwrite the other', async t => {
  const s = session(t);
  const request = (replacement: string) => s.invoke('patch_artifact', { path: 'booking-usage.md', baseSha256: sha256(s.content), replacements: [{ oldText: 'tiny.id', newText: replacement }] });
  const results = await Promise.allSettled([request('first.id'), request('second.id')]);
  assert.deepEqual(results.map(result => result.status), ['fulfilled', 'rejected']);
  assert.match(s.workspace.read('booking-usage.md'), /assert.equal\(first.id/);
  assert.doesNotMatch(s.workspace.read('booking-usage.md'), /second.id/);
});

test('actual scenario atomic writes preserve old bytes on invalid content and expose no intermediate artifact', async t => {
  const s = session(t);
  for (const invalid of ['synthetic-secret-for-validation', 'a'.repeat(1024 * 1024 + 1)]) {
    assert.throws(() => s.workspace.writeAtomic('booking-usage.md', invalid));
    assert.equal(s.workspace.read('booking-usage.md'), s.content);
  }
  s.workspace.writeAtomic('booking-usage.md', 'Complete replacement');
  assert.equal(s.workspace.read('booking-usage.md'), 'Complete replacement');
  assert.deepEqual(readdirSync(s.root).sort(), ['booking-usage.md', 'booking-v1.mjs']);
});

test('receipts bound change excerpts and redact credential-like material and display controls', async t => {
  const s = session(t);
  const privateToken = 'sk-' + 'synthetic'.repeat(5);
  const result = await s.invoke('write_artifact', { path: 'booking-usage.md', content: `\u001b[31m\u202e${privateToken} Bearer local-access ${'detail '.repeat(300)}` });
  assert.ok(result.change.after.length <= 200);
  assert.ok(!JSON.stringify(result).includes(privateToken)); assert.ok(!JSON.stringify(result).includes('local-access'));
  assert.ok(!/[\u001b\u202e]/u.test(result.change.after));
});

test('runtime rejects work for another role before transport and removes writes from diagnosis', async t => {
  const s = session(t);
  let calls = 0;
  const prompt = (mode: string, taskOwner = 'release') => `JIONGLEHE_V22_REQUEST\n${JSON.stringify({ ...s.policy, mode, order: { owner: taskOwner }, observations: [] })}\nEND_JIONGLEHE_V22_REQUEST`;
  const runtime = createJiongleHeV22Runtime(config, s.baseTools, fixture(context => {
    calls++; assert.deepEqual(context.tools?.map(tool => tool.name) ?? [], []);
    return [{ type: 'text', text: '{"advice":"Inspect the source and preserve the original owner."}' }];
  }));
  const invalid = await runtime.execute(owner, { id: 'wrong-owner', prompt: prompt('work', 'dev') }, { shared: {}, emit: () => {} });
  assert.equal(invalid.status, 'failed'); assert.equal(invalid.usage.modelCalls, 0); assert.equal(calls, 0);
  const readonly = await runtime.execute(owner, { id: 'diagnosis', prompt: prompt('help') }, { shared: {}, emit: () => {} });
  assert.equal(readonly.status, 'success', readonly.error); assert.equal(readonly.usage.modelCalls, 1);
});

test('runtime allows a patch on the write turn and gives the real receipt before the response-only turn', async t => {
  const s = session(t);
  const prompt = `JIONGLEHE_V22_REQUEST\n${JSON.stringify({ ...s.policy, order: { owner: 'release' }, observations: [] })}\nEND_JIONGLEHE_V22_REQUEST`;
  const runtime = createJiongleHeV22Runtime(config, s.baseTools, fixture((context, call) => {
    if (call === 1) {
      assert.deepEqual(context.tools?.map(tool => tool.name), ['write_artifact', 'patch_artifact']);
      return [{ type: 'toolCall', id: 'patch-owned', name: 'patch_artifact', arguments: { path: 'booking-usage.md', baseSha256: sha256(s.content),
        replacements: [{ oldText: "assert.equal(tiny.id, 'booking-1');", newText: "assert.equal(tiny.id, 'booking-2');" }] } }];
    }
    assert.deepEqual(context.tools, []);
    const receipt = context.messages.find(message => message.role === 'toolResult');
    assert.ok(receipt?.role === 'toolResult'); assert.equal(receipt.isError, false);
    assert.match(JSON.stringify(receipt), /afterSha256/);
    return [{ type: 'text', text: '{"action":"done","summary":"Patched the actual draft; validation pending.","evidence":["booking-usage.md"]}' }];
  }));
  const result = await runtime.execute(owner, { id: 'edit-draft', prompt }, { shared: {}, emit: () => {} });
  assert.equal(result.status, 'success', result.error); assert.equal(result.usage.modelCalls, 2); assert.equal(result.usage.toolCalls, 1);
  assert.match(s.workspace.read('booking-usage.md'), /tiny.id, 'booking-2'/);
});

test('invalid replacement data cannot bypass the hash check or turn an empty match into an edit', () => {
  assert.throws(() => applyReplacements('draft', '0'.repeat(64), [{ oldText: 'draft', newText: 'changed' }]), /Draft changed/);
  assert.throws(() => applyReplacements('draft', sha256('draft'), [{ oldText: '', newText: 'changed' }]), /nonempty/);
});
