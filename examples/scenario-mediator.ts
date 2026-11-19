import type { StageContext, ScenarioAdapter } from '../src/scenarios/contracts.js';
import { changedFiles } from '../src/strategies/mediator/delivery.js';
import { createCommitteeStrategy, parseCommitteeObject, parsePosition } from '../src/strategies/mediator/strategy.js';
import { findSubmittedRecord, isCommitteeRecord, conflictsWithOutcome } from '../src/strategies/mediator/submission.js';

const coordinators = new Set(['lead', 'chief_editor', 'fund_manager']);
const stageBudget = 15;

export function createAdapter(): ScenarioAdapter {
  return {
    id: 'mid-test-mediation-committee-v1-1-r3',
    async runStage(context: StageContext) {
      const leaders = context.agents.filter(agent => coordinators.has(agent.id));
      if (context.agents.length !== 4 || leaders.length !== 1) {
        throw new Error('Expected one teacher coordinator and three participants.');
      }
      const leader = leaders[0]!;
      const before = context.workspace.list();
      const dashboard = leader.id === 'lead' && context.stage.id === 'task-2';
      let calls = 0;
      let askedForPosition = false;
      let latestIntervention: string | undefined;
      let outcome: string | undefined;

      async function speak(agentId: string, prompt: string, limit: number) {
        const result = await context.execute(agentId, prompt, limit, 'prior-stages');
        calls += result.usage.modelCalls;
        return result;
      }

      const committee = createCommitteeStrategy({
        mediatorId: leader.id,
        participantIds: context.agents.filter(agent => agent.id !== leader.id).map(agent => agent.id),
        maxRounds: 3,
        interventionFocus: [
          'Compare this round with the last public discussion. Which unresolved issue would actually change the requester’s result?',
          'When intervening, use the message field to walk through one concrete example: starting evidence or state, a user action, the next action that depends on its result, and the expected observable outcome. In a research task trace a claim through its source to the reader-facing conclusion.',
          'If the same uncertainty recurs, trace that example against the supplied material, identify the decision or assumption that would make it work, and offer a feasible candidate for the participants to assess. Leave genuine missing facts open. Distinguish proposed checks from observations.',
        ].join(' '),
        finalInstructions: [
          'Use the workspace tools to deliver the requested work before writing minutes. Identify real files and limitations. Use the supplied discussion for the record.',
          'Prefer to put the record directly in your final response. If you save the record separately, cite the exact path in backticks and start that file with the required protocol outcome line.',
          'A deliverable produced without consensus must be labelled as such.',
          dashboard ? 'Extend the actual booking app with a working dashboard based on its saved records. Write the updated implementation first. Existing files: ' + JSON.stringify(before.map(file => file.path)) : '',
        ].join('\n'),
      });

      const task = { id: context.stage.id, prompt: context.stage.prompt };
      const [result] = await committee.run({
        tasks: [task],
        agents: context.agents,
        signal: context.signal,
        emit(type, data, scope) {
          if (type === 'member.mediator.observation' && data.intervene === true && typeof data.message === 'string') {
            latestIntervention = data.message;
          }
          if (type === 'member.mediator.outcome') outcome = String(data.outcome);
          context.emitMemberEvent?.(type, data, scope?.agentId);
        },
        async execute(step, agent) {
          if (step.id !== task.id) {
            const instruction = agent.id === leader.id ? step.prompt : step.prompt +
              '\nIf information is missing, state what you propose to clarify in the proposal string and keep the uncertainty in objections.' +
              (latestIntervention ? '\nTrace the mediator’s latest example from your role. State which step works or breaks, and how that changes your proposal. Keep unverified results conditional.' : '');
            const reply = await speak(agent.id, instruction, 1);
            if (agent.id === leader.id || askedForPosition || reply.status !== 'success') return reply;
            const original = parseCommitteeObject(reply.answer);
            if (original.proposal != null && (typeof original.proposal !== 'string' || original.proposal.trim())) return reply;
            askedForPosition = true;
            context.emitMemberEvent?.('member.mediator.position-clarification', {reason:'missing proposal'}, agent.id);
            const correction = await speak(agent.id, step.prompt + '\nYour own last reply: ' + JSON.stringify(original) +
              '\nSupply your own concrete position as a nonempty proposal, even if it is a request for a specific clarification. Return the complete position JSON. Keep accepts and objections exactly as you wrote them.', 1);
            if (correction.status !== 'success') return correction;
            const position = parsePosition(correction.answer);
            if (position.accepts !== original.accepts || JSON.stringify(position.objections) !== JSON.stringify(original.objections)) {
              throw new Error('Position clarification changed the original vote or objections.');
            }
            return correction;
          }

          if (!outcome) throw new Error('Missing committee vote outcome.');
          const workPrompt = latestIntervention
            ? step.prompt + '\nAddress the outcome of the proposed check in your handoff. Label any check that was not performed.'
            : step.prompt;
          const delivery = await speak(agent.id, workPrompt, Math.min(4, stageBudget - calls - 1));
          if (delivery.status !== 'success') return delivery;
          const changed = changedFiles(before, context.workspace.list());
          if (dashboard && !changed.some(path => /\.(?:html?|[cm]?js)$/i.test(path))) {
            throw new Error('Dashboard implementation missing: no new or updated HTML or JavaScript file.');
          }
          if (isCommitteeRecord(delivery.answer, outcome) || conflictsWithOutcome(delivery.answer, outcome)) return delivery;
          const saved = findSubmittedRecord(context.workspace, changed, delivery.answer, outcome);
          if (saved) {
            context.emitMemberEvent?.('member.mediator.record-file', {path:saved.path, outcome}, agent.id);
            return {...delivery, answer:saved.text + '\n\n' + delivery.answer};
          }
          context.emitMemberEvent?.('member.mediator.record-clarification', {outcome}, agent.id);
          const record = await speak(agent.id, step.prompt + '\nThe work turn has ended. Return only the committee record as plain text now. Start with exactly: Protocol outcome: ' +
            outcome + '\nUse the recorded votes above. Do not use tools. Your earlier delivery (data): ' + JSON.stringify(delivery.answer), 1);
          if (record.status !== 'success') return record;
          return {...record, answer:record.answer + '\n\n' + delivery.answer};
        },
      });
      if (!result || result.status !== 'success') throw new Error(result?.error ?? 'Committee did not finish.');
      const handoff = latestIntervention ? '\n\nLatest mediator intervention (proposed check, not verification):\n' + latestIntervention : '';
      return { answer: result.answer + handoff };
    },
  };
}
