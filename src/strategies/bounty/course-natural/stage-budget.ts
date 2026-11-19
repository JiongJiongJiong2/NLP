export function stageWorkPhase(prompt: string): 'production' | 'closure' | 'owner' {
  if (prompt.startsWith('Inspect the actual workspace')) return 'owner';
  if (/^(Independently inspect|Recheck the original finding|Independently check final integrated|Revise your artifact|Produce or integrate)/.test(prompt)) {
    return 'closure';
  }
  return 'production';
}

export function stageReserve(phase: ReturnType<typeof stageWorkPhase>, limits: {
  closeReserveCalls: number;
  closeReserveMs: number;
  ownerReserveCalls: number;
  ownerReserveMs: number;
}) {
  if (phase === 'production') return { calls: limits.closeReserveCalls, ms: limits.closeReserveMs };
  if (phase === 'closure') return { calls: limits.ownerReserveCalls, ms: limits.ownerReserveMs };
  return { calls: 0, ms: 0 };
}

export function stageCallsAvailable(stageLimit: number, stageUsed: number, reserved: number,
  sessionLimit: number, sessionUsed: number): number {
  return Math.max(0, Math.min(stageLimit - stageUsed - reserved, sessionLimit - sessionUsed));
}
