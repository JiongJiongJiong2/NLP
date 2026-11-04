import type { AgentDefinition, AgentRuntime, EmitEvent, RuntimeContext, Task, TaskResult } from '../../core/contracts.js';

export type Phase = 'offer' | 'decision' | 'owner_work' | 'bid' | 'solve' | 'integrate' | 'final';
export const phaseLimits: Record<Phase, { calls: number; wallMs: number }> = {
  offer: { calls: 1, wallMs: 12000 },
  decision: { calls: 1, wallMs: 15000 }, owner_work: { calls: 4, wallMs: 35000 },
  bid: { calls: 1, wallMs: 12000 }, solve: { calls: 6, wallMs: 45000 },
  integrate: { calls: 1, wallMs: 12000 }, final: { calls: 2, wallMs: 25000 },
};
export interface PhaseRecord {
  taskId: string; agentId: string; phase: Phase; callsCap: number; wallCapMs: number;
  elapsedMs: number; modelCalls: number | null; toolCalls: number | null; modelWaitMs: number; toolMs: number;
  status: TaskResult['status']; error?: string; phaseTimedOut: boolean;
}

/** Member-local wrapper: one core run budget, smaller phase caps and signals. */
export class PhaseRuntime implements AgentRuntime {
  readonly planned = new Map<string, { phase: Phase; calls: number; wallMs: number }>();
  readonly records: PhaseRecord[] = [];
  constructor(private readonly create: (phase: Phase, calls: number, wallMs: number) => AgentRuntime) {}
  async execute(agent: AgentDefinition, task: Task, context: RuntimeContext): Promise<TaskResult> {
    const plan = this.planned.get(task.id);
    if (!plan) throw new Error('Unplanned v2 phase.');
    const started = performance.now(); const abort = new AbortController(); let phaseTimedOut = false;
    const timer = setTimeout(() => { phaseTimedOut = true; abort.abort(); }, plan.wallMs);
    let modelWaitMs = 0; let toolMs = 0;
    const turns = new Map<number, number>(); const tools = new Map<string, number>();
    const emit: EmitEvent = (type, data, scope) => {
      if (type === 'pi.model_request.started') turns.set(Number(data.logicalCall), performance.now());
      if (['pi.model_request.completed', 'pi.model_request.interrupted'].includes(type)) {
        const start = turns.get(Number(data.logicalCall)); if (start !== undefined) { modelWaitMs += performance.now() - start; turns.delete(Number(data.logicalCall)); }
      }
      const toolKey = String(data.toolCallId ?? data.toolName);
      if (type === 'pi.tool_execution_start') tools.set(toolKey, performance.now());
      if (type === 'pi.tool_execution_end') { const start = tools.get(toolKey); if (start !== undefined) { toolMs += performance.now() - start; tools.delete(toolKey); } }
      context.emit(type, data, scope);
    };
    context.emit('member.bounty.v2.phase_started', { phase: plan.phase, callsCap: plan.calls, wallCapMs: plan.wallMs }, { taskId: task.id, agentId: agent.id });
    let result: TaskResult | undefined;
    try {
      result = await this.create(plan.phase, plan.calls, plan.wallMs).execute(agent, task, { ...context, emit,
        signal: context.signal ? AbortSignal.any([context.signal, abort.signal]) : abort.signal,
        maxModelCalls: Math.min(context.maxModelCalls ?? plan.calls, plan.calls) });
      if (phaseTimedOut && !context.signal?.aborted) result = { ...result, status: 'failed', error: `Phase ${plan.phase} timed out after ${plan.wallMs} ms` };
      return result;
    } finally {
      clearTimeout(timer);
      const now = performance.now();
      for (const start of turns.values()) modelWaitMs += now - start;
      const record: PhaseRecord = { taskId: task.id, agentId: agent.id, phase: plan.phase, callsCap: plan.calls, wallCapMs: plan.wallMs,
        elapsedMs: now - started, modelCalls: result?.usage.modelCalls ?? null, toolCalls: result?.usage.toolCalls ?? null,
        modelWaitMs, toolMs, status: result?.status ?? 'failed', error: result?.error ?? (!result ? 'Runtime threw; usage incomplete' : undefined), phaseTimedOut };
      this.records.push(record);
      context.emit('member.bounty.v2.phase_ended', { ...record }, { taskId: task.id, agentId: agent.id });
    }
  }
}
