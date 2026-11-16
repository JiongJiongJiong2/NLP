import { documentHash } from './delivery.js';

export interface EvidenceClaim {
  id: string; questionId: string; status: 'supported' | 'conflict' | 'insufficient';
  summary: string; body: string; sourceIds: string[]; unresolved: string[];
}
export interface EvidencePacket {
  rootTaskId: string; workUnitId: string; actor: 'researcher' | 'verifier'; revision: number;
  claims: EvidenceClaim[]; unresolved: string[];
}
export interface EvidenceRef { rootTaskId: string; evidenceId: string; revision: number; hash: string; claimId: string }
export class EvidenceStore {
  private readonly records = new Map<string, { packet: EvidencePacket; hash: string }>();
  private readonly visible = new Map<string, Set<string>>();
  readonly reads: { actor: string; ref: EvidenceRef; bytes: number }[] = [];
  constructor(readonly rootTaskId: string, private readonly validSourceIds: ReadonlySet<string>) {}
  publish(input: EvidencePacket) {
    const packet = structuredClone(input);
    if (packet.rootTaskId !== this.rootTaskId || !['researcher', 'verifier'].includes(packet.actor) ||
      !Number.isSafeInteger(packet.revision) || packet.revision < 1 || !packet.workUnitId || !packet.claims.length ||
      new Set(packet.claims.map(c => c.id)).size !== packet.claims.length) throw Error('EVIDENCE_PACKET_INVALID');
    for (const claim of packet.claims) {
      if (!claim.id || !claim.questionId || !claim.body.trim() || !claim.summary.trim() || Array.from(claim.summary).length > 600 ||
        !['supported', 'conflict', 'insufficient'].includes(claim.status) ||
        claim.sourceIds.some(id => !this.validSourceIds.has(id)) || claim.status === 'supported' && !claim.sourceIds.length) throw Error('EVIDENCE_CLAIM_INVALID');
    }
    const evidenceId = `${packet.workUnitId}@${packet.revision}`;
    if (this.records.has(evidenceId)) throw Error('EVIDENCE_IMMUTABLE');
    const hash = documentHash(JSON.stringify(packet));
    this.records.set(evidenceId, { packet, hash });
    return { evidenceId, revision: packet.revision, hash };
  }
  project(mode: 'full' | 'reference') {
    return [...this.records].map(([evidenceId, { packet, hash }]) => ({
      evidenceId, rootTaskId: this.rootTaskId, revision: packet.revision, hash, actor: packet.actor,
      unresolved: [...packet.unresolved],
      claims: packet.claims.map(({ body, ...descriptor }) => ({ ...structuredClone(descriptor), ...(mode === 'full' ? { body } : {}) }))
    }));
  }
  importFull(actor: string) {
    for (const [evidenceId, record] of this.records) for (const claim of record.packet.claims)
      this.markVisible(actor, { rootTaskId: this.rootTaskId, evidenceId, revision: record.packet.revision, hash: record.hash, claimId: claim.id });
  }
  private markVisible(actor: string, ref: EvidenceRef) { const set = this.visible.get(actor) ?? new Set<string>(); set.add(JSON.stringify([ref.rootTaskId, ref.evidenceId, ref.revision, ref.hash, ref.claimId])); this.visible.set(actor, set); }
  hasSeen(actor: string, ref: EvidenceRef) {
    const record = this.records.get(ref.evidenceId);
    return ref.rootTaskId === this.rootTaskId && !!record && record.hash === ref.hash && record.packet.revision === ref.revision &&
      record.packet.claims.some(c => c.id === ref.claimId) && (this.visible.get(actor)?.has(JSON.stringify([ref.rootTaskId, ref.evidenceId, ref.revision, ref.hash, ref.claimId])) ?? false);
  }
  read(actor: string, ref: EvidenceRef) {
    const record = this.records.get(ref.evidenceId);
    if (ref.rootTaskId !== this.rootTaskId || !record || record.hash !== ref.hash || record.packet.revision !== ref.revision) throw Error('EVIDENCE_REFERENCE_INVALID');
    const claim = record.packet.claims.find(c => c.id === ref.claimId);
    if (!claim) throw Error('EVIDENCE_CLAIM_UNKNOWN');
    this.markVisible(actor, ref);
    const result = structuredClone(claim);
    this.reads.push({ actor, ref: { ...ref }, bytes: Buffer.byteLength(JSON.stringify(result)) });
    return result;
  }
}
