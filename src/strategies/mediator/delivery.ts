import { posix } from 'node:path';
import { Script } from 'node:vm';
import type { ArtifactWorkspace } from '../../scenarios/workspace.js';

export type Files = ReturnType<ArtifactWorkspace['list']>;
export type Domain = 'software' | 'newsroom' | 'fund';

export function changedFiles(before: Files, after: Files): string[] {
  const hashes = new Map(before.map(file => [file.path, file.sha256]));
  return after.filter(file => file.bytes > 0 && hashes.get(file.path) !== file.sha256).map(file => file.path);
}

/** Structural preflight for the standalone local web delivery selected by this adapter.
 * Compile ordinary browser scripts for syntax only. Never execute generated code here. */
function webEntryIssue(workspace: ArtifactWorkspace, entry: string, files: Files): string | undefined {
  const html = workspace.read(entry);
  if (!/<(?:html|body|main|form|section|div|button|input)\b/i.test(html)) return entry + ': no page markup';
  if ((html.match(/<script\b/gi) ?? []).length !== (html.match(/<\/script\s*>/gi) ?? []).length) return entry + ': incomplete script element';
  for (const tag of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const attrs = tag[1] ?? '';
    const type = /\btype\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1]?.toLowerCase();
    if (type && !['text/javascript', 'application/javascript', 'module'].includes(type)) continue;
    const source = /\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(attrs);
    const src = source?.slice(1).find(Boolean);
    if (src && /^(?:[a-z]+:|\/\/)/i.test(src)) continue;
    let code = tag[2] ?? '';
    let path = entry;
    if (src) {
      const pathname = src.split(/[?#]/)[0]!;
      path = posix.normalize(pathname.startsWith('/') ? pathname.slice(1) : posix.join(posix.dirname(entry), pathname));
      if (!files.some(file => file.path === path)) return entry + ': missing script ' + path;
      code = workspace.read(path);
    }
    if (type === 'module') continue;
    try { new Script(code, { filename: path }); }
    catch (error) { return path + ': ' + (error instanceof Error ? error.message : 'invalid script syntax'); }
  }
}

export function deliveryIssues(workspace: ArtifactWorkspace, before: Files, domain: Domain, stageId: string): string[] {
  const files = workspace.list();
  const changed = changedFiles(before, files);
  const needsPage = domain === 'software' || (domain === 'fund' && stageId === 'task-2');
  if (!needsPage) return changed.some(path => /\.(?:md|txt|html?|pdf|csv)$/i.test(path))
    ? [] : ['Missing a new or updated article, report or client deliverable for this stage.'];
  const pages = files.filter(file => /\.html?$/i.test(file.path));
  if (!pages.length) return ['Missing a browser entry page. Save an HTML deliverable with write_artifact.'];
  if (!changed.some(path => /\.(?:html?|[cm]?js|css)$/i.test(path))) return ['No new or updated web implementation for this stage.'];
  const issues = pages.map(file => webEntryIssue(workspace, file.path, files)).filter((issue): issue is string => !!issue);
  return issues;
}
