import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import { runHandoff } from '../src/strategies/bounty/handoff/run.js';
import type { RunConfig } from '../src/core/contracts.js';
import type { PiRuntimeOptions } from '../src/runtime/pi-runtime.js';
const config: RunConfig = { name: 'handoff-fixture', strategy: 'single', agents: [], maxTasks: 12, maxModelCalls: 24, outputDir: 'unused',
 runtime: { provider: 'mock', model: 'mock', maxTurns: 24, maxOutputTokens: 4096, timeoutMs: 5000, contextWindow: 32768, temperature: 0 } };
import { scriptedHandoffStream as scripted } from '../evaluation/handoff/fixture.js';
test('S/B/R pass through shared Pi tool loop and terminate at artifact submission without copying', async () => {
 for (const method of ['S', 'B', 'R'] as const) {
  const directory = mkdtempSync(join(tmpdir(), 'handoff-run-'));
  try {
   const result = await runHandoff({ id: `fixture-${method}`, request: 'Explain policy', sources: [{ id: 'policy', title: 'Policy', body: 'Version B requires encryption.' }],
    method, directory, config, emit: () => {}, runtimeOptions: { createMockStream: scripted } });
   assert.equal(result.artifactSubmitted, true, JSON.stringify(result.report.results));
   assert.equal(result.methodCompliant, true);
   assert.equal(result.report.usage.modelCalls, method === 'S' ? 2 : 7);
   assert.equal(result.semanticAcceptance, 'not_run');
  } finally { rmSync(directory, { recursive: true, force: true }); }
 }
});

test('failed worker is exposed to Owner and cannot count as three-role method compliance', async () => {
 const directory = mkdtempSync(join(tmpdir(), 'handoff-failure-'));
 let ownerSawFailure = false;
 try {
  const result = await runHandoff({ id: 'failure-case', request: 'Explain policy with uncertainty', sources: [{ id: 'policy', title: 'Policy', body: 'Version B requires encryption.' }],
   method: 'B', directory, config, emit: () => {}, runtimeOptions: { createMockStream: (actor, task) => {
    if (actor.id === 'verifier') return () => { throw Error('SCRIPTED_WORKER_TRANSPORT_FAILURE'); };
    const input = JSON.parse(task.prompt);
    if (input.phase === 'compose') {
     ownerSawFailure = input.unitOutcomes.some((u: any) => u.actor === 'verifier' && u.status === 'failed' && u.error.includes('SCRIPTED_WORKER_TRANSPORT_FAILURE'));
     return scripted!(actor, task);
    }
    return scripted!(actor, task);
   } } });
  assert.equal(ownerSawFailure, true);
  assert.equal(result.artifactSubmitted, true);
  assert.equal(result.methodCompliant, false);
  assert.equal(result.packets.some(p => p.actor === 'verifier'), false);
  assert.equal(result.semanticAcceptance, 'not_run');
 } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('Owner yields exactly once for targeted repair and resumes under a unique unit ID', async () => {
 const directory = mkdtempSync(join(tmpdir(), 'handoff-repair-'));
 const started: string[] = [];
 try {
  const result = await runHandoff({ id: 'repair-case', request: 'Explain policy', sources: [{ id: 'policy', title: 'Policy', body: 'Version B requires encryption.' }],
   method: 'R', directory, config, emit: (type, _data, scope) => { if (type === 'task.started') started.push(scope!.taskId!); },
   runtimeOptions: { createMockStream: (actor, task) => {
    const input = JSON.parse(task.prompt);
    if (input.phase !== 'compose' || !input.allowRepair) return scripted!(actor, task);
    return model => {
     const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id,
      content: [{ type: 'toolCall', id: 'repair-call', name: 'request_repair', arguments: { actor: 'verifier', questionIds: ['q2'], instruction: 'Resolve the applicability caveat', draft: 'Provisional report; applicability caveat pending.' } }],
      stopReason: 'toolUse', timestamp: Date.now(), usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
     const stream = createAssistantMessageEventStream(); stream.push({ type: 'done', reason: 'toolUse', message }); stream.end(); return stream;
    };
   } } });
  assert.equal(result.artifactSubmitted, true, JSON.stringify(result.report.results));
  assert.equal(result.methodCompliant, true);
  assert.equal(result.repairs.length, 1);
  assert.equal(result.report.usage.modelCalls, 10);
  assert.equal(new Set(started).size, started.length);
  assert.ok(started.indexOf('repair-case.compose.0') < started.indexOf('repair-case.repair.verifier'));
  assert.ok(started.indexOf('repair-case.repair.verifier') < started.indexOf('repair-case.compose.1'));
 } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('R expands exact published claim bodies through the same Pi tool loop before submission', async () => {
 const directory = mkdtempSync(join(tmpdir(), 'handoff-expand-'));
 let sawBodyAfterRead = false;
 try {
  const result = await runHandoff({ id: 'expand-case', request: 'Explain policy', sources: [{ id: 'policy', title: 'Policy', body: 'Version B requires encryption.' }],
   method: 'R', directory, config, emit: () => {}, runtimeOptions: { createMockStream: (actor, task) => {
    const input = JSON.parse(task.prompt);
    if (input.phase !== 'compose') return scripted!(actor, task);
    let call = 0;
    return (model, context) => {
     call++;
     const refs = input.evidence.flatMap((p: any) => p.claims.map((c: any) => ({ rootTaskId: p.rootTaskId, evidenceId: p.evidenceId, revision: p.revision, hash: p.hash, claimId: c.id })));
     if (call === 1) assert.doesNotMatch(JSON.stringify(context.messages), /BODY_SENTINEL/);
     else sawBodyAfterRead = JSON.stringify(context.messages).includes('BODY_SENTINEL');
     const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id,
      content: [{ type: 'toolCall', id: `expand-${call}`, name: call === 1 ? 'read_evidence' : 'submit_documents', arguments: call === 1 ? { refs } : { sourceIds: [], adoptedEvidence: refs, files: [{ filename: 'report.md', body: '# Fixture\nVersion B requires encryption; source policy.' }] } }],
      stopReason: 'toolUse', timestamp: Date.now(), usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
     const stream = createAssistantMessageEventStream(); stream.push({ type: 'done', reason: 'toolUse', message }); stream.end(); return stream;
    };
   } } });
  assert.equal(sawBodyAfterRead, true);
  assert.equal(result.reads.length, 2);
  assert.equal(result.artifactSubmitted, true);
  assert.equal(result.report.usage.modelCalls, 7);
 } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('invalid intake tool fields can be corrected once within the same two-call unit', async () => {
 const directory = mkdtempSync(join(tmpdir(), 'handoff-intake-repair-'));
 let feedbackSeen = false;
 const units: string[] = [];
 try {
  const result = await runHandoff({ id: 'intake-repair', request: 'Explain policy', sources: [{ id: 'policy', title: 'Policy', body: 'Version B requires encryption.' }], method: 'R', directory, config,
   emit: (type, _data, scope) => { if (type === 'task.started') units.push(scope!.taskId!); },
   runtimeOptions: { createMockStream: (actor, task) => {
    const valid = scripted!(actor, task);
    if (JSON.parse(task.prompt).phase !== 'intake') return valid;
    let calls = 0;
    return (model, context, options) => {
     calls++;
     if (calls > 1) { feedbackSeen = context.messages.some(m => m.role === 'toolResult' && m.isError); return valid(model, context, options); }
     const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id,
      content: [{ type: 'toolCall', id: 'invalid-plan', name: 'submit_owner_plan', arguments: { markdown: 'ambiguous invalid plan' } }], stopReason: 'toolUse', timestamp: Date.now(),
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
     const stream = createAssistantMessageEventStream(); stream.push({ type: 'done', reason: 'toolUse', message }); stream.end(); return stream;
    };
   } } });
  assert.equal(feedbackSeen, true);
  assert.equal(result.artifactSubmitted, true, JSON.stringify(result.report.results));
  assert.equal(result.report.usage.modelCalls, 8);
  assert.equal(units.filter(id => id.endsWith('.intake')).length, 1);
 } finally { rmSync(directory, { recursive: true, force: true }); }
});
