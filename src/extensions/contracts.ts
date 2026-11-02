import type { RunReport, Task, TaskResult, TraceEvent } from '../core/contracts.js';

/** Data contracts only. No learned memory or user-interaction policy is selected by the foundation. */
export interface MemoryEntry {
  id: string;
  ownerAgentId?: string;
  scope: 'private' | 'shared';
  content: string;
  sourceTaskIds: string[];
  metadata?: Record<string, unknown>;
}

export interface MemoryStore {
  search(query: string, agentId: string): Promise<MemoryEntry[]>;
  put(entry: MemoryEntry): Promise<void>;
}

export interface HumanInteraction {
  ask(question: { id: string; taskId: string; text: string; options?: string[] }): Promise<string>;
}

export interface Evaluator {
  id: string;
  evaluate(task: Task, result: TaskResult): Promise<{ passed: boolean; score?: number; evidence: string }>;
}

/** Future AgentBoard/benchmark adapters must implement and test their own external format mapping. */
export interface TraceExporter {
  id: string;
  export(report: RunReport, events: readonly TraceEvent[]): Promise<void>;
}
