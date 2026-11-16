import type { AgentTool, StreamFn } from '@mariozechner/pi-agent-core';
import type { RuntimeConfig } from '../../../core/contracts.js';
import { PiRuntime } from '../../../runtime/pi-runtime.js';
import { createArtifactEditingTools, type EditingPolicy } from './editing.js';

interface Invocation extends EditingPolicy {
  mode: 'plan' | 'replan' | 'work' | 'help' | 'review';
  order?: { owner?: string };
  observations?: { truncated?: boolean }[];
}
function invocation(prompt: string, agentId: string): Invocation {
  const encoded = /(?:^|\n)JIONGLEHE_V22_REQUEST\n([^\n]+)\nEND_JIONGLEHE_V22_REQUEST(?:\n|$)/u.exec(prompt)?.[1];
  if (!encoded) throw new Error('v2.2 runtime requires a controller invocation');
  const parsed = JSON.parse(encoded) as Invocation;
  if (!['plan', 'replan', 'work', 'help', 'review'].includes(parsed.mode)
      || ['protectedPaths', 'editableDraftPaths', 'writablePaths'].some(key => {
        const paths = parsed[key as keyof EditingPolicy];
        return !Array.isArray(paths) || paths.some(path => typeof path !== 'string');
      }) || (parsed.mode === 'work' && parsed.order?.owner !== agentId)) {
    throw new Error('Invalid v2.2 controller invocation policy or work owner');
  }
  return parsed;
}

/** Every invocation and tool observation still goes through the shared pinned Pi runtime. */
export function createJiongleHeV22Runtime(config: RuntimeConfig, tools: AgentTool[], stream?: StreamFn): PiRuntime {
  return new PiRuntime(config, {
    captureMessages: true,
    policyForTask: (agent, task) => {
      const request = invocation(task.prompt, agent.id);
      const work = request.mode === 'work';
      const incomplete = request.observations?.some(observation => observation.truncated === true) === true;
      return {
        allowedToolNames: work ? [...(incomplete ? ['read_artifact', 'list_artifacts'] : []), 'write_artifact', 'patch_artifact'] : [],
        maxModelCalls: work ? 2 : 1,
        maxToolCalls: 8, maxIdenticalToolCalls: 1, concludeBeforeLimit: true,
      };
    },
    createTools: (agent, task) => createArtifactEditingTools(tools, invocation(task.prompt, agent.id)),
    ...(stream ? { stream } : {}),
  });
}
