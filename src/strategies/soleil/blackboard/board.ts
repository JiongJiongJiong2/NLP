import { PLAN_LIMITS } from './plan-contract.js';
import type { AgentDefinition, EmitEvent, Task, TaskResult } from '../../../index.js';

export interface Bid { agentId: string; score: number; reason: string }
export interface BoardMessage { agentId: string; taskId: string; content: string }
export interface DispatchAssignment { taskId: string; agentId: string; reason: string }
export interface BoardEntry {
  task: Task;
  status: 'unpublished' | 'pending' | 'running' | 'success' | 'failed' | 'skipped';
  bids: Bid[];
  assignedAgentId?: string;
  dispatchReason?: string;
  ownerAgentId?: string;
  result?: TaskResult;
}
export type Phase =
  | { kind: 'dispatch'; agentId: string }
  | { kind: 'bid'; agentId: string; targetId: string }
  | { kind: 'work'; agentId: string; targetId: string };

/** One board per experiment; all mutations are synchronous within one Node process. */
export class TaskBoard {
  private readonly entries = new Map<string, BoardEntry>();
  private readonly messages: BoardMessage[] = [];
  private active?: { executionId: string; phase: Phase };
  private workers = new Map<string, AgentDefinition>();

  constructor(tasks: readonly Task[], private readonly emit: EmitEvent) {
    for (const task of tasks) {
      if (this.entries.has(task.id)) throw new Error(`Duplicate board task: ${task.id}`);
      this.entries.set(task.id, { task: structuredClone(task), status: 'unpublished', bids: [] });
    }
  }

  snapshot() { return structuredClone({ tasks: [...this.entries.values()], messages: this.messages }); }
  entry(id: string): BoardEntry {
    const entry = this.entries.get(id);
    if (!entry) throw new Error(`Unknown board task: ${id}`);
    return structuredClone(entry);
  }
  private mutable(id: string): BoardEntry {
    const entry = this.entries.get(id);
    if (!entry) throw new Error(`Unknown board task: ${id}`);
    return entry;
  }
  setWorkers(workers: readonly AgentDefinition[]) {
    if (this.workers.size) throw new Error('Board workers are already configured');
    const configured = new Map(workers.map((worker) => [worker.id, structuredClone(worker)]));
    if (!configured.size || configured.size !== workers.length) throw new Error('Board requires unique worker IDs');
    this.workers = configured;
  }
  workerRoster() {
    return [...this.workers.values()].map(({ id, capabilities }) => ({ id, capabilities: [...capabilities] }));
  }
  begin(executionId: string, phase: Phase) {
    if (this.active) throw new Error('Another board execution is active');
    this.active = { executionId, phase: structuredClone(phase) };
  }
  end() { this.active = undefined; }
  phase(executionId: string, agentId: string): Phase {
    if (this.active?.executionId !== executionId || this.active.phase.agentId !== agentId) {
      throw new Error('Board access is outside the active execution');
    }
    return structuredClone(this.active.phase);
  }
  private event(action: string, data: Record<string, unknown>, taskId?: string, agentId?: string) {
    this.emit(`member.soleil.blackboard.${action}`, data, { taskId, agentId });
  }
  publish(assignments: DispatchAssignment[]) {
    if (!assignments.length || new Set(assignments.map((item) => item.taskId)).size !== assignments.length) {
      throw new Error('Publish one assignment for each unique task ID');
    }
    const entries = [...this.entries.values()];
    if (assignments.length !== entries.length || entries.some((entry) => !assignments.some((item) => item.taskId === entry.task.id))) {
      throw new Error('Dispatcher must publish every task exactly once');
    }
    for (const assignment of assignments) {
      const entry = this.mutable(assignment.taskId);
      const worker = this.workers.get(assignment.agentId);
      if (entry.status !== 'unpublished') throw new Error(`Task already published: ${assignment.taskId}`);
      if (!worker) throw new Error(`Unknown worker assignment: ${assignment.agentId}`);
      if (entry.task.agentId && entry.task.agentId !== worker.id) throw new Error(`Task ${assignment.taskId} is explicitly assigned to ${entry.task.agentId}`);
      if (!(entry.task.requiredCapabilities ?? []).every((capability) => worker.capabilities.includes(capability))) {
        throw new Error(`Worker ${worker.id} does not meet required capabilities for ${assignment.taskId}`);
      }
      if (!assignment.reason.trim() || assignment.reason.length > PLAN_LIMITS.reason) throw new Error(`Assignment reason must contain 1 to ${PLAN_LIMITS.reason} characters`);
    }
    for (const assignment of assignments) {
      const entry = this.mutable(assignment.taskId);
      entry.assignedAgentId = assignment.agentId;
      entry.dispatchReason = assignment.reason;
      entry.status = 'pending';
      this.event('published', { assignedAgentId: assignment.agentId, reason: assignment.reason }, assignment.taskId, this.active?.phase.agentId);
    }
  }
  ready(id: string) {
    const entry = this.mutable(id);
    return entry.status === 'pending' && (entry.task.dependsOn ?? []).every(dependency => {
      const prior = this.mutable(dependency);
      return entry.task.dependsOnMode === 'settled' ? ['success', 'failed', 'skipped'].includes(prior.status) : prior.status === 'success' && prior.result?.completion !== 'partial';
    });
  }
  /** Trusted scheduler hydration of results already returned by this run's gateway. */
  restoreResult(result: TaskResult) {
    const entry = this.mutable(result.taskId);
    if (entry.status !== 'pending' || entry.assignedAgentId !== result.agentId) throw new Error('Cannot restore a result for another task/worker');
    entry.result = structuredClone(result); entry.status = result.status;
    if (result.status === 'success') entry.ownerAgentId = result.agentId;
    this.event('result_restored', { status: result.status, completion: result.completion }, result.taskId, result.agentId);
  }
  /** Preserve real bids and handoffs when the scheduler adds a recovery stage. */
  restoreEvidence(snapshot: ReturnType<TaskBoard['snapshot']>) {
    for (const previous of snapshot.tasks) {
      const entry = this.mutable(previous.task.id);
      if (entry.result && previous.result && entry.result.taskId === previous.result.taskId && entry.assignedAgentId === previous.assignedAgentId) {
        entry.bids = structuredClone(previous.bids);
        entry.ownerAgentId = previous.ownerAgentId;
      }
    }
    this.messages.push(...structuredClone(snapshot.messages));
  }
  compatible(id: string, agent: AgentDefinition) {
    const entry = this.mutable(id);
    const task = entry.task;
    return (!task.agentId || task.agentId === agent.id)
      && (!entry.assignedAgentId || entry.assignedAgentId === agent.id)
      && (task.requiredCapabilities ?? []).every((capability) => agent.capabilities.includes(capability));
  }
  bid(id: string, agent: AgentDefinition, score: number, reason: string) {
    if (!this.ready(id) || !this.compatible(id, agent)) throw new Error('Task is not ready or agent is incompatible');
    if (!Number.isFinite(score) || score < 0 || score > 1 || !reason.trim() || reason.length > PLAN_LIMITS.reason) throw new Error('Invalid suitability bid');
    const entry = this.mutable(id);
    if (entry.bids.some((bid) => bid.agentId === agent.id)) throw new Error('Only one bid per agent and task');
    entry.bids.push({ agentId: agent.id, score, reason });
    this.event('bid', { score, reason }, id, agent.id);
  }
  discardBid(id: string, agentId: string) {
    const entry = this.mutable(id);
    entry.bids = entry.bids.filter((bid) => bid.agentId !== agentId);
  }
  claim(id: string, agent: AgentDefinition) {
    // No await between the check and mutation: atomic for this in-process board.
    if (!this.ready(id) || !this.compatible(id, agent)) throw new Error('Task unavailable or incompatible');
    const entry = this.mutable(id);
    if (!entry.bids.some((bid) => bid.agentId === agent.id && bid.score > 0)) throw new Error('A positive suitability bid is required');
    entry.ownerAgentId = agent.id;
    entry.status = 'running';
    this.event('claimed', {}, id, agent.id);
    return this.entry(id);
  }
  post(id: string, agentId: string, content: string) {
    const entry = this.mutable(id);
    if (entry.status !== 'running' || entry.ownerAgentId !== agentId) throw new Error('Only the active task owner can post');
    if (!content.trim() || content.length > 4000 || this.messages.length >= 200) throw new Error('Message is empty or board message limit reached');
    this.messages.push({ taskId: id, agentId, content });
    this.event('message', { content }, id, agentId);
  }
  finish(result: TaskResult) {
    const entry = this.mutable(result.taskId);
    if (['success', 'failed', 'skipped'].includes(entry.status)) throw new Error('Task is already terminal');
    if (result.status === 'success' && (entry.status !== 'running' || entry.ownerAgentId !== result.agentId)) {
      throw new Error('Successful task requires an actual owner claim');
    }
    entry.status = result.status;
    entry.result = structuredClone(result);
    this.event('finished', { status: result.status, error: result.error, completion: result.completion, failureCauses: result.failureCauses }, result.taskId, result.agentId);
  }
}
