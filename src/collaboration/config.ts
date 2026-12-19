import { parseConfig, readJson } from '../config.js';
import type { RunConfig } from '../core/contracts.js';

/** Shared setup for interactive and evaluation entry points; no dataset-specific limits. */
export function readCollaborationConfig(options: {
  configPath?: string;
  provider?: 'mock' | 'ust';
  maxModelCalls?: number;
  env?: NodeJS.ProcessEnv;
} = {}): RunConfig {
  const raw = readJson(options.configPath ?? 'configs/collaboration.mock.json') as {
    runtime: Record<string, unknown>; maxModelCalls?: number;
  };
  if (options.provider) raw.runtime.provider = options.provider;
  if (options.maxModelCalls !== undefined) raw.maxModelCalls = options.maxModelCalls;
  return parseConfig(raw, options.env ?? process.env);
}
