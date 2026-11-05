import type { AgentDefinition, AgentRuntime, RuntimeConfig, RuntimeContext, Task, TaskResult } from '../core/contracts.js';
import type { ArtifactService } from '../services/artifacts.js';
import { PiRuntime, type PiRuntimeOptions } from './pi-runtime.js';
import type { ToolRecoveryConfig } from './tool-diagnostics.js';

export interface ArtifactPhase { calls: number; wallMs: number; outputTokens: number; kind: 'code' | 'decision' }
/** Generic bounded work-unit execution over the one root account. */
export class ArtifactRuntime implements AgentRuntime {
  readonly planned = new Map<string, ArtifactPhase>();
  readonly records: Record<string, unknown>[] = [];
  constructor(readonly config: RuntimeConfig, readonly service: ArtifactService, readonly options: Pick<PiRuntimeOptions, 'createMockStream' | 'beforeModelCall'> = {}, readonly recovery?: ToolRecoveryConfig) {}
  async execute(agent: AgentDefinition, task: Task, context: RuntimeContext): Promise<TaskResult> {
    const plan = this.planned.get(task.id); if (!plan || !context.budget) throw new Error('Unplanned artifact work unit or missing shared budget');
    const before = context.budget.snapshot(); const wallMs = Math.max(1, Math.min(plan.wallMs, before.remainingMs));
    const calls = Math.min(plan.calls, before.remainingCalls); const started = performance.now(); const controller = new AbortController(); let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, wallMs);
    const signal = context.signal ? AbortSignal.any([context.signal, controller.signal]) : controller.signal;
    const runtime = new PiRuntime({ ...this.config, maxTurns: calls, timeoutMs: wallMs, maxOutputTokens: plan.outputTokens }, {
      ...this.options, includeBuiltInTools: false, resourceMessages: true,
      createTools: () => plan.kind === 'code' ? this.service.tools(agent.id, task.id, context.budget) : [],
      artifactAuthority: this.service, getCompletion: () => this.service.receiptFor(task.id),
      toolRecovery: this.recovery, getArtifactVersion: () => this.service.state(agent.id).draftHash,
      onToolDiagnostic: d => this.service.recordToolDiagnostic(agent.id, d),
    });
    let result: TaskResult | undefined;
    context.emit('artifact.phase_started', { ...plan, calls, wallMs, before }, { taskId: task.id, agentId: agent.id });
    try {
      result = await runtime.execute(agent, task, { ...context, signal, maxModelCalls: calls });
      if (result.status !== 'success' && plan.kind === 'code') this.service.noteFailure(agent.id, result.error ?? 'Work unit failed');
      return result;
    } finally {
      clearTimeout(timer);
      const record = { taskId: task.id, actor: agent.id, ...plan, callsCap: calls, wallCapMs: wallMs, elapsedMs: performance.now() - started,
        before, after: context.budget.snapshot(), status: result?.status ?? 'failed', error: result?.error, usage: result?.usage ?? null,
        phaseTimedOut: timedOut, rootCancelled: Boolean(context.signal?.aborted), receipt: result?.artifact?.id ?? null,
        recovery: plan.kind === 'code' ? this.service.state(agent.id, context.budget) : null };
      this.records.push(record); context.emit('artifact.phase_ended', record, { taskId: task.id, agentId: agent.id });
    }
  }
}
