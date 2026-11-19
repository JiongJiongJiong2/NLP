import { emptyUsage, type AgentRuntime } from '../../core/contracts.js';

/** Scripted protocol fixture only: no model, no reasoning and no quality score. */
export const committeeMockRuntime: AgentRuntime = {
  async execute(agent, task, context) {
    const candidate = 'MOCK compromise: modular monolith, mandatory access control, phased scaling.';
    const final = task.prompt.includes('Write a faithful committee record') || task.prompt.includes('Write the committee record');
    const outcome = task.prompt.includes('Protocol outcome: consensus') ? 'consensus' : 'no-consensus';
    const answer = final ? `Protocol outcome: ${outcome}\nMOCK / plumbing test. Scripted committee record; not a validated solution.\n${candidate}`
      : agent.id === 'mediator'
        ? JSON.stringify({ intervene: true, strategy: 'compromise', message: 'MOCK scripted intervention.', proposal: candidate })
        : JSON.stringify({ proposal: `MOCK ${agent.id} position.`, accepts: task.prompt.includes(`Current candidate: ${JSON.stringify(candidate)}`) ? candidate : null,
          objections: task.prompt.includes(`Current candidate: ${JSON.stringify(candidate)}`) ? [] : ['MOCK competing preference.'] });
    context.emit('member.mediator.mock-fixture', { scripted: true }, { taskId: task.id, agentId: agent.id });
    return { taskId: task.id, agentId: agent.id, status: 'success', answer, elapsedMs: 0,
      usage: { ...emptyUsage(), modelCalls: 1 } };
  },
};
