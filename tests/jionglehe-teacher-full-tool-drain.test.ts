import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { emptyUsage, type TaskResult } from '../src/core/contracts.js';
import { TeacherToolDrain, TeacherToolDrainError, drainTeacherTools } from '../src/strategies/jionglehe/teacher-full/tool-drain.js';

const scope = { agentId: 'qa', taskId: 'task-1-4', toolName: 'import_artifacts' };
const result = (): TaskResult => ({ agentId: scope.agentId, taskId: scope.taskId, status: 'failed', answer: '',
  error: 'MOCK Pi invocation timed out; tool plumbing only', elapsedMs: 1,
  usage: { ...emptyUsage(), modelCalls: 3, toolCalls: 2, inputTokens: 20, outputTokens: 10, totalTokens: 30 } });
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(release => { resolve = release; });
  return { promise, resolve };
}

test('offline drain waits for a late private operation before permitting the next role and preserves observed usage', async () => {
  const gate = new TeacherToolDrain({ timeoutMs: 1000 }); const backend = deferred();
  let privateWriteCompleted = false; let returned = false;
  const tool = gate.track(scope, async () => { await backend.promise; privateWriteCompleted = true; });
  const expected = result();
  const completion = drainTeacherTools(gate, scope, async () => expected).then(value => { returned = true; return value; });
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(returned, false); assert.equal(privateWriteCompleted, false); assert.equal(gate.snapshot().draining, true);
  assert.throws(() => gate.track({ ...scope, agentId: 'dev', taskId: 'task-2-1' }, async () => undefined), /still draining/);
  backend.resolve(); await tool;
  assert.equal(await completion, expected); assert.equal(privateWriteCompleted, true);
  assert.equal(gate.snapshot().pending.length, 0); assert.equal(gate.snapshot().poisoned, false);
  let called = false;
  const next = await drainTeacherTools(gate, { agentId: 'dev', taskId: 'task-2-1' }, async () => { called = true; return expected; });
  assert.equal(called, true); assert.deepEqual(next.usage, expected.usage);
});

test('an unresolved tool poisons the runtime, persists safe scope and blocks every later role without zeroing prior calls', async t => {
  const root = mkdtempSync(join(tmpdir(), 'teacher-drain-plumbing-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, 'tool-drain-error.json'); let notifications = 0;
  const gate = new TeacherToolDrain({ timeoutMs: 20, errorFile: file, onPoison: () => { notifications++; throw new Error('MOCK observer failed'); } });
  const backend = deferred(); const tool = gate.track(scope, () => backend.promise);
  const observed = result(); observed.status = 'success'; observed.answer = 'MOCK early result';
  const outcome = await drainTeacherTools(gate, scope, async () => observed);
  assert.equal(outcome.status, 'failed'); assert.match(outcome.error!, /Runtime poisoned/);
  assert.deepEqual(outcome.usage, observed.usage); assert.equal(outcome.usage.modelCalls, 3);
  assert.equal(notifications, 1);
  const saved = JSON.parse(readFileSync(file, 'utf8')) as { code: string; pending: { agentId: string; taskId: string; toolName: string }[] };
  assert.equal(saved.code, 'TEACHER_TOOL_DRAIN_TIMEOUT');
  assert.deepEqual(saved.pending.map(item => ({ agentId: item.agentId, taskId: item.taskId, toolName: item.toolName })), [scope]);
  let calls = 0;
  const blocked = await drainTeacherTools(gate, { agentId: 'lead', taskId: 'task-2-1' }, async () => { calls++; return result(); });
  assert.equal(calls, 0); assert.equal(blocked.agentId, 'lead'); assert.equal(blocked.status, 'failed'); assert.equal(blocked.usage.modelCalls, 0);
  assert.throws(() => gate.track({ ...scope, agentId: 'dev' }, async () => undefined), TeacherToolDrainError);
  backend.resolve(); await tool;
  // Eventual settlement cannot reopen a runtime already exposed to a cross-stage race.
  assert.equal(gate.snapshot().pending.length, 0); assert.equal(gate.snapshot().poisoned, true);
  await assert.rejects(gate.drain(), TeacherToolDrainError);
});

test('a rejected backend counts as settled and does not turn known task failure into unknown accounting', async () => {
  const gate = new TeacherToolDrain({ timeoutMs: 1000 });
  const backend = deferred();
  const tool = gate.track(scope, async () => { await backend.promise; throw new Error('MOCK backend rejected'); });
  const rejected = assert.rejects(tool, /backend rejected/);
  const expected = result();
  const completion = drainTeacherTools(gate, scope, async () => expected);
  backend.resolve(); await rejected;
  assert.equal(await completion, expected); assert.equal(gate.snapshot().poisoned, false); assert.equal(gate.snapshot().pending.length, 0);
});

test('an unknown execute rejection remains rejected while pending tools are drained', async () => {
  const gate = new TeacherToolDrain({ timeoutMs: 1000 }); const backend = deferred();
  const tool = gate.track(scope, () => backend.promise);
  let rejected = false;
  const completion = drainTeacherTools(gate, scope, async () => { throw new Error('MOCK unknown usage'); }).catch(error => { rejected = true; throw error; });
  const assertion = assert.rejects(completion, /unknown usage/);
  await new Promise<void>(resolve => setImmediate(resolve)); assert.equal(rejected, false);
  backend.resolve(); await tool; await assertion;
  assert.equal(gate.snapshot().poisoned, false);
});

test('drain wait is bounded and evidence snapshots cannot mutate the poisoned gate', async () => {
  assert.throws(() => new TeacherToolDrain({ timeoutMs: 3001 }), /3000/);
  assert.throws(() => new TeacherToolDrain({ timeoutMs: 0 }), /3000/);
  const gate = new TeacherToolDrain({ timeoutMs: 10 });
  const backend = deferred(); const tool = gate.track(scope, () => backend.promise);
  await assert.rejects(gate.drain(), TeacherToolDrainError);
  const snapshot = gate.snapshot(); snapshot.pending[0]!.agentId = 'forged'; snapshot.failure!.pending[0]!.taskId = 'forged';
  assert.equal(gate.snapshot().pending[0]!.agentId, 'qa'); assert.equal(gate.snapshot().failure!.pending[0]!.taskId, scope.taskId);
  backend.resolve(); await tool;
  assert.throws(() => gate.assertReady(), TeacherToolDrainError);
});
