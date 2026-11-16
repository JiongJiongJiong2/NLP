import assert from 'node:assert/strict';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import type { PiRuntimeOptions } from '../../src/runtime/pi-runtime.js';
/** Scripted plumbing fixture only; never used by a live provider. */
export const scriptedHandoffStream: PiRuntimeOptions['createMockStream'] = (actor, task) => {
 let call = 0;
 return (model, context) => {
  call++;
  const input = JSON.parse(task.prompt);
  if (input.phase === 'compose' && input.evidence.length) {
   const serialized = JSON.stringify(context.messages);
   assert.equal(serialized.includes('BODY_SENTINEL'), input.evidence.some((p: any) => p.claims.some((c: any) => Object.hasOwn(c, 'body'))));
   assert.doesNotMatch(serialized, /Available shared task IDs: \["/);
  }
  const tool = (name: string, args: unknown) => [{ type: 'toolCall' as const, id: `call-${call}`, name, arguments: args as Record<string, unknown> }];
  let content: AssistantMessage['content']; let stopReason: 'stop' | 'toolUse' = 'toolUse';
  if (input.phase === 'intake') {
   content = tool('submit_owner_plan', { understanding: 'Explain policy', questions: [{ id: 'q1', question: 'Which version?' }, { id: 'q2', question: 'Which rule?' }],
    assignments: [{ actor: 'researcher', questionIds: ['q1'], instruction: 'Read version' }, { actor: 'verifier', questionIds: ['q2'], instruction: 'Check rule' }], dependency: null, artifacts: ['report.md'], constraints: [] });
  } else if (call === 1) content = tool('read_sources', { sourceIds: ['policy'] });
  else if ((input.phase === 'worker' || input.phase === 'repair')) content = tool('publish_evidence', { claims: [{ id: actor.id, questionId: actor.id === 'researcher' ? 'q1' : 'q2', status: 'supported',
   summary: 'Policy finding', body: 'BODY_SENTINEL Version B requires encryption.', sourceIds: ['policy'], unresolved: [] }], unresolved: [] });
  else content = tool('submit_documents', { sourceIds: ['policy'], adoptedEvidence: [], files: [{ filename: 'report.md', body: '# Fixture only\nVersion B requires encryption. Source: policy.\n' }] });
  const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id, content, stopReason, timestamp: Date.now(),
   usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
  const stream = createAssistantMessageEventStream(); stream.push({ type: 'done', reason: stopReason, message }); stream.end(); return stream;
 };
};
