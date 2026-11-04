import { convertMessages, createAssistantMessageEventStream, type AssistantMessage, type Model } from '@mariozechner/pi-ai';
import type { StreamFn } from '@mariozechner/pi-agent-core';

export const wireFacts = new WeakMap<object, { finishReason: string | null; doneMarker: boolean; usageAvailable: boolean }>();

/** Metered Pi transport adapter for text + native tools on the configured compatible endpoint.
 * One HTTP attempt per logical call. Uses the pinned Pi message converter; no SDK repair.
 */
export function wireStream(observeUsage: (usage: AssistantMessage['usage']) => void, emit: (type: string, data: Record<string, unknown>) => void = () => {}): StreamFn {
  return (selected, context, options) => {
    const model = selected as Model<'openai-completions'>;
    const stream = createAssistantMessageEventStream();
    const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id, content: [],
      timestamp: Date.now(), stopReason: 'stop', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    const facts = { finishReason: null as string | null, doneMarker: false, usageAvailable: false };
    wireFacts.set(message, facts);
    void (async () => {
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      try {
        const payload = { model: model.id, stream: true, max_tokens: options?.maxTokens ?? model.maxTokens,
          temperature: options?.temperature, messages: convertMessages(model, context, model.compat as Parameters<typeof convertMessages>[2]),
          ...(model.compat?.supportsUsageInStreaming ? { stream_options: { include_usage: true } } : {}),
          ...(context.tools?.length ? { tools: context.tools.map((tool) => ({ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.parameters } })) } : {}) };
        emit('pi.http_request.started', { attempt: 1, transport: 'compatible-sse-v2' });
        const response = await fetch(`${model.baseUrl.replace(/\/$/, '')}/chat/completions`, { method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${options?.apiKey ?? ''}` },
          body: JSON.stringify(payload), signal: options?.signal });
        emit('pi.http_response', { status: response.status });
        if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 1200)}`);
        if (!response.body) throw new Error('Response has no streaming body');
        stream.push({ type: 'start', partial: message });
        reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = ''; let textIndex = -1;
        const calls = new Map<number, { index: number; raw: string }>();
        const accept = (data: string) => {
          if (data.trim() === '[DONE]') { facts.doneMarker = true; return; }
          const chunk = JSON.parse(data);
          if (chunk.error) throw new Error(`Provider stream error: ${JSON.stringify(chunk.error).slice(0, 1200)}`);
          if (chunk.usage) {
            facts.usageAvailable = typeof chunk.usage.prompt_tokens === 'number' && typeof chunk.usage.completion_tokens === 'number';
            if (facts.usageAvailable) {
              const input = chunk.usage.prompt_tokens, output = chunk.usage.completion_tokens;
              message.usage = { ...message.usage, input, output, totalTokens: chunk.usage.total_tokens ?? input + output };
              observeUsage(message.usage);
            }
          }
          const choice = chunk.choices?.[0]; if (!choice) return;
          if (choice.finish_reason != null) facts.finishReason = String(choice.finish_reason);
          const delta = choice.delta ?? {};
          if (typeof delta.content === 'string' && delta.content) {
            if (textIndex === -1) { textIndex = message.content.length; message.content.push({ type: 'text', text: '' }); stream.push({ type: 'text_start', contentIndex: textIndex, partial: message }); }
            const block = message.content[textIndex]!; if (block.type === 'text') block.text += delta.content;
            stream.push({ type: 'text_delta', contentIndex: textIndex, delta: delta.content, partial: message });
          }
          for (const call of delta.tool_calls ?? []) {
            if (!Number.isSafeInteger(call.index) || call.index < 0 || call.index > 32) throw new Error('Invalid streamed tool index');
            let item = calls.get(call.index);
            if (!item) {
              item = { index: message.content.length, raw: '' }; calls.set(call.index, item);
              message.content.push({ type: 'toolCall', id: call.id ?? '', name: call.function?.name ?? '', arguments: {} });
              stream.push({ type: 'toolcall_start', contentIndex: item.index, partial: message });
            }
            const block = message.content[item.index]!; if (block.type !== 'toolCall') throw new Error('Tool index conflict');
            if (call.id) { if (block.id && block.id !== call.id) throw new Error('Tool identity changed in stream'); block.id = call.id; }
            if (call.function?.name) block.name = call.function.name;
            const fragment = call.function?.arguments ?? ''; if (typeof fragment !== 'string') throw new Error('Non-string tool argument fragment');
            item.raw += fragment;
            if (item.raw.length > 262144) throw new Error('Tool arguments exceed transport limit');
            stream.push({ type: 'toolcall_delta', contentIndex: item.index, delta: fragment, partial: message });
          }
        };
        while (!facts.doneMarker) {
          const next = await reader.read(); buffer += decoder.decode(next.value, { stream: !next.done });
          buffer = buffer.replace(/\r\n/g, '\n'); let boundary: number;
          while ((boundary = buffer.indexOf('\n\n')) !== -1) {
            const frame = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2);
            const data = frame.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
            if (data) accept(data);
          }
          if (next.done) { if (buffer.trim()) throw new Error('Incomplete SSE frame'); break; }
        }
        if (options?.signal?.aborted) throw new Error('Request aborted');
        if (facts.finishReason === null) throw new Error('Missing explicit response finish reason');
        for (const item of calls.values()) {
          const block = message.content[item.index]!; if (block.type !== 'toolCall') continue;
          try { block.arguments = JSON.parse(item.raw); } catch { block.arguments = {}; }
          stream.push({ type: 'toolcall_end', contentIndex: item.index, toolCall: block, partial: message });
        }
        message.stopReason = ['tool_calls', 'function_call'].includes(facts.finishReason) ? 'toolUse' : facts.finishReason === 'length' ? 'length' : facts.finishReason === 'stop' ? 'stop' : 'error';
        if (message.stopReason === 'error') throw new Error(`Unsupported response finish reason: ${facts.finishReason}`);
        stream.push({ type: 'done', reason: message.stopReason, message });
      } catch (error) {
        message.stopReason = options?.signal?.aborted ? 'aborted' : 'error';
        message.errorMessage = error instanceof Error ? error.message : String(error);
        stream.push({ type: 'error', reason: message.stopReason, error: message });
      } finally { await reader?.cancel().catch(() => {}); stream.end(); }
    })();
    return stream;
  };
}
