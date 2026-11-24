import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { createAssistantMessageEventStream } from '@mariozechner/pi-ai';
import type { AgentDefinition, AgentRuntime, RunConfig, RuntimeContext, Task } from '../../src/core/contracts.js';
import { runCollaboration } from '../../src/collaboration/engine.js';
import { TraceRecorder } from '../../src/trace.js';
import type { ScenarioAdapter, SessionOptions, StageContext } from '../../src/scenarios/contracts.js';

interface Grant {
  runtime: AgentRuntime; agent: AgentDefinition; task: Task; context: RuntimeContext;
  used: boolean; humanTool?: AgentTool;
}

/** Actual Pi calls are entered only by the public platform's execute gateway. */
export function createScenarioIntegration(config: RunConfig, stageCount: number) {
  let current: StageContext | undefined, grant: Grant | undefined;
  let calls = 0, invocations = 0, stagesStarted = 0;
  const aliases: { memberTaskId: string; platformTaskId: string; agentId: string }[] = [];
  const runtimeFactory: NonNullable<SessionOptions['runtimeFactory']> = (tools) => ({
    async execute(agent, task, context) {
      const active = grant;
      if (!active || active.used || agent.id !== active.agent.id) throw new Error('Missing or invalid member execution grant');
      active.used = true; active.humanTool = tools.find((tool) => tool.name === 'ask_human'); invocations++;
      const result = await active.runtime.execute(agent, { ...active.task, prompt: task.prompt }, {
        ...active.context,
        shared: Object.freeze(Object.assign(Object.create(null), context.shared, active.context.shared)),
        signal: AbortSignal.any([...(context.signal ? [context.signal] : []), ...(active.context.signal ? [active.context.signal] : [])]),
        maxModelCalls: Math.min(context.maxModelCalls ?? config.maxModelCalls, active.context.maxModelCalls ?? config.maxModelCalls),
        emit: (type, data, scope) => context.emit(type, { ...data, memberTaskId: active.task.id }, { ...scope, taskId: task.id, agentId: agent.id }),
      });
      calls += result.usage.modelCalls;
      aliases.push({ memberTaskId: active.task.id, platformTaskId: task.id, agentId: agent.id });
      return { ...result, taskId: task.id, agentId: agent.id };
    },
  });
  const adapter: ScenarioAdapter = {
    id: 'soleil-shared-engine',
    async runStage(context) {
      if (current) throw new Error('Concurrent stages are unsupported');
      current = context;
      const stageConfig = structuredClone(config);
      // Same fair partition as the existing multi-root planner, without reading future stage prompts.
      const remainingStages = stageCount - stagesStarted++;
      stageConfig.maxModelCalls = Math.max(1, Math.floor((config.maxModelCalls - calls) / remainingStages));
      stageConfig.maxTasks = Math.max(1, config.maxTasks - invocations);
      stageConfig.agents = structuredClone([...context.agents]);
      const dispatcher = stageConfig.agents[0]!;
      const directory = join(dirname(context.workspace.root), 'member', context.stage.id);
      mkdirSync(directory, { recursive: true });
      const trace = new TraceRecorder(`member-${context.stage.id}`, directory, [config.runtime.apiKey ?? '']);
      trace.writeJson('config.json', stageConfig);
      try {
        const { report, boards } = await runCollaboration(stageConfig, [{ id: context.stage.id, prompt: context.stage.prompt }], {
          dispatcher, workspaceRoot: context.workspace.root, runDirectory: trace.directory, runId: `member-${context.stage.id}`,
          emit: trace.emit, signal: context.signal, captureMessages: true,
          history: context.history.map((message) => ({ id: `public-${message.sequence}`, taskId: message.stageId, authorId: message.agentId ?? message.role, text: message.text, kind: ['requester', 'human'].includes(message.role) ? 'human' : 'agent' })),
          askHuman: async ({ text }, signal) => {
            if (!grant?.humanTool) throw new Error('Public human gateway is unavailable');
            const result = await grant.humanTool.execute(`member-human-${Date.now()}`, { question: text }, signal);
            const content = result.content.find((item) => item.type === 'text');
            if (content?.type !== 'text') throw new Error('Public human gateway returned no reply');
            const reply = JSON.parse(content.text).reply as unknown;
            if (typeof reply !== 'string') throw new Error('Public human gateway returned an invalid reply');
            return reply;
          },
          // Keep offline fixtures compact; live requests always use the native configured transport.
          mockStream: (_agent, _task, base) => async (...args) => {
            const input = await base(...args), output = createAssistantMessageEventStream();
            void (async () => {
              try { for await (const event of input) {
                output.push(event.type === 'done' && event.reason === 'stop' ? { ...event, message: { ...event.message, content: [{ type: 'text', text: 'MOCK / public-platform integration fixture; not a task-quality result.' }] } } : event);
              } } finally { output.end(); }
            })();
            return output;
          },
          wrapRuntime: (runtime) => ({ execute: async (agent, task, runtimeContext) => {
            if (grant) throw new Error('Overlapping member executions are unsupported');
            const active: Grant = { runtime, agent, task, context: runtimeContext, used: false }; grant = active;
            try {
              const result = await context.execute(agent.id, task.prompt);
              if (!active.used) throw new Error('Use the platform SDK runner with this integration runtimeFactory');
              return { ...result, taskId: task.id };
            } finally { grant = undefined; }
          } }),
        });
        trace.writeJson('report.json', report);
        writeFileSync(join(trace.directory, 'task-aliases.json'), JSON.stringify(aliases, null, 2));
        writeFileSync(join(trace.directory, 'boards.json'), JSON.stringify(boards, null, 2));
        if (report.status !== 'success') throw new Error(report.results[0]?.failureCauses?.map(failure => `${failure.taskId}: ${failure.error}`).join('\n') || report.results[0]?.error || 'Member engine stage failed');
        return { answer: report.results[0]!.answer };
      } finally { current = undefined; }
    },
  };
  return { adapter, runtimeFactory, accounting: () => ({ calls, invocations, aliases: structuredClone(aliases) }) };
}
