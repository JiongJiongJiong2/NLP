import { emptyUsage, type ResourceAccount, type Usage } from './contracts.js';

/** Root account; synchronous reservations remain atomic across async work units. */
export class ResourceLedger implements ResourceAccount {
  readonly usage: Usage;
  private dispatches: number;
  constructor(readonly limits: { calls: number; tools: number; dispatches: number; deadline: number }, seed: { usage?: Usage; dispatches?: number; tools?: number } = {}) {
    if (!Number.isFinite(limits.deadline)) throw new Error('Invalid root deadline');
    for (const value of [limits.calls, limits.tools, limits.dispatches]) if (!Number.isSafeInteger(value) || value < 1) throw new Error('Invalid resource limits');
    this.usage = { ...emptyUsage(), ...seed.usage }; this.dispatches = seed.dispatches ?? 0;
    this.usage.toolCalls = seed.tools ?? this.usage.toolCalls;
    for (const value of [...Object.values(this.usage), this.dispatches]) if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid recovered usage');
    if (this.usage.modelCalls > limits.calls || this.dispatches > limits.dispatches || this.usage.toolCalls > limits.tools) throw new Error('Recovered usage exceeds root budget');
  }
  private readonly scopes = new Set<string>();
  /** Reservations debit the root first; consumed requests are never refunded. */
  scope(id: string, limits: { calls: number; tools: number; reserveCalls?: number }): ResourceAccount & { readonly usage: Usage } {
    if (!id.trim() || this.scopes.has(id)) throw new Error('Invalid or duplicate resource scope');
    for (const n of [limits.calls, limits.tools, limits.reserveCalls ?? 0]) {
      if (!Number.isSafeInteger(n) || n < 0) throw new Error('Invalid scope limit');
    }
    this.scopes.add(id);
    const local = emptyUsage();
    return {
      get usage() { return { ...local }; },
      snapshot: () => {
        const root = this.snapshot();
        return { ...root, spentCalls: local.modelCalls, spentTools: local.toolCalls,
          remainingCalls: Math.max(0, Math.min(limits.calls - local.modelCalls, root.remainingCalls - (limits.reserveCalls ?? 0))),
          remainingTools: Math.max(0, Math.min(limits.tools - local.toolCalls, root.remainingTools)) };
      },
      consumeModelCall: () => {
        if (local.modelCalls >= limits.calls || this.snapshot().remainingCalls <= (limits.reserveCalls ?? 0)) throw new Error('Scope model budget exhausted');
        this.consumeModelCall(); local.modelCalls++;
      },
      consumeTool: () => {
        if (local.toolCalls >= limits.tools || !this.snapshot().remainingTools || !this.snapshot().remainingMs) throw new Error('Scope tool budget exhausted');
        this.consumeTool(); local.toolCalls++;
      },
      recordTokens: (input, output, total) => {
        this.recordTokens(input, output, total);
        local.inputTokens += input; local.outputTokens += output; local.totalTokens += total;
      },
    };
  }
  snapshot() {
    return { spentCalls: this.usage.modelCalls, spentTools: this.usage.toolCalls, spentDispatches: this.dispatches,
      remainingCalls: Math.max(0, this.limits.calls - this.usage.modelCalls), remainingTools: Math.max(0, this.limits.tools - this.usage.toolCalls),
      remainingDispatches: Math.max(0, this.limits.dispatches - this.dispatches), remainingMs: Math.max(0, this.limits.deadline - performance.now()) };
  }
  consumeModelCall() { if (!this.snapshot().remainingCalls || !this.snapshot().remainingMs) throw new Error('Root model/time budget exhausted'); this.usage.modelCalls++; }
  consumeTool() { this.usage.toolCalls++; if (this.usage.toolCalls > this.limits.tools || !this.snapshot().remainingMs) throw new Error('Root tool/time budget exhausted'); }
  consumeDispatch() { if (!this.snapshot().remainingDispatches || !this.snapshot().remainingMs) throw new Error('Root dispatch/time budget exhausted'); this.dispatches++; }
  recordTokens(input: number, output: number, total: number) {
    for (const value of [input, output, total]) if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid reported usage');
    this.usage.inputTokens += input; this.usage.outputTokens += output; this.usage.totalTokens += total;
  }
}
