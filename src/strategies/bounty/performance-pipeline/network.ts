import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type } from '@sinclair/typebox';
import { digest, parse } from '../text-evidence/contracts.js';
import { terms } from '../text-evidence/corpus.js';
import type { Actor } from './contracts.js';
import type { PipelineSession } from './session.js';
const origin = 'https://www.rfc-editor.org';
/** No arbitrary URLs, credentials, redirects, background fetches, or implicit retries. */
export class RfcNetwork {
  constructor(readonly fetcher: typeof fetch = fetch) {}
  private async get(path: string, limit: number, signal?: AbortSignal, onRequest?: (url: string) => void) {
    const cancellation = signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000);
    onRequest?.(`${origin}${path}`);
    const response = await this.fetcher(`${origin}${path}`, { signal: cancellation, redirect: 'error', credentials: 'omit', headers: { Accept: 'text/plain' } });
    if (!response.ok || !response.body) throw Error(`RFC_HTTP_${response.status}`);
    const chunks: Uint8Array[] = []; let bytes = 0;
    const reader = response.body.getReader();
    try {
      while (true) { const part = await reader.read(); if (part.done) break; bytes += part.value.length; if (bytes > limit) throw Error('RFC_BYTE_LIMIT'); chunks.push(part.value); }
    } finally { await reader.cancel(); }
    cancellation.throwIfAborted();
    const raw = Buffer.concat(chunks); return { text: new TextDecoder('utf-8', { fatal: true }).decode(raw), sha256: digest(raw), url: `${origin}${path}`, bytes, fetchedAt: new Date().toISOString() };
  }
  async search(query: string, signal?: AbortSignal, onRequest?: (url: string) => void) {
    if (!query.trim() || query.length > 400) throw Error('RFC_QUERY');
    const index = await this.get('/rfc-index.txt', 4 * 1024 * 1024, signal, onRequest);
    if (!index.text.includes('RFC INDEX')) throw Error('RFC_INDEX_CONTENT');
    const tokens = terms(query);
    const rows = index.text.split(/\n(?=\d{1,5}\s)/).map(block => {
      const match = block.match(/^(\d{1,5})\s+([\s\S]+)/); if (!match) return null;
      const number = Number(match[1]), summary = match[2]!.replace(/\s+/g, ' ').trim();
      const words = new Set(terms(`rfc${number} ${number} ${summary}`)), score = tokens.filter(t => words.has(t)).length;
      return { number, summary: summary.slice(0, 1000), url: `${origin}/rfc/rfc${number}.txt`, score };
    }).filter((row): row is NonNullable<typeof row> => row !== null && row.score > 0).sort((a,b) => b.score-a.score || b.number-a.number);
    return { query, indexUrl: index.url, indexSha256: index.sha256, fetchedAt: index.fetchedAt, total: rows.length, results: rows.slice(0,5) };
  }
  async read(number: number, offset = 0, length = 6000, signal?: AbortSignal, onRequest?: (url: string) => void) {
    if (!Number.isSafeInteger(number) || number < 1 || number > 99999 || !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length < 1 || length > 6000) throw Error('RFC_RANGE');
    const source = await this.get(`/rfc/rfc${number}.txt`, 2 * 1024 * 1024, signal, onRequest);
    if (!new RegExp(`(?:Request for Comments:\\s*|RFC\\s+)${number}\\b`).test(source.text.slice(0, 1000))) throw Error('RFC_DOCUMENT_IDENTITY');
    const text = source.text.slice(offset, offset + length);
    if (!text) throw Error('RFC_OFFSET_EMPTY');
    return { reference: { docId: `online-rfc${number}-${source.sha256.slice(0,12)}`, passageId: `offset${offset}-length${text.length}`, passageSha256: digest(text) },
      sourceSha256: source.sha256, url: source.url, fetchedAt: source.fetchedAt, sourceBytes: source.bytes, offsetUtf16: offset, nextOffsetUtf16: offset + text.length < source.text.length ? offset + text.length : null, text };
  }
  tools(session: PipelineSession, actor: Actor, unit: string): AgentTool[] {
    const searchSchema = Type.Object({ query: Type.String({ minLength: 1, maxLength: 400 }) }, { additionalProperties: false });
    const readSchema = Type.Object({ number: Type.Integer({ minimum: 1, maximum: 99999 }), offset: Type.Optional(Type.Integer({ minimum: 0 })), length: Type.Optional(Type.Integer({ minimum: 1, maximum: 6000 })) }, { additionalProperties: false });
    return [{ name: 'search_internet_rfcs', label: 'search_internet_rfcs', parameters: searchSchema,
      description: 'Search the live RFC Editor Internet catalog; five ranked results with index hash. Network capability is scoped to official RFC text, not a general web engine. Search summaries do not authorize citations.',
      execute: async (_id, input, signal) => { const p = parse(searchSchema, input); return { content: [{ type: 'text', text: JSON.stringify(await this.search(p.query, signal, url => session.emit('member.bounty.performance.network_request.started', { url, kind: 'index' }, { taskId: unit, agentId: actor }))) }], details: {} }; } },
    { name: 'fetch_internet_rfc', label: 'fetch_internet_rfc', parameters: readSchema,
      description: 'Fetch an official RFC text slice, at most6000 UTF-16 units. Records URL, full raw-byte source hash, slice hash and actor/unit access for citation. Follow offsets to read more. No arbitrary URL or redirects.',
      execute: async (_id, input, signal) => { const p = parse(readSchema, input), row = await this.read(p.number, p.offset, p.length, signal, url => session.emit('member.bounty.performance.network_request.started', { url, kind: 'document' }, { taskId: unit, agentId: actor })); signal?.throwIfAborted(); session.registerOnline(actor, unit, row); return { content: [{ type: 'text', text: JSON.stringify(row) }], details: {} }; } }];
  }
}
