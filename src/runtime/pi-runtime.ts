import { Agent, type AgentTool, type StreamFn } from '@mariozechner/pi-agent-core';
import { streamSimple, type Model } from '@mariozechner/pi-ai';
import { Type } from '@sinclair/typebox';
import {
  emptyUsage, type AgentDefinition, type AgentRuntime, type RuntimeConfig,
  type RuntimeContext, type Task, type TaskResult,
} from '../core/contracts.js';
import { createMockStream, failureStream } from './mock-stream.js';
import { redact } from '../trace.js';

/** Per-invocation constraints; omission preserves the original runtime behavior. */
export interface RuntimeExecutionPolicy {
  allowedToolNames?: readonly string[];
  /** Optional per-invocation cap, clamped by the configured and remaining run limits. */
  maxModelCalls?: number;
  maxToolCalls?: number;
  /** Maximum identical name/JSON-argument requests for read_* and list_* tools. */
  maxIdenticalToolCalls?: number;
  concludeBeforeLimit?: boolean;
  terminalToolName?: string;
  firstToolName?: string;
}

export interface PiRuntimeOptions {
  /** Opt in to one evidence-preserving response-only retry of a classified interruption. */
  recoverResponseOnlyError?: (agent: AgentDefinition, task: Task, error: string) => boolean | readonly string[];
  /** Create additional Pi tools for each task, with isolated closure state when needed. */
  createTools?: (agent: AgentDefinition, task: Task, context: RuntimeContext) => AgentTool[];
  /** Include redacted message bodies and tool inputs/outputs in the existing Pi events. */
  captureMessages?: boolean;
  /** Offline fixture transport only. It cannot override the configured live provider. */
  stream?: StreamFn;
  /** Select and enforce a bounded policy for this invocation, including built-in tools. */
  policyForTask?: (agent: AgentDefinition, task: Task) => RuntimeExecutionPolicy;
  /** Ask a compatible live provider for a JSON object on policy-driven final turns. */
  jsonOnResponseOnlyTurn?: boolean;
}

function checkedPolicy(value: RuntimeExecutionPolicy, toolNames: readonly string[]): RuntimeExecutionPolicy {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !['allowedToolNames', 'maxModelCalls', 'maxToolCalls', 'maxIdenticalToolCalls', 'concludeBeforeLimit', 'terminalToolName', 'firstToolName'].includes(key))) {
    throw new Error('Invalid runtime execution policy');
  }
  for (const key of ['maxModelCalls', 'maxToolCalls', 'maxIdenticalToolCalls'] as const) {
    const limit = value[key];
    if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) throw new Error(`${key} must be a positive safe integer`);
  }
  if (value.concludeBeforeLimit !== undefined && typeof value.concludeBeforeLimit !== 'boolean') throw new Error('concludeBeforeLimit must be boolean');
  if (value.allowedToolNames !== undefined && (!Array.isArray(value.allowedToolNames) || value.allowedToolNames.some(name => typeof name !== 'string' || !toolNames.includes(name)) || new Set(value.allowedToolNames).size !== value.allowedToolNames.length)) {
    throw new Error('allowedToolNames must contain unique registered tool names');
  }
  if (value.terminalToolName !== undefined && (typeof value.terminalToolName !== 'string' || !toolNames.includes(value.terminalToolName) || value.allowedToolNames !== undefined && !value.allowedToolNames.includes(value.terminalToolName))) throw new Error('terminalToolName must be an allowed registered tool');
  if(value.firstToolName!==undefined&&(!toolNames.includes(value.firstToolName)||value.allowedToolNames&&!value.allowedToolNames.includes(value.firstToolName)))throw new Error('firstToolName must be allowed');
  return { ...value, ...(value.allowedToolNames === undefined ? {} : { allowedToolNames: [...value.allowedToolNames] }) };
}

function canonicalArguments(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalArguments).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalArguments((value as Record<string, unknown>)[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

export class PiRuntime implements AgentRuntime {
  constructor(private readonly config: RuntimeConfig, private readonly options: PiRuntimeOptions = {}) {
    if (options.stream && config.provider !== 'mock') {
      throw new Error('A custom stream is only allowed with the mock provider.');
    }
  }

  async execute(definition: AgentDefinition, task: Task, context: RuntimeContext): Promise<TaskResult> {
    const started = Date.now();
    const usage = emptyUsage();
    const scope = { taskId: task.id, agentId: definition.id };
    const cleanError = (value: unknown): string => {
      let text = value instanceof Error ? value.message : String(value);
      if (this.config.apiKey) text = text.split(this.config.apiKey).join('[REDACTED]');
      return text.slice(0, 2000);
    };
    const failed = (error: unknown): TaskResult => ({
      ...scope, status: 'failed', answer: '', error: cleanError(error), elapsedMs: Date.now() - started, usage,
    });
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
    let tools: AgentTool[] = [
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
    let policy: RuntimeExecutionPolicy | undefined;
    let toolsClosed = false;
    // Pi emits tool events asynchronously; guards cannot depend on subscriber usage timing.
    let terminalSubmitted = false;
    let terminalAnswer = '';
    let guardedToolRequests = 0;
    const identicalReads = new Map<string, number>();
    try {
      const additionalTools = this.options.createTools?.(definition, task, context) ?? [];
      const names = new Set(tools.map((tool) => tool.name));
      for (const tool of additionalTools) {
        if (names.has(tool.name)) throw new Error(`Duplicate tool name: ${tool.name}`);
        names.add(tool.name);
      }
      tools.push(...additionalTools);
      if (this.options.policyForTask) {
        policy = checkedPolicy(this.options.policyForTask(definition, task), tools.map(tool => tool.name));
        tools = tools.filter(tool => policy!.allowedToolNames === undefined || policy!.allowedToolNames.includes(tool.name)).map(tool => ({
          ...tool,
          execute: async (...args: Parameters<AgentTool['execute']>) => {
            args[2]?.throwIfAborted();
            guardedToolRequests += 1;
            const deny = (reason: string): never => {
              context.emit('pi.policy.tool_blocked', { toolName: tool.name, reason }, scope);
              throw new Error(reason);
            };
            if (terminalSubmitted) deny('Terminal action already submitted');
            if (toolsClosed && tool.name !== policy!.terminalToolName) deny('Tools are closed for this final response; use existing evidence or report what is missing');
            if (tool.name !== policy!.terminalToolName && policy!.maxToolCalls !== undefined && guardedToolRequests > policy!.maxToolCalls) deny('Invocation tool-call budget exhausted; use existing evidence or report what is missing');
            if (policy!.maxIdenticalToolCalls !== undefined && /^(?:read|list)(?:_|$)/u.test(tool.name)) {
              const key = `${tool.name}:${canonicalArguments(args[1])}`;
              const count = (identicalReads.get(key) ?? 0) + 1;
              identicalReads.set(key, count);
              if (count > policy!.maxIdenticalToolCalls) deny('Identical read request already used; use its previous result or read a different page/file');
            }
            const result = await tool.execute(...args);
            if (tool.name === policy!.terminalToolName && !(result as { isError?: boolean }).isError) { terminalSubmitted = true; terminalAnswer = JSON.stringify(args[1]); }
            return result;
          },
        }));
        context.emit('pi.policy.applied', { ...policy, allowedToolNames: tools.map(tool => tool.name) }, scope);
      }
    } catch (error) {
      return failed(error);
    }
    const transport = this.config.provider === 'mock' ? this.options.stream ?? createMockStream(task) : streamSimple;
    const maxCalls = Math.min(this.config.maxTurns, context.maxModelCalls ?? this.config.maxTurns, policy?.maxModelCalls ?? this.config.maxTurns);
    const hardMaxCalls = Math.min(this.config.maxTurns, context.maxModelCalls ?? this.config.maxTurns);
    let recovery = false;
    let recoveryCallLimit = 0;
    let finalTurnToolCalls = 0;
    const streamFn: StreamFn = async (selectedModel, messages, options) => {
      if (terminalSubmitted) {
        context.emit('pi.policy.terminal_handoff', { toolName: policy?.terminalToolName, outboundRequest: false, modelCall: false, source: 'local-tool-arguments' }, scope);
        const { createAssistantMessageEventStream } = await import('@mariozechner/pi-ai');
        const message = { role: 'assistant' as const, content: [{ type: 'text' as const, text: terminalAnswer }], api: selectedModel.api, provider: selectedModel.provider, model: selectedModel.id, stopReason: 'stop' as const, timestamp: Date.now(), usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
        const completed = createAssistantMessageEventStream(); completed.push({ type: 'done', reason: 'stop', message }); completed.end(); return completed;
      }
      if (options?.signal?.aborted) return failureStream(selectedModel, 'Task cancelled', true);
      const effectiveMaxCalls = recovery ? recoveryCallLimit : maxCalls;
      if (usage.modelCalls >= effectiveMaxCalls) return failureStream(selectedModel, `Model call limit reached (${effectiveMaxCalls})`);
      const modelCallsRemaining = effectiveMaxCalls - usage.modelCalls;
      const toolCallsRemaining = policy?.maxToolCalls === undefined ? undefined : Math.max(0, policy.maxToolCalls - Math.max(guardedToolRequests, usage.toolCalls));
      toolsClosed = recovery || Boolean(policy && ((policy.concludeBeforeLimit && modelCallsRemaining === 1) || toolCallsRemaining === 0));
      if (toolsClosed) finalTurnToolCalls = usage.toolCalls;
      const turnContext = policy ? { ...messages,
        tools: toolsClosed ? messages.tools?.filter(tool => tool.name === policy?.terminalToolName) ?? [] : messages.tools,
        systemPrompt: [messages.systemPrompt,
          `Runtime invocation budget: ${modelCallsRemaining} model calls remain INCLUDING this call; tool requests remaining: ${toolCallsRemaining ?? 'not additionally limited'}.`,
          toolsClosed && policy.terminalToolName ? 'Submit the requested action using the sole terminal tool now. Other tools are unavailable.' : toolsClosed ? 'This is a response-only turn: tools are unavailable. Return a concise final answer in the requested format using observed evidence. If required evidence is missing, explicitly report the insufficiency; never invent tool results or successful verification.' : 'Use necessary tools efficiently. Reuse prior tool results. Preserve enough budget to return the requested final response.',
        ].filter(Boolean).join('\n\n'),
      } : messages;
      if (policy) context.emit('pi.policy.turn', { modelCallsRemaining, toolCallsRemaining: toolCallsRemaining ?? null, responseOnly: toolsClosed }, scope);
      usage.modelCalls += 1;
      const terminalTool = toolsClosed ? policy?.terminalToolName : undefined;
      const forcedTool=!toolsClosed&&usage.modelCalls===1?policy?.firstToolName:undefined;
      const jsonMode = !terminalTool && toolsClosed && this.config.provider === 'ust' && this.options.jsonOnResponseOnlyTurn;
      try {
        return await transport(selectedModel, turnContext, {
          ...options, maxTokens: this.config.maxOutputTokens, temperature: this.config.temperature,
          ...(this.config.thinkingMode === 'disabled' || jsonMode || terminalTool || forcedTool ? {
            onPayload: async (payload: unknown) => {
              const replacement = await options?.onPayload?.(payload, selectedModel);
              const body = replacement === undefined ? payload : replacement;
              if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Provider payload must be an object');
              return { ...body, ...(this.config.thinkingMode === 'disabled' ? { thinking: { type: 'disabled' } } : {}),
                ...(forcedTool||terminalTool ? { tool_choice: { type: 'function', function: { name: forcedTool??terminalTool } } } : {}),
                ...(jsonMode ? { response_format: { type: 'json_object' } } : {}) };
            },
          } : {}),
        });
      } catch (error) {
        return failureStream(selectedModel, cleanError(error));
      }
    };
    const agent = new Agent({
      initialState: { model, systemPrompt: definition.systemPrompt, tools, thinkingLevel: 'off', messages: [] },
      streamFn, getApiKey: () => this.config.apiKey,
    });
    const unsubscribe = agent.subscribe((event) => {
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
        if (this.options.captureMessages) {
          data.toolCallId = event.toolCallId;
          data.args = event.args;
        }
      }
      if ('toolName' in event) data.toolName = event.toolName;
      if (event.type === 'tool_execution_end') {
        data.isError = event.isError;
        if (this.options.captureMessages) {
          data.toolCallId = event.toolCallId;
          data.result = event.result;
        }
      }
      context.emit(`pi.${event.type}`, redact(data, [this.config.apiKey ?? '']) as Record<string, unknown>, scope);
    });

    let stopReason: string | undefined;
    let stop!: () => void;
    const stopped = new Promise<void>((resolve) => { stop = resolve; });
    const cancel = (reason: string) => { stopReason = reason; agent.abort(); stop(); };
    const onAbort = () => cancel('Task cancelled');
    context.signal?.addEventListener('abort', onAbort, { once: true });
    const timeout = setTimeout(() => cancel(`Task timed out after ${this.config.timeoutMs} ms`), this.config.timeoutMs);
    try {
      const sharedIds = Object.keys(context.shared);
      const prompt = `${task.prompt}\n\nTask ID: ${task.id}\nAvailable shared task IDs: ${JSON.stringify(sharedIds)}`;
      const running = agent.prompt(prompt);
      // Recheck after attaching the handler, including cancellation from a trace observer.
      if (context.signal?.aborted) onAbort();
      await Promise.race([running, stopped]);
      if (stopReason) return failed(stopReason);
      const interrupted = agent.state.messages.filter(item => item.role === 'assistant').at(-1);
      const interruption = agent.state.error ?? interrupted?.errorMessage;
      const recoveryEvidence = toolsClosed && interruption === 'terminated'
        ? this.options.recoverResponseOnlyError?.(definition, task, interruption) : undefined;
      if (toolsClosed && !policy?.terminalToolName && interruption === 'terminated'
          && interrupted?.stopReason === 'error' && usage.toolCalls === finalTurnToolCalls
          && !context.signal?.aborted && usage.modelCalls < hardMaxCalls
          && recoveryEvidence && (!Array.isArray(recoveryEvidence) || recoveryEvidence.length > 0)) {
        recovery = true;
        recoveryCallLimit = usage.modelCalls + 1;
        agent.setTools([]);
        agent.replaceMessages(agent.state.messages.filter(message => message !== interrupted));
        context.emit('pi.response_only.recovery', { reason: 'terminated', attempt: 1, replayTools: false,
          evidenceReceiptIds: Array.isArray(recoveryEvidence) ? recoveryEvidence : [] }, scope);
        if (stopReason || context.signal?.aborted) return failed(stopReason ?? 'Task cancelled');
        await Promise.race([agent.prompt('The response-only decision was interrupted. Return the requested final decision using only the observed evidence already in this conversation. Tools are unavailable. Do not infer a successful check from missing evidence.'), stopped]);
        if (stopReason) return failed(stopReason);
      }
      const last = agent.state.messages.filter((item) => item.role === 'assistant').at(-1);
      if (agent.state.error || !last || last.stopReason === 'error' || last.stopReason === 'aborted') {
        return failed(agent.state.error ?? last?.errorMessage ?? 'Agent produced no successful response');
      }
      if (last.stopReason === 'length') return failed('Model output token limit reached before completion');
      const answer = last.content.filter((part) => part.type === 'text').map((part) => part.text).join('\n');
      if (!answer.trim()) return failed('Agent produced no text answer');
      return { ...scope, status: 'success', answer, elapsedMs: Date.now() - started, usage };
    } catch (error) {
      return failed(error);
    } finally {
      clearTimeout(timeout);
      context.signal?.removeEventListener('abort', onAbort);
      unsubscribe();
      agent.abort();
    }
  }
}
