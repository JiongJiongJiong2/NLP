import type { Context, ToolCall } from '@mariozechner/pi-ai';

// Deliberately an estimate. The provider owns tokenization and admission.
export function estimateTokens(value: unknown): number {
  const text = JSON.stringify(value);
  let ascii = 0;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) < 128) ascii++;
  return Math.ceil(ascii / 3 + (text.length - ascii) * 2);
}

function estimateContext(context: Context) {
  return estimateTokens({ system: context.systemPrompt, tools: context.tools,
    messages: context.messages.map(({ role, content }) => ({ role, content })) });
}

/** Compact only the outbound request. The local transcript and persisted files stay intact. */
export function prepareContext(context: Context, window: number, output: number) {
  const before = estimateContext(context);
  if (before < Math.min(window * 0.8, window - output - 256))
    return { context, before, after: before, shortened: 0 };

  const calls = new Map<string, ToolCall>();
  const repeatedIds = new Set<string>();
  for (const message of context.messages) {
    if (message.role !== 'assistant') continue;
    for (const part of message.content) {
      if (part.type !== 'toolCall') continue;
      if (calls.has(part.id)) repeatedIds.add(part.id);
      calls.set(part.id, part);
    }
  }
  for (const id of repeatedIds) calls.delete(id);
  const saved = new Set<string>();
  for (const message of context.messages) {
    if (message.role !== 'toolResult' || message.isError || !['workspace_write', 'workspace_replace'].includes(message.toolName)) continue;
    const part = message.content[0];
    if (part?.type !== 'text') continue;
    try {
      const receipt = JSON.parse(part.text);
      const call = calls.get(message.toolCallId);
      if (call?.name === message.toolName && receipt?.path === call.arguments.path &&
          (receipt.written === true || receipt.replaced === true) && /^[\da-f]{64}$/.test(receipt.sha256)) saved.add(message.toolCallId);
    } catch { /* Only a recognized successful receipt authorizes shortening a write. */ }
  }
  let shortened = 0;
  // For planners the planning board carries the original user request and roster.
  const planning = context.tools?.some(tool => tool.name === 'board_plan');
  const latestAssistant = context.messages.map(message => message.role).lastIndexOf('assistant');
  const messages = context.messages.map((message, index) => {
    if (message.role === 'assistant') {
      const content = message.content.map(part => {
        if (part.type === 'toolCall' && saved.has(part.id) && estimateTokens(part.arguments) > 256) {
          shortened++;
          const args = { ...part.arguments };
          for (const key of ['content', 'find', 'replace']) if (typeof args[key] === 'string') args[key] = '[Earlier edit omitted. See its save receipt; use workspace_read for current contents.]';
          return { ...part, arguments: args };
        }
        if (part.type === 'text' && message.stopReason === 'length' && part.text.length > 2400) {
          shortened++;
          return { ...part, text: '[Earlier output retained by runtime; ending follows.]\n' + part.text.slice(-1600) };
        }
        return part;
      });
      return { ...message, content };
    }
    if (message.role !== 'toolResult' || message.isError || index > latestAssistant || (planning && message.toolName === 'board_read') ||
        !['workspace_read', 'board_read', 'read_shared', 'memory_read', 'context_lookup'].includes(message.toolName) || estimateTokens(message.content) < 512) return message;
    const call = calls.get(message.toolCallId);
    if (!call || call.name !== message.toolName) return message;
    shortened++;
    return { ...message, content: [{ type: 'text' as const, text: JSON.stringify({ compacted: true,
      tool: call.name, arguments: call.arguments, note: 'Historical read shortened. Repeat the read for current contents.' }) }] };
  });
  const compacted = shortened ? { ...context, messages } : context;
  return { context: compacted, before, after: shortened ? estimateContext(compacted) : before, shortened };
}
