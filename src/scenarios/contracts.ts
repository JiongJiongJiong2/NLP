import type { AgentRuntime, AgentDefinition, RunConfig, TaskResult, Usage } from '../core/contracts.js';
import type { ArtifactFile, ArtifactWorkspace } from './workspace.js';

export interface ScenarioStage { id: string; title: string; prompt: string }
export interface Scenario { id: string; title: string; agents: AgentDefinition[]; stages: ScenarioStage[] }
export interface ScenarioPack {
  schemaVersion: 1;
  id: string;
  version: string;
  title: string;
  source: { archiveSha256: string; files: { path: string; sha256: string }[] };
  scenarios: Scenario[];
}
export interface SessionMessage {
  sequence: number;
  stageId: string;
  role: 'requester' | 'agent' | 'human' | 'question' | 'submission';
  agentId?: string;
  text: string;
}
export interface HumanRequest { stageId: string; agentId?: string; text: string; signal?: AbortSignal }
export type HumanResponder = (request: HumanRequest) => Promise<string>;
/** Optional allowlist for one runtime invocation; omission preserves full session visibility. */
export interface ExecutionView {
  historySequences: readonly number[];
  sharedTaskIds: readonly string[];
  artifactPaths: readonly string[];
  /** Maximum Unicode characters returned by each artifact read, with offset pagination. */
  maxReadChars?: number;
}
export interface StageContext {
  readonly stage: Readonly<ScenarioStage>;
  readonly agents: readonly AgentDefinition[];
  readonly history: readonly SessionMessage[];
  readonly workspace: ArtifactWorkspace;
  readonly signal?: AbortSignal;
  execute(agentId: string, prompt: string, view?: ExecutionView): Promise<TaskResult>;
  askHuman(text: string): Promise<string>;
}
/** Construct a fresh adapter instance for every scenario and repetition. */
export interface ScenarioAdapter { id: string; runStage(context: StageContext): Promise<{ answer: string }> }
/** Optional partial submission carried with an adapter failure; execution stays failed. */
export class ScenarioSubmissionError extends Error {
  constructor(message: string, readonly answer: string) {
    super(message);
    this.name = 'ScenarioSubmissionError';
  }
}
export interface StageReport {
  stageId: string;
  execution: 'completed' | 'failed' | 'skipped';
  answer: string;
  error?: string;
  artifacts: ArtifactFile[];
  snapshot: string;
  usage: Usage;
  elapsedMs: number;
  humanWaitMs: number;
  quality: 'pending';
}
export interface SessionReport {
  schemaVersion: 1;
  kind: 'scenario-session';
  runId: string;
  systemId: string;
  adapterId: string;
  packId: string;
  packVersion: string;
  packSha256: string;
  scenarioId: string;
  provider: string;
  model: string;
  protocol: 'live-human' | 'controlled' | 'mock-plumbing';
  informationCutoff: string;
  startedAt: string;
  elapsedMs: number;
  humanWaitMs: number;
  execution: 'completed' | 'failed';
  usage: Usage;
  usageComplete: boolean;
  stages: StageReport[];
}
export interface SessionOptions {
  /** Protect this many model calls for the final stage, including runtime tool loops. */
  protectedFinalStageCalls?: number;
  systemId: string;
  packId: string;
  packVersion: string;
  packSha256: string;
  informationCutoff: string;
  protocol: SessionReport['protocol'];
  human: HumanResponder;
  signal?: AbortSignal;
  /** A local input directory copied into a fresh workspace before stage 1. */
  materials?: string;
  provenance?: Record<string, string | boolean>;
  onMessage?: (message: Readonly<SessionMessage>) => void;
  runtimeFactory?: (tools: import('@mariozechner/pi-agent-core').AgentTool[]) => AgentRuntime;
}
export type SessionConfig = RunConfig;
