import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type { RunConfig } from '../../../core/contracts.js';
import type { TeacherFullFreeze } from './budget.js';

export const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export const TEACHER_PACK = 'benchmarks/mid-test/pack.json';
export const TEACHER_STATE = '.cache/jionglehe-teacher-full';
export const TEACHER_LEDGER = TEACHER_STATE + '/live-budget.json';
export function teacherInformationCutoff(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)!.value).join('-');
}
export function publicConfiguration(config: RunConfig) {
  const { apiKey: _secret, ...runtime } = config.runtime;
  return { ...config, runtime };
}

/** Hashes actual executable inputs. It does not grade any Agent output. */
export function teacherExecutionSnapshot(root = process.cwd()) {
  const files: { path: string; sha256: string }[] = [];
  const visit = (path: string) => {
    const full = resolve(root, path); const stat = lstatSync(full);
    if (stat.isSymbolicLink()) throw new Error('Execution snapshot refuses linked inputs');
    if (stat.isDirectory()) for (const name of readdirSync(full).sort()) visit(join(path, name));
    else if (stat.isFile()) files.push({ path: relative(root, full).replaceAll('\\', '/'), sha256: hash(readFileSync(full)) });
  };
  for (const path of ['src', 'configs', 'examples', 'benchmarks/mid-test', 'package.json', 'package-lock.json']) visit(path);
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { files, sha256: hash(JSON.stringify(files)) };
}
export function createTeacherFreeze(config: RunConfig, imageId: string, root = process.cwd()): TeacherFullFreeze {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  if (git('status', '--porcelain')) throw new Error('A final suite requires a clean committed candidate');
  if (!/^sha256:[a-f0-9]{64}$/.test(imageId)) throw new Error('An inspected Docker image ID is required');
  const snapshot = teacherExecutionSnapshot(root);
  const published = publicConfiguration(config);
  return {
    candidateCommit: git('rev-parse', 'HEAD'), executionSha256: snapshot.sha256,
    configurationSha256: hash(JSON.stringify(published)), taskPackSha256: hash(readFileSync(resolve(root, TEACHER_PACK))),
    modelConfigurationSha256: hash(JSON.stringify(published.runtime)),
    acceptanceSha256: hash(JSON.stringify(snapshot.files.filter(file => /teacher-full\/(acceptance|requirements)\.ts$/.test(file.path)))),
    dockerImageSha256: imageId.slice(7),
  };
}
export function assertTeacherFreeze(expected: TeacherFullFreeze, actual: TeacherFullFreeze) {
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  if ([...keys].some(key => expected[key] !== actual[key])) throw new Error('Final suite candidate, environment or configuration changed; close the suite before another candidate');
}
