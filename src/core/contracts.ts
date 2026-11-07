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
  outputKind?: 'text' | 'artifact';
  rootTaskId?: string;
}

export interface ArtifactReceipt {
  version: 2; id: string; rootTaskId: string; workUnitId: string; actor: string;
  scope: 'root' | 'work'; goalId: string; baseHash: string; artifactHash: string;
  ref: string; publicCheckHash: string; syntax: 'valid'; publicPassed: true;
  issuedAt: string; signature: string;
}
export interface ArtifactAuthority {
  verify(receipt: ArtifactReceipt, expected: { rootTaskId: string; scope?: 'root' | 'work'; actor?: string }): boolean;
}
/** A bounded non-root work unit ended; this can never complete an artifact root. */
export interface WorkUnitReceipt {
  version: 1; id: string; rootTaskId: string; workUnitId: string; actor: string;
  kind: string; payloadHash: string; issuedAt: string; signature: string;
}
export interface WorkUnitAuthority {
  verifyWorkUnit(receipt: WorkUnitReceipt, expected: { rootTaskId: string; workUnitId: string; actor: string }): boolean;
}
export interface ResourceSnapshot {
  spentCalls: number; spentTools: number; spentDispatches: number;
  remainingCalls: number; remainingTools: number; remainingDispatches: number; remainingMs: number;
}
export interface ResourceAccount {
  snapshot(): ResourceSnapshot;
  consumeModelCall(): void; consumeTool(): void;
  recordTokens(input: number, output: number, total: number): void;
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
  completedBy?: 'model_text' | 'artifact_service' | 'work_unit_service';
  artifact?: ArtifactReceipt;
  workUnit?: WorkUnitReceipt;
  execution?: { status: 'completed' | 'failed' | 'cancelled' | 'artifact_terminated'; reason?: string };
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
  budget?: ResourceAccount;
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
  budget?: ResourceAccount;
  completeArtifact?(rootTaskId: string, receipt: ArtifactReceipt): TaskResult;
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
  /** Explicit request ceiling, or intentionally omit max_tokens to observe the service default. */
  outputTokenPolicy?: 'explicit' | 'provider-default';
  /** Optional conservative UTF-8 input estimate plus this margin for per-request context fitting. */
  contextReserveTokens?: number;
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
  contracts?: { completion: 'artifact-v2'; resources: 'root-account-v2' };
}

export function emptyUsage(): Usage {
  return { inputTokens: 0, outputTokens: 0, totalTokens: 0, modelCalls: 0, toolCalls: 0 };
}
