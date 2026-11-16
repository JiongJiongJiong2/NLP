import { randomUUID } from 'node:crypto';
import type { WorkUnitAuthority, WorkUnitReceipt } from '../../../core/contracts.js';
import { documentHash } from './delivery.js';
/** Per-root capability authority. Receipts are issued only after a service operation succeeds. */
export class HandoffWorkUnits implements WorkUnitAuthority {
  private readonly answers = new Map<string, string>();
  private readonly receipts = new Map<string, WorkUnitReceipt>();
  constructor(readonly rootTaskId: string) {}
  issue(workUnitId: string, actor: string, kind: 'evidence_published' | 'repair_requested' | 'plan_validated', payload: unknown) {
    if (this.receipts.has(workUnitId)) throw Error('HANDOFF_UNIT_ALREADY_TERMINATED');
    if (kind !== 'evidence_published' ? actor !== 'owner' : !['researcher', 'verifier'].includes(actor)) throw Error('HANDOFF_RECEIPT_ACTOR');
    const receipt: WorkUnitReceipt = { version: 1, id: randomUUID(), rootTaskId: this.rootTaskId, workUnitId, actor, kind,
      payloadHash: documentHash(JSON.stringify(payload)), issuedAt: new Date().toISOString(), signature: randomUUID() };
    this.receipts.set(workUnitId, receipt);
    this.answers.set(workUnitId, JSON.stringify(payload));
    return { ...receipt };
  }
  verifyWorkUnit(receipt: WorkUnitReceipt, expected: { rootTaskId: string; workUnitId: string; actor: string }) {
    const issued = this.receipts.get(expected.workUnitId);
    return !!issued && expected.rootTaskId === this.rootTaskId && issued.actor === expected.actor && JSON.stringify(receipt) === JSON.stringify(issued);
  }
  answer(workUnitId: string) { return this.answers.get(workUnitId); }
  completion(workUnitId: string) {
    const receipt = this.receipts.get(workUnitId);
    return receipt ? { ...receipt } : undefined;
  }
}
