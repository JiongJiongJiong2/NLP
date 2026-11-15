import type { AgentTool, StreamFn } from '@mariozechner/pi-agent-core';
import type { RuntimeConfig } from '../../core/contracts.js';
import { PiRuntime } from '../../runtime/pi-runtime.js';

/** All model calls still go through shared Pi; human questions are controller-mediated. */
export function createJiongleHeRuntime(config: RuntimeConfig, tools: AgentTool[], stream?: StreamFn): PiRuntime {
  return new PiRuntime(config, {
    captureMessages: true,
    createTools: () => tools.filter(tool => tool.name !== 'ask_human'),
    ...(stream ? { stream } : {}),
  });
}
