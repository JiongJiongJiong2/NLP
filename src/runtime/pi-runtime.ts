import { redact } from '../trace.js';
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

const toolCompletionSignal = 'Execution completed by its successful terminal tool';
// Fallback only when the provider supplies no input usage. Leave context headroom;
// this is an estimate, not a tokenizer or a guarantee about gateway limits.
function estimateTokens(value: unknown): number {
  const text = JSON.stringify(value);
  const ascii = text.match(/[\x00-\x7f]/g)?.length ?? 0;
  return Math.ceil(ascii / 3 + (text.length - ascii) * 2);
}

export interface PiRuntimeOptions {
  /** Optional public-platform evidence capture, with known credentials redacted. */
  captureMessages?: boolean;
  /** Offline transport compatibility for the shared scenario platform. */
  stream?: StreamFn;
  /** Offline fixture injection only; ignored by the live UST transport. */
  createMockStream?: (agent: AgentDefinition, task: Task) => StreamFn;
  /** Create additional Pi tools for each task, with isolated closure state when needed. */
  createTools?: (agent: AgentDefinition, task: Task, context: RuntimeContext) => AgentTool[];
  /** Host-selected terminal tool; a successful execution completes this task without another model response. */
  completeAfterTool?: (agent: AgentDefinition, task: Task) => { toolName: string; answer: string } | undefined;
  /** Transport inactivity threshold, bounded by the original task timeout. */
  streamIdleTimeoutMs?: number;
  /** Stop optional new research in the closing portion of the original deadline. */
  deferToolsNearDeadline?: readonly string[];
}

export class PiRuntime implements AgentRuntime {
  constructor(private readonly config: RuntimeConfig, private readonly options: PiRuntimeOptions = {}) {
    if (options.stream && config.provider !== 'mock') throw new Error('A custom stream is only allowed with the mock provider.');
  }

  async execute(definition: AgentDefinition, task: Task, context: RuntimeContext): Promise<TaskResult> {
    const started = performance.now();
    const deadline = new ExecutionDeadline(this.config.timeoutMs);
    const timeoutReason = `Task timed out after ${this.config.timeoutMs} ms`;
    const usage = emptyUsage();
    const fragments: string[] = [];
    let truncations = 0;
    let continuations = 0;
    let truncatedToolCalls = false;
    let truncatedWithoutText = false;
    let terminalToolName: string | undefined;
    // Rewritten unfinished output no longer occupies its original output usage.
    // Keep the input anchor separately; never alter provider usage in reports.
    let continuationAnchor: { inputTokens: number; suffixStart: number; freshFrom: number } | undefined;
    let lastRequestInputTokens: number | undefined;
    let idleRetries = 0;
    let idleInterrupted = false;
    let toolCompletion: { toolName: string; answer: string } | undefined;
    const maxContinuations = this.config.maxOutputContinuations ?? 2;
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
    const succeeded = (answer: string): TaskResult => {
      if (truncations) context.emit('runtime.output_recovered', { truncations, continuations }, scope);
      return { ...scope, status: 'success', answer: cleanText(answer), elapsedMs: performance.now() - started, usage,
        ...(truncations ? { outputRecovery: { truncations, continuations } } : {}),
        ...(idleRetries ? { requestRecovery: { idleRetries } } : {}) };
    };
    if (context.signal?.aborted) return failed('Task cancelled');
    if (this.config.provider === 'ust' && (!this.config.apiKey || !this.config.baseUrl)) {
      return failed('UST_API_KEY and UST_BASE_URL must be configured before live execution');
    }

    const model: Model<'openai-completions'> = {
      id: this.config.model, name: this.config.model, api: 'openai-completions',
      provider: this.config.provider, baseUrl: this.config.baseUrl ?? 'http://mock.invalid',
      reasoning: false, input: ['text'],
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
          const data = { taskId: result.taskId, agentId: result.agentId, status: result.status, answer: result.answer,
            elapsedMs: result.elapsedMs, ...(result.error ? { error: result.error } : {}),
            ...(result.completion ? { completion: result.completion } : {}),
            ...(result.failureCauses ? { failureCauses: result.failureCauses } : {}),
            ...(result.partialAnswer ? { partialAnswer: result.partialAnswer } : {}) };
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
      tools.push(...additionalTools.map(tool => !this.options.deferToolsNearDeadline?.includes(tool.name) ? tool : {
        ...tool, execute: async (...args: Parameters<typeof tool.execute>) => {
          if (deadline.remainingMs() <= Math.min(60000, this.config.timeoutMs * 0.3)) {
            context.emit('runtime.tool_deferred', { toolName: tool.name, remainingMs: deadline.remainingMs(), reason: 'Preserve time for saving and handoff within the original deadline' }, scope);
            throw new Error('New optional research deferred near the original deadline. Save current work, checkpoint unfinished requirements, and publish a short handoff. Do not claim missing evidence was verified.');
          }
          return tool.execute(...args);
        },
      }));
      const terminal = this.options.completeAfterTool?.(definition, task);
      if (terminal) {
        if (!tools.some(tool => tool.name === terminal.toolName) || !terminal.answer.trim()) throw new Error('Tool completion requires a registered tool and a nonempty host acknowledgment');
        terminalToolName = terminal.toolName;
        const acknowledgment = { toolName: terminal.toolName, answer: cleanText(terminal.answer) };
        for (const [index, tool] of tools.entries()) {
          tools[index] = { ...tool, execute: async (...args) => {
            if (toolCompletion) throw new Error('Execution already completed after its terminal tool; no further tools may run');
            if (context.signal?.aborted) throw new Error('Task cancelled');
            if (deadline.expired()) throw new Error(timeoutReason);
            const result = await tool.execute(...args);
            if (tool.name === acknowledgment.toolName && !context.signal?.aborted && !deadline.expired()) toolCompletion = acknowledgment;
            return result;
          } };
        }
      }
    } catch (error) {
      return failed(error);
    }
    const transport = this.config.provider === 'mock'
      ? (this.options.stream ?? this.options.createMockStream?.(definition, task) ?? createMockStream(task))
      : streamSimple;
    const maxCalls = Math.min(this.config.maxTurns, context.maxModelCalls ?? this.config.maxTurns);
    const idleMs = this.options.streamIdleTimeoutMs ?? (this.config.timeoutMs >= 3000 ? Math.min(30000, Math.floor(this.config.timeoutMs / 3)) : undefined);
    if (idleMs !== undefined && (!Number.isSafeInteger(idleMs) || idleMs < 1)) return failed('streamIdleTimeoutMs must be a positive integer');
    let executionClosed = false;
    let activeCall: { modelCall: number; startedAt: number; lastProgressAt: number; firstProgressMs?: number; streamedCharacters: number } | undefined;
    let callWarningEmitted = false;
    const streamFn: StreamFn = async (selectedModel, messages, options) => {
      // Pinned Pi always asks for another response after tools. End its loop
      // locally before transport, call accounting or the next budget check.
      // Its local stop signal is replaced only by the successful host-selected
      // tool result below; failed/truncated tools cannot set this state.
      if (toolCompletion) return failureStream(selectedModel, toolCompletionSignal, true);
      if (deadline.expired()) { cancel(timeoutReason); return failureStream(selectedModel, timeoutReason, true); }
      if (options?.signal?.aborted) return failureStream(selectedModel, 'Task cancelled', true);
      if (usage.modelCalls >= maxCalls) return failureStream(selectedModel, `Model call limit reached (${maxCalls})`);
      const remainingCalls = maxCalls - usage.modelCalls;
      const remainingMs = deadline.remainingMs();
      const closing = remainingCalls <= 2 || remainingMs <= this.config.timeoutMs * (this.options.deferToolsNearDeadline ? 0.3 : 0.2);
      if (closing && !callWarningEmitted) {
        callWarningEmitted = true;
        context.emit('runtime.budget_warning', { remainingModelCalls: remainingCalls, remainingMs, budgetPhase: context.budgetPhase }, scope);
      }
      const budgetNotice = `\n\nRuntime budget: ${remainingCalls} model responses remain in this execution; ${remainingMs} ms remain before its original deadline.${terminalToolName ? ` Complete this execution by calling ${terminalToolName} with complete valid arguments matching its declared schema. Keep unpublished prose short and preserve every requested requirement.` : ''}${closing ? ' Budget is nearly exhausted. Stop optional research and repeated reads. Save completed work, publish a concise handoff using the board when available, and finish. State unfinished requirements honestly; do not claim correctness or completion without evidence.' : ''}`;
      let maxTokens = this.config.maxOutputTokens;
      let inputTokens: number | undefined;
      for (let index = messages.messages.length - 1; index >= (continuationAnchor?.freshFrom ?? 0); index--) {
        const prior = messages.messages[index]!;
        if (prior.role !== 'assistant') continue;
        const input = prior.usage.input + prior.usage.cacheRead + prior.usage.cacheWrite;
        if (!input) continue;
        inputTokens = input + prior.usage.output + estimateTokens(messages.messages.slice(index + 1).map(({ role, content }) => ({ role, content })));
        break;
      }
      if (inputTokens === undefined && continuationAnchor) {
        inputTokens = continuationAnchor.inputTokens + estimateTokens(messages.messages.slice(continuationAnchor.suffixStart).map(({ role, content }) => ({ role, content })));
      }
      inputTokens ??= estimateTokens({ systemPrompt: messages.systemPrompt, tools: messages.tools, messages: messages.messages.map(({ role, content }) => ({ role, content })) });
      if (continuations > 0) {
        maxTokens = Math.min(maxTokens, this.config.contextWindow - inputTokens - 256);
        if (maxTokens < 1) return failureStream(selectedModel, 'Output token limit recovery stopped: insufficient context space for continuation');
        if (maxTokens !== this.config.maxOutputTokens) context.emit('runtime.output_tokens_adjusted', { maxOutputTokens: maxTokens, configuredMaxOutputTokens: this.config.maxOutputTokens }, scope);
      }
      lastRequestInputTokens = inputTokens;
      usage.modelCalls += 1;
      truncatedToolCalls = false;
      truncatedWithoutText = false;
      idleInterrupted = false;
      const call = { modelCall: usage.modelCalls, startedAt: performance.now(), lastProgressAt: performance.now(), firstProgressMs: undefined as number | undefined, streamedCharacters: 0 };
      activeCall = call;
      const requestAbort = new AbortController();
      let idleTimer: ReturnType<typeof setTimeout> | undefined;
      const armIdle = () => {
        clearTimeout(idleTimer);
        const delay = idleMs === undefined ? undefined : deadline.idleDelayMs(idleMs);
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
        if (activeCall === call) activeCall = undefined;
        if (!executionClosed) context.emit('runtime.model_call_finished', { modelCall: call.modelCall, elapsedMs: performance.now() - call.startedAt,
          firstProgressMs: call.firstProgressMs, idleMs: performance.now() - call.lastProgressAt, streamedCharacters: call.streamedCharacters, idleInterrupted }, scope);
      };
      context.emit('runtime.model_call_started', { modelCall: call.modelCall, remainingModelCalls: remainingCalls, remainingMs, budgetPhase: context.budgetPhase }, scope);
      armIdle();
      try {
        const response = await transport(selectedModel, { ...messages, systemPrompt: (messages.systemPrompt ?? '') + budgetNotice }, {
          ...options, signal: options?.signal ? AbortSignal.any([options.signal, requestAbort.signal]) : requestAbort.signal,
          maxTokens, temperature: this.config.temperature,
        });
        const protectedStream = createAssistantMessageEventStream();
        void (async () => {
          try {
            for await (const event of response) {
              if ('delta' in event && typeof event.delta === 'string' && event.delta.length) {
                const now = performance.now(); call.firstProgressMs ??= now - call.startedAt;
                call.lastProgressAt = now; call.streamedCharacters += event.delta.length; armIdle();
              }
              if (event.type === 'done' && event.message.stopReason === 'length') {
                // Pi otherwise executes even syntactically valid but truncated tool
                // arguments. Remove the entire batch before Pi can run any tool.
                truncatedToolCalls = event.message.content.some((part) => part.type === 'toolCall');
                const content = event.message.content.filter((part) => part.type !== 'toolCall');
                truncatedWithoutText = !content.some((part) => part.type === 'text' && part.text);
                if (truncatedWithoutText) content.push({ type: 'text', text: '[Response truncated; no tools from this response were executed.]' });
                protectedStream.push({ ...event, message: { ...event.message, content } });
              } else protectedStream.push(event);
            }
          } catch (error) {
            for await (const event of failureStream(selectedModel, cleanError(error))) protectedStream.push(event);
          } finally { finishCall(); protectedStream.end(); }
        })();
        return protectedStream;
      } catch (error) {
        finishCall();
        return failureStream(selectedModel, cleanError(error));
      }
    };
    const agent = new Agent({
      initialState: { model, systemPrompt: definition.systemPrompt, tools, thinkingLevel: 'off', messages: [] },
      streamFn, getApiKey: () => this.config.apiKey,
    });
    const unsubscribe = agent.subscribe((event) => {
      // This local Pi stop signal is not a provider response or cancellation.
      // Record runtime.completed_by_tool instead of a synthetic assistant error.
      if (toolCompletion && 'message' in event && event.message.role === 'assistant' && event.message.errorMessage === toolCompletionSignal) return;
      const data: Record<string, unknown> = {};
      if (event.type === 'message_update') return;
      if (event.type === 'message_start' || event.type === 'message_end') {
        data.role = event.message.role;
        if (event.type === 'message_end' && this.options.captureMessages) data.message = event.message;
        if (event.type === 'message_end' && event.message.role === 'assistant') {
          usage.inputTokens += event.message.usage.input + event.message.usage.cacheRead + event.message.usage.cacheWrite;
          usage.outputTokens += event.message.usage.output;
          usage.totalTokens += event.message.usage.totalTokens;
          data.stopReason = event.message.stopReason;
          data.totalTokens = event.message.usage.totalTokens;
        }
      }
      if (event.type === 'tool_execution_start') {
        usage.toolCalls += 1;
        if (this.options.captureMessages) { data.toolCallId = event.toolCallId; data.args = event.args; }
      }
      if ('toolName' in event) data.toolName = event.toolName;
      if (event.type === 'tool_execution_end') {
        data.isError = event.isError;
        if (event.isError) {
          const content: unknown = event.result?.content;
          const detail = Array.isArray(content) ? content.flatMap((part: unknown) => part && typeof part === 'object' && 'type' in part && part.type === 'text' && 'text' in part && typeof part.text === 'string' ? [part.text] : []).join('\n') : '';
          data.errorDetail = cleanText(detail).slice(0, 2000);
        }
        if (this.options.captureMessages) { data.toolCallId = event.toolCallId; data.result = event.result; }
      }
      context.emit(`pi.${event.type}`, redact(data, [this.config.apiKey ?? '']) as Record<string, unknown>, scope);
    });

    let stopReason: string | undefined;
    let stop!: () => void;
    const stopped = new Promise<void>((resolve) => { stop = resolve; });
    const cancel = (reason: string) => {
      if (stopReason) return;
      stopReason = reason;
      if (activeCall) context.emit('runtime.model_call_interrupted', { modelCall: activeCall.modelCall,
        elapsedMs: performance.now() - activeCall.startedAt, firstProgressMs: activeCall.firstProgressMs,
        idleMs: performance.now() - activeCall.lastProgressAt, streamedCharacters: activeCall.streamedCharacters, reason }, scope);
      agent.abort(); stop();
    };
    const onAbort = () => cancel('Task cancelled');
    context.signal?.addEventListener('abort', onAbort, { once: true });
    const timeout = setTimeout(() => cancel(timeoutReason), Math.ceil(deadline.remainingMs()));
    const warning = setTimeout(() => {
      if (!agent.state.isStreaming || stopReason || deadline.expired()) return;
      const remainingMs = deadline.remainingMs();
      context.emit('runtime.time_budget_warning', { remainingMs, budgetPhase: context.budgetPhase }, scope);
      // A queued Pi steering turn can consume a length response before the
      // host sees it, bypassing recovery and its cap. The next real request
      // already includes the closing budget notice; do not manufacture a turn.
    }, Math.max(0, deadline.remainingMs() - this.config.timeoutMs * (this.options.deferToolsNearDeadline ? 0.3 : 0.2)));
    try {
      const sharedIds = Object.keys(context.shared);
      const prompt = `${task.prompt}\n\nTask ID: ${task.id}\nAvailable shared task IDs: ${JSON.stringify(sharedIds)}`;
      let nextPrompt = prompt;
      while (true) {
        if (deadline.expired()) cancel(timeoutReason);
        if (stopReason) return failed(stopReason);
        const running = agent.prompt(nextPrompt);
        // Recheck after attaching the handler, including cancellation from a trace observer.
        if (context.signal?.aborted) onAbort();
        await Promise.race([running, stopped]);
        if (deadline.expired()) cancel(timeoutReason);
        if (stopReason) return failed(stopReason);
        if (toolCompletion) {
          context.emit('runtime.completed_by_tool', { toolName: toolCompletion.toolName, budgetPhase: context.budgetPhase }, scope);
          return succeeded(toolCompletion.answer);
        }
        const last = agent.state.messages.filter((item) => item.role === 'assistant').at(-1);
        if (agent.state.error || !last || last.stopReason === 'error' || last.stopReason === 'aborted') {
          if (idleInterrupted) {
            if (idleRetries < 1 && usage.modelCalls < maxCalls && !deadline.expired()) {
              idleRetries++;
              // Pi never executes calls from an aborted/error response. Remove
              // that response so incomplete tool arguments cannot enter a retry.
              if (agent.state.messages.at(-1)?.role === 'assistant') agent.replaceMessages(agent.state.messages.slice(0, -1));
              context.emit('runtime.model_call_retry', { idleRetries, remainingModelCalls: maxCalls - usage.modelCalls,
                remainingMs: deadline.remainingMs() }, scope);
              nextPrompt = 'The previous model stream stopped making progress and was interrupted. No tools from that interrupted response were executed. Continue the original task using prior completed tool results and saved files; do not repeat completed writes or board claims. Finish with a concise, evidence-based handoff.';
              continue;
            }
            return failed('Model stream idle timeout; no further retry within the original budget');
          }
          return failed(agent.state.error ?? last?.errorMessage ?? 'Agent produced no successful response');
        }
        const text = last.stopReason === 'length' && truncatedWithoutText ? '' : last.content.filter((part) => part.type === 'text').map((part) => part.text).join('\n');
        if (last.stopReason !== 'length') {
          if (terminalToolName) return failed(`Execution ended without successful terminal tool: ${terminalToolName}`);
          if (!text.trim()) return failed('Agent produced no text answer');
          const answer = [...fragments, text].join('');
          return succeeded(answer);
        }
        truncations++;
        if (!truncatedToolCalls && text.trim()) fragments.push(text);
        context.emit('runtime.output_truncated', { truncations, continuations, maxContinuations, discardedToolCalls: truncatedToolCalls }, scope);
        if (continuations >= maxContinuations) return failed(`Model output token limit reached; output continuation limit reached (${maxContinuations})`);
        if (usage.modelCalls >= maxCalls) return failed('Model output token limit reached; no remaining model calls for continuation');
        if (stopReason) return failed(stopReason);
        continuations++;
        context.emit('runtime.output_continuation', { continuations, remainingModelCalls: maxCalls - usage.modelCalls }, scope);
        nextPrompt = terminalToolName
          ? `Your last unpublished response was cut off. No tools from that response were executed. Discard that draft and call ${terminalToolName} with compact, complete, valid arguments matching its declared schema and all original requirements. Preserve completed tool results and files; do not repeat completed writes or claims.`
          : truncatedToolCalls
          ? 'Your last response was cut off during a tool call. NO tools from that response were executed. Reissue the unfinished work as smaller, complete tool calls. Inspect existing files and preserve all prior completed tool results; do not repeat completed writes or claims. Finish the original task with a brief handoff.'
          : 'Your last text response was cut off at the output limit. Continue exactly where it ended, without repeating or restarting the earlier text. Preserve completed work and existing files. Finish the original task; avoid recopying files or source code into the final handoff.';

        const index = agent.state.messages.lastIndexOf(last);
        const inputTokens = last.usage.input + last.usage.cacheRead + last.usage.cacheWrite;
        const estimatedInput = inputTokens || lastRequestInputTokens || estimateTokens({ systemPrompt: definition.systemPrompt, tools,
          messages: agent.state.messages.slice(0, index).map(({ role, content }) => ({ role, content })) });
        const occupied = estimatedInput + (last.usage.output || estimateTokens({ role: last.role, content: last.content }));
        const discardDraft = truncatedToolCalls || !!terminalToolName;
        const needsSpace = this.config.contextWindow - occupied - estimateTokens(nextPrompt) - 256 < Math.min(1024, this.config.maxOutputTokens);
        const tailLimit = Math.min(2048, Math.max(64, Math.floor(this.config.contextWindow / 16)));
        let tailPoints = Array.from(text).slice(-tailLimit);
        let tail = tailPoints.join('');
        if (discardDraft || (needsSpace && (text.length > 0 || last.content.some(part => part.type === 'thinking')))) {
          const messages = agent.state.messages.slice();
          if (!discardDraft) {
            nextPrompt += text
              ? ' The runtime has retained the entire earlier visible text for final assembly outside this request; only its ending is included above for continuity. Continue after that ending. Do not reconstruct or repeat the omitted prefix. Write large artifacts in smaller complete file-tool calls when available.'
              : ' No visible text was produced by the interrupted response. Resume the original request without exposing internal reasoning.';
            const following = [...messages.slice(index + 1).map(({ role, content }) => ({ role, content })),
              { role: 'user', content: [{ type: 'text', text: nextPrompt }] }];
            const available = this.config.contextWindow - estimatedInput - estimateTokens(following) - 256;
            const outputReserve = Math.min(this.config.maxOutputTokens, 1024, Math.max(1, Math.floor(available / 2)));
            while (tailPoints.length > 1 && estimatedInput + estimateTokens([{ role: 'assistant', content: [{ type: 'text', text: tail }] }, ...following]) + 256 + outputReserve > this.config.contextWindow) {
              tailPoints = tailPoints.slice(-Math.max(1, Math.floor(tailPoints.length / 2)));
              tail = tailPoints.join('');
            }
          }
          const retained = discardDraft ? '' : tail;
          // Only this unexecuted response changes. Original instructions, reads,
          // completed calls/results and any queued steering remain intact.
          if (retained) messages[index] = { ...last, content: [{ type: 'text', text: retained }] };
          else messages.splice(index, 1);
          agent.replaceMessages(messages);
          continuationAnchor = { inputTokens: estimatedInput, suffixStart: index, freshFrom: index + (retained ? 1 : 0) };
          context.emit('runtime.context_recovered', { mode: terminalToolName ? 'terminal_tool' : truncatedToolCalls ? 'tool_retry' : 'text_tail',
            removedCharacters: text.length - retained.length, retainedCharacters: retained.length, contextWindow: this.config.contextWindow }, scope);
        }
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
