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
}

export interface AgentRuntime {
  execute(agent: AgentDefinition, task: Task, context: RuntimeContext): Promise<TaskResult>;
}

export interface StrategyContext {
  tasks: readonly Task[];
  agents: readonly AgentDefinition[];
  execute(task: Task, agent: AgentDefinition): Promise<TaskResult>;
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
  timeoutMs: number;
  temperature: number;
  contextWindow: number;
  supportsUsageInStreaming?: boolean;
  /** Opt-in provider extension; the endpoint must accept thinking: { type: 'disabled' }. */
  thinkingMode?: 'disabled';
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
