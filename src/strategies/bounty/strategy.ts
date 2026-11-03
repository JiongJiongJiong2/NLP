import { randomUUID } from 'node:crypto';
import { AgentRegistry } from '../../core/registry.js';
import type { CollaborationStrategy, TaskResult } from '../../core/contracts.js';
import { BountySession } from './coordination.js';

export function createBountyStrategy(session: BountySession, policy: { totalModelCalls: number; maxCallsPerStage: number }): CollaborationStrategy {
  return {
    id: 'bounty.solve.v1',
    async run(context) {
      if (context.tasks.length !== 1 || context.agents.length !== 3) throw new Error('Bounty v1 requires one root and exactly three agents.');
      const root = context.tasks[0]!;
      const registry = new AgentRegistry(context.agents);
      const owner = registry.get(session.owner);
      if (root.agentId && root.agentId !== owner.id || !registry.supports(owner, root)) throw new Error('Owner routing mismatch.');
      let spent = 0;
      let steps = 0;
      const handoffs: TaskResult[] = [];
      const canWork = () => !context.signal?.aborted && steps < 7 && spent + policy.maxCallsPerStage <= policy.totalModelCalls - policy.maxCallsPerStage;
      const work = async (actor: string, stage: string, instruction: string) => {
        const agent = registry.get(actor);
        if (!registry.supports(agent, root)) throw new Error('Helper lacks required capabilities.');
        const id = `bounty-${stage}-${randomUUID()}`;
        context.emit('member.bounty.dispatch', { stage, rootTaskId: root.id }, { taskId: id, agentId: actor });
        const result = await context.execute({ id, prompt: `${root.prompt}\n\nStage: ${stage}. ${instruction}\nPublic handoffs: ${JSON.stringify(handoffs)}`,
          requiredCapabilities: root.requiredCapabilities, dependsOn: root.dependsOn }, agent);
        spent += result.usage.modelCalls; steps++; handoffs.push(result);
      };
      try {
        if (canWork()) await work(owner.id, 'owner', 'Work on the task. If blocked, post_bounty with a specific SOLVE request, then end this round. Otherwise repair and export your candidate directly.');
        for (const bounty of session.ledger.board().filter((row) => row.status === 'open')) {
          session.phase = 'bidding';
          for (const agent of context.agents.filter((agent) => agent.id !== owner.id && registry.supports(agent, root))) {
            // Leave room for a solver as well as finalization.
            if (!canWork() || spent + 2 * policy.maxCallsPerStage > policy.totalModelCalls - policy.maxCallsPerStage) break;
            await work(agent.id, 'bid', `Review bounty ${bounty.id}: ${bounty.description}. If willing and able, bid_bounty with your plan. You may decline. Do not implement yet.`);
          }
          const bidder = session.bidders(bounty.id).find((id) => context.agents.some((agent) => agent.id === id && registry.supports(agent, root)));
          if (bidder && canWork()) {
            session.assign(bounty.id, bidder); session.phase = 'solving';
            await work(bidder, 'solve', `You hold bounty ${bounty.id}. Repair your private candidate.js, run_public, then submit_bounty. Public checking decides settlement.`);
            await session.verify(bounty.id, context.signal);
          }
        }
        session.phase = 'final';
        return [await context.execute({ ...root,
          prompt: `${root.prompt}\n\nFinalize the ORIGINAL task. Accepted publicly checked contributions have been imported into your workspace. You may correct errors normally, run_public and export_artifact. Invalid help never replaces your candidate. Final handoffs: ${JSON.stringify(handoffs)}`,
        }, owner)];
      } finally { await session.close(); }
    },
  };
}
