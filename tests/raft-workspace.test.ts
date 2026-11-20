import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WorkspaceService } from '../src/strategies/soleil/raft-workspace/workspace.js';

function setup(path: string) {
  return new WorkspaceService({
    path,
    agents: [
      { id: 'board-dispatcher', capabilities: ['dispatch'] },
      { id: 'worker-a', capabilities: ['text', 'analysis'] },
      { id: 'worker-b', capabilities: ['review', 'analysis'] },
      { id: 'worker-c', capabilities: ['writing', 'synthesis'] },
    ],
    provider: 'mock', model: 'mock-tool-agent',
    executeTask: async (task, emit) => {
      const assignedAgentId = task.assignedAgentId ?? 'worker-c';
      const dispatchReason = 'The dispatcher matched the request to the writing and synthesis role.';
      emit('member.soleil.blackboard.published', { assignedAgentId, reason: dispatchReason });
      emit('board.selected', { agentId: assignedAgentId });
      return { answer: `Finished: ${task.prompt}`, elapsedMs: 12, assignedAgentId, dispatchReason };
    },
    reviewTask: async (task) => ({ answer: `Reviewed: ${task.answer}`, elapsedMs: 8 }),
  });
}

test('mentions create persistent tasks and the review/approval lifecycle is explicit', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'raft-workspace-'));
  const path = join(directory, 'state.json');
  try {
    const service = setup(path);
    const queued = service.postMessage('@worker-a summarize the project goals');
    assert.equal(queued.tasks[0]?.status, 'queued');
    await service.waitForIdle();
    let state = service.snapshot();
    const task = state.tasks[0]!;
    assert.equal(task.status, 'awaiting_review');
    assert.equal(task.assignedAgentId, 'worker-a');
    service.requestReview(task.id);
    await service.waitForIdle();
    assert.equal(service.snapshot().tasks[0]?.status, 'awaiting_approval');
    service.decide(task.id, 'changes');
    assert.equal(service.snapshot().tasks[0]?.status, 'needs_changes');
    service.requestReview(task.id);
    await service.waitForIdle();
    service.decide(task.id, 'approve');
    service.close(task.id);
    const routed = service.postMessage('@board-dispatcher prepare a short project summary');
    await service.waitForIdle();
    const dispatched = routed.tasks[0]!;
    state = setup(path).snapshot();
    assert.equal(state.tasks.find((item) => item.id === task.id)?.status, 'closed');
    assert.equal(state.tasks.find((item) => item.id === dispatched.id)?.assignedAgentId, 'worker-c');
    assert.ok(state.messages.some((message) => message.authorId === 'board-dispatcher' && message.text.includes('@worker-c')));
    assert.ok(state.messages.some((message) => message.authorId === 'worker-b'));
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('ordinary messages do not trigger agents and invalid transitions are rejected', () => {
  const directory = mkdtempSync(join(tmpdir(), 'raft-workspace-'));
  try {
    const service = setup(join(directory, 'state.json'));
    assert.equal(service.postMessage('We should discuss the release plan.').tasks.length, 0);
    assert.throws(() => service.requestReview('missing'), /Unknown task/);
    assert.throws(() => service.postMessage('   '), /1 to 10000/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
