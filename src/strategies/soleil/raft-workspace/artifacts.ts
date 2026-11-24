import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { assertArtifactPathNoLinks } from '../../../scenarios/workspace.js';

export interface WorkspaceArtifact { path: string; bytes: number }
export function artifactPath(root: string, input: string): string {
  const base = resolve(root), path = resolve(base, input), rel = relative(base, path);
  assertArtifactPathNoLinks(base);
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
  try { assertArtifactPathNoLinks(root); } catch { return []; }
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

export function previewType(path: string): string {
  const types: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
  return types[extname(path).toLowerCase()] ?? 'text/plain; charset=utf-8';
}

/** A bounded ZIP of the actual workspace files, preserving relative directories. */
export function artifactZip(root: string, paths: readonly string[]): Buffer {
  const unique = [...new Set(paths)];
  if (!unique.length || unique.length > 200) throw new Error('Choose 1 to 200 available artifacts');
  const local: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const input of unique) {
    const path = artifactPath(root, input), name = relative(resolve(root), path).split(sep).join('/');
    if (name.includes('\\')) throw new Error('Archive paths must use POSIX separators');
    const filename = Buffer.from(name), content = readFileSync(path), compressed = deflateRawSync(content);
    let crc = 0xffffffff;
    for (const byte of content) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    crc = (crc ^ 0xffffffff) >>> 0;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x800, 6);
    header.writeUInt16LE(8, 8); header.writeUInt16LE(0x21, 12); header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(compressed.length, 18); header.writeUInt32LE(content.length, 22); header.writeUInt16LE(filename.length, 26);
    local.push(header, filename, compressed);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x800, 8); entry.writeUInt16LE(8, 10); entry.writeUInt16LE(0x21, 14);
    entry.writeUInt32LE(crc, 16); entry.writeUInt32LE(compressed.length, 20); entry.writeUInt32LE(content.length, 24);
    entry.writeUInt16LE(filename.length, 28); entry.writeUInt32LE(offset, 42); central.push(entry, filename);
    offset += header.length + filename.length + compressed.length;
  }
  const index = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(unique.length, 8); end.writeUInt16LE(unique.length, 10);
  end.writeUInt32LE(index.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, index, end]);
}
