import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { assertArtifactPathNoLinks } from '../../../scenarios/workspace.js';
import type { WorkspaceService } from './workspace.js';

export interface WorkspaceInfo { id: string; name: string; createdAt: string }
export class WorkspaceDirectoryError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}
const managedId = /^workspace-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const normalizedName = (name: string) => name.normalize('NFKC').toLowerCase();
function nameText(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 120 || /[\x00-\x1f\x7f]/.test(value)) throw new WorkspaceDirectoryError('工作区名称须为 1 至 120 个字符，不能包含控制字符');
  return value.trim();
}

/** A single-user directory of isolated services; no process-global selected workspace. */
export class WorkspaceDirectory {
  readonly defaultWorkspaceId = 'default';
  private readonly root: string;
  private readonly catalogPath: string;
  private records: WorkspaceInfo[];
  private readonly services = new Map<string, WorkspaceService>();

  constructor(legacy: WorkspaceService, private readonly createService: (statePath: string) => WorkspaceService) {
    this.root = dirname(legacy.statePath);
    this.catalogPath = join(this.root, 'workspaces.json');
    this.checkRoot();
    this.services.set(this.defaultWorkspaceId, legacy);
    if (existsSync(this.catalogPath)) {
      this.checkCatalog();
      const value = JSON.parse(readFileSync(this.catalogPath, 'utf8')) as { version: number; workspaces: WorkspaceInfo[] };
      if (value.version !== 1 || !Array.isArray(value.workspaces)) throw new WorkspaceDirectoryError('工作区目录清单格式无效');
      const ids = new Set<string>(), names = new Set<string>();
      for (const entry of value.workspaces) {
        if (!entry || typeof entry !== 'object' || Object.keys(entry).some(key => !['id', 'name', 'createdAt'].includes(key)) ||
            typeof entry.id !== 'string' || (entry.id !== this.defaultWorkspaceId && !managedId.test(entry.id)) || ids.has(entry.id) ||
            nameText(entry.name) !== entry.name || names.has(normalizedName(entry.name)) || typeof entry.createdAt !== 'string' || !Number.isFinite(Date.parse(entry.createdAt))) throw new WorkspaceDirectoryError('工作区目录清单包含无效或重复项目');
        ids.add(entry.id); names.add(normalizedName(entry.name));
      }
      if (!ids.has(this.defaultWorkspaceId)) throw new WorkspaceDirectoryError('工作区目录清单缺少历史工作区');
      this.records = value.workspaces;
    } else {
      this.records = [{ id: this.defaultWorkspaceId, name: '历史工作区', createdAt: new Date().toISOString() }];
      this.save(this.records);
    }
  }

  list(): WorkspaceInfo[] { return structuredClone(this.records); }
  private checkRoot() {
    assertArtifactPathNoLinks(this.root);
    mkdirSync(this.root, { recursive: true, mode: 0o700 });
    assertArtifactPathNoLinks(this.root);
    if (!lstatSync(this.root).isDirectory()) throw new WorkspaceDirectoryError('工作区存储根目录无效');
  }
  private checkCatalog() {
    assertArtifactPathNoLinks(this.catalogPath);
    if (!existsSync(this.catalogPath)) return;
    const info = lstatSync(this.catalogPath);
    if (!info.isFile() || info.nlink !== 1 || info.size > 2_000_000) throw new WorkspaceDirectoryError('工作区目录清单无效或过大');
  }
  private save(records: WorkspaceInfo[]) {
    const contents = this.serialize(records);
    this.checkRoot(); this.checkCatalog();
    const temporary = `${this.catalogPath}.${randomUUID()}.tmp`;
    writeFileSync(temporary, contents, { mode: 0o600, flag: 'wx' });
    renameSync(temporary, this.catalogPath);
  }
  private serialize(records: WorkspaceInfo[]) {
    const contents = JSON.stringify({ version: 1, workspaces: records }, null, 2) + '\n';
    if (Buffer.byteLength(contents) > 2_000_000) throw new WorkspaceDirectoryError('工作区目录清单过大，当前更改未保存');
    return contents;
  }
  private record(id: string): WorkspaceInfo {
    const entry = this.records.find(entry => entry.id === id);
    if (!entry) throw new WorkspaceDirectoryError('工作区不存在，请重新选择', 404);
    return entry;
  }
  private availableName(value: unknown, currentId?: string) {
    const name = nameText(value);
    if (this.records.some(entry => entry.id !== currentId && normalizedName(entry.name) === normalizedName(name))) throw new WorkspaceDirectoryError('已有同名工作区，请换一个名称', 409);
    return name;
  }
  private managedPath(id: string) {
    if (!managedId.test(id)) throw new WorkspaceDirectoryError('工作区不存在，请重新选择', 404);
    const root = join(this.root, 'workspaces', id);
    assertArtifactPathNoLinks(root);
    if (!existsSync(root) || !lstatSync(root).isDirectory()) throw new WorkspaceDirectoryError('工作区存储目录缺失或无效');
    for (const [name, directory] of [['state.json', false], ['artifacts', true], ['uploads', true], ['artifacts.memory.json', false], ['artifacts.progress.json', false]] as const) {
      const path = join(root, name); assertArtifactPathNoLinks(path);
      if (!existsSync(path)) continue;
      const info = lstatSync(path);
      if (directory ? !info.isDirectory() : !info.isFile() || info.nlink !== 1) throw new WorkspaceDirectoryError('工作区存储文件无效');
    }
    return join(root, 'state.json');
  }
  private makeService(statePath: string) {
    const service = this.createService(statePath);
    if (service.statePath !== statePath) throw new WorkspaceDirectoryError('新工作区服务必须使用分配的独立存储目录');
    return service;
  }
  get(id: string): WorkspaceService {
    this.record(id);
    // Check cached services too: their directories may have changed on disk.
    const statePath = id === this.defaultWorkspaceId ? undefined : this.managedPath(id);
    let service = this.services.get(id);
    if (!service) { service = this.makeService(statePath!); this.services.set(id, service); }
    return service;
  }
  create(value: unknown): WorkspaceInfo {
    const name = this.availableName(value), entry = { id: `workspace-${randomUUID()}`, name, createdAt: new Date().toISOString() };
    const records = [...this.records, entry]; this.serialize(records);
    this.checkRoot();
    const parent = join(this.root, 'workspaces'); assertArtifactPathNoLinks(parent);
    mkdirSync(parent, { recursive: true, mode: 0o700 }); assertArtifactPathNoLinks(parent);
    mkdirSync(join(parent, entry.id), { mode: 0o700 });
    const service = this.makeService(this.managedPath(entry.id));
    this.save(records);
    this.records = records; this.services.set(entry.id, service);
    return structuredClone(entry);
  }
  rename(id: string, value: unknown): WorkspaceInfo {
    this.record(id);
    const name = this.availableName(value, id), records = this.records.map(entry => entry.id === id ? { ...entry, name } : entry);
    this.save(records); this.records = records;
    return structuredClone(this.record(id));
  }
}
