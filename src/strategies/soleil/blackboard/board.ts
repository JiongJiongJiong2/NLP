import type { AgentDefinition, EmitEvent, Task, TaskResult } from '../../../index.js';

export interface Bid { agentId: string; score: number; reason: string }
export interface BoardMessage { agentId: string; taskId: string; content: string }
export interface BoardEntry {
  task: Task;
  status: 'unpublished' | 'pending' | 'running' | 'success' | 'failed' | 'skipped';
  bids: Bid[];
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
  publish(ids: string[]) {
    if (!ids.length || new Set(ids).size !== ids.length) throw new Error('Publish unique task IDs');
    for (const id of ids) if (this.mutable(id).status !== 'unpublished') throw new Error(`Task already published: ${id}`);
    for (const id of ids) {
      this.mutable(id).status = 'pending';
      this.event('published', {}, id, this.active?.phase.agentId);
    }
  }
  ready(id: string) {
    const entry = this.mutable(id);
    return entry.status === 'pending' && (entry.task.dependsOn ?? []).every((dependency) => this.mutable(dependency).status === 'success');
  }
  compatible(id: string, agent: AgentDefinition) {
    const task = this.mutable(id).task;
    return (!task.agentId || task.agentId === agent.id)
      && (task.requiredCapabilities ?? []).every((capability) => agent.capabilities.includes(capability));
  }
  bid(id: string, agent: AgentDefinition, score: number, reason: string) {
    if (!this.ready(id) || !this.compatible(id, agent)) throw new Error('Task is not ready or agent is incompatible');
    if (!Number.isFinite(score) || score < 0 || score > 1 || !reason.trim() || reason.length > 2000) throw new Error('Invalid suitability bid');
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
    this.event('finished', { status: result.status, error: result.error }, result.taskId, result.agentId);
  }
}
