import { readFileSync } from 'node:fs';
import type { AgentDefinition, RunConfig, Task } from './core/contracts.js';
import { supportsDeepSeekThinking } from './runtime/deepseek-thinking.js';
import { CONTEXT_PROTOCOL_RESERVE } from './runtime/context-window.js';

type ObjectValue = Record<string, unknown>;
function object(value: unknown, name: string): ObjectValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${name} must be an object`);
  return value as ObjectValue;
}
function text(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${name} must be a non-empty string`);
  return value.trim();
}
function integer(value: unknown, fallback: number, name: string): number {
  const result = value ?? fallback;
  if (typeof result !== 'number' || !Number.isSafeInteger(result) || result < 1) throw new Error(`${name} must be a positive integer`);
  return result;
}
function identifier(value: unknown, name: string): string {
  const id = text(value, name);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(id) || ['__proto__', 'constructor', 'prototype'].includes(id)) {
    throw new Error(`${name} must be a safe identifier (letters, digits, hyphens, underscores; max 80 characters)`);
  }
  return id;
}
function strings(value: unknown, name: string): string[] {
  if (!Array.isArray(value)) throw new Error(`${name} must be an array`);
  return value.map((item) => text(item, name));
}
export function parseConfig(raw: unknown, env: NodeJS.ProcessEnv = process.env): RunConfig {
  const input = object(raw, 'config');
  const runtime = object(input.runtime, 'runtime');
  if (runtime.provider !== 'mock' && runtime.provider !== 'ust') throw new Error('runtime.provider must be mock or ust');
  if ('apiKey' in runtime) throw new Error('Keep credentials out of JSON; use UST_API_KEY in your local .env');
  if (input.strategy !== 'single' && input.strategy !== 'round-robin') throw new Error('strategy must be single or round-robin');
  if (!Array.isArray(input.agents) || input.agents.length === 0) throw new Error('agents must be a non-empty array');
  const agents: AgentDefinition[] = input.agents.map((value) => {
    const agent = object(value, 'agent');
    return { id: identifier(agent.id, 'agent.id'), systemPrompt: text(agent.systemPrompt, 'agent.systemPrompt'), capabilities: strings(agent.capabilities, 'agent.capabilities') };
  });
  if (new Set(agents.map((agent) => agent.id)).size !== agents.length) throw new Error('Duplicate agent IDs');
  const temperature = runtime.temperature ?? 0;
  if (typeof temperature !== 'number' || !Number.isFinite(temperature) || temperature < 0 || temperature > 2) throw new Error('temperature must be between 0 and 2');
  if (runtime.supportsUsageInStreaming !== undefined && typeof runtime.supportsUsageInStreaming !== 'boolean') throw new Error('supportsUsageInStreaming must be a boolean');
  const live = runtime.provider === 'ust';
  const deepSeek = live && supportsDeepSeekThinking(env.UST_BASE_URL) &&
    ['deepseek-flash', 'deepseek-v4-pro'].includes(env.UST_MODEL ?? '');
  const contextOverride = live ? env.UST_CONTEXT_WINDOW : undefined;
  const contextWindow = integer(contextOverride === undefined ? runtime.contextWindow : Number(contextOverride), deepSeek ? 131072 : 32768, 'contextWindow');
  const providerWindowOverride = live ? env.UST_PROVIDER_CONTEXT_WINDOW : undefined;
  const providerWindowValue = providerWindowOverride === undefined ? runtime.providerContextWindow : Number(providerWindowOverride);
  const providerContextWindow = providerWindowValue === undefined ? undefined : integer(providerWindowValue, 0, 'providerContextWindow');
  const outputOverride = live ? env.UST_MAX_OUTPUT_TOKENS : undefined;
  const continuationOverride = live ? env.UST_MAX_OUTPUT_CONTINUATIONS : undefined;
  const maxOutputTokens = integer(outputOverride === undefined ? runtime.maxOutputTokens : Number(outputOverride), live ? 16384 : 1024, 'maxOutputTokens');
  if (maxOutputTokens > contextWindow) throw new Error('maxOutputTokens must not exceed contextWindow');
  if (providerContextWindow !== undefined && maxOutputTokens + CONTEXT_PROTOCOL_RESERVE >= providerContextWindow) {
    throw new Error('providerContextWindow must leave room for input after the output and protocol reserve');
  }
  const maxOutputContinuations = continuationOverride === undefined ? (runtime.maxOutputContinuations ?? 2) : Number(continuationOverride);
  if (typeof maxOutputContinuations !== 'number' || !Number.isSafeInteger(maxOutputContinuations) || maxOutputContinuations < 0 || maxOutputContinuations > 5) throw new Error('maxOutputContinuations must be an integer between 0 and 5');
  if (input.callPolicy !== undefined && input.callPolicy !== 'record-only' && input.callPolicy !== 'bounded') throw new Error('Invalid callPolicy');
  const config: RunConfig = {
    ...(input.callPolicy ? { callPolicy: input.callPolicy } : {}),
    name: text(input.name, 'name'),
    strategy: input.strategy,
    agents,
    maxTasks: integer(input.maxTasks, 20, 'maxTasks'),
    maxModelCalls: integer(input.maxModelCalls, 30, 'maxModelCalls'),
    outputDir: text(input.outputDir ?? 'runs', 'outputDir'),
    runtime: {
      provider: runtime.provider,
      model: runtime.provider === 'mock' ? 'mock-tool-agent' : text(env.UST_MODEL, 'UST_MODEL'),
      maxTurns: integer(runtime.maxTurns, 4, 'maxTurns'),
      maxOutputTokens, maxOutputContinuations, contextWindow,
      ...(providerContextWindow === undefined ? {} : { providerContextWindow }),
      timeoutMs: integer(runtime.timeoutMs, 30000, 'timeoutMs'),
      temperature,
      supportsUsageInStreaming: runtime.supportsUsageInStreaming ?? false,
    },
  };
  if (runtime.provider === 'ust') {
    const baseUrl = text(env.UST_BASE_URL, 'UST_BASE_URL');
    let url: URL;
    try { url = new URL(baseUrl); } catch { throw new Error('UST_BASE_URL must be an absolute HTTP(S) API root URL'); }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('UST_BASE_URL must be an HTTP(S) API root URL without credentials, query, or fragment');
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('UST_BASE_URL must use HTTPS except for a local test server');
    if (/\/chat\/completions\/?$/.test(url.pathname)) throw new Error('UST_BASE_URL must be the API root (for example ending /v1), not /chat/completions');
    config.runtime.baseUrl = baseUrl.replace(/\/$/, '');
    config.runtime.apiKey = text(env.UST_API_KEY, 'UST_API_KEY');
  }
  return config;
}

export function parseTasks(raw: unknown): Task[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error('tasks must be a non-empty JSON array');
  return raw.map((value) => {
    const task = object(value, 'task');
    return {
      id: identifier(task.id, 'task.id'), prompt: text(task.prompt, 'task.prompt'),
      ...(task.requiredCapabilities !== undefined ? { requiredCapabilities: strings(task.requiredCapabilities, 'requiredCapabilities') } : {}),
      ...(task.agentId !== undefined ? { agentId: identifier(task.agentId, 'task.agentId') } : {}),
      ...(task.dependsOn !== undefined ? { dependsOn: strings(task.dependsOn, 'dependsOn').map((id) => identifier(id, 'dependency')) } : {}),
      ...(task.expectedContains !== undefined ? { expectedContains: strings(task.expectedContains, 'expectedContains') } : {}),
    };
  });
}

export function readJson(path: string): unknown {
  try { return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')) as unknown; }
  catch (error) { throw new Error(`Cannot read JSON file ${path}: ${error instanceof SyntaxError ? 'invalid JSON' : 'file unavailable'}`); }
}
