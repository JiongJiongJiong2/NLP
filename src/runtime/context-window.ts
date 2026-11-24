import type { Context, Message, ToolCall } from '@mariozechner/pi-ai';

export const CONTEXT_PROTOCOL_RESERVE = 256;

/** Pi retains tool details locally and sends the content in the provider request. */
export interface ContextObservationRef {
  observationId: number;
  field: 'content' | 'text';
  chars: number;
  startLine?: number;
  endLine?: number;
}

export type ContextCompactionState = WeakMap<Message, Message>;

function tokenUnits(value: unknown): number {
  const text = JSON.stringify(value) ?? '';
  let units = 0;
  for (let i = 0; i < text.length; i++) units += text.charCodeAt(i) < 128 ? 1 : 6;
  return units;
}

// Deliberately an estimate. The provider owns tokenization and admission.
export function estimateTokens(value: unknown): number {
  return Math.ceil(tokenUnits(value) / 3);
}

function contextUnits(context: Context): number {
  return tokenUnits({ system: context.systemPrompt, tools: context.tools,
    messages: context.messages.map(({ role, content }) => ({ role, content })) });
}

export function estimateContext(context: Context): number {
  return Math.ceil(contextUnits(context) / 3);
}

function jsonObject(text: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch { /* Only recognized structured results authorize compaction. */ }
}

/**
 * Compact only a wire copy. Retain prior projections for this execution so they
 * stay stable when more recent messages are appended or the input shrinks.
 */
export function prepareContext(context: Context, window: number, output: number, state?: ContextCompactionState) {
  const beforeUnits = contextUnits(context);
  const before = Math.ceil(beforeUnits / 3);
  const target = Math.max(0, Math.min(Math.floor(window * 0.8), window - output - CONTEXT_PROTOCOL_RESERVE));
  const canRetrieve = context.tools?.some(tool => tool.name === 'context_lookup');
  const messages = context.messages.map(message =>
    message.role === 'toolResult' && !canRetrieve ? message : state?.get(message) ?? message);
  let shortened = messages.reduce((count, message, index) => count + Number(message !== context.messages[index]), 0);
  let units = shortened ? contextUnits({ ...context, messages }) : beforeUnits;
  const result = () => {
    const after = Math.ceil(units / 3);
    return { context: shortened ? { ...context, messages } : context, before, after, shortened, target, overTarget: after > target };
  };
  if (units <= target * 3) return result();

  const calls = new Map<string, ToolCall>();
  const repeatedIds = new Set<string>();
  const assistantIndices: number[] = [];
  context.messages.forEach((message, index) => {
    if (message.role !== 'assistant') return;
    assistantIndices.push(index);
    for (const part of message.content) {
      if (part.type !== 'toolCall') continue;
      if (calls.has(part.id)) repeatedIds.add(part.id);
      calls.set(part.id, part);
    }
  });
  for (const id of repeatedIds) calls.delete(id);

  const saved = new Set<string>();
  for (const message of context.messages) {
    if (message.role !== 'toolResult' || message.isError || !['workspace_write', 'workspace_replace'].includes(message.toolName)) continue;
    const part = message.content[0];
    if (part?.type !== 'text') continue;
    const receipt = jsonObject(part.text);
    const call = calls.get(message.toolCallId);
    if (call?.name === message.toolName && receipt && receipt.path === call.arguments.path &&
        (receipt.written === true || receipt.replaced === true) &&
        typeof receipt.sha256 === 'string' && /^[\da-f]{64}$/.test(receipt.sha256)) saved.add(message.toolCallId);
  }

  const lastAssistant = assistantIndices.at(-1) ?? -1;
  const previousAssistant = assistantIndices.at(-2) ?? -1;
  const seen = new Set<number>();
  const candidates: { index: number; replacement: Message; savings: number; priority: number }[] = [];
  function candidate(index: number, replacement: Message, priority: number) {
    const original = messages[index]!;
    const savings = tokenUnits(original.content) - tokenUnits(replacement.content);
    if (savings > 0) candidates.push({ index, replacement, savings, priority });
  }
  context.messages.forEach((message, index) => {
    if (message.role === 'assistant') {
      if (message !== messages[index]) return;
      const content = message.content.map(part => {
        if (part.type === 'toolCall' && !part.thoughtSignature && saved.has(part.id) && estimateTokens(part.arguments) > 256) {
          const args = { ...part.arguments };
          for (const key of ['content', 'find', 'replace']) if (typeof args[key] === 'string')
            args[key] = '[Saved edit. See its receipt; use workspace_read for current contents.]';
          return { ...part, arguments: args };
        }
        if (part.type === 'text' && !part.textSignature && message.stopReason === 'length' && part.text.length > 2400)
          return { ...part, text: '[Earlier output retained by runtime; ending follows.]\n' + part.text.slice(-1600) };
        return part;
      });
      if (content.some((part, i) => part !== message.content[i])) candidate(index, { ...message, content }, 0);
      return;
    }
    if (message.role !== 'toolResult' || message.isError || !canRetrieve ||
        !['workspace_read', 'web_fetch'].includes(message.toolName) ||
        calls.get(message.toolCallId)?.name !== message.toolName) return;
    const archived = (message.details as { contextObservation?: ContextObservationRef } | undefined)?.contextObservation;
    if (!archived || !Number.isSafeInteger(archived.observationId) || archived.observationId < 1 ||
        archived.field !== (message.toolName === 'workspace_read' ? 'content' : 'text')) return;
    const duplicate = seen.has(archived.observationId);
    seen.add(archived.observationId);
    // Keep the latest tool round and the preceding round's targeted file evidence.
    const targeted = archived.startLine !== undefined || archived.endLine !== undefined;
    if (message !== messages[index] || index > lastAssistant || (targeted && index > previousAssistant)) return;
    const part = message.content[0];
    if (message.content.length !== 1 || part?.type !== 'text' || part.textSignature) return;
    const data = jsonObject(part.text);
    const body = data?.[archived.field];
    if (!data || typeof body !== 'string' || body.length !== archived.chars) return;
    const { observationId, chars, startLine, endLine } = archived;
    const replacement = { ...data, [archived.field]: undefined, compacted: true,
      evidence: { observationId, chars, startLine, endLine, readWith: 'context_lookup' } };
    candidate(index, { ...message, content: [{ type: 'text', text: JSON.stringify(replacement) }] }, duplicate ? 1 : 2);
  });

  candidates.sort((a, b) => a.priority - b.priority || b.savings - a.savings || a.index - b.index);
  for (const { index, replacement, savings } of candidates) {
    if (units <= target * 3) break;
    const original = context.messages[index]!;
    state?.set(original, replacement);
    messages[index] = replacement;
    units -= savings;
    shortened++;
  }
  return result();
}
