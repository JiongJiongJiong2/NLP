import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ArtifactAuthority, ArtifactReceipt } from '../../../core/contracts.js';

export const documentHash = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');
export interface DocumentFile { filename: string; body: string }
/** Member-level immutable document authority. Public checks are structural, never semantic grades. */
export class DocumentDelivery implements ArtifactAuthority {
  private receipt?: ArtifactReceipt;
  constructor(readonly rootTaskId: string, readonly directory: string, readonly inputHash: string) {}
  submit(workUnitId: string, actor: string, files: DocumentFile[], required: string[], signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (actor !== 'owner' || this.receipt) throw Error('DELIVERY_OWNER_OR_ALREADY_COMMITTED');
    if (!files.length || !required.length || new Set(required).size !== required.length ||
        new Set(files.map(f => f.filename)).size !== files.length || files.length !== required.length) throw Error('DELIVERY_FILE_SET');
    for (const file of files) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*\.(md|txt)$/.test(file.filename) || !required.includes(file.filename)) throw Error('DELIVERY_FILENAME');
      if (!file.body.trim()) throw Error('DELIVERY_EMPTY');
    }
    mkdirSync(this.directory, { recursive: true });
    const id = randomUUID(), staging = join(this.directory, `.staging-${id}`), destination = join(this.directory, `bundle-${id}`);
    mkdirSync(staging);
    const manifest = { version: 1, rootTaskId: this.rootTaskId, workUnitId, actor, inputHash: this.inputHash,
      files: files.map(f => ({ filename: f.filename, sha256: documentHash(f.body), bytes: Buffer.byteLength(f.body) })) };
    for (const file of files) writeFileSync(join(staging, file.filename), file.body, { flag: 'wx' });
    const manifestText = JSON.stringify(manifest, null, 2) + '\n';
    writeFileSync(join(staging, 'manifest.json'), manifestText, { flag: 'wx' });
    signal?.throwIfAborted();
    // A single directory rename commits the complete immutable bundle.
    renameSync(staging, destination);
    this.receipt = { version: 2, id, rootTaskId: this.rootTaskId, workUnitId, actor, scope: 'root',
      goalId: this.rootTaskId, baseHash: this.inputHash, artifactHash: documentHash(manifestText),
      ref: join(destination, 'manifest.json'), publicCheckHash: documentHash(JSON.stringify({ structural: true, files: manifest.files })),
      syntax: 'valid', publicPassed: true, issuedAt: new Date().toISOString(), signature: randomUUID() };
    return { ...this.receipt };
  }
  verify(receipt: ArtifactReceipt, expected: { rootTaskId: string; scope?: 'root' | 'work'; actor?: string }) {
    if (!this.receipt || JSON.stringify(receipt) !== JSON.stringify(this.receipt) || expected.rootTaskId !== this.rootTaskId ||
      expected.scope && expected.scope !== 'root' || expected.actor && expected.actor !== 'owner') return false;
    try {
      const text = readFileSync(receipt.ref, 'utf8');
      if (documentHash(text) !== receipt.artifactHash) return false;
      const manifest = JSON.parse(text) as { files: { filename: string; sha256: string }[] };
      return manifest.files.every(f => documentHash(readFileSync(join(receipt.ref, '..', f.filename))) === f.sha256);
    } catch { return false; }
  }
  completion(workUnitId: string) {
    return this.receipt?.workUnitId === workUnitId && this.verify(this.receipt, { rootTaskId: this.rootTaskId, scope: 'root' }) ? { ...this.receipt } : undefined;
  }
}
