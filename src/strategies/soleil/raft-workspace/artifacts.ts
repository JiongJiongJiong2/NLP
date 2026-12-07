import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

export interface WorkspaceArtifact { path: string; bytes: number }
export function artifactPath(root: string, input: string): string {
  const base = resolve(root), path = resolve(base, input), rel = relative(base, path);
  if (!rel || isAbsolute(input) || rel === '..' || rel.startsWith(`..${sep}`)) throw new Error('Artifact path must stay inside workspace');
  let cursor = base;
  for (const segment of ['', ...rel.split(sep)]) {
    cursor = segment ? resolve(cursor, segment) : cursor;
    if (lstatSync(cursor).isSymbolicLink()) throw new Error('Artifact paths cannot follow symbolic links');
  }
  const info = lstatSync(path);
  if (!info.isFile() || info.size > 100000) throw new Error('Artifact must be a regular file no larger than 100 KB');
  return path;
}
export function listArtifacts(root?: string): WorkspaceArtifact[] {
  if (!root || !existsSync(root) || lstatSync(root).isSymbolicLink()) return [];
  const files: WorkspaceArtifact[] = [];
  let visited = 0;
  const walk = (directory: string, depth: number) => {
    if (depth > 8) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (++visited > 1000 || files.length >= 200) break;
      const path = resolve(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) walk(path, depth + 1);
      else if (entry.isFile()) {
        try { const safe = artifactPath(root, relative(root, path)); files.push({ path: relative(root, safe), bytes: lstatSync(safe).size }); } catch { /* Oversized or changing files are unavailable. */ }
      }
    }
  };
  walk(resolve(root), 0);
  return files.sort((a, b) => a.path.localeCompare(b.path));
}
export function readArtifact(root: string, input: string): Buffer { return readFileSync(artifactPath(root, input)); }
