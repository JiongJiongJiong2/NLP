import { Agent, type AgentTool, type StreamFn } from '@mariozechner/pi-agent-core';
import { type Model, type AssistantMessage, type Context } from '@mariozechner/pi-ai';
import { Type } from '@sinclair/typebox';
import { isDeepStrictEqual } from 'node:util';
import {
  emptyUsage, type AgentDefinition, type AgentRuntime, type RuntimeConfig,
  type RuntimeContext, type Task, type TaskResult,
} from '../core/contracts.js';
import { createMockStream, failureStream } from './mock-stream.js';
import { integrityStream } from './integrity-stream.js';
import { wireStream } from './wire-stream.js';
import type { ArtifactAuthority, ArtifactReceipt, WorkUnitAuthority, WorkUnitReceipt } from '../core/contracts.js';
import { createHash } from 'node:crypto';
import { ToolDiagnostics, argumentSummary, schemaDiagnostic, executionCode, type ToolDiagnostic, type ToolRecoveryConfig } from './tool-diagnostics.js';

export interface PiRuntimeOptions {
  captureMessages?: boolean;
  /** Default true. Pure decision phases may supply no built-in tools. */
  includeBuiltInTools?: boolean;
  /** Create additional Pi tools for each task, with isolated closure state when needed. */
  createTools?: (agent: AgentDefinition, task: Task, context: RuntimeContext) => AgentTool[];
  /** Offline integration fixtures only. Never overrides a live provider. */
  createMockStream?: (agent: AgentDefinition, task: Task) => StreamFn;
  artifactAuthority?: ArtifactAuthority;
  getCompletion?: () => ArtifactReceipt | undefined;
  workUnitAuthority?: WorkUnitAuthority;
  getWorkUnitCompletion?: () => { receipt: WorkUnitReceipt; answer: string } | undefined;
  resourceMessages?: boolean;
  toolRecovery?: ToolRecoveryConfig;
  getArtifactVersion?: () => string;
  onToolDiagnostic?: (diagnostic: ToolDiagnostic) => void;
  beforeModelCall?: () => void;
  requestResourceMessage?: () => string;
  prepareMessages?: (messages: Context['messages']) => Context['messages'];
  requestTimeoutMs?: number;
  /** Opt-in audit of the serialized compatible request body; excludes URL/auth headers. Does not mutate transport. */
  onWireRequest?: (request: { logicalCall: number; body: string }) => void;
}

export class PiRuntime implements AgentRuntime {
  constructor(private readonly config: RuntimeConfig, private readonly options: PiRuntimeOptions = {}) {}

  async execute(definition: AgentDefinition, task: Task, context: RuntimeContext): Promise<TaskResult> {
    const started = Date.now();
    const usage = emptyUsage();
    const scope = { taskId: task.id, agentId: definition.id };
    let request: { index: number; started: number; firstUpdateMs: number | null; tokens: { input: number; output: number; total: number } } | undefined;
    const permissions = new Map<string, { allowed: boolean; name: string; args: unknown }>();
    const toolDenied = new Set<string>();
    const diagnostics = new ToolDiagnostics(this.options.toolRecovery);
    const facts = new Map<string, ToolDiagnostic>();
    const record = (d: ToolDiagnostic) => {
      if (diagnostics.has(d)) return d;
      const recorded = diagnostics.record(d);
      if (recorded !== d) return recorded;
      context.emit('pi.tool_diagnostic', recorded as unknown as Record<string, unknown>, scope);
      this.options.onToolDiagnostic?.(recorded); return recorded;
    };
    const accountTokens = (reported: AssistantMessage['usage']) => {
      if (!request) return;
      const input = Math.max(request.tokens.input, reported.input + reported.cacheRead + reported.cacheWrite);
      const output = Math.max(request.tokens.output, reported.output); const total = Math.max(request.tokens.total, reported.totalTokens);
      const delta = { input: input - request.tokens.input, output: output - request.tokens.output, total: total - request.tokens.total };
      usage.inputTokens += delta.input; usage.outputTokens += delta.output; usage.totalTokens += delta.total;
      context.budget?.recordTokens(delta.input, delta.output, delta.total); request.tokens = { input, output, total };
    };
    const cleanError = (value: unknown): string => {
      let text = value instanceof Error ? value.message : String(value);
      if (this.config.apiKey) text = text.split(this.config.apiKey).join('[REDACTED]');
      return text.slice(0, 2000);
    };
    const failed = (error: unknown): TaskResult => ({
      ...scope, status: 'failed', answer: '', error: cleanError(error), elapsedMs: Date.now() - started, usage,
      ...(task.outputKind === 'artifact' ? { execution: { status: context.signal?.aborted ? 'cancelled' as const : 'failed' as const, reason: cleanError(error) } } : {}),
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
    const tools: AgentTool[] = this.options.includeBuiltInTools === false ? [] : [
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
      for (const [index, tool] of tools.entries()) {
        const execute = tool.execute.bind(tool);
        tools[index] = { ...tool, execute: async (id, params, signal, update) => {
          const proof = permissions.get(id);
          const fact = facts.get(id)!;
          try {
            if (signal?.aborted) throw new Error('Tool cancelled before side effect');
            if (toolDenied.has(id)) throw new Error('Root tool budget exhausted');
            if (completion()||unitCompletion()) throw new Error('Work unit already completed');
            if (!proof?.allowed || proof.name !== tool.name || !isDeepStrictEqual(proof.args, params)) throw new Error(fact?.message ?? 'Tool parameters lack a complete, normally ended response');
            if (diagnostics.exhausted) throw new Error('tool_recovery_exhausted');
            fact.executed = true;
            const result = await execute(id, params, signal, update);
            fact.stage = 'completed'; fact.code = 'OK'; fact.message = 'Tool completed';
            fact.fileChanged = fact.version !== (this.options.getArtifactVersion?.() ?? null); record(fact);
            return result;
          } catch (error) {
            if (fact) { if (fact.code === 'OK') { fact.code = executionCode(cleanError(error)); fact.stage = 'execution'; fact.message = cleanError(error); }
              record(fact); }
            throw new Error(fact ? JSON.stringify({ code: fact.code, missingFields: fact.missingFields, paths: fact.paths, message: fact.message }) : cleanError(error));
          }
        } };
      }
    } catch (error) {
      return failed(error);
    }
    const transport = this.config.provider === 'mock'
      ? this.options.createMockStream?.(definition, task) ?? createMockStream(task)
      : undefined;
    const maxCalls = Math.min(this.config.maxTurns, context.maxModelCalls ?? this.config.maxTurns);
    const streamFn: StreamFn = async (selectedModel, messages, options) => {
      if (completion()) { cancel('Service artifact committed'); return failureStream(selectedModel, 'Artifact committed; no further model request', true); }
      if (unitCompletion()) { cancel('Service work unit completed'); return failureStream(selectedModel,'Work unit completed; no further model request',true); }
      if (diagnostics.exhausted) return failureStream(selectedModel, 'tool_recovery_exhausted');
      if (toolDenied.size) return failureStream(selectedModel, 'Root tool budget exhausted');
      if (options?.signal?.aborted) return failureStream(selectedModel, 'Task cancelled', true);
      if (usage.modelCalls >= maxCalls) return failureStream(selectedModel, `Model call limit reached (${maxCalls})`);
      try { this.options.beforeModelCall?.(); context.budget?.consumeModelCall(); } catch (error) { return failureStream(selectedModel, cleanError(error)); }
      usage.modelCalls += 1; permissions.clear(); toolDenied.clear();
      request = { index: usage.modelCalls, started: performance.now(), firstUpdateMs: null, tokens: { input: 0, output: 0, total: 0 } };
      context.emit('pi.model_request.started', { logicalCall: request.index, maxOutputTokens: this.config.maxOutputTokens, transport: this.config.provider === 'mock' ? 'mock' : 'compatible-sse-v2' }, scope);
      try {
        const additions = [this.options.requestResourceMessage?.(), this.options.resourceMessages && context.budget ? `Actual shared root resources (this request already charged): ${JSON.stringify(context.budget.snapshot())}. Actual work-unit limits: ${JSON.stringify({ remainingModelCallsAfterThisRequest: maxCalls - usage.modelCalls, responseOutputTokens: this.config.maxOutputTokens, remainingWallMs: Math.max(0,this.config.timeoutMs-(Date.now()-started)) })}. Tool actions requested in this response still consume tools; no extra prose is needed after service submission.` : '',
          diagnostics.recent.length ? `Structured tool recovery: ${JSON.stringify(diagnostics.feedback())}` : ''].filter(Boolean);
        const liveContext = { ...messages,
          messages: this.options.prepareMessages?.(messages.messages) ?? messages.messages,
          systemPrompt: additions.length ? `${messages.systemPrompt ?? ''}\n${additions.join('\n')}` : messages.systemPrompt };
        const logicalCall=usage.modelCalls;
        const selectedTransport=transport??wireStream(accountTokens,(type,data)=>context.emit(type,{logicalCall,...data},scope),this.config,
          body=>this.options.onWireRequest?.({logicalCall,body}),this.options.requestTimeoutMs);
        const response = await selectedTransport(selectedModel, liveContext, {
          ...options, maxTokens: this.config.maxOutputTokens, temperature: this.config.temperature,
        });
        return integrityStream(response, { mock: this.config.provider === 'mock', model: selectedModel, signal: options?.signal,
          emit: (type, data) => context.emit(type, data, scope),
          authorize: (id, allowed, name, args, evidence) => {
            // Pi lifecycle notifications can lag execution. Reserve requested tools
            // here, before its loop can enter ANY tool in the completed response.
            let denialReason: string | null = null;
            const tool = tools.find(t => t.name === name);
            const schema = allowed && tool ? schemaDiagnostic(tool,args) : null;
            const fact: ToolDiagnostic = { taskId: task.id, workUnitId: task.id, actor: definition.id, logicalCall: usage.modelCalls,
              toolCallId: id, toolName: name, stage: !allowed ? 'wire' : 'schema',
              code: options?.signal?.aborted ? 'TOOL_CANCELLED' : !allowed ? 'WIRE_ARGUMENTS_INVALID' : !tool ? 'TOOL_UNKNOWN' : !schema?.valid ? 'TOOL_SCHEMA_INVALID' : 'OK',
              arguments: { ...argumentSummary(args), bytes: evidence.rawBytes, sha256: evidence.rawSha256 },
              paths: schema?.paths ?? [], missingFields: schema?.missingFields ?? [], version: this.options.getArtifactVersion?.() ?? null,
              message: !allowed ? 'Raw arguments are incomplete or response did not end normally; use smaller complete JSON.' : !tool ? 'Tool is not registered' : !schema?.valid ? `Correct schema fields: ${schema?.missingFields.join(', ')}; read the current hash and use short complete edits.` : 'Authorized request',
              jsonComplete: evidence.jsonComplete, schemaValid: schema?.valid ?? null, budgetAuthorized: true, executed: false, fileChanged: false, repeatCount: 0 };
            try { context.budget?.consumeTool(); } catch (error) { allowed = false; toolDenied.add(id); denialReason = cleanError(error); fact.budgetAuthorized = false;
              if (fact.code==='OK') {fact.code='TOOL_BUDGET_DENIED';fact.stage='budget';fact.message=denialReason;} }
            allowed = allowed && fact.code==='OK'; facts.set(id,fact);
            if (!allowed) record(fact);
            permissions.set(id, { allowed, name, args: structuredClone(args) });
            if (context.budget) context.emit('pi.tool_request.reserved', { toolCallId: id, toolName: name, allowed, denialReason, resources: context.budget.snapshot() }, scope);
            return allowed;
          } });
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
      if (event.type === 'message_update') {
        if (request && request.firstUpdateMs === null) {
          request.firstUpdateMs = performance.now() - request.started;
          context.emit('pi.model_request.first_update', { logicalCall: request.index, elapsedMs: request.firstUpdateMs,
            updateType: event.assistantMessageEvent.type }, scope);
        }
        return;
      }
      if (event.type === 'message_start' || event.type === 'message_end') {
        data.role = event.message.role;
        if (event.type === 'message_end' && this.options.captureMessages && event.message.role !== 'assistant') {
          data.message = event.message;
        }
        if (event.type === 'message_end' && event.message.role === 'assistant') {
          accountTokens(event.message.usage);
          if (request) {
            context.emit('pi.model_request.completed', { logicalCall: request.index, elapsedMs: performance.now() - request.started,
              firstUpdateMs: request.firstUpdateMs, stopReason: event.message.stopReason }, scope);
            request = undefined;
          }
          data.stopReason = event.message.stopReason;
          data.totalTokens = event.message.usage.totalTokens;
        }
      }
      if (event.type === 'tool_execution_start') {
        usage.toolCalls += 1;
        if (this.options.captureMessages) data.args = event.args;
      }
      if ('toolName' in event) data.toolName = event.toolName;
      if ('toolCallId' in event) data.toolCallId = event.toolCallId;
      if (event.type === 'tool_execution_end') { data.isError = event.isError;
        if (this.options.captureMessages) data.result = event.result;
        const fact = facts.get(event.toolCallId); if (fact) {
          if(event.isError && !fact.executed && fact.code==='OK') {
            fact.stage='schema';fact.code='TOOL_SCHEMA_INVALID';fact.schemaValid=false;
            fact.message=cleanError(event.result.content.filter((c:{type:string})=>c.type==='text').map((c:{text:string})=>c.text).join('\n').split('Received arguments:')[0]).slice(0,600);
          }
          record(fact); data.diagnosticCode = fact.code; }
      }
      context.emit(`pi.${event.type}`, data, scope);
      if (event.type === 'tool_execution_end' && completion()) cancel('Service artifact committed');
      else if(event.type==='tool_execution_end'&&unitCompletion())cancel('Service work unit completed');
    });

    const completion = () => {
      const receipt = this.options.getCompletion?.();
      return receipt && receipt.workUnitId === task.id && this.options.artifactAuthority?.verify(receipt, { rootTaskId: task.rootTaskId ?? task.id, actor: definition.id }) ? receipt : undefined;
    };
    const unitCompletion=()=>{
      if(task.outputKind==='artifact')return undefined;
      const value=this.options.getWorkUnitCompletion?.();
      return value&&value.receipt.payloadHash===createHash('sha256').update(value.answer).digest('hex')
        &&this.options.workUnitAuthority?.verifyWorkUnit(value.receipt,{rootTaskId:task.rootTaskId??task.id,workUnitId:task.id,actor:definition.id})?value:undefined;
    };

    let stopReason: string | undefined;
    let stop!: () => void;
    const stopped = new Promise<void>((resolve) => { stop = resolve; });
    const cancel = (reason: string) => {
      stopReason = reason;
      if (request) {
        context.emit('pi.model_request.interrupted', { logicalCall: request.index, elapsedMs: performance.now() - request.started,
          firstUpdateMs: request.firstUpdateMs, reason }, scope);
        request = undefined;
      }
      agent.abort(); stop();
    };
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
      const receipt = completion();
      if (receipt) return { ...scope, status: 'success', answer: '', elapsedMs: Date.now() - started, usage,
        artifact: receipt, completedBy: 'artifact_service', execution: { status: context.signal?.aborted ? 'cancelled' : 'artifact_terminated', reason: stopReason } };
      const unit=unitCompletion();
      if(unit)return{...scope,status:'success',answer:unit.answer,elapsedMs:Date.now()-started,usage,completedBy:'work_unit_service',workUnit:unit.receipt};
      if (diagnostics.exhausted) return failed('tool_recovery_exhausted');
      if (stopReason) return failed(stopReason);
      const last = agent.state.messages.filter((item) => item.role === 'assistant').at(-1);
      if (agent.state.error || !last || last.stopReason === 'error' || last.stopReason === 'aborted') {
        return failed(agent.state.error ?? last?.errorMessage ?? 'Agent produced no successful response');
      }
      if (last.stopReason === 'length') return failed('Model output token limit reached before completion');
      if (task.outputKind === 'artifact') return failed('Artifact task ended without a service-issued submission receipt');
      const answer = last.content.filter((part) => part.type === 'text').map((part) => part.text).join('\n');
      if (!answer.trim()) return failed('Agent produced no text answer');
      return { ...scope, status: 'success', answer, elapsedMs: Date.now() - started, usage };
    } catch (error) {
      return failed(error);
    } finally {
      clearTimeout(timeout);
      for(const fact of facts.values()) if(!diagnostics.has(fact)) {
        fact.stage='execution';fact.code=completion()||unitCompletion()?'WORK_UNIT_ALREADY_COMPLETED':context.signal?.aborted?'TOOL_CANCELLED':'TOOL_NOT_EXECUTED';
        fact.message='Request did not enter the tool implementation';record(fact);
      }
      context.signal?.removeEventListener('abort', onAbort);
      unsubscribe();
      agent.abort();
    }
  }
}
