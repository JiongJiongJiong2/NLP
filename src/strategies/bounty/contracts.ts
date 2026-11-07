export type TargetRef = { id: string; revision: number; artifactHash: string };
export type BountyKind = 'SOLVE' | 'CHALLENGE' | 'VERIFY';
export type BountyStatus = 'open' | 'claimed' | 'submitted' | 'accepted' | 'rejected' | 'inconclusive' | 'cancelled' | 'delivered';
export interface BountySpec {
  id: string; kind: BountyKind; description: string; acceptanceSpec: string; target: TargetRef; reward?: number;
}
export interface Submission { evidenceRef: string; evidenceHash: string; reproduction: string; target: TargetRef }
export interface Receipt {
  id: string; verdict: 'valid' | 'invalid' | 'indeterminate'; verifierVersion: string;
  currentTarget: TargetRef; evidenceHash: string; reproduced: boolean; withinOriginalSpec: boolean;
}
export interface BountyRow {
  id: string; issuer: string; kind: BountyKind; description: string; acceptanceSpec: string;
  target: TargetRef; reward: number; status: BountyStatus; version: number; createdAt: number;
  claimant: string | null; lease: { token: string; expiresAt: number } | null; submission: Submission | null;
  verification?: Receipt; cancelReason?: string;
}
