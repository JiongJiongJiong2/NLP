import type { AgentDefinition, Task } from './contracts.js';

/** Capability routing only; learned routing belongs in a collaboration strategy. */
export class AgentRegistry {
  private readonly agents: Map<string, AgentDefinition>;

  constructor(definitions: readonly AgentDefinition[]) {
    if (definitions.length === 0) throw new Error('At least one agent is required.');
    this.agents = new Map();
    for (const definition of definitions) {
      if (!definition.id.trim()) throw new Error('Agent IDs must not be empty.');
      if (this.agents.has(definition.id)) throw new Error(`Duplicate agent ID: ${definition.id}`);
      const copy = structuredClone(definition);
      Object.freeze(copy.capabilities);
      Object.freeze(copy);
      this.agents.set(copy.id, copy);
    }
  }

  get(id: string): AgentDefinition {
    const agent = this.agents.get(id);
    if (!agent) throw new Error(`Unknown agent: ${id}`);
    return agent;
  }

  list(): readonly AgentDefinition[] {
    return [...this.agents.values()];
  }

  compatible(task: Task): AgentDefinition[] {
    return this.list().filter((agent) => this.supports(agent, task));
  }

  supports(agent: AgentDefinition, task: Task): boolean {
    return (task.requiredCapabilities ?? []).every((capability) => agent.capabilities.includes(capability));
  }

  select(task: Task, offset = 0): AgentDefinition {
    if (task.agentId) {
      const agent = this.get(task.agentId);
      if (!this.supports(agent, task)) throw new Error(`Agent ${agent.id} lacks capabilities for task ${task.id}.`);
      return agent;
    }
    const candidates = this.compatible(task);
    if (candidates.length === 0) throw new Error(`No capable agent for task ${task.id}.`);
    return candidates[offset % candidates.length]!;
  }
}
