import type { SearchResponse } from './research.js';

/** Mechanical transport of observed search results; no topic selection or rewritten conclusions. */
export function extractInstalledSearchResponse(raw: unknown, count: number): SearchResponse {
  if (!Number.isSafeInteger(count) || count < 1 || count > 6) throw new Error('Invalid observed result count');
  const value = raw as { isError?: boolean; content?: { type?: string; text?: string }[] };
  if (value?.isError || !Array.isArray(value?.content)) throw new Error('Installed search service did not return a successful observation');
  const results: SearchResponse['results'] = [];
  const seen = new Set<string>();
  for (const block of value.content) {
    if (block.type !== 'text' || typeof block.text !== 'string') continue;
    const pattern = /^([^\n]+) \((https?:\/\/[^\n]+)\)\r?\n【[^\n]+?】([^\n]*)/gmu;
    for (const match of block.text.matchAll(pattern)) {
      const [, title, url, summary] = match;
      if (!title || !url || seen.has(url)) continue;
      const parsed = new URL(url);
      if (parsed.username || parsed.password) continue;
      seen.add(url);
      results.push({ title, url, snippet: (summary ?? '').replace(/^\s*\[wordlim: \d+\]\s*/u, '').trim() });
      if (results.length === count) break;
    }
    if (results.length === count) break;
  }
  if (!results.length) throw new Error('No supported observed search-result records; raw response retained, no results invented');
  return { provider: 'installed-search-service', scope: 'Exact system Agent query; service result order preserved; title/URL/snippet copied mechanically.', results,
    notes: ['Search snippets are discovery evidence. The Agent must fetch and evaluate the original page before relying on a claim.'] };
}
