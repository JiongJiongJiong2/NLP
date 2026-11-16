import type { AgentTool, StreamFn } from '@mariozechner/pi-agent-core';
import type { RuntimeConfig } from '../../../core/contracts.js';
import { PiRuntime } from '../../../runtime/pi-runtime.js';

interface Invocation { mode: 'plan' | 'replan' | 'work' | 'help' | 'review'; protectedPaths: string[]; observations?: { truncated?: boolean }[] }
function invocation(prompt: string): Invocation {
  const encoded = /(?:^|\n)JIONGLEHE_V21_REQUEST\n([^\n]+)\nEND_JIONGLEHE_V21_REQUEST(?:\n|$)/u.exec(prompt)?.[1];
  if (!encoded) throw new Error('V2.1 runtime requires a controller invocation');
  const parsed = JSON.parse(encoded) as Invocation;
  if (!['plan', 'replan', 'work', 'help', 'review'].includes(parsed.mode)
      || !Array.isArray(parsed.protectedPaths) || parsed.protectedPaths.some(path => typeof path !== 'string')) {
    throw new Error('Invalid v2.1 controller invocation policy');
  }
  return parsed;
}

/** Member policy only: shared Pi still owns every model call, usage and cancellation. */
export function createJiongleHeV21Runtime(config: RuntimeConfig, tools: AgentTool[], stream?: StreamFn): PiRuntime {
  return new PiRuntime(config, {
    captureMessages: true,
    policyForTask: (_agent, task) => {
      const request = invocation(task.prompt);
      const work = request.mode === 'work';
      const incomplete = request.observations?.some(observation => observation.truncated === true) === true;
      return {
        allowedToolNames: work ? (incomplete ? ['read_artifact', 'list_artifacts', 'write_artifact'] : ['write_artifact']) : [],
        maxModelCalls: work ? 2 : 1,
        maxToolCalls: 8, maxIdenticalToolCalls: 1, concludeBeforeLimit: true,
      };
    },
    createTools: (_agent, task) => {
      const policy = invocation(task.prompt);
      const protectedPaths = new Set(policy.protectedPaths.map(path => path.replaceAll('\\', '/').toLowerCase()));
      return tools.filter(tool => tool.name !== 'ask_human').map(tool => tool.name !== 'write_artifact' ? tool : {
        ...tool,
        execute: async (id, params, signal, onUpdate) => {
          const path = (params as { path?: unknown }).path;
          if (typeof path !== 'string' || protectedPaths.has(path.replaceAll('\\', '/').toLowerCase())) {
            throw new Error('Accepted artifacts and input materials are read-only; use an explicit new-version work order');
          }
          return tool.execute(id, params, signal, onUpdate);
        },
      });
    },
    ...(stream ? { stream } : {}),
  });
}
