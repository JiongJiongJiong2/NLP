import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { ScenarioPack } from './contracts.js';

export function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}
export function safeId(value: unknown, label: string): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(value) || ['__proto__', 'constructor', 'prototype'].includes(value)) {
    throw new Error(`${label} must be a safe identifier`);
  }
  return value;
}
export function loadScenarioPack(path: string): { pack: ScenarioPack; hash: string } {
  const bytes = readFileSync(path);
  const pack = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')) as ScenarioPack;
  if (pack.schemaVersion !== 1 || !pack.version || !pack.title || !Array.isArray(pack.scenarios) || !pack.scenarios.length || !/^[a-fA-F0-9]{64}$/.test(pack.source?.archiveSha256)) throw new Error('Invalid scenario pack');
  safeId(pack.id, 'pack.id');
  const unique = (ids: string[]) => { if (new Set(ids).size !== ids.length) throw new Error('Duplicate scenario, stage or agent ID'); };
  unique(pack.scenarios.map(s => safeId(s.id, 'scenario.id')));
  for (const scenario of pack.scenarios) {
    if (!scenario.title || !Array.isArray(scenario.agents) || !scenario.agents.length || !Array.isArray(scenario.stages) || !scenario.stages.length) throw new Error('Scenario requires agents and stages');
    unique(scenario.agents.map(a => safeId(a.id, 'agent.id')));
    unique(scenario.stages.map(s => safeId(s.id, 'stage.id')));
    for (const agent of scenario.agents) if (typeof agent.systemPrompt !== 'string' || !agent.systemPrompt.trim() || !Array.isArray(agent.capabilities) || !agent.capabilities.every(c => typeof c === 'string')) throw new Error('Invalid scenario agent');
    for (const stage of scenario.stages) if (!stage.title || typeof stage.prompt !== 'string' || !stage.prompt.trim()) throw new Error('Invalid scenario stage');
  }
  return { pack, hash: sha256(bytes) };
}
