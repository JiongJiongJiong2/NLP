import { performance } from 'node:perf_hooks';

/** One monotonic deadline shared by task, stream-idle and retry decisions. */
export class ExecutionDeadline {
  private readonly expiresAt: number;

  constructor(timeoutMs: number, private readonly clock: () => number = () => performance.now()) {
    this.expiresAt = clock() + timeoutMs;
  }

  remainingMs(): number { return Math.max(0, this.expiresAt - this.clock()); }
  expired(): boolean { return this.remainingMs() === 0; }

  idleDelayMs(idleMs: number): number | undefined {
    // The task timer owns the deadline. Never turn it into an idle timeout.
    return idleMs < this.remainingMs() ? idleMs : undefined;
  }
}
