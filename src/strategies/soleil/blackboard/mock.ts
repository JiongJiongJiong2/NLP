import type { StreamFn } from '@mariozechner/pi-agent-core';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import type { Task } from '../../../index.js';
import type { TaskBoard } from './board.js';

/** Scripted offline transport only: exercises actual Pi tools, never measures model competence. */
export function createBoardMockStream(board: TaskBoard, task: Task, agentId: string,
  scoreFor?: (targetId: string, agentId: string) => number): StreamFn {
  const phase = board.phase(task.id, agentId);
  let turn = 0;
  return (model, context) => {
    const stream = createAssistantMessageEventStream();
    const output: AssistantMessage = {
      role: 'assistant', api: model.api, provider: model.provider, model: model.id,
      timestamp: Date.now(), stopReason: 'stop', content: [],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    };
    turn++;
    const call = (name: string, args: Record<string, unknown>) => {
      output.stopReason = 'toolUse';
      output.content.push({ type: 'toolCall', id: `${turn}-${name}`, name, arguments: args });
    };
    if (turn === 1) call('board_read', {});
    else if (turn === 2 && phase.kind === 'dispatch') call('board_publish', { taskIds: board.snapshot().tasks.map((entry) => entry.task.id) });
    else if (turn === 2 && phase.kind === 'bid') {
      const target = board.entry(phase.targetId).task;
      const reviewing = /review/i.test(target.id);
      const preferred = reviewing ? 'worker-b' : 'worker-a';
      call('board_bid', { score: scoreFor?.(target.id, agentId) ?? (agentId === preferred ? 0.9 : 0.6),
        reason: 'MOCK scripted suitability score; not a measured model capability.' });
    } else if (turn === 2 && phase.kind === 'work') call('board_claim', {});
    else if (turn === 3 && phase.kind === 'work') {
      call('text_stats', { text: task.prompt });
      for (const taskId of task.dependsOn ?? []) call('read_shared', { taskId });
      call('board_post', { content: `MOCK handoff from ${agentId} for ${task.id}; board context was read before claiming.` });
    } else {
      const results = context.messages.filter((item) => item.role === 'toolResult');
      const summary = results.map((item) => `${item.toolName}: ${item.content.filter((part) => part.type === 'text').map((part) => part.text).join('')}`).join('\n');
      output.content = [{ type: 'text', text: `MOCK / blackboard plumbing only: ${phase.kind} ${task.id}.\n${summary}` }];
    }
    stream.push({ type: 'start', partial: output });
    stream.push({ type: 'done', reason: output.stopReason === 'toolUse' ? 'toolUse' : 'stop', message: output });
    stream.end();
    return stream;
  };
}
