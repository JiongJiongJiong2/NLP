import { readFileSync } from 'node:fs';
import { sha256 } from './io.js';

/** Bind the evaluator before execution without evaluating its answer module. */
export function localScorerIdentity(): string {
  const paths = ['./scorers/local.ts', './fixtures/local-v1/tasks.json', './scorer-identity.ts'];
  return `local-json-v1:${sha256(Buffer.concat(paths.map((path) => readFileSync(new URL(path, import.meta.url)))))}`;
}

export function codeScorerIdentity(): string {
  const paths = ['./scorers/code.ts', './scorers/code-hidden.json', './fixtures/code-v1/problems.json',
    './fixtures/code-v1/tasks.json', '../src/services/code-executor.ts', '../src/services/workspaces.ts',
    './adapters/code.ts', './contracts.ts', './io.ts', '../package-lock.json', './scorer-identity.ts'];
  return `local-code-v1:${sha256(Buffer.concat(paths.map((path) => readFileSync(new URL(path, import.meta.url)))))}`;
}
