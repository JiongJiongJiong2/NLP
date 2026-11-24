export interface AgentDefinition {
  id: string;
  systemPrompt: string;
  capabilities: string[];
}

export interface Task {
  id: string;
  prompt: string;
  requiredCapabilities?: string[];
  agentId?: string;
  dependsOn?: string[];
  /** Settled dependencies permit a truthful partial-delivery task after failures. */
  dependsOnMode?: 'success' | 'settled';
  expectedContains?: string[];
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  modelCalls: number;
  toolCalls: number;
}

export interface TaskResult {
  taskId: string;
  agentId: string;
  status: 'success' | 'failed' | 'skipped';
  answer: string;
  error?: string;
  /** Runtime finished, but required prerequisite work remains incomplete. */
  completion?: 'partial';
  failureCauses?: { taskId: string; agentId: string; error: string }[];
  /** Incomplete text retained on failure; never a validated answer. */
  partialAnswer?: string;
  outputRecovery?: { truncations: number; continuations: number };
  requestRecovery?: { idleRetries: number };
  elapsedMs: number;
  usage: Usage;
}

export interface TraceEvent {
  schemaVersion: 1;
  runId: string;
  sequence: number;
  timestamp: string;
  type: string;
  taskId?: string;
  agentId?: string;
  data: Record<string, unknown>;
}

export type EmitEvent = (type: string, data: Record<string, unknown>, scope?: { taskId?: string; agentId?: string }) => void;

export interface RuntimeContext {
  shared: Readonly<Record<string, TaskResult>>;
  emit: EmitEvent;
  signal?: AbortSignal;
  maxModelCalls?: number;
  budgetPhase?: string;
}

/** A strategy may partition the existing run budget, never increase it. */
export interface ExecutionLimits {
  maxModelCalls?: number;
  reserveModelCalls?: number;
  phase?: string;
}

export interface BudgetSnapshot {
  maxModelCalls: number;
  usedModelCalls: number;
  remainingModelCalls: number;
  remainingTasks: number;
}

export interface AgentRuntime {
  execute(agent: AgentDefinition, task: Task, context: RuntimeContext): Promise<TaskResult>;
}

export interface StrategyContext {
  tasks: readonly Task[];
  agents: readonly AgentDefinition[];
  execute(task: Task, agent: AgentDefinition, limits?: ExecutionLimits): Promise<TaskResult>;
  getBudget?(): Readonly<BudgetSnapshot>;
  emit: EmitEvent;
  signal?: AbortSignal;
}

export interface CollaborationStrategy {
  id: string;
  run(context: StrategyContext): Promise<TaskResult[]>;
}

export interface RuntimeConfig {
  provider: 'mock' | 'ust';
  model: string;
  baseUrl?: string;
  apiKey?: string;
  maxTurns: number;
  maxOutputTokens: number;
  /** Additional prompts after output truncation, within the original call/time limits. */
  maxOutputContinuations?: number;
  timeoutMs: number;
  temperature: number;
  contextWindow: number;
  supportsUsageInStreaming?: boolean;
}

export interface RunConfig {
  name: string;
  runtime: RuntimeConfig;
  strategy: 'single' | 'round-robin';
  agents: AgentDefinition[];
  maxTasks: number;
  maxModelCalls: number;
  outputDir: string;
}

export interface RunReport {
  schemaVersion: 1;
  runId: string;
  name: string;
  provider: string;
  model: string;
  strategy: string;
  status: 'success' | 'failed';
  startedAt: string;
  elapsedMs: number;
  results: TaskResult[];
  usage: Usage;
  evaluation: { checked: number; passed: number; successRate: number | null };
}

export function emptyUsage(): Usage {
  return { inputTokens: 0, outputTokens: 0, totalTokens: 0, modelCalls: 0, toolCalls: 0 };
}
