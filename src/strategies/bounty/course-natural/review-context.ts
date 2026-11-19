import type { Context, ToolResultMessage } from '@mariozechner/pi-ai';

function summarize(message: ToolResultMessage): string {
  const text = message.content.filter(item => item.type === 'text').map(item => item.text).join('\n');
  const prefix = message.toolName + (message.isError ? ' failed: ' : ': ');
  try {
    const data = JSON.parse(text);
    if (message.toolName === 'run_artifact_js') {
      const observed = data.cases.map((item: { ok: boolean; error?: string; value?: {
        action?: string; ok?: boolean; error?: { code?: string }; booking?: { status?: string };
        rooms?: { id: string; available: boolean }[];
      } }) => ({
        executed: item.ok, error: item.error ?? item.value?.error?.code,
        action: item.value?.action, ok: item.value?.ok, bookingStatus: item.value?.booking?.status,
        rooms: item.value?.rooms?.map(room => [room.id, room.available]),
      }));
      return prefix + JSON.stringify({ path: data.path, sha256: data.sha256, status: data.status, observed }).slice(0, 2400);
    }
    if (message.toolName.startsWith('read_artifact')) {
      const parts = (Array.isArray(data) ? data : [data]).map(item =>
        [item.path, item.offset, item.endOffset, item.sha256?.slice(0, 12)]);
      return prefix + JSON.stringify(parts);
    }
  } catch { /* Other tools can return plain text. */ }
  return prefix + text.slice(0, 250);
}

// Original trace events retain the full messages. Only the next request gets this shorter view.
export function compactCourseMessages(messages: Context['messages']): Context['messages'] {
  if (messages.length < 3 || messages[0]?.role !== 'user' || Buffer.byteLength(JSON.stringify(messages)) < 48_000) return messages;
  let start = messages.length;
  let bytes = 0;
  for (let i = messages.length - 1; i > 0; i--) {
    bytes += Buffer.byteLength(JSON.stringify(messages[i]));
    if (messages[i]?.role === 'assistant') {
      if (bytes > 32_000 && start !== messages.length) break;
      start = i;
    }
  }
  // Cut at a complete assistant turn so each tool reply travels with its call.
  if (start <= 1 || start === messages.length) return messages;
  const older = messages.slice(1, start).filter((m): m is ToolResultMessage => m.role === 'toolResult');
  const evidence = [...new Set(older.map(summarize))].join('\n');
  const summary = 'Earlier tool observations from this work unit. File reads list path, range and version. Continue from this evidence.\n' + evidence.slice(-14_000);
  return [messages[0], { role: 'user', content: summary, timestamp: messages[0].timestamp }, ...messages.slice(start)];
}
