import { Agent, type AgentTool, type StreamFn } from '@mariozechner/pi-agent-core';
import { streamSimple, type Model } from '@mariozechner/pi-ai';
import { Type } from '@sinclair/typebox';
import {
  emptyUsage, type AgentDefinition, type AgentRuntime, type RuntimeConfig,
  type RuntimeContext, type Task, type TaskResult,
} from '../core/contracts.js';
import { createMockStream, failureStream } from './mock-stream.js';
import { redact } from '../trace.js';
import { hkgaiEndpoint, hkgaiModel, hkgaiPayload } from './hkgai.js';

export interface PiRuntimeOptions {
  /** Create additional Pi tools for each task, with isolated closure state when needed. */
  createTools?: (agent: AgentDefinition, task: Task, context: RuntimeContext) => AgentTool[];
  /** Include redacted message bodies and tool inputs/outputs in the existing Pi events. */
  captureMessages?: boolean;
  /** Offline fixture transport only. It cannot override the configured live provider. */
  stream?: StreamFn;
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
      tools.push(...additionalTools);
    } catch (error) {
      return failed(error);
    }
    const transport = this.config.provider === 'mock' ? this.options.stream ?? createMockStream(task) : streamSimple;
    const maxCalls = Math.min(this.config.maxTurns, context.maxModelCalls ?? this.config.maxTurns);
    const streamFn: StreamFn = async (selectedModel, messages, options) => {
      if (options?.signal?.aborted) return failureStream(selectedModel, 'Task cancelled', true);
      if (usage.modelCalls >= maxCalls) return failureStream(selectedModel, `Model call limit reached (${maxCalls})`);
      usage.modelCalls += 1;
      try {
        const finalText = context.textOnlyFinalCall && usage.modelCalls === maxCalls;
        const request = finalText
          ? { ...messages, systemPrompt: (messages.systemPrompt ?? '') + '\nFinal call for this role. Return the requested text or JSON now. State unfinished work accurately.' }
          : messages;
        return await transport(selectedModel, request, {
          ...options,
          ...(model.baseUrl === hkgaiEndpoint && model.id === hkgaiModel ? {onPayload: hkgaiPayload} : {}),
          ...(finalText ? { toolChoice: 'none' as const } : {}), maxTokens: this.config.maxOutputTokens, temperature: this.config.temperature,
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
