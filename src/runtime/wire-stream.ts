import { convertMessages, createAssistantMessageEventStream, type AssistantMessage, type Model } from '@mariozechner/pi-ai';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import { createHash } from 'node:crypto';
import type { RuntimeConfig } from '../core/contracts.js';

export type ChannelMetrics = { utf16Units:number; utf8Bytes:number; fragments:number };
export type WireFacts = { finishReason:string|null; doneMarker:boolean; usageAvailable:boolean;
  channels:Record<string,ChannelMetrics>; usageDetails:Record<string,unknown>|null; selectedReasoningFields:string[] };
export const wireFacts = new WeakMap<object, WireFacts>();
export const RESPONSE_STREAM_DISCONNECTED = 'RESPONSE_STREAM_DISCONNECTED';

export function isResponseStreamDisconnect(failure: {
  code: unknown; at: string; aborted: boolean; requestTimeout: boolean;
}): boolean {
  return failure.at === 'after_headers' && !failure.aborted && !failure.requestTimeout &&
    ['UND_ERR_SOCKET', 'ECONNRESET', 'EPIPE'].includes(String(failure.code));
}

/** Only explicit provider model/deployment errors, never an arbitrary route 404.
 * Error bodies are untrusted and must not become telemetry verbatim.
 */
export function isExplicitDeploymentError(value:unknown):boolean {
  if(typeof value==='string'){
    try{return isExplicitDeploymentError(JSON.parse(value));}catch{/* Non-JSON provider error. */}
    return /\b(?:model|deployment)\b[^\n]{0,240}\b(?:does not exist|not found|not available|is unavailable|is not supported|is unsupported)\b/i.test(value);
  }
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const error=value as Record<string,unknown>;
  if(error.error!==undefined)return isExplicitDeploymentError(error.error);
  if(typeof error.code==='string'&&/^(?:model_not_found|deployment_not_found|model_not_supported|unsupported_model|invalid_model)$/i.test(error.code))return true;
  return typeof error.message==='string'&&isExplicitDeploymentError(error.message);
}

/** Metered Pi transport adapter for text + native tools on the configured compatible endpoint.
 * One HTTP attempt per logical call. Uses the pinned Pi message converter; no SDK repair.
 */
export function wireStream(observeUsage: (usage: AssistantMessage['usage']) => void, emit: (type: string, data: Record<string, unknown>) => void = () => {},
  policy:Pick<RuntimeConfig,'outputTokenPolicy'|'contextReserveTokens'> = {}, observeRequest?: (body:string)=>void, requestTimeoutMs?: number): StreamFn {
  return (selected, context, options) => {
    const model = selected as Model<'openai-completions'>;
    const stream = createAssistantMessageEventStream();
    const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id, content: [],
      timestamp: Date.now(), stopReason: 'stop', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    const facts:WireFacts = { finishReason: null, doneMarker: false, usageAvailable: false,
      channels:Object.fromEntries(['content','reasoning_content','reasoning','reasoning_text','tool_arguments'].map(k=>[k,{utf16Units:0,utf8Bytes:0,fragments:0}])),
      usageDetails:null,selectedReasoningFields:[] };
    const hashes=new Map(Object.keys(facts.channels).map(k=>[k,createHash('sha256')]));
    const observe=(channel:string,value:string)=>{const m=facts.channels[channel]!;m.utf16Units+=value.length;m.utf8Bytes+=Buffer.byteLength(value);m.fragments++;hashes.get(channel)!.update(value);};
    wireFacts.set(message, facts);
    void (async () => {
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      let httpStarted: number | undefined, httpHeadersMs: number | null = null, firstBodyMs: number | null = null;
      let requestSignal = options?.signal;
      const responseModels = new Set<string>();
      const systemFingerprints = new Set<string>();
      try {
        const messages=convertMessages(model, context, model.compat as Parameters<typeof convertMessages>[2]);
        const tools=context.tools?.map((tool)=>({type:'function',function:{name:tool.name,description:tool.description,parameters:tool.parameters}}));
        const requested=options?.maxTokens??model.maxTokens;
        const inputUpperBound=Buffer.byteLength(JSON.stringify({messages,tools}));
        const headroom=policy.contextReserveTokens===undefined?null:model.contextWindow-inputUpperBound-policy.contextReserveTokens;
        if(headroom!==null&&headroom<1){
          emit('pi.context_rejected',{inputBytes:inputUpperBound,limitBytes:model.contextWindow-policy.contextReserveTokens!,
            messageBytes:Buffer.byteLength(JSON.stringify(messages)),toolBytes:Buffer.byteLength(JSON.stringify(tools??[])),httpSent:false});
          throw new Error('CONTEXT_BUDGET_INSUFFICIENT_BEFORE_HTTP');
        }
        const effective=policy.outputTokenPolicy==='provider-default'?null:headroom===null?requested:Math.min(requested,headroom);
        const payload = { model: model.id, stream: true, ...(effective===null?{}:{max_tokens:effective}),
          temperature: options?.temperature, messages,
          ...(model.compat?.supportsUsageInStreaming ? { stream_options: { include_usage: true } } : {}),
          ...(tools?.length ? { tools } : {}) };
        const body=JSON.stringify(payload);
        observeRequest?.(body);
        emit('pi.request_parameters',{outputTokenPolicy:policy.outputTokenPolicy??'explicit',configuredOutputCeiling:requested,
          sentMaxTokens:effective,configuredContextBudget:model.contextWindow,inputEstimate:inputUpperBound,inputEstimateMethod:'UTF-8 serialized messages/tools byte bound; not model tokenization',
          contextReserveTokens:policy.contextReserveTokens??null,estimatedOutputHeadroom:headroom,temperature:options?.temperature??null,
          omittedParameters:['reasoning_effort','chat_template_kwargs','thinking','top_p'],note:'No provider thinking-disable parameter is sent; Pi thinkingLevel does not establish server thinking mode.'});
        if (requestTimeoutMs !== undefined) {
          const timeout = AbortSignal.timeout(requestTimeoutMs);
          requestSignal = requestSignal ? AbortSignal.any([requestSignal, timeout]) : timeout;
        }
        httpStarted = performance.now();
        emit('pi.http_request.started', { attempt: 1, transport: 'compatible-sse-v2' });
        const response = await fetch(`${model.baseUrl.replace(/\/$/, '')}/chat/completions`, { method: 'POST', redirect: 'manual',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${options?.apiKey ?? ''}` },
          body, signal: requestSignal });
        httpHeadersMs = performance.now() - httpStarted;
        emit('pi.http_response', { status: response.status, httpHeadersMs });
        const deploymentError=(value:unknown)=>{
          if(isExplicitDeploymentError(value))emit('pi.deployment_error',{status:response.status,requestedModel:model.id,reason:'explicit_model_or_deployment_error'});
        };
        if (!response.ok) {
          const detail=(await response.text()).slice(0,1200);
          deploymentError(detail);
          throw new Error(`HTTP ${response.status}: ${detail}`);
        }
        if (!response.body) throw new Error('Response has no streaming body');
        stream.push({ type: 'start', partial: message });
        reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = ''; let textIndex = -1;
        const thinkingIndices=new Map<string,number>();
        const calls = new Map<number, { index: number; raw: string }>();
        const accept = (data: string) => {
          if (data.trim() === '[DONE]') { facts.doneMarker = true; return; }
          const chunk = JSON.parse(data);
          const addIdentifier = (target: Set<string>, value: unknown) => {
            if (typeof value === 'string' && value.length <= 256 && target.size < 16) {
              target.add(options?.apiKey ? value.replaceAll(options.apiKey, '[REDACTED]') : value);
            }
          };
          addIdentifier(responseModels, chunk.model);
          addIdentifier(systemFingerprints, chunk.system_fingerprint);
          if (chunk.error) {
            deploymentError(chunk.error);
            throw new Error(`Provider stream error: ${JSON.stringify(chunk.error).slice(0, 1200)}`);
          }
          if (chunk.usage) {
            facts.usageAvailable = typeof chunk.usage.prompt_tokens === 'number' && typeof chunk.usage.completion_tokens === 'number';
            if (facts.usageAvailable) {
              const input = chunk.usage.prompt_tokens, output = chunk.usage.completion_tokens;
              message.usage = { ...message.usage, input, output, totalTokens: chunk.usage.total_tokens ?? input + output };
              observeUsage(message.usage);
            }
            // Preserve numeric provider usage details, without inventing per-channel token counts.
            const numbers=(value:unknown):unknown=>typeof value==='number'&&Number.isFinite(value)?value:value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,numbers(v)]).filter(([,v])=>v!==undefined)):undefined;
            facts.usageDetails=numbers(chunk.usage) as Record<string,unknown>;
          }
          const choice = chunk.choices?.[0]; if (!choice) return;
          if (choice.finish_reason != null) facts.finishReason = String(choice.finish_reason);
          const delta = choice.delta ?? {};
          if (typeof delta.content === 'string' && delta.content) {
            observe('content',delta.content);
            if (textIndex === -1) { textIndex = message.content.length; message.content.push({ type: 'text', text: '' }); stream.push({ type: 'text_start', contentIndex: textIndex, partial: message }); }
            const block = message.content[textIndex]!; if (block.type === 'text') block.text += delta.content;
            stream.push({ type: 'text_delta', contentIndex: textIndex, delta: delta.content, partial: message });
          }
          // Match the pinned Pi provider's precedence while keeping reasoning distinct from answer text.
          const fields=['reasoning_content','reasoning','reasoning_text'];
          for(const field of fields)if(typeof delta[field]==='string'&&delta[field])observe(field,delta[field]);
          const field=fields.find(k=>typeof delta[k]==='string'&&delta[k]);
          if(field){
            if(!facts.selectedReasoningFields.includes(field))facts.selectedReasoningFields.push(field);
            let index=thinkingIndices.get(field);
            if(index===undefined){index=message.content.length;thinkingIndices.set(field,index);message.content.push({type:'thinking',thinking:'',thinkingSignature:field});stream.push({type:'thinking_start',contentIndex:index,partial:message});}
            const block=message.content[index]!;if(block.type==='thinking')block.thinking+=delta[field];
            stream.push({type:'thinking_delta',contentIndex:index,delta:delta[field],partial:message});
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
            if(fragment)observe('tool_arguments',fragment);
            if (item.raw.length > 262144) throw new Error('Tool arguments exceed transport limit');
            stream.push({ type: 'toolcall_delta', contentIndex: item.index, delta: fragment, partial: message });
          }
        };
        while (!facts.doneMarker) {
          const next = await reader.read();
          if (next.value?.length && firstBodyMs === null) { firstBodyMs = performance.now() - httpStarted; emit('pi.http_first_body', { firstBodyMs }); }
          buffer += decoder.decode(next.value, { stream: !next.done });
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
        for(const [index,block] of message.content.entries()){
          if(block.type==='text')stream.push({type:'text_end',contentIndex:index,content:block.text,partial:message});
          if(block.type==='thinking')stream.push({type:'thinking_end',contentIndex:index,content:block.thinking,partial:message});
        }
        for (const item of calls.values()) {
          const block = message.content[item.index]!; if (block.type !== 'toolCall') continue;
          try { block.arguments = JSON.parse(item.raw); } catch { block.arguments = {}; }
          stream.push({ type: 'toolcall_end', contentIndex: item.index, toolCall: block, partial: message });
        }
        message.stopReason = ['tool_calls', 'function_call'].includes(facts.finishReason) ? 'toolUse' : facts.finishReason === 'length' ? 'length' : facts.finishReason === 'stop' ? 'stop' : 'error';
        if (message.stopReason === 'error') throw new Error(`Unsupported response finish reason: ${facts.finishReason}`);
        stream.push({ type: 'done', reason: message.stopReason, message });
      } catch (error) {
        let disconnected = false;
        if (httpStarted !== undefined) {
          const cause: unknown = error instanceof Error ? error.cause : undefined;
          const code = typeof cause === 'object' && cause !== null && 'code' in cause ? cause.code : undefined;
          const failure = { code: typeof code === 'string' && /^[A-Z0-9_]{1,80}$/.test(code) ? code : null,
            at: httpHeadersMs === null ? 'before_headers' : 'after_headers', aborted: !!requestSignal?.aborted,
            requestTimeout: requestSignal?.reason?.name === 'TimeoutError' };
          emit('pi.http_error', failure);
          disconnected = isResponseStreamDisconnect(failure);
        }
        message.stopReason = options?.signal?.aborted ? 'aborted' : 'error';
        message.errorMessage = disconnected ? RESPONSE_STREAM_DISCONNECTED :
          requestSignal?.reason?.name === 'TimeoutError' ? 'HTTP request timed out' : error instanceof Error ? error.message : String(error);
        stream.push({ type: 'error', reason: message.stopReason, error: message });
      } finally {
        emit('pi.wire_response',{responseModels:[...responseModels],systemFingerprints:[...systemFingerprints],httpHeadersMs,firstBodyMs,channels:facts.channels,channelSha256:Object.fromEntries([...hashes].map(([k,h])=>[k,h.digest('hex')])),
          selectedReasoningFields:facts.selectedReasoningFields,wireFinishReason:facts.finishReason,doneMarker:facts.doneMarker,
          stopReason:message.stopReason,usageAvailability:facts.usageAvailable?'available':'unavailable',providerUsage:facts.usageDetails,
          tokenAttribution:typeof (facts.usageDetails?.completion_tokens_details as any)?.reasoning_tokens==='number'?'provider-reported reasoning_tokens; other channel counts unavailable':'per-channel token counts unavailable; character/byte lengths are not tokens'});
        await reader?.cancel().catch(() => {}); stream.end();
      }
    })();
    return stream;
  };
}
