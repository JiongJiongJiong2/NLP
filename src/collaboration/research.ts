import { readFileSync, appendFileSync, lstatSync } from 'node:fs';
import { Script } from 'node:vm';
import { resolve, relative, isAbsolute, sep } from 'node:path';
import { Type } from '@sinclair/typebox';
import type { AgentTool } from '@mariozechner/pi-agent-core';

const allowedDomains = ['hkust.edu.hk', 'ust.hk', 'openai.com', 'turnitin.com', 'arxiv.org', 'stanford.edu', 'nist.gov', 'semiconductors.org', 'tsmc.com', 'asml.com', 'sec.gov', 'investor.gov', 'federalreserve.gov', 'sfc.hk', 'hkma.gov.hk', 'nvidia.com', 'amd.com', 'intel.com', 'micron.com', 'wsts.org', 'oecd.org', 'imf.org', 'worldbank.org', 'acm.org', 'nature.com'];
export interface ResearchOptions {
  askHuman?: (question: string, signal?: AbortSignal) => Promise<string>;
  allowedDomains?: readonly string[];
  redactLog?: (value: unknown) => unknown;
}
const decode = (text: string) => text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_all, code) => String.fromCodePoint(Number(code)));
export function plainText(html: string): string {
  return decode(html.replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}
async function download(url: URL, signal?: AbortSignal, search = false, domains: readonly string[] = allowedDomains): Promise<{ url: string; body: string }> {
  for (let redirects = 0; redirects < 4; redirects++) {
    if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('Only standard public HTTPS source URLs are supported');
    if (!(search && url.hostname === 'www.bing.com') && !domains.some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`))) throw new Error('Source domain is outside the configured research allowlist');
    const response = await fetch(url, { signal: AbortSignal.any([AbortSignal.timeout(20000), ...(signal ? [signal] : [])]), redirect: 'manual', headers: { 'user-agent': 'NLP-agent-workspace/1.0', accept: 'text/html,application/xml,text/plain' } });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) throw new Error('Source redirected without a location');
      url = new URL(location, url); continue;
    }
    if (!response.ok) { await response.body?.cancel(); throw new Error(`Source HTTP ${response.status}`); }
    if (!/text\/|xml|json/i.test(response.headers.get('content-type') ?? '')) { await response.body?.cancel(); throw new Error('Source is not HTML or text; PDFs are not supported by this tool'); }
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Source response body is missing');
    const chunks: Uint8Array[] = []; let bytes = 0;
    try {
      while (true) {
        const next = await reader.read(); if (next.done) break;
        bytes += next.value.length;
        if (bytes > 1_000_000) throw new Error('Source exceeds 1 MB download limit');
        chunks.push(next.value);
      }
    } finally { await reader.cancel(); }
    return { url: url.href, body: Buffer.concat(chunks).toString('utf8') };
  }
  throw new Error('Source redirect limit exceeded');
}

export function createResearchTools(root: string, logPath: string, live: boolean, guard: () => void, options: ResearchOptions = {}): AgentTool[] {
  const domains = options.allowedDomains ?? allowedDomains;
  let retrievals = 0;
  const reserve = () => { if (++retrievals > 8) throw new Error('Research retrieval budget exhausted for this execution. Write an evidence-limited deliverable using existing sources and disclose missing evidence.'); };
  const result = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }], details: {} });
  const log = (value: unknown) => appendFileSync(logPath, `${JSON.stringify(options.redactLog?.({ timestamp: new Date().toISOString(), ...value as object }) ?? { timestamp: new Date().toISOString(), ...value as object })}\n`, { mode: 0o600 });
  return [
    { name: 'web_search', label: 'Search public web', description: 'Search the public web for evidence. Results are leads, not verified facts. Open official or academic sources with web_fetch. Search may be unavailable.', parameters: Type.Object({ query: Type.String({ minLength: 1, maxLength: 300 }) }, { additionalProperties: false }),
      execute: async (_id, params, signal) => {
        guard(); if (!live) return result({ unavailable: true, reason: 'Offline mode: no search requests made.' });
        reserve();
        const query = (params as { query: string }).query;
        const url = new URL('https://www.bing.com/search'); url.searchParams.set('format', 'rss'); url.searchParams.set('q', query);
        const response = await download(url, signal, true, domains);
        const items = [...response.body.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 6).map((match) => {
          const field = (name: string) => decode(match[1]!.match(new RegExp(`<${name}>([\\s\\S]*?)<\\/${name}>`))?.[1] ?? '');
          return { title: plainText(field('title')), url: field('link'), snippet: plainText(field('description')) };
        });
        log({ tool: 'web_search', query, items });
        return result({ retrievedAt: new Date().toISOString(), items, sourceAllowlist: domains });
      } },
    { name: 'web_fetch', label: 'Read public source', description: `Read a public HTML/text source. Configured domains: ${domains.join(', ')}. No PDF extraction. Do not invent access if this tool fails.`, parameters: Type.Object({ url: Type.String({ maxLength: 2000 }) }, { additionalProperties: false }),
      execute: async (_id, params, signal) => {
        guard(); if (!live) return result({ unavailable: true, reason: 'Offline mode: no fetch requests made.' });
        reserve();
        const response = await download(new URL((params as { url: string }).url), signal, false, domains);
        const main = response.body.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? response.body;
        const links = [...main.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((match) => {
          try { return { url: new URL(decode(match[1]!), response.url).href, label: plainText(match[2]!).slice(0, 160) }; } catch { return undefined; }
        }).filter((item) => item && item.label && item.url.startsWith('https:')).slice(0, 30);
        const data = { url: response.url, retrievedAt: new Date().toISOString(), title: plainText(response.body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ''), text: plainText(main).slice(0, 12000), links };
        log({ tool: 'web_fetch', ...data }); return result(data);
      } },
    { name: 'artifact_check', label: 'Check saved artifact', description: 'Check an existing HTML or Markdown artifact. For HTML, parse inline classic JavaScript for syntax only; this does not execute code or prove UI behavior.', parameters: Type.Object({ path: Type.String({ minLength: 1, maxLength: 500 }) }, { additionalProperties: false }),
      execute: async (_id, params) => {
        guard(); const path = resolve(root, (params as { path: string }).path); const rel = relative(root, path);
        if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error('Artifact must stay inside workspace');
        let cursor = root;
        for (const segment of ['', ...rel.split(sep)]) {
          cursor = segment ? resolve(cursor, segment) : cursor;
          if (lstatSync(cursor).isSymbolicLink()) throw new Error('Artifact paths cannot follow symbolic links');
        }
        const info = lstatSync(path);
        if (!info.isFile() || info.size > 100_000) throw new Error('Artifact must be a regular file no larger than 100 KB');
        const source = readFileSync(path, 'utf8');
        const errors: string[] = []; let scripts = 0;
        if (/\.html$/i.test(path)) for (const match of source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
          if (/src\s*=|type\s*=\s*["'](?:module|application\/json)/i.test(match[1]!)) continue;
          scripts++; try { new Script(match[2]!, { filename: rel }); } catch (error) { errors.push(error instanceof Error ? error.message : 'JavaScript syntax error'); }
        }
        const data = { path: rel, bytes: Buffer.byteLength(source), inlineScriptsChecked: scripts, syntaxErrors: errors, browserBehaviorTested: false };
        log({ tool: 'artifact_check', ...data }); return result(data);
      } },
    { name: 'ask_human', label: 'Ask the requester', description: 'Ask the actual human for missing essential information. With an interactive channel this waits for their real answer within the original deadline. Without one, it records an unanswered question; never treat it as consent.', parameters: Type.Object({ question: Type.String({ minLength: 1, maxLength: 1000 }) }, { additionalProperties: false }),
      execute: async (_id, params, signal) => {
        guard(); const question = (params as { question: string }).question;
        log({ tool: 'ask_human', question, status: 'pending' });
        if (!options.askHuman) return result({ pending: true, answer: null, instruction: 'No human channel or answer is available. Disclose missing information; do not invent approval or preferences.' });
        if (signal?.aborted) throw signal.reason ?? new Error('Human question cancelled');
        const answer = await options.askHuman(question, signal);
        if (!answer.trim()) throw new Error('Human answer must not be empty');
        log({ tool: 'ask_human', question, status: 'answered', answer });
        return result({ pending: false, answer });
      } },
  ];
}
