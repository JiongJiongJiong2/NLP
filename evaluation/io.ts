import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

export const sha256 = (bytes: string | Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
export const jsonBytes = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** Exclusive writes preserve previous attempts; digests bind exact bytes. */
export function freezeJson(path: string, value: unknown): string {
  const bytes = jsonBytes(value);
  writeFileSync(path, bytes, { flag: 'wx' });
  const digest = sha256(bytes);
  writeFileSync(`${path}.sha256`, `${digest}\n`, { flag: 'wx' });
  return digest;
}

export function readFrozenJson(path: string): unknown {
  const bytes = readFileSync(path);
  if (sha256(bytes) !== readFileSync(`${path}.sha256`, 'utf8').trim()) throw new Error(`Frozen file digest mismatch: ${path}`);
  return JSON.parse(bytes.toString('utf8')) as unknown;
}
