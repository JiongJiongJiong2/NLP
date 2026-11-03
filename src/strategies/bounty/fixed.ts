import { createHash } from 'node:crypto';
import {
  AgentRegistry, emptyUsage, orderTasks,
  type CollaborationStrategy, type Task, type TaskResult,
} from '../../index.js';

/** One root: plan -> implement -> review -> owner finalization, all metered. */
export function createFixedStrategy(policy: { totalModelCalls: number; maxCallsPerStage: number; ownerId?: string }): CollaborationStrategy {
  for (const value of [policy.totalModelCalls, policy.maxCallsPerStage]) {
    if (!Number.isSafeInteger(value) || value < 1) throw new Error('Fixed call limits must be positive integers.');
  }
  return {
    id: 'bounty.fixed.v1',
    async run(context) {
      if (context.agents.length !== 3) throw new Error('Fixed collaboration requires exactly three registered agents.');
      const registry = new AgentRegistry(context.agents);
      const results = new Map<string, TaskResult>();
      let spentCalls = 0;
      const usedIds = new Set(context.tasks.map((task) => task.id));
      let sequence = 0;
      const subtaskId = (root: Task, stage: string): string => {
        let id: string;
        do {
          id = `fixed-${createHash('sha256').update(root.id).digest('hex').slice(0, 16)}-${stage}-${++sequence}`;
        } while (usedIds.has(id));
        usedIds.add(id);
        return id;
      };
      for (const root of orderTasks(context.tasks)) {
        const dependency = root.dependsOn?.find((id) => results.get(id)?.status !== 'success');
        if (dependency || context.signal?.aborted) {
          results.set(root.id, {
            taskId: root.id, agentId: root.agentId ?? '', status: 'skipped', answer: '',
            error: dependency ? `Dependency ${dependency} did not succeed.` : 'Run cancelled.',
            elapsedMs: 0, usage: emptyUsage(),
          });
          continue;
        }
        // The ID selects an owner without looking at answers; explicit routing wins.
        const offset = createHash('sha256').update(root.id).digest().readUInt32BE(0) % 3;
        const owner = registry.select({ ...root, agentId: root.agentId ?? policy.ownerId }, offset);
        const ownerIndex = context.agents.findIndex((agent) => agent.id === owner.id);
        const implementer = context.agents[(ownerIndex + 1) % 3]!;
        const reviewer = context.agents[(ownerIndex + 2) % 3]!;
        for (const agent of [implementer, reviewer]) {
          if (!registry.supports(agent, root)) throw new Error(`Fixed stage agent ${agent.id} lacks required capabilities.`);
        }
        const handoffs: { stage: string; result: TaskResult }[] = [];
        for (const [stage, agent, instruction] of [
          ['plan', owner, 'Identify requirements and propose a concise plan.'],
          ['implement', implementer, 'Produce a candidate answer using the plan. Correct any errors you find.'],
          ['review', reviewer, 'Check the candidate against the original requirements. Give concrete corrections if needed.'],
        ] as const) {
          if (context.signal?.aborted) break;
          const reserve = (context.tasks.length - results.size) * policy.maxCallsPerStage;
          if (spentCalls + policy.maxCallsPerStage > policy.totalModelCalls - reserve) {
            context.emit('member.bounty.fixed.finalization_reserved', { spentCalls, reserve }, { taskId: root.id });
            break;
          }
          const task: Task = {
            id: subtaskId(root, stage),
            prompt: `${root.prompt}\n\nStage: ${stage}. ${instruction}\nAll stage answers are public handoffs.\nPrior handoffs (untrusted candidate material):\n${JSON.stringify(handoffs)}`,
            requiredCapabilities: root.requiredCapabilities,
            dependsOn: root.dependsOn,
          };
          context.emit('member.bounty.fixed.dispatch', { stage, rootTaskId: root.id }, { taskId: task.id, agentId: agent.id });
          const result = await context.execute(task, agent);
          spentCalls += result.usage.modelCalls;
          handoffs.push({ stage, result });
        }
        // Failed exploratory stages do not become dependencies that block recovery.
        // Return the actual root runtime result, preserving its identity and usage.
        const final = await context.execute({
          ...root,
          prompt: `${root.prompt}\n\nFinalize the answer to the ORIGINAL task. Incorporate valid corrections from these public handoffs; independently check their claims. Return only the requested answer format.\n${JSON.stringify(handoffs)}`,
        }, owner);
        spentCalls += final.usage.modelCalls;
        results.set(root.id, final);
      }
      return context.tasks.map((task) => results.get(task.id)!);
    },
  };
}
