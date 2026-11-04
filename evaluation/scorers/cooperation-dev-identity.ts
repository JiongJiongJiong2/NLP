import { readFileSync } from 'node:fs';
import { sha256 } from '../io.js';
export function cooperationDevIdentity(): string {
  const files = ['./cooperation-dev.ts', './cooperation-dev-hidden.json', './cooperation-dev-identity.ts',
    '../adapters/cooperation-dev.ts', '../fixtures/cooperation-dev-v2/problems.json', '../fixtures/cooperation-dev-v2/tasks.json',
    '../../src/services/code-executor.ts', '../../src/services/workspaces.ts'];
  return `cooperation-dev-v2:${sha256(Buffer.concat(files.map((file) => readFileSync(new URL(file, import.meta.url)))))}`;
}
