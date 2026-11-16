import { readFileSync } from 'node:fs';
import { loadNaturalInput } from '../course-natural/entry.js';
import { documentHash } from './delivery.js';
/** Reuse the existing natural-input validation and source size/type policy. */
export function loadHandoffInput(path: string) {
  const loaded = loadNaturalInput(path);
  const sources = loaded.sourceManifest.map(source => {
    const raw = readFileSync(source.path);
    if (documentHash(raw) !== source.rawSha256) throw Error('HANDOFF_SOURCE_CHANGED_DURING_LOAD');
    // Fatal UTF-8 decoding prevents silently replacing malformed source bytes.
    const body = new TextDecoder('utf-8', { fatal: true }).decode(raw);
    return { id: source.id, title: source.name, body };
  });
  return { input: loaded.input, sources, sourceManifest: loaded.sourceManifest };
}
