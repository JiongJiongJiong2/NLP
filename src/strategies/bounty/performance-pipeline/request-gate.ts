import type { Actor } from './contracts.js';
export interface LogicalRequest { unitId: string; actor: Actor; provider: 'mock' | 'ust'; model: string; baseUrl?: string }
export interface RequestGate {
  reserveLogical(request: LogicalRequest): string;
  reserveHttp(request: LogicalRequest & { reservationId: string; logicalCall: number; bodySha256: string; bodyModel: string; maxTokens?: number; temperature: number }): void;
}
