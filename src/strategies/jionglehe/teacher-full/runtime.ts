import { Value } from '@sinclair/typebox/value';
import { Type } from '@sinclair/typebox';
import { parseTeacherWorkReply } from './adapter.js';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentTool, StreamFn } from '@mariozechner/pi-agent-core';
import type { RuntimeConfig } from '../../../core/contracts.js';
import { PiRuntime } from '../../../runtime/pi-runtime.js';
import { redact } from '../../../trace.js';
import type { AgentSandbox } from './sandbox.js';
import { createSandboxTools } from './sandbox-tools.js';
import type { ResearchBroker } from './research.js';
import type { BrowserBroker } from './browser.js';
import type { ArtifactFile } from '../../../scenarios/workspace.js';
import { TeacherToolDrain, drainTeacherTools } from './tool-drain.js';

export interface TeacherRequest {
  mode: 'plan' | 'work' | 'review' | 'help';
  stageId: string;
  order?: { id: string; owner: string };
  repair?: { error: string; previousReply: string };
  acceptedDelivery?: { orderId: string; artifacts: (ArtifactFile & {owner?:string;version?:number;publicationId?:string})[] };
}
export interface AgentToolReceipt {
  id: string; agentId: string; taskId: string; stageId: string;
  orderId?: string; mode: TeacherRequest['mode']; toolName: string;
  arguments: unknown; result?: unknown; error?: string; observedAt: string;
  parentToolCallId?: string;
  publishedBefore?: readonly ArtifactFile[];
  privateFilesBefore?: readonly ArtifactFile[];
  contextWarning?: string;
}
export class AgentToolEvidence {
  private readonly receipts: AgentToolReceipt[] = [];
  constructor(private readonly directory: string, private readonly secrets: readonly string[] = []) {}
  records(): AgentToolReceipt[] { return structuredClone(this.receipts); }
  get(id: string): AgentToolReceipt | undefined {
    const value = this.receipts.find(receipt => receipt.id === id);
    return value ? structuredClone(value) : undefined;
  }
  add(value: Omit<AgentToolReceipt, 'id' | 'observedAt'>): AgentToolReceipt {
    const receipt = redact({ ...value, id: 'tool-' + randomUUID(), observedAt: new Date().toISOString() }, [...this.secrets]) as AgentToolReceipt;
    mkdirSync(this.directory, { recursive: true });
    writeFileSync(join(this.directory, receipt.id + '.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
    this.receipts.push(receipt);
    return structuredClone(receipt);
  }
}
export interface TeacherRuntimeTools {
  sandboxes: ReadonlyMap<string, AgentSandbox>;
  research: ResearchBroker;
  browser: BrowserBroker;
  collaboration: { tools(agentId: string): AgentTool[]; view?(agentId: string): { artifacts: readonly (ArtifactFile & {owner?:string;version?:number;publicationId?:string})[] } };
  evidence: AgentToolEvidence;
  delivery?: { tools(agentId: string, scope: { stageId: string; taskId: string; orderId: string }): AgentTool[] };
  drainErrorFile?: string;
  requirePeerAcceptedDelivery?: boolean;
}
function requestFrom(prompt: string, agentId: string): TeacherRequest {
  const encoded = /(?:^|\n)TEACHER_FULL_REQUEST\n([^\n]+)\nEND_TEACHER_FULL_REQUEST(?:\n|$)/u.exec(prompt)?.[1];
  if (!encoded) throw new Error('Full teacher runtime requires a controller request');
  const request = JSON.parse(encoded) as TeacherRequest;
  if (!['plan', 'work', 'review', 'help'].includes(request.mode) || !['task-1', 'task-2'].includes(request.stageId)
      || (request.mode !== 'plan' && (!request.order || typeof request.order.id !== 'string'
        || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/u.test(request.order.id)))
      || (request.mode === 'work' && (!request.order || request.order.owner !== agentId))) {
    throw new Error('Full teacher request has an invalid mode, stage or work owner');
  }
  return request;
}
function permitted(request: TeacherRequest, tools: readonly AgentTool[]): string[] {
  if (request.mode === 'plan') return tools.filter(tool =>
    ['list_team_artifacts', 'read_messages', 'memory_get', 'memory_read'].includes(tool.name)).map(tool => tool.name);
  if(request.acceptedDelivery) return ['request_github_delivery','submit_work'];
  if (request.mode === 'work') return [...tools.map(tool => tool.name), ...(!request.repair ? ['submit_work'] : [])];
  return tools.filter(tool => !['publish_artifacts', 'handover_artifact', 'sandbox_git_commit', 'request_github_delivery'].includes(tool.name)).map(tool => tool.name);
}

/** Tool receipts are generated only after a system Agent actually invokes a Pi tool. */
export function createTeacherFullRuntime(config: RuntimeConfig, dependencies: TeacherRuntimeTools, stream?: StreamFn): PiRuntime {
  const drain = new TeacherToolDrain({ ...(dependencies.drainErrorFile ? { errorFile: dependencies.drainErrorFile } : {}) });
  const buildTools = (agentId: string, request: TeacherRequest, taskId: string) => {
    const sandbox = dependencies.sandboxes.get(agentId);
    if (!sandbox) throw new Error('Private execution sandbox has not been initialized for this Agent');
    return [...createSandboxTools(sandbox), ...dependencies.research.tools(agentId),
      ...dependencies.browser.tools(agentId), ...dependencies.collaboration.tools(agentId),
      ...(request.mode === 'work' && request.order ? dependencies.delivery?.tools(agentId, {
        stageId: request.stageId, taskId, orderId: request.order.id }) ?? [] : [])];
  };
  const runtime = new PiRuntime(config, {
    captureMessages: true,
    jsonOnResponseOnlyTurn: config.provider === 'ust' && Boolean(config.baseUrl && new URL(config.baseUrl).hostname === 'api.deepseek.com'),
    policyForTask: (agent, task) => {
      const request = requestFrom(task.prompt, agent.id);
      const nativeTerminal = config.provider === 'ust' && config.thinkingMode === 'disabled' && Boolean(config.baseUrl && new URL(config.baseUrl).hostname === 'api.deepseek.com') && request.mode === 'work';
      const planOrRepair = config.provider === 'ust' && (request.mode === 'plan' || request.repair !== undefined);
      return { ...(nativeTerminal ? { terminalToolName: 'submit_work' } : {}), allowedToolNames: planOrRepair ? nativeTerminal ? ['submit_work'] : [] : permitted(request, buildTools(agent.id, request, task.id)).filter(name=>!dependencies.requirePeerAcceptedDelivery || Boolean(request.acceptedDelivery) || !['request_github_delivery','sandbox_git_commit'].includes(name)),
        maxModelCalls: planOrRepair ? 1 : request.mode === 'plan' ? 2 : request.mode === 'review' ? 3 : 6, maxToolCalls: 30,
        maxIdenticalToolCalls: 2, concludeBeforeLimit: true };
    },
    createTools: (agent, task) => {
      const request = requestFrom(task.prompt, agent.id);
      let submitted = false;
      const fields = { summary: Type.String({ minLength: 1, maxLength: 12000 }), evidence: Type.Array(Type.String({ minLength: 1 }), { maxItems: 24 }) };
      const variants = [
        Type.Object({ action: Type.Literal('done'), ...fields, lesson: Type.Optional(Type.String()) }, { additionalProperties: false }),
        Type.Object({ action: Type.Literal('continue'), ...fields }, { additionalProperties: false }),
        Type.Object({ action: Type.Literal('help'), ...fields, to: Type.String(), question: Type.String() }, { additionalProperties: false }),
        Type.Object({ action: Type.Literal('human'), ...fields, question: Type.String() }, { additionalProperties: false }),
        Type.Object({ action: Type.Literal('replan'), ...fields, reason: Type.String() }, { additionalProperties: false }),
        Type.Object({ action: Type.Literal('context'), ...fields, query: Type.String() }, { additionalProperties: false }),
      ];
      const paths = Type.Array(Type.String({ minLength: 1, maxLength: 1000 }), { minItems: 1, maxItems: 200 });
      const submissionSchema = Type.Object({ workAction: Type.Union(variants), publishPaths: Type.Optional(paths),
        githubDelivery: Type.Optional(Type.Object({ paths, message: Type.String({ minLength: 1, maxLength: 4000 }) }, { additionalProperties: false })) }, { additionalProperties: false });
      let wrapped: AgentTool[];
      let parentToolCallId: string | undefined;
      const submission: AgentTool = {
        name: 'submit_work', label: 'Submit structured work action',
        description: 'Submit your actual work action once, after all necessary tools. This records your action, not task acceptance. No further tools are permitted after submission.',
        parameters: submissionSchema,
        execute: async (id, args, signal, onUpdate) => {
          if (!Value.Check(submissionSchema, args)) throw new Error('Invalid structured submission request');
          const selected = args as { workAction: unknown; publishPaths?: string[]; githubDelivery?: { paths: string[]; message: string } };
          const workAction = parseTeacherWorkReply(JSON.stringify((args as { workAction: unknown }).workAction), [...dependencies.sandboxes.keys()]);
          if (workAction.evidence.length > 24) throw new Error('Work action evidence exceeds 24 entries');
          const operations = [
            ...(selected.publishPaths ? [{ name: 'publish_artifacts', args: { paths: selected.publishPaths } }] : []),
            ...(selected.githubDelivery ? [{ name: 'request_github_delivery', args: selected.githubDelivery }] : []),
          ];
          for (const operation of operations) if (!wrapped.some(tool => tool.name === operation.name)) throw new Error('Requested submission tool is unavailable: ' + operation.name);
          parentToolCallId = id;
          try {
            for (const operation of operations) {
              signal?.throwIfAborted();
              const result = await wrapped.find(tool => tool.name === operation.name)!.execute(id + ':' + operation.name, operation.args, signal, onUpdate);
              if ((result as { isError?: boolean }).isError) throw new Error('Submission operation failed: ' + operation.name);
            }
          } finally { parentToolCallId = undefined; }
          signal?.throwIfAborted();
          submitted = true;
          return { content: [{ type: 'text', text: 'Structured work action recorded. Return the same action as JSON.' }], details: { workAction } };
        },
      };
      wrapped = [...buildTools(agent.id, request, task.id), ...(request.mode === 'work' ? [submission] : [])].map(tool => ({
        ...tool,
        execute: async (id, args, signal, onUpdate) => drain.track({ agentId: agent.id, taskId: task.id, toolName: tool.name }, async () => {
          const scope: Omit<AgentToolReceipt, 'id' | 'observedAt'> = {
            agentId: agent.id, taskId: task.id, stageId: request.stageId, mode: request.mode,
            ...(request.order ? { orderId: request.order.id } : {}), toolName: tool.name, arguments: args, ...(parentToolCallId ? { parentToolCallId } : {}) };
          try {
            signal?.throwIfAborted();
            if(request.acceptedDelivery && !['request_github_delivery','submit_work'].includes(tool.name)) throw new Error('Accepted delivery permits only queueing and structured submission');
            if(tool.name==='sandbox_git_commit' && dependencies.requirePeerAcceptedDelivery) throw new Error('Controlled delivery requires the peer-accepted queue');
            if(tool.name==='request_github_delivery' && dependencies.requirePeerAcceptedDelivery){
              const accepted=request.acceptedDelivery;
              if(!accepted || request.mode!=='work' || request.order?.owner!==agent.id || accepted.orderId!==request.order.id) throw new Error('Git delivery requires this owner’s peer-accepted version');
              const paths=(args as {paths?:unknown}).paths;
              if(!Array.isArray(paths)||!paths.length||paths.some(path=>typeof path!=='string'||!accepted.artifacts.some(file=>file.path===path))) throw new Error('Delivery paths must be explicitly peer-accepted');
              const current=dependencies.collaboration.view?.(agent.id).artifacts??[];
              if(paths.some(path=>!accepted.artifacts.some(file=>file.path===path&&current.some(now=>now.path===file.path&&now.sha256===file.sha256&&now.bytes===file.bytes&&(!file.publicationId||now.publicationId===file.publicationId&&now.version===file.version&&now.owner===file.owner))))) throw new Error('Peer-accepted delivery version is stale');
            }
            if (submitted) throw new Error('Work action already submitted; further tool execution is closed');
            const published = dependencies.collaboration.view?.(agent.id).artifacts;
            if (published) scope.publishedBefore = structuredClone(published);
            if (['sandbox_exec', 'sandbox_start_service', 'browser_run'].includes(tool.name)) {
              try { scope.privateFilesBefore = await dependencies.sandboxes.get(agent.id)!.listFiles(signal); }
              catch (cause) {
                signal?.throwIfAborted();
                scope.contextWarning = 'Private source inventory unavailable: ' + String(cause).slice(0, 300);
              }
            }
            const result = await tool.execute(id, args, signal, onUpdate);
            signal?.throwIfAborted();
            const receipt = dependencies.evidence.add({ ...scope, result });
            return { ...result, content: [...result.content, { type: 'text' as const,
              text: `System Agent execution evidence receipt: ${receipt.id}. Reference as receipt:${receipt.id}.` }] };
          } catch (cause) {
            dependencies.evidence.add({ ...scope, error: cause instanceof Error ? cause.message : String(cause) });
            throw cause;
          }
        }),
      }));
      return wrapped;
    },
    ...(stream ? { stream } : {}),
  });
  const execute = runtime.execute.bind(runtime);
  runtime.execute = (agent, task, context) => drainTeacherTools(drain, { agentId: agent.id, taskId: task.id }, () => execute(agent, task, context));
  return runtime;
}
