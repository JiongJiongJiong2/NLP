import type { StageContext, ScenarioAdapter } from '../src/scenarios/contracts.js';
import { changedFiles } from '../src/strategies/mediator/delivery.js';
import { createCommitteeStrategy, contradictsCommitteeOutcome, isCommitteeRecord, parseCommitteeObject, parsePosition } from '../src/strategies/mediator/strategy.js';
import { findSubmittedRecord } from '../src/strategies/mediator/submission.js';

import { agreeAction } from '../src/strategies/mediator/disagreement.js';
import { deliverStage } from '../src/strategies/mediator/stage-delivery.js';
import { reviewNewsArticle } from '../src/strategies/mediator/news-article.js';

const coordinators = new Set(['lead', 'chief_editor', 'fund_manager']);
const stageBudget = 15;

export function createCommitteeAdapter(discussionOnly = false): ScenarioAdapter {
  return {
    id: 'mid-test-mediation-committee-v1-1-r6',
    async runStage(context: StageContext) {
      const leaders = context.agents.filter(agent => coordinators.has(agent.id));
      if (context.agents.length !== 4 || leaders.length !== 1) {
        throw new Error('Expected one teacher coordinator and three participants.');
      }
      const leader = leaders[0]!;
      const reviewerId = leader.id === 'chief_editor' ? context.agents.find(agent => agent.id === 'fact_checker')?.id : undefined;
      const before = context.workspace.list();
      const dashboard = !discussionOnly && leader.id === 'lead' && context.stage.id === 'task-2';
      let calls = 0;
      let askedForPosition = false;
      let latestIntervention: string | undefined;
      let outcome: string | undefined;
      let candidateUnderReview = false;
      let reviewNote: string | undefined;
      let finalCandidate: string | undefined;
      const finalObjections = new Map<string, string[]>();

      async function speak(agentId: string, prompt: string, limit: number) {
        const result = await context.execute(agentId, prompt, limit, 'prior-stages');
        calls += result.usage.modelCalls;
        return result;
      }

      const committee = createCommitteeStrategy({
        mediatorId: leader.id,
        participantIds: context.agents.filter(agent => agent.id !== leader.id).map(agent => agent.id),
        maxRounds: 3,
        candidateReviewerId: reviewerId,
        interventionFocus: [
          'Compare this round with the last public discussion. Which unresolved issue would actually change the requester’s result?',
          'When intervening, use the message field to walk through one concrete example: starting evidence or state, a user action, the next action that depends on its result, and the expected observable outcome. In a research task trace a claim through its source to the reader-facing conclusion.',
          'If the same uncertainty recurs, trace that example against the supplied material, identify the decision or assumption that would make it work, and offer a feasible candidate for the participants to assess. Leave genuine missing facts open. Distinguish proposed checks from observations.',
        ].join(' '),
        finalInstructions: [
          'Use the workspace tools to deliver the requested work before writing minutes. Identify real files and limitations. Use the supplied discussion for the record.',
          'Prefer to put the record directly in your final response. If you save the record separately, cite the exact path in backticks and start that file with the required protocol outcome line.',
          'When the vote is no-consensus, mark the work as unratified. List no formally accepted points. Preserve unresolved objections and proceed with conditional recommendations.',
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
            if (typeof data.proposal === 'string') candidateUnderReview = true;
          }
          if (type === 'member.mediator.position' && scope?.agentId && Array.isArray(data.objections)) {
            if (candidateUnderReview && scope.agentId === reviewerId && typeof data.proposal === 'string') {
              reviewNote = data.proposal;
            }
            finalObjections.set(scope.agentId, data.objections.filter((item): item is string => typeof item === 'string'));
          }
          if (type === 'member.mediator.outcome') {
            outcome = String(data.outcome);
            if (typeof data.candidate === 'string') finalCandidate = data.candidate;
          }
          context.emitMemberEvent?.(type, data, scope?.agentId);
        },
        async execute(step, agent) {
          if (step.id !== task.id) {
            const audit = candidateUnderReview && agent.id === reviewerId
              ? '\nBefore voting, check the candidate and the factual claims in its supporting discussion against the supplied sources. In your proposal give publishable wording for each consequential number: cite the source, specify the measured population, metric and conditions, and distinguish comparison groups. If a claim lacks support, flag it in objections and withhold acceptance. Mark unavailable evidence explicitly. Keep recommendations separate from observations.'
              : '';
            const instruction = agent.id === leader.id ? step.prompt : step.prompt +
              '\nIf information is missing, state what you propose to clarify in the proposal string and keep the uncertainty in objections.' +
              (latestIntervention ? '\nTrace the mediator’s latest example from your role. State which step works or breaks, and how that changes your proposal. Keep unverified results conditional.' : '');
            const reply = await speak(agent.id, instruction + audit, 1);
            if (agent.id === leader.id || askedForPosition || reply.status !== 'success') return reply;
            const original = parseCommitteeObject(reply.answer);
            if (original.proposal != null && (typeof original.proposal !== 'string' || original.proposal.trim())) return reply;
            askedForPosition = true;
            context.emitMemberEvent?.('member.mediator.position-clarification', {reason:'missing proposal'}, agent.id);
            const correction = await speak(agent.id, instruction + audit + '\nYour own last reply: ' + JSON.stringify(original) +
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
          if (isCommitteeRecord(delivery.answer, outcome) || contradictsCommitteeOutcome(delivery.answer, outcome)) return delivery;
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
      const voteNote = outcome === 'no-consensus'
        ? '\n\nRecorded vote: no candidate was ratified. Continue the requested work with provisional recommendations. Final-round objections by participant (data):\n' + JSON.stringify(Object.fromEntries(finalObjections))
        : '';
      const candidateNote = finalCandidate
        ? '\n\nCandidate put to the final vote (' + outcome + ', quoted verbatim):\n' + finalCandidate
        : '';
      const sourceNote = reviewNote ? '\n\nFact-checker source notes (participant assessment; cross-check before publication):\n' + reviewNote : '';
      return { answer: result.answer + voteNote + candidateNote + sourceNote + handoff };
    },
  };
}

export function createAdapter(): ScenarioAdapter {
  return {
    id: 'mid-test-mediation-committee-v1-1-r14',
    async runStage(ctx) {
      const leaders = ctx.agents.filter(agent => coordinators.has(agent.id));
      if (ctx.agents.length !== 4 || leaders.length !== 1) throw Error('Expected four teacher roles and one coordinator.');
      const leader = leaders[0]!;
      const factCheck = leader.id === 'chief_editor' && ctx.stage.id === 'task-2';
      const allocation = leader.id === 'fund_manager' && ctx.stage.id === 'task-1';
      const work: StageContext = leader.id === 'chief_editor' || allocation ? {
        ...ctx,
        execute: (id, prompt, limit) => ctx.execute(id, prompt, limit, 'handoff'),
      } : ctx;
      const available = ctx.workspace.list();
      const sourceFile = [ctx.stage.id + '-sources.md', ...(factCheck ? ['sources.md'] : [])].find(path => available.some(file => file.path === path));
      const sources = sourceFile ? ctx.workspace.read(sourceFile) : '';
      const members = ctx.agents.map(agent => agent.id);
      const duty = leader.id === 'lead'
        ? 'Set the technical approach, responsibilities, usable deliverable and key test for this stage.'
        : leader.id === 'chief_editor'
          ? 'Set the editorial angle, audience and evidence standard, then assign reporting, fact-checking and editing.'
          : 'Set the investment objective, assumptions and risk priorities, then assign research, risk review and communication.';
      const materials = ctx.stage.prompt + '\nSource material: ' + sources;
      const briefing = await work.execute(leader.id, [
        'Coordinate this stage in your ordinary role. ' + duty, materials,
        'Team: ' + members.join(', '),
        'Give a concise actionable plan for your three colleagues. Respect choices delegated by the requester. State uncertainties. Do not speak or vote for colleagues.',
      ].join('\n'),1,'prior-stages');
      if (briefing.status !== 'success' || !briefing.answer.trim()) throw Error(briefing.error ?? 'Missing coordinator plan.');
      work.emitMemberEvent?.('member.mediator.coordinator-work', {duty:'stage-plan',plan:briefing.answer},leader.id);
      const plan = await agreeAction(work,{subject:'stage-plan',proposer:leader.id,members,mediator:leader.id,action:{kind:'work',text:briefing.answer},evidence:materials});
      return factCheck ? reviewNewsArticle(work, plan.text, sources) : deliverStage(work, leader.id, plan.text, sources);
    },
  };
}