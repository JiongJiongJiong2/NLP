import { AsyncLocalStorage } from 'node:async_hooks';

export interface PromptMeter {
  inputTokens: number | null;
  cacheHitTokens: number | null;
  cacheMissTokens: number | null;
  completionTokens: number | null;
}

export type StreamInterruption = 'connection_error' | 'body_disconnected' | 'missing_finish_reason';

export interface ProviderResponse {
  meter?: PromptMeter;
  observed?: boolean;
  finishReason?: string;
  interruption?: StreamInterruption;
}

const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;

export function promptMeter(usage: Record<string, unknown>): PromptMeter {
  const total = count(usage.prompt_tokens);
  const details = usage.prompt_tokens_details as { cached_tokens?: number } | null;
  let hit = count(usage.prompt_cache_hit_tokens) ?? count(details?.cached_tokens);
  let miss = count(usage.prompt_cache_miss_tokens);
  if (total !== null) {
    if ((hit ?? 0) > total || (miss ?? 0) > total || (hit !== null && miss !== null && hit + miss !== total)) {
      hit = miss = null;
    } else if (hit !== null) miss ??= total - hit;
    else if (miss !== null) hit = total - miss;
  }
  return { inputTokens: total, cacheHitTokens: hit, cacheMissTokens: miss, completionTokens: count(usage.completion_tokens) };
}

// Pi 0.57.1 constructs its own OpenAI client with global fetch. Observe only
// this async call's completion endpoint, forwarding the original SSE bytes.
const scope = new AsyncLocalStorage<{ endpoint: string; observation: ProviderResponse }>();
const installed = new WeakSet<typeof fetch>();
export function observeProviderResponse<T>(base: string, observation: ProviderResponse, run: () => T): T {
  if (!installed.has(globalThis.fetch)) {
    const original = globalThis.fetch;
    const observed: typeof fetch = async (input, init) => {
      const active = scope.getStore();
      if (!active || (input instanceof Request ? input.url : String(input)) !== active.endpoint) return original(input, init);
      const { observation } = active;
      // The SDK may start another HTTP attempt before the logical stream begins.
      observation.meter = undefined;
      observation.observed = undefined;
      observation.finishReason = undefined;
      observation.interruption = undefined;
      let response: Response;
      try {
        response = await original(input, init);
      } catch (error) {
        observation.interruption = 'connection_error';
        throw error;
      }
      if (!response.ok) return response;
      if (!response.body) {
        observation.interruption = 'missing_finish_reason';
        return response;
      }

      observation.observed = true;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = '';
      const inspect = (event: string, completeFrame = true) => {
        if (!event.includes('"usage"') && !event.includes('"finish_reason"')) return;
        const payload = event.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
        let chunk;
        try { chunk = JSON.parse(payload); } catch { return; }
        if (chunk?.usage && typeof chunk.usage === 'object') observation.meter = promptMeter(chunk.usage);
        const finish = chunk?.choices?.[0]?.finish_reason;
        if (completeFrame && typeof finish === 'string' && finish.trim()) observation.finishReason = finish;
      };
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          let chunk: ReadableStreamReadResult<Uint8Array>;
          try {
            chunk = await reader.read();
          } catch (error) {
            observation.interruption = 'body_disconnected';
            controller.error(error);
            return;
          }
          if (chunk.done) {
            inspect(pending + decoder.decode(), false);
            controller.close();
            return;
          }
          pending += decoder.decode(chunk.value, { stream: true });
          const events = pending.split(/\r?\n\r?\n/);
          pending = events.pop()!;
          events.forEach(event => inspect(event));
          controller.enqueue(chunk.value);
        },
        cancel(reason) { return reader.cancel(reason); },
      });
      return new Response(stream, { status: response.status, statusText: response.statusText, headers: response.headers });
    };
    installed.add(observed);
    globalThis.fetch = observed;
  }
  return scope.run({ endpoint: base.replace(/\/$/, '') + '/chat/completions', observation }, run);
}
