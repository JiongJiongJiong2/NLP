import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readRunArtifact, readRunView } from '../src/strategies/soleil/raft-workspace/run-view.js';
import { TraceRecorder } from '../src/trace.js';

test('run view shows actual assigned agents and separates internal steps from task delivery', t => {
  const directory = mkdtempSync(join(tmpdir(), 'raft-run-view-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const trace = new TraceRecorder('course-demo', directory);
  trace.writeJson('config.json', { name: 'Course demo', runtime: { provider: 'mock' },
    roleMapping: [{ id: 'lead', title: 'Lead' }, { id: 'dev', title: 'Developer' }, { id: 'unused', title: 'Unused' }] });
  trace.writeJson('tasks.json', [{ id: 'task-1', prompt: 'Compute the table' }]);
  trace.emit('run.started', { provider: 'mock' });
  trace.emit('task.started', {}, { taskId: 'task-1-plan', agentId: 'lead' });
  assert.deepEqual(readRunView(trace.directory).agents.map(agent => agent.id), ['lead']);

  trace.emit('member.soleil.blackboard.plan_published', { plan: {
    steps: [{ id: 'calc', agentId: 'dev', prompt: 'Add the marked cells', reason: 'Compute', dependsOn: [] }], finalAgentId: 'lead',
  } }, { taskId: 'task-1', agentId: 'lead' });
  trace.emit('task.started', {}, { taskId: 'task-1-calc', agentId: 'dev' });
  trace.emit('pi.tool_execution_start', { toolName: 'verify_calculation' }, { taskId: 'task-1-calc', agentId: 'dev' });
  assert.equal(readRunView(trace.directory).status, 'incomplete');
  const inProgress = readRunView(trace.directory, true);
  const developer = inProgress.agents.find(agent => agent.id === 'dev');
  assert.equal(developer?.name, 'Developer');
  assert.equal(developer?.status, 'working');
  assert.match(developer.action, /verify_calculation/);
  assert.deepEqual(inProgress.results.map(result => result.taskId), ['task-1']);

  const devScope = { taskId: 'task-1-calc', agentId: 'dev' };
  trace.emit('runtime.model_call_retry', { idleRetries: 2 }, devScope);
  trace.emit('runtime.model_call_retry', { transportRetries: 1 }, devScope);
  const retries = readRunView(trace.directory, true).agents.find(agent => agent.id === 'dev')?.activities.slice(-2);
  assert.deepEqual(retries?.map(activity => activity.detail), ['重试次数 2', '重试次数 1']);

  trace.emit('task.completed', { answer: 'Internal contribution' }, { taskId: 'task-1-calc', agentId: 'dev' });
  trace.emit('task.completed', { answer: 'Final result' }, { taskId: 'task-1', agentId: 'lead' });
  trace.emit('run.completed', { status: 'success', elapsedMs: 42 });
  appendFileSync(trace.path, '{"schemaVersion":');
  const finished = readRunView(trace.directory);
  assert.equal(finished.elapsedMs, 42);
  assert.deepEqual(finished.results.map(({ taskId, status, answer }) => ({ taskId, status, answer })),
    [{ taskId: 'task-1', status: 'success', answer: 'Final result' }]);
});

test('run artifacts can be downloaded only from the displayed public files', t => {
  const directory = mkdtempSync(join(tmpdir(), 'raft-run-artifacts-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const artifacts = join(directory, 'artifacts');
  mkdirSync(artifacts);
  writeFileSync(join(artifacts, 'report.md'), 'Observed output');
  writeFileSync(join(artifacts, '.env'), 'private');
  writeFileSync(join(directory, 'config.json'), '{}');
  assert.deepEqual(readRunView(directory).artifacts.map(artifact => artifact.path), ['report.md']);
  assert.equal(readRunArtifact(directory, 'report.md').toString(), 'Observed output');
  assert.throws(() => readRunArtifact(directory, '.env'));
  assert.throws(() => readRunArtifact(directory, '../config.json'));
});
