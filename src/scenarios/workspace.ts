import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, parse, relative, resolve, sep, win32 } from 'node:path';

export interface ArtifactFile {
  path: string;
  bytes: number;
  sha256: string;
}

export const ARTIFACT_LIMITS = Object.freeze({
  fileBytes: 1024 * 1024,
  totalBytes: 10 * 1024 * 1024,
  files: 200,
});

interface CapturedFile extends ArtifactFile { content: Buffer }

function within(root: string, candidate: string): boolean {
  const suffix = relative(root, candidate);
  return suffix === '' || (!isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith(`..${sep}`));
}

/** Check every existing ancestor, including the workspace root itself. */
export function assertArtifactPathNoLinks(path: string): void {
  const absolute = resolve(path);
  let current = parse(absolute).root;
  const parts = relative(current, absolute).split(sep).filter(Boolean);
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    let status;
    try { status = lstatSync(current); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    if (status.isSymbolicLink()) throw new Error('Artifact paths must not traverse symbolic links or junctions.');
    if (index < parts.length - 1 && !status.isDirectory()) throw new Error('Artifact parent must be a directory.');
  }
}

function parts(path: string): string[] {
  if (!path || isAbsolute(path) || win32.isAbsolute(path) || /[:\0<>"|?*]/u.test(path)) {
    throw new Error('Artifact path must be a relative path inside the workspace.');
  }
  const segments = path.split(/[\\/]/u);
  if (segments.some((part) => !part || part === '.' || part === '..' || /[. ]$/u.test(part))) {
    throw new Error('Artifact path must not contain empty, dot, parent, or ambiguous path segments.');
  }
  for (const segment of segments) {
    const lower = segment.toLowerCase();
    if (lower === '.env' || lower.startsWith('.env.') ||
        ['.git', 'node_modules', '.ssh', '.aws', 'credentials', 'credentials.json', 'id_rsa', 'id_ed25519'].includes(lower)) {
      throw new Error('Credential files and internal directories are not artifact paths.');
    }
    if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(segment)) {
      throw new Error('Artifact path contains a reserved device name.');
    }
  }
  return segments;
}

function publicFile(file: CapturedFile): ArtifactFile {
  return { path: file.path, bytes: file.bytes, sha256: file.sha256 };
}

/**
 * A bounded file store for local scenario artifacts, not a sandbox for arbitrary
 * member code. Snapshot copies have independent bytes and never follow links.
 */
export class ArtifactWorkspace {
  readonly root: string;

  constructor(root: string, private readonly secrets: readonly string[] = []) {
    this.root = resolve(root);
    assertArtifactPathNoLinks(this.root);
    mkdirSync(this.root, { recursive: true });
    assertArtifactPathNoLinks(this.root);
    if (!lstatSync(this.root).isDirectory()) throw new Error('Artifact workspace root must be a directory.');
  }

  private target(path: string): string {
    const target = resolve(this.root, ...parts(path));
    if (!within(this.root, target) || target === this.root) throw new Error('Artifact path escapes the workspace.');
    assertArtifactPathNoLinks(target);
    return target;
  }

  private checkSecrets(content: Buffer): void {
    for (const secret of this.secrets) {
      if (secret && content.includes(Buffer.from(secret, 'utf8'))) {
        throw new Error('Artifact content contains a configured secret; remove it before submission.');
      }
    }
  }

  private capture(checkSecrets = false): CapturedFile[] {
    assertArtifactPathNoLinks(this.root);
    const files: CapturedFile[] = [];
    let total = 0;
    const visit = (directory: string): void => {
      for (const name of readdirSync(directory).sort()) {
        const path = join(directory, name);
        const portable = relative(this.root, path).split(sep).join('/');
        if (portable.includes('\\')) throw new Error('Artifact filesystem names must use portable path segments.');
        this.target(portable);
        const status = lstatSync(path);
        if (status.isDirectory()) { visit(path); continue; }
        if (!status.isFile()) throw new Error('Artifacts must be regular files or directories.');
        if (status.nlink > 1) throw new Error('Artifacts must not be hard links.');
        if (status.size > ARTIFACT_LIMITS.fileBytes) throw new Error('Artifact file exceeds the 1 MiB limit.');
        if (files.length >= ARTIFACT_LIMITS.files) throw new Error('Artifact workspace exceeds the 200 file limit.');
        const content = readFileSync(path);
        if (content.length > ARTIFACT_LIMITS.fileBytes) throw new Error('Artifact file exceeds the 1 MiB limit.');
        total += content.length;
        if (total > ARTIFACT_LIMITS.totalBytes) throw new Error('Artifact workspace exceeds the 10 MiB total limit.');
        if (checkSecrets) this.checkSecrets(content);
        files.push({ path: portable, bytes: content.length, sha256: createHash('sha256').update(content).digest('hex'), content });
      }
    };
    visit(this.root);
    return files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  }

  write(path: string, content: string): void {
    this.writeContent(path, content, false);
  }

  /** Validate before replacing one file with a fully written same-directory temporary file. */
  writeAtomic(path: string, content: string): void {
    this.writeContent(path, content, true);
  }

  private writeContent(path: string, content: string, atomic: boolean): void {
    const target = this.target(path);
    const bytes = Buffer.from(content, 'utf8');
    if (bytes.length > ARTIFACT_LIMITS.fileBytes) throw new Error('Artifact file exceeds the 1 MiB limit.');
    this.checkSecrets(bytes);
    const files = this.capture();
    const existing = existsSync(target) ? lstatSync(target) : undefined;
    if (existing && !existing.isFile()) throw new Error('Artifact write target must be a regular file.');
    if (existing && existing.nlink > 1) throw new Error('Artifacts must not be hard links.');
    if (!existing && files.length >= ARTIFACT_LIMITS.files) throw new Error('Artifact workspace exceeds the 200 file limit.');
    const total = files.reduce((sum, file) => sum + file.bytes, 0) - (existing?.size ?? 0) + bytes.length;
    if (total > ARTIFACT_LIMITS.totalBytes) throw new Error('Artifact workspace exceeds the 10 MiB total limit.');
    mkdirSync(dirname(target), { recursive: true });
    assertArtifactPathNoLinks(target);
    if (!atomic) { writeFileSync(target, bytes); return; }
    const temporary = join(dirname(target), `.artifact-write-${randomUUID()}.tmp`);
    assertArtifactPathNoLinks(temporary);
    try {
      writeFileSync(temporary, bytes, { flag: 'wx' });
      assertArtifactPathNoLinks(target);
      renameSync(temporary, target);
    } finally {
      if (existsSync(temporary)) unlinkSync(temporary);
    }
  }

  read(path: string): string {
    const target = this.target(path);
    const status = lstatSync(target);
    if (!status.isFile()) throw new Error('Artifact read target must be a regular file.');
    if (status.nlink > 1) throw new Error('Artifacts must not be hard links.');
    if (status.size > ARTIFACT_LIMITS.fileBytes) throw new Error('Artifact file exceeds the 1 MiB limit.');
    const content = readFileSync(target);
    if (content.length > ARTIFACT_LIMITS.fileBytes) throw new Error('Artifact file exceeds the 1 MiB limit.');
    return content.toString('utf8');
  }

  list(): ArtifactFile[] { return this.capture().map(publicFile); }

  snapshot(destination: string): ArtifactFile[] {
    const target = resolve(destination);
    if (within(this.root, target)) throw new Error('Artifact snapshot destination must be outside the workspace.');
    assertArtifactPathNoLinks(target);
    if (existsSync(target)) throw new Error('Artifact snapshot destination already exists.');
    const files = this.capture(true);
    mkdirSync(dirname(target), { recursive: true });
    assertArtifactPathNoLinks(target);
    mkdirSync(target);
    for (const file of files) {
      const output = resolve(target, ...parts(file.path));
      mkdirSync(dirname(output), { recursive: true });
      assertArtifactPathNoLinks(output);
      writeFileSync(output, file.content, { flag: 'wx' });
    }
    return files.map(publicFile);
  }
}
