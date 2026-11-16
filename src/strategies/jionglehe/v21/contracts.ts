import type { ArtifactFile } from '../../../scenarios/workspace.js';

export type ValidationCase = 'dev' | 'final-a' | 'final-b' | 'final-c' | 'final-d';
export interface VerificationRequest {
  workspace: string;
  stageId: string;
  caseId: ValidationCase;
  outputDirectory: string;
  /** Code gate before a work order is accepted; stage gate additionally requires usage docs. */
  scope?: 'code' | 'stage';
  expectedStageOne?: readonly ArtifactFile[];
  signal?: AbortSignal;
}
export interface VerificationCheck { id: string; passed: boolean; message: string }
export interface VerificationResult {
  verifierId: string;
  passed: boolean;
  checks: VerificationCheck[];
  artifacts: ArtifactFile[];
  elapsedMs: number;
  evidenceFile: string;
}
export type ArtifactVerifier = (request: VerificationRequest) => Promise<VerificationResult>;
