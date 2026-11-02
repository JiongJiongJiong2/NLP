import type { StreamFn } from '@mariozechner/pi-agent-core';
import {
  createAssistantMessageEventStream,
  type AssistantMessage,
  type Model,
  type Api,
} from '@mariozechner/pi-ai';
import type { Task } from '../core/contracts.js';

function message(model: Model<Api>): AssistantMessage {
  return {
    role: 'assistant', content: [], api: model.api, provider: model.provider, model: model.id,
    stopReason: 'stop', timestamp: Date.now(),
    usage: {
      input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
  };
}

/** Pi's loop expects failures as stream events, including synchronous setup errors. */
export function failureStream(model: Model<Api>, error: string, aborted = false) {
  const stream = createAssistantMessageEventStream();
  const output = message(model);
  output.stopReason = aborted ? 'aborted' : 'error';
  output.errorMessage = error;
  stream.push({ type: 'error', reason: output.stopReason, error: output });
  stream.end();
  return stream;
}

/** Deterministic fixture transport. It runs real Pi tools, but never solves a task. */
export function createMockStream(task: Task): StreamFn {
  let call = 0;
  return (model, context, options) => {
    if (options?.signal?.aborted) return failureStream(model, 'Task cancelled', true);
    const stream = createAssistantMessageEventStream();
    const output = message(model);
    call += 1;
    if (call === 1) {
      output.stopReason = 'toolUse';
      output.content = [
        { type: 'toolCall', id: 'mock-text-stats', name: 'text_stats', arguments: { text: task.prompt } },
        ...(task.dependsOn ?? []).map((taskId, index) => ({
          type: 'toolCall' as const, id: `mock-shared-${index}`, name: 'read_shared', arguments: { taskId },
        })),
      ];
    } else {
      const results = context.messages.filter((item) => item.role === 'toolResult');
      const details = results.map((item) => `${item.toolName}: ${item.content
        .filter((part) => part.type === 'text').map((part) => part.text).join('')}`).join('\n');
      output.content = [{ type: 'text', text: `MOCK transport completed the Pi tool loop for ${task.id}.\n${details}\nThis fixture does not evaluate answer quality.` }];
    }
    stream.push({ type: 'start', partial: output });
    stream.push({ type: 'done', reason: call === 1 ? 'toolUse' : 'stop', message: output });
    stream.end();
    return stream;
  };
}
