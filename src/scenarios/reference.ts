import type { ScenarioAdapter } from './contracts.js';

/** A deliberately simple, named reference harness; members replace this adapter. */
export function createReferenceAdapter(): ScenarioAdapter {
  return {
    id: 'four-role-reference',
    async runStage(context) {
      let answer = '';
      const failures: string[] = [];
      for (const agent of context.agents) {
        const result = await context.execute(agent.id, [
          `Perform your role in the current team task. Your agent ID is ${agent.id}.`,
          'Read the visible team conversation and workspace. Build on existing work and retain previous-stage artifacts.',
          'Ask the requester about unclear requirements with ask_human. Write actual deliverable files using write_artifact.',
          'Only claim checks you performed. State missing tools or evidence. The last role should summarize the team deliverables and remaining limitations.',
        ].join('\n'));
        if (result.status !== 'success') failures.push(`${agent.id}: ${result.error ?? result.status}`);
        else answer = result.answer;
      }
      if (failures.length) throw new Error(failures.join('\n'));
      return { answer };
    },
  };
}
