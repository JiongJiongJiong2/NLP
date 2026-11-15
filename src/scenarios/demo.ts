import type { StreamFn } from '@mariozechner/pi-agent-core';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';

/** Exercises human/tool/artifact wiring through real Pi. It does not solve the task. */
export function createScenarioDemoStream(): StreamFn {
  let call = 0;
  return (model, context) => {
    const prompt = context.messages.filter(m => m.role === 'user').map(m => JSON.stringify(m.content)).join('\n');
    const second = /Task ID: task-2-/.test(prompt);
    const stream = createAssistantMessageEventStream();
    const output: AssistantMessage = {
      role: 'assistant', api: model.api, provider: model.provider, model: model.id,
      timestamp: Date.now(), stopReason: call++ === 0 ? 'toolUse' : 'stop', content: [],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    };
    output.content = output.stopReason === 'toolUse' ? [
      { type: 'toolCall', id: 'demo-question', name: 'ask_human', arguments: { question: 'MOCK plumbing question; reply is a fixture, not a real requester.' } },
      ...(second ? [{ type: 'toolCall' as const, id: 'demo-read', name: 'read_artifact', arguments: { path: 'mock-plumbing.txt' } }] : []),
      { type: 'toolCall', id: 'demo-write', name: 'write_artifact', arguments: { path: 'mock-plumbing.txt', content: `MOCK stage ${second ? 2 : 1} artifact; not a task solution.` } },
    ] : [{ type: 'text', text: 'MOCK / plumbing test: Pi calls, requester replies and workspace tools completed. No task correctness validated.' }];
    stream.push({ type: 'start', partial: output });
    stream.push({ type: 'done', reason: output.stopReason === 'toolUse' ? 'toolUse' : 'stop', message: output });
    stream.end();
    return stream;
  };
}
