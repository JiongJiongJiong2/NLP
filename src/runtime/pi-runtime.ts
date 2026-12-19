import { Agent, type AgentTool, type StreamFn } from '@mariozechner/pi-agent-core';
import { createAssistantMessageEventStream, streamSimple, type Model } from '@mariozechner/pi-ai';
import { Type } from '@sinclair/typebox';
import { performance } from 'node:perf_hooks';
import {
  emptyUsage, type AgentDefinition, type AgentRuntime, type RuntimeConfig,
  type RuntimeContext, type Task, type TaskResult,
} from '../core/contracts.js';
import { createMockStream, failureStream } from './mock-stream.js';
import { ExecutionDeadline } from './deadline.js';
import { observeProviderResponse, type ProviderResponse } from './provider-usage.js';
import { CONTEXT_PROTOCOL_RESERVE, estimateContext, estimateTokens, prepareContext, type ContextCompactionState } from './context-window.js';
import { deepSeekThinkingPayload, safeDeepSeekError, supportsDeepSeekThinking, type DeepSeekThinkingOptions } from './deepseek-thinking.js';
export type { DeepSeekThinkingOptions } from './deepseek-thinking.js';

interface ModelCallProgress {
  providerResponse: ProviderResponse;
  modelCall: number; startedAt: number; lastProgressAt: number; streamedCharacters: number; thinkingCharacters: number;
  firstProgressMs?: number; firstThinkingMs?: number; firstTextMs?: number; firstToolMs?: number; firstVisibleOrToolMs?: number;
}
const progressFields = (call: ModelCallProgress) => ({
  firstProgressMs: call.firstProgressMs, streamedCharacters: call.streamedCharacters, thinkingCharacters: call.thinkingCharacters,
  firstThinkingMs: call.firstThinkingMs, firstTextMs: call.firstTextMs, firstToolMs: call.firstToolMs,
  firstVisibleOrToolMs: call.firstVisibleOrToolMs,
});

export interface PiRuntimeOptions {
  /** Optional local transcript sink. Only visible text and tool exchanges are included. */
  onDialogue?: (entry: Record<string, unknown>) => void;
  /** Offline fixture injection only; ignored by the live UST transport. */
  createMockStream?: (agent: AgentDefinition, task: Task) => StreamFn;
  /** Create additional Pi tools for each task, with isolated closure state when needed. */
  createTools?: (agent: AgentDefinition, task: Task, context: RuntimeContext) => AgentTool[];
  /** Transport inactivity threshold in ms. Zero explicitly disables this timer only. */
  streamIdleTimeoutMs?: number;
  deepseekThinking?: DeepSeekThinkingOptions;
}

export class PiRuntime implements AgentRuntime {
  constructor(private readonly config: RuntimeConfig, private readonly options: PiRuntimeOptions = {}) {}

  async execute(definition: AgentDefinition, task: Task, context: RuntimeContext): Promise<TaskResult> {
    const started = performance.now();
    const deadline = new ExecutionDeadline(this.config.timeoutMs);
    const timeoutReason = `Task timed out after ${this.config.timeoutMs} ms`;
    const usage = emptyUsage();
    const fragments: string[] = [];
    let truncations = 0;
    let continuations = 0;
    let truncatedToolCalls = false;
    let idleRetries = 0;
    let idleInterrupted = false;
    let transportRetries = 0;
    let retryOfModelCall: number | undefined;
    const recordOnly = context.callPolicy === 'record-only';
    const compactionState: ContextCompactionState = new WeakMap();
    const providerWindow = this.config.providerContextWindow;
    const workingWindow = Math.min(this.config.contextWindow, providerWindow ?? Infinity);
    let finalToolId: string | undefined;
    let deliveredAnswer: string | undefined;
    const maxContinuations = recordOnly ? undefined : this.config.maxOutputContinuations ?? 2;
    const scope = { taskId: task.id, agentId: definition.id };
    const cleanText = (text: string): string => this.config.apiKey ? text.split(this.config.apiKey).join('[REDACTED]') : text;
    const cleanError = (value: unknown): string => {
      return cleanText(value instanceof Error ? value.message : String(value)).slice(0, 2000);
    };
    const failed = (error: unknown): TaskResult => ({
      ...scope, status: 'failed', answer: '', error: cleanError(error), elapsedMs: performance.now() - started, usage,
      ...(fragments.length ? { partialAnswer: cleanText(fragments.join('')) } : {}),
      ...(truncations ? { outputRecovery: { truncations, continuations } } : {}),
      ...(idleRetries ? { requestRecovery: { idleRetries } } : {}),
    });
    if (context.signal?.aborted) return failed('Task cancelled');
    if (this.config.provider === 'ust' && (!this.config.apiKey || !this.config.baseUrl)) {
      return failed('UST_API_KEY and UST_BASE_URL must be configured before live execution');
    }

    const thinking = this.options.deepseekThinking;
    if (thinking && (this.config.provider !== 'ust' || !supportsDeepSeekThinking(this.config.baseUrl) ||
        !['low', 'high', 'max'].includes(thinking.effort))) {
      return failed('DeepSeek thinking requires the official DeepSeek HTTPS endpoint and a supported effort');
    }
    const model: Model<'openai-completions'> = {
      id: this.config.model, name: this.config.model, api: 'openai-completions',
      provider: this.config.provider, baseUrl: this.config.baseUrl ?? 'http://mock.invalid',
      reasoning: Boolean(thinking), input: ['text'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: this.config.contextWindow, maxTokens: this.config.maxOutputTokens,
      compat: {
        supportsStore: false, supportsDeveloperRole: false, supportsReasoningEffort: false,
        supportsStrictMode: false, supportsUsageInStreaming: this.config.supportsUsageInStreaming ?? false,
        maxTokensField: 'max_tokens',
      },
    };
    const tools: AgentTool[] = [
      {
        name: 'text_stats', label: 'Text statistics',
        description: 'Count Unicode code points and whitespace-separated words. This is not language-specific tokenization.',
        parameters: Type.Object({ text: Type.String({ maxLength: 100000 }) }, { additionalProperties: false }),
        execute: async (_id, params, signal) => {
          if (signal?.aborted) throw new Error('Task cancelled');
          const text = (params as { text: string }).text;
          const stats = { characters: Array.from(text).length, words: text.trim() ? text.trim().split(/\s+/u).length : 0 };
          return { content: [{ type: 'text', text: JSON.stringify(stats) }], details: stats };
        },
      },
      {
        name: 'read_shared', label: 'Read shared task result',
        description: 'Read an already completed task result by taskId. This tool cannot write or execute anything.',
        parameters: Type.Object({ taskId: Type.String({ minLength: 1, maxLength: 200 }) }, { additionalProperties: false }),
        execute: async (_id, params, signal) => {
          if (signal?.aborted) throw new Error('Task cancelled');
          const taskId = (params as { taskId: string }).taskId;
          const result = Object.hasOwn(context.shared, taskId) ? context.shared[taskId] : undefined;
          if (!result) throw new Error(`Shared task result unavailable: ${taskId}`);
          const data = { taskId: result.taskId, agentId: result.agentId, status: result.status, answer: result.answer };
          return { content: [{ type: 'text', text: JSON.stringify(data) }], details: { taskId } };
        },
      },
    ];
    try {
      const additionalTools = this.options.createTools?.(definition, task, context) ?? [];
      const names = new Set(tools.map((tool) => tool.name));
      for (const tool of additionalTools) {
        if (names.has(tool.name)) throw new Error(`Duplicate tool name: ${tool.name}`);
        names.add(tool.name);
      }
      tools.push(...additionalTools.map(tool => tool.name !== 'board_deliver' || context.budgetPhase !== 'delivery' ? tool : {
        ...tool, execute: async (...args: Parameters<AgentTool['execute']>) => {
          if (args[0] !== finalToolId) throw Error('Call board_deliver as the last action.');
          return tool.execute(...args);
        },
      }));
    } catch (error) {
      return failed(error);
    }
    const transport = this.config.provider === 'mock'
      ? (this.options.createMockStream?.(definition, task) ?? createMockStream(task))
      : streamSimple;
    const maxCalls = recordOnly ? undefined : Math.min(this.config.maxTurns, context.maxModelCalls ?? this.config.maxTurns);
    const callsLeft = () => maxCalls === undefined ? undefined : maxCalls - usage.modelCalls;
    const idleMs = this.options.streamIdleTimeoutMs ?? (this.config.timeoutMs >= 3000 ? Math.min(30000, Math.floor(this.config.timeoutMs / 3)) : undefined);
    if (idleMs !== undefined && (!Number.isSafeInteger(idleMs) || idleMs < 0)) return failed('streamIdleTimeoutMs must be a non-negative integer');
    let executionClosed = false;
    let activeCall: ModelCallProgress | undefined;
    let lastProviderResponse: ProviderResponse | undefined;
    const recordMeter = (call: ModelCallProgress) => {
      if (this.config.provider !== 'ust') return;
      const { inputTokens = null, completionTokens = null, cacheHitTokens = null, cacheMissTokens = null } = call.providerResponse.meter ?? {};
      context.emit('runtime.model_usage', { modelCall: call.modelCall, inputTokens, completionTokens, cacheHitTokens, cacheMissTokens }, scope);
      if (cacheHitTokens !== null && cacheMissTokens !== null) {
        const cache = usage.promptCache ??= { hitTokens: 0, missTokens: 0, reportedCalls: 0 };
        cache.hitTokens += cacheHitTokens;
        cache.missTokens += cacheMissTokens;
        cache.reportedCalls++;
      }
    };
    let callWarningEmitted = false;
    const streamFn: StreamFn = async (selectedModel, messages, options) => {
      lastProviderResponse = undefined;
      if (deadline.expired()) { cancel(timeoutReason); return failureStream(selectedModel, timeoutReason, true); }
      if (options?.signal?.aborted) return failureStream(selectedModel, 'Task cancelled', true);
      if (maxCalls !== undefined && usage.modelCalls >= maxCalls) return failureStream(selectedModel, `Model call limit reached (${maxCalls})`);
      const remainingCalls = callsLeft();
      const remainingMs = deadline.remainingMs();
      const closing = (remainingCalls !== undefined && remainingCalls <= 2) || remainingMs <= this.config.timeoutMs * 0.2;
      if (closing && !callWarningEmitted) {
        callWarningEmitted = true;
        context.emit('runtime.budget_warning', { remainingModelCalls: remainingCalls, remainingMs, budgetPhase: context.budgetPhase }, scope);
      }
      const budgetNotice = `\n\n${remainingCalls === undefined ? '' : remainingCalls + ' model responses remain. '}${remainingMs} ms remain before the execution deadline.${closing ? ' Save completed work, publish a concise handoff and disclose unfinished requirements.' : ''}`;
      if (!recordOnly) messages = { ...messages, systemPrompt: (messages.systemPrompt ?? '') + budgetNotice };
      let maxTokens = this.config.maxOutputTokens;
      let estimatedInput: number | undefined;
      if (recordOnly) {
        const prepared = prepareContext(messages, workingWindow, maxTokens, compactionState);
        messages = prepared.context;
        estimatedInput = prepared.after;
        const estimate = { modelCall: usage.modelCalls + 1, estimatedTokensBefore: prepared.before,
          estimatedTokensAfter: prepared.after, estimatedInputTarget: prepared.target, shortened: prepared.shortened };
        if (prepared.shortened) context.emit('runtime.context_compacted', estimate, scope);
        if (prepared.overTarget) context.emit('runtime.context_over_target', estimate, scope);
      } else if (continuations > 0) {
        let inputTokens: number | undefined;
        for (let index = messages.messages.length - 1; index >= 0; index--) {
          const prior = messages.messages[index]!;
          if (prior.role !== 'assistant') continue;
          const input = prior.usage.input + prior.usage.cacheRead + prior.usage.cacheWrite;
          if (!input) continue;
          inputTokens = input + prior.usage.output + estimateTokens(messages.messages.slice(index + 1).map(({ role, content }) => ({ role, content })));
          break;
        }
        inputTokens ??= estimateTokens({ systemPrompt: messages.systemPrompt, tools: messages.tools, messages: messages.messages.map(({ role, content }) => ({ role, content })) });
        maxTokens = Math.min(maxTokens, workingWindow - inputTokens - CONTEXT_PROTOCOL_RESERVE);
        if (maxTokens < 1) return failureStream(selectedModel, 'Output token limit recovery stopped: insufficient context space for continuation');
        if (maxTokens !== this.config.maxOutputTokens) context.emit('runtime.output_tokens_adjusted', { maxOutputTokens: maxTokens, configuredMaxOutputTokens: this.config.maxOutputTokens }, scope);
      }
      if (providerWindow !== undefined) {
        estimatedInput ??= estimateContext(messages);
        if (estimatedInput + maxTokens + CONTEXT_PROTOCOL_RESERVE > providerWindow) {
          context.emit('runtime.context_limit_reached', { modelCall: usage.modelCalls + 1, estimatedInput,
            reservedOutput: maxTokens, protocolReserve: CONTEXT_PROTOCOL_RESERVE, providerContextWindow: providerWindow }, scope);
          return failureStream(selectedModel, 'Estimated request exceeds the configured provider context window');
        }
      }
      usage.modelCalls += 1;
      truncatedToolCalls = false;
      idleInterrupted = false;
      const callStart = performance.now();
      const providerResponse: ProviderResponse = {};
      lastProviderResponse = providerResponse;
      const replayOf = retryOfModelCall;
      retryOfModelCall = undefined;
      const call: ModelCallProgress = { modelCall: usage.modelCalls, startedAt: callStart, lastProgressAt: callStart,
        streamedCharacters: 0, thinkingCharacters: 0, providerResponse };
      activeCall = call;
      const requestAbort = new AbortController();
      let idleTimer: ReturnType<typeof setTimeout> | undefined;
      const armIdle = () => {
        clearTimeout(idleTimer);
        const delay = !idleMs ? undefined : deadline.idleDelayMs(idleMs);
        if (delay !== undefined && this.config.provider === 'ust') idleTimer = setTimeout(() => {
          // An event-loop delay can make an earlier idle callback arrive after
          // the deadline. Classify that as task timeout regardless of timer order.
          if (deadline.expired()) { cancel(timeoutReason); return; }
          idleInterrupted = true;
          requestAbort.abort();
        }, delay);
      };
      const finishCall = () => {
        clearTimeout(idleTimer);
        if (activeCall === call) { recordMeter(call); activeCall = undefined; }
        if (!executionClosed) context.emit('runtime.model_call_finished', { modelCall: call.modelCall, elapsedMs: performance.now() - call.startedAt,
          ...progressFields(call), idleMs: performance.now() - call.lastProgressAt, idleInterrupted,
          ...(!idleInterrupted && !options?.signal?.aborted && providerResponse.interruption
            ? { streamInterruption: providerResponse.interruption } : {}) }, scope);
      };
      context.emit('runtime.model_call_started', { modelCall: call.modelCall, remainingModelCalls: remainingCalls, remainingMs, budgetPhase: context.budgetPhase,
        ...(replayOf !== undefined ? { retryOfModelCall: replayOf } : {}),
        ...(thinking ? { thinkingRequested: true, requestedReasoningEffort: thinking.effort } : {}) }, scope);
      armIdle();
      try {
        const send = () => transport(selectedModel, messages, {
          ...options, signal: options?.signal ? AbortSignal.any([options.signal, requestAbort.signal]) : requestAbort.signal,
          maxTokens, temperature: this.config.temperature,
          ...(thinking ? { onPayload: (payload: unknown) => deepSeekThinkingPayload(payload, messages.messages, thinking) } : {}),
        });
        const response = await (this.config.provider === 'ust'
          ? observeProviderResponse(this.config.baseUrl!, providerResponse, send) : send());
        const protectedStream = createAssistantMessageEventStream();
        void (async () => {
          try {
            for await (const event of response) {
              const toolBlock = event.type === 'toolcall_start' ? event.partial.content[event.contentIndex] : undefined;
              const deltaLength = 'delta' in event ? event.delta.length : 0;
              if (deltaLength || (toolBlock?.type === 'toolCall' && toolBlock.name)) {
                const now = performance.now(), elapsed = now - call.startedAt;
                call.firstProgressMs ??= elapsed;
                call.lastProgressAt = now; call.streamedCharacters += deltaLength; armIdle();
                if (event.type === 'thinking_delta') {
                  call.firstThinkingMs ??= elapsed;
                  call.thinkingCharacters += deltaLength;
                } else {
                  call.firstVisibleOrToolMs ??= elapsed;
                  if (event.type === 'text_delta') call.firstTextMs ??= elapsed;
                  else call.firstToolMs ??= elapsed;
                }
              }
              if (event.type === 'done' && providerResponse.observed && !providerResponse.finishReason) {
                // Pi can synthesize done at EOF and repair unfinished tool JSON.
                // An incomplete SSE response must never release a tool call.
                providerResponse.interruption = 'missing_finish_reason';
                context.emit('runtime.stream_incomplete', { modelCall: call.modelCall, reason: providerResponse.interruption }, scope);
                protectedStream.push({ type: 'error', reason: 'error', error: {
                  ...event.message, content: [], stopReason: 'error', errorMessage: 'Model stream ended without a finish reason',
                } });
                continue;
              }
              if (event.type === 'done' && replayOf !== undefined) context.emit('runtime.stream_recovered', {
                modelCall: call.modelCall, retryOfModelCall: replayOf,
              }, scope);
              if (event.type === 'done' && event.message.stopReason === 'length') {
                // Pi otherwise executes even syntactically valid but truncated tool
                // arguments. Remove the entire batch before Pi can run any tool.
                truncatedToolCalls = event.message.content.some((part) => part.type === 'toolCall');
                const content = event.message.content.filter((part) => part.type !== 'toolCall');
                if (!content.some((part) => part.type === 'text' && part.text)) content.push({ type: 'text', text: '[Response truncated; no tools from this response were executed.]' });
                protectedStream.push({ ...event, message: { ...event.message, content } });
              } else if (thinking && event.type === 'error') {
                protectedStream.push({ ...event, error: { ...event.error, errorMessage: safeDeepSeekError(event.error.errorMessage) } });
              } else protectedStream.push(event);
            }
          } catch (error) {
            for await (const event of failureStream(selectedModel, thinking ? safeDeepSeekError(error) : cleanError(error))) protectedStream.push(event);
          } finally { finishCall(); protectedStream.end(); }
        })();
        return protectedStream;
      } catch (error) {
        finishCall();
        return failureStream(selectedModel, thinking ? safeDeepSeekError(error) : cleanError(error));
      }
    };
    const agent = new Agent({
      initialState: { model, systemPrompt: definition.systemPrompt, tools, thinkingLevel: thinking ? (thinking.effort === 'max' ? 'xhigh' : thinking.effort) : 'off', messages: [] },
      streamFn, getApiKey: () => this.config.apiKey,
    });
    const unsubscribe = agent.subscribe((event) => {
      const data: Record<string, unknown> = {};
      if (event.type === 'message_update') return;
      if (event.type === 'message_start' || event.type === 'message_end') {
        data.role = event.message.role;
          if (event.type === 'message_end' && this.options.onDialogue) {
            const message = event.message;
            if (message.role === 'user' || message.role === 'assistant' || message.role === 'toolResult') {
              const content: unknown[] = [];
              if (typeof message.content === 'string') content.push({ type: 'text', text: message.content });
              else for (const part of message.content) {
                if (part.type === 'text') content.push({ type: 'text', text: part.text });
                if (part.type === 'toolCall') content.push({ type: 'toolCall', id: part.id, name: part.name, arguments: part.arguments });
              }
              this.options.onDialogue({ ...scope, role: message.role, content,
                ...(message.role === 'toolResult' ? { toolCallId: message.toolCallId, toolName: message.toolName } : {}) });
            }
          }
        if (event.type === 'message_end' && event.message.role === 'assistant') {
          finalToolId = event.message.content.filter(part => part.type === 'toolCall').at(-1)?.id;
          usage.inputTokens += event.message.usage.input + event.message.usage.cacheRead + event.message.usage.cacheWrite;
          usage.outputTokens += event.message.usage.output;
          usage.totalTokens += event.message.usage.totalTokens;
          data.stopReason = event.message.stopReason;
          data.totalTokens = event.message.usage.totalTokens;
        }
      }
      if (event.type === 'tool_execution_start') usage.toolCalls += 1;
      if ('toolName' in event) data.toolName = event.toolName;
      if (event.type === 'tool_execution_end') data.isError = event.isError;
      context.emit(`pi.${event.type}`, data, scope);
      if (context.budgetPhase === 'delivery' && event.type === 'tool_execution_end' && event.toolName === 'board_deliver' &&
          event.toolCallId === finalToolId && !event.isError && !stopReason && !deadline.expired()) {
        const block = event.result.content[0];
        if (block?.type === 'text') {
          let receipt;
          try { receipt = JSON.parse(block.text); } catch { return; }
          if (receipt?.delivered === true && typeof receipt.answer === 'string' && receipt.answer.trim()) {
            deliveredAnswer = receipt.answer;
            agent.abort(); stop();
          }
        }
      }
    });

    let stopReason: string | undefined;
    let stop!: () => void;
    const stopped = new Promise<void>((resolve) => { stop = resolve; });
    const cancel = (reason: string) => {
      if (stopReason) return;
      stopReason = reason;
      if (activeCall) context.emit('runtime.model_call_interrupted', { modelCall: activeCall.modelCall,
        elapsedMs: performance.now() - activeCall.startedAt, ...progressFields(activeCall),
        idleMs: performance.now() - activeCall.lastProgressAt, reason }, scope);
      if (activeCall) { recordMeter(activeCall); activeCall = undefined; }
      agent.abort(); stop();
    };
    const onAbort = () => cancel('Task cancelled');
    context.signal?.addEventListener('abort', onAbort, { once: true });
    const timeout = setTimeout(() => cancel(timeoutReason), Math.ceil(deadline.remainingMs()));
    const warning = setTimeout(() => {
      if (!agent.state.isStreaming || stopReason || deadline.expired()) return;
      const remainingMs = deadline.remainingMs();
      context.emit('runtime.time_budget_warning', { remainingMs, budgetPhase: context.budgetPhase }, scope);
      agent.steer({ role: 'user', content: [{ type: 'text', text: 'The original task deadline is approaching. Stop optional investigation, preserve saved artifacts, publish a short handoff, and finish with verified results and explicit unfinished items. The deadline has not been extended.' }], timestamp: Date.now() });
    }, Math.max(0, deadline.remainingMs() - this.config.timeoutMs * 0.2));
    try {
      const sharedIds = Object.keys(context.shared);
      const prompt = `${task.prompt}\n\nTask ID: ${task.id}\nAvailable shared task IDs: ${JSON.stringify(sharedIds)}`;
      let nextPrompt = prompt;
      while (true) {
        if (deadline.expired()) cancel(timeoutReason);
        if (stopReason) return failed(stopReason);
        const running = retryOfModelCall === undefined ? agent.prompt(nextPrompt) : agent.continue();
        // Recheck after attaching the handler, including cancellation from a trace observer.
        if (context.signal?.aborted) onAbort();
        await Promise.race([running, stopped]);
        if (deadline.expired()) cancel(timeoutReason);
        if (stopReason) return failed(stopReason);
        const last = agent.state.messages.filter((item) => item.role === 'assistant').at(-1);
        if (deliveredAnswer) return { ...scope, status: 'success', answer: cleanText(deliveredAnswer), elapsedMs: performance.now() - started, usage };
        if (agent.state.error || !last || last.stopReason === 'error' || last.stopReason === 'aborted') {
          if (idleInterrupted) {
            if ((recordOnly || idleRetries < 1) && (maxCalls === undefined || usage.modelCalls < maxCalls) && !deadline.expired()) {
              idleRetries++;
              // Pi never executes calls from an aborted/error response. Remove
              // that response so incomplete tool arguments cannot enter a retry.
              if (agent.state.messages.at(-1)?.role === 'assistant') agent.replaceMessages(agent.state.messages.slice(0, -1));
              context.emit('runtime.model_call_retry', { idleRetries, remainingModelCalls: callsLeft(),
                remainingMs: deadline.remainingMs() }, scope);
              nextPrompt = 'The previous model stream stopped making progress and was interrupted. No tools from that interrupted response were executed. Continue the original task using prior completed tool results and saved files; do not repeat completed writes or board claims. Finish with a concise, evidence-based handoff.';
              continue;
            }
            return failed('Model stream idle timeout; no further retry within the original budget');
          }
          const interruption = lastProviderResponse?.interruption;
          if (interruption) {
            if (transportRetries >= 1 || (maxCalls !== undefined && usage.modelCalls >= maxCalls))
              return failed(`Model stream interrupted (${interruption}); no further retry within the original budget`);
            const history = agent.state.messages;
            if (history.at(-1)?.role !== 'assistant' || history.length < 2 || history.at(-2)?.role === 'assistant')
              return failed(`Model stream interrupted (${interruption}); no replayable turn`);
            transportRetries++;
            retryOfModelCall = usage.modelCalls;
            // Keep completed turns and tool receipts. Retry only the failed request.
            agent.replaceMessages(history.slice(0, -1));
            context.emit('runtime.model_call_retry', { reason: interruption, modelCall: retryOfModelCall, transportRetries,
              remainingModelCalls: callsLeft(), remainingMs: deadline.remainingMs() }, scope);
            continue;
          }
          return failed(agent.state.error ?? last?.errorMessage ?? 'Agent produced no successful response');
        }
        const text = last.content.filter((part) => part.type === 'text').map((part) => part.text).join('\n');
        if (last.stopReason !== 'length') {
          if (!text.trim()) return failed('Agent produced no text answer');
          const answer = [...fragments, text].join('');
          if (truncations) context.emit('runtime.output_recovered', { truncations, continuations }, scope);
          return { ...scope, status: 'success', answer, elapsedMs: performance.now() - started, usage,
            ...(truncations ? { outputRecovery: { truncations, continuations } } : {}),
            ...(idleRetries ? { requestRecovery: { idleRetries } } : {}) };
        }
        truncations++;
        if (!truncatedToolCalls && text.trim()) fragments.push(text);
        context.emit('runtime.output_truncated', { truncations, continuations, maxContinuations, discardedToolCalls: truncatedToolCalls }, scope);
        if (maxContinuations !== undefined && continuations >= maxContinuations) return failed(`Model output token limit reached; output continuation limit reached (${maxContinuations})`);
        if (maxCalls !== undefined && usage.modelCalls >= maxCalls) return failed('Model output token limit reached; no remaining model calls for continuation');
        if (stopReason) return failed(stopReason);
        continuations++;
        context.emit('runtime.output_continuation', { continuations, remainingModelCalls: callsLeft() }, scope);
        nextPrompt = truncatedToolCalls
          ? 'Your last response was cut off during a tool call. NO tools from that response were executed. Reissue the unfinished work as smaller, complete tool calls. Inspect existing files and preserve all prior completed tool results; do not repeat completed writes or claims. Finish the original task with a brief handoff.'
          : 'Your last text response was cut off at the output limit. Continue exactly where it ended, without repeating or restarting the earlier text. Preserve completed work and existing files. Finish the original task; avoid recopying files or source code into the final handoff.';
      }
    } catch (error) {
      if (deadline.expired()) cancel(timeoutReason);
      return failed(stopReason ?? error);
    } finally {
      executionClosed = true;
      clearTimeout(timeout);
      clearTimeout(warning);
      context.signal?.removeEventListener('abort', onAbort);
      unsubscribe();
      agent.abort();
    }
  }
}
