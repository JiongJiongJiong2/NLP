import type { Context } from '@mariozechner/pi-ai';

export interface DeepSeekThinkingOptions { effort: 'low' | 'high' | 'max' }

export function supportsDeepSeekThinking(baseUrl?: string): boolean {
  if (!baseUrl) return false;
  try {
    const url = new URL(baseUrl);
    return url.origin === 'https://api.deepseek.com' && !url.username && !url.password && !url.search && !url.hash &&
      ['/', '/v1', '/v1/'].includes(url.pathname);
  } catch { return false; }
}

/** Pi's request hook operates on the wire representation, while its original messages retain exact thinking deltas. */
export function deepSeekThinkingPayload(payload: unknown, messages: Context['messages'], options: DeepSeekThinkingOptions) {
  const body = payload as { messages: Array<Record<string, unknown>>; temperature?: number };
  const history: { callId?: string; reasoning: string }[] = [];
  for (const message of messages) {
    if (message.role !== 'assistant' || ['aborted', 'error'].includes(message.stopReason)) continue;
    const toolCall = message.content.find(part => part.type === 'toolCall');
    // Pi skips assistant entries with neither tool calls nor nonblank visible text when serializing requests.
    if (!toolCall && !message.content.some(part => part.type === 'text' && part.text.trim())) continue;
    const reasoning = message.content.flatMap(part => part.type === 'thinking' ? [part.thinking] : []).join('');
    history.push({ callId: toolCall?.id, reasoning });
  }
  let turn = 0;
  const wireHistory = body.messages.map(message => {
    const content = message.content;
    const normalized = Array.isArray(content) && content.every(part => part?.type === 'text' && typeof part.text === 'string')
      ? { ...message, content: content.map(part => part.text as string).join('') } : message;
    if (message.role !== 'assistant') return normalized;
    const { reasoning_content: _previous, ...wire } = normalized;
    const calls = wire.tool_calls as { id: string }[] | undefined;
    const original = history[turn++];
    if (!original || original.callId !== calls?.[0]?.id) throw Error('DeepSeek assistant history is inconsistent');
    // Tool-enabled requests also replay thinking from prior text-only turns, including an output continuation.
    return { ...wire, reasoning_content: original.reasoning };
  });
  if (turn !== history.length) throw Error('DeepSeek assistant history is incomplete');
  // Temperature is inapplicable in thinking mode. Pi still owns request transport, tools and all limits.
  const { temperature: _temperature, ...request } = body;
  return { ...request, messages: wireHistory, thinking: { type: 'enabled' }, reasoning_effort: options.effort };
}

/** Provider errors can echo a request body. Only its status is safe to persist in a trace. */
export function safeDeepSeekError(error: unknown): string {
  const status = (error instanceof Error ? error.message : String(error)).match(/^\s*(?:HTTP\s+)?([45]\d\d)\b/i)?.[1];
  return status ? `DeepSeek request failed (HTTP ${status})` : 'DeepSeek request failed or was interrupted';
}
