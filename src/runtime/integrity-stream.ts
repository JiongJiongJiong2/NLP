import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { createAssistantMessageEventStream, type AssistantMessageEventStream, type Model, type Api } from '@mariozechner/pi-ai';
import type { EmitEvent } from '../core/contracts.js';
import { failureStream } from './mock-stream.js';
import { wireFacts } from './wire-stream.js';

/** Preserve wire deltas before Pi's tolerant JSON parser discards partialArgs. */
export function integrityStream(input: AssistantMessageEventStream, options: {
  mock: boolean; model: Model<Api>; signal?: AbortSignal; emit: EmitEvent; authorize(id: string, allowed: boolean, name: string, args: unknown, evidence: { rawBytes: number | null; rawSha256: string | null; jsonComplete: boolean | null }): boolean;
}): AssistantMessageEventStream {
  const output = createAssistantMessageEventStream();
  void (async () => {
    const raw = new Map<number, string>(); let ended = false;
    try {
      for await (const event of input) {
        if (event.type === 'toolcall_start') raw.set(event.contentIndex, '');
        if (event.type === 'toolcall_delta') raw.set(event.contentIndex, (raw.get(event.contentIndex) ?? '') + event.delta);
        if (event.type === 'done' || event.type === 'error') {
          ended = true;
          const message = event.type === 'done' ? event.message : event.error;
          const normal = event.type === 'done' && ['stop', 'toolUse'].includes(message.stopReason) && !options.signal?.aborted;
          const ids = message.content.filter((block) => block.type === 'toolCall').map((block) => block.id);
          for (const [index, block] of message.content.entries()) {
            if (block.type !== 'toolCall') continue;
            const text = raw.get(index); let complete = false; let matches = false;
            if (text !== undefined) {
              try { const parsed: unknown = JSON.parse(text); complete = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed); matches = isDeepStrictEqual(parsed, block.arguments); } catch { /* Never repair JSON for authorization. */ }
            }
            const integrityValid = normal && ids.filter((id) => id === block.id).length === 1 && (complete && matches || options.mock && text === undefined);
            const allowed = options.authorize(block.id, integrityValid, block.name, block.arguments, {
              rawBytes: text === undefined ? null : Buffer.byteLength(text), rawSha256: text === undefined ? null : createHash('sha256').update(text).digest('hex'), jsonComplete: text === undefined ? null : complete });
            options.emit('pi.tool_arguments', { toolCallId: block.id, toolName: block.name,
              rawAvailable: text !== undefined, rawBytes: text === undefined ? null : Buffer.byteLength(text),
              rawSha256: text === undefined ? null : createHash('sha256').update(text).digest('hex'),
              jsonComplete: text === undefined ? null : complete, parsedArgumentsMatch: text === undefined ? null : matches, provenance: text === undefined && options.mock ? 'trusted-mock-object' : 'wire-deltas',
              responseStopReason: message.stopReason, integrityValid, allowed });
          }
          options.emit('pi.response_integrity', { stopReason: message.stopReason, normalEnd: normal,
            outputTokens: message.usage.output, totalTokens: message.usage.totalTokens,
            wireFinishReason: wireFacts.get(message)?.finishReason ?? null, doneMarker: wireFacts.get(message)?.doneMarker ?? null,
            channels:wireFacts.get(message)?.channels??null,providerUsage:wireFacts.get(message)?.usageDetails??null,
            usageAvailability: options.mock ? 'synthetic' : wireFacts.get(message)?.usageAvailable ? 'available' : 'unavailable' });
        }
        output.push(event);
      }
      if (!ended) throw new Error('Transport ended without terminal response event');
      output.end();
    } catch (error) {
      // No terminal authorization was issued, so guarded tools cannot run.
      const failure = await failureStream(options.model, 'Transport ended without a complete terminal response').result();
      output.push({ type: 'error', reason: 'error', error: failure }); output.end();
      options.emit('pi.integrity_transport_error', { error: error instanceof Error ? error.message : String(error) });
    }
  })();
  return output;
}
