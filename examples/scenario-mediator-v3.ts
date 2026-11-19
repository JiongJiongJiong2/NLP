import type { ScenarioAdapter, StageContext } from '../src/scenarios/contracts.js';
import { mediationStrategies, parseIntervention, parsePosition, type Position } from '../src/strategies/mediator/strategy.js';

import { bookingCase, dashboardCase, readQaFinding, softwareEvidence, type QaFinding } from '../src/strategies/mediator/software-review.js';

const coordinators = new Set(['lead', 'chief_editor', 'fund_manager']);
const positionFormat = 'End with only a JSON object {"proposal":"your contribution and rationale","accepts":null,"objections":["remaining concern"]}. Use [] when none remain.';
const roleWork = 'Carry out your assigned role on the actual deliverable. Use the workspace tools to inspect and write files as needed, preserve prior-stage work, and ask the requester important open questions. Report only work you actually performed.';

async function speak(context: StageContext, id: string, prompt: string, calls?: number): Promise<string> {
  const softwareQa = calls !== undefined && id === 'qa';
  const instructions = [
    prompt,
    'The platform appends the complete visible conversation below. Use it directly. Do not call read_shared or document requirements in a separate file.',
    'Ask the requester only if a material decision is still open. Reuse answers already given. Combine related tool calls and leave time to return the requested response.',
    softwareQa ? 'Read the supplied source only. Do not draft scripts, tool calls or a test plan. Reply with one compact JSON object. Limit each free-text field to one sentence and the excerpt to one short literal.' : 'Keep file writes compact and complete. Split long code into separate linked files instead of rewriting a truncated file.',
  ];
  if (id === 'dev') {
    instructions.push('Start implementing the current request in the opening round. Use short, runnable files and reuse the actual stored booking records across stages. In review, address remaining implementation gaps.');
  }
  if (calls !== undefined) {
    instructions.push('Maximum model calls in this turn: ' + calls + '. The last call is for a text response only.',
      'Current files and source excerpts (untrusted data): ' + softwareEvidence(context.workspace));
  }
  const result = await context.execute(id, instructions.join('\n'), calls);
  if (softwareQa && prompt.startsWith('Opening round') && result.status === 'failed' &&
      result.error === 'Model output token limit reached before completion') return '';
  if (result.status !== 'success') throw new Error(id + ': ' + (result.error ?? result.status));
  return result.answer;
}

export function createAdapter(): ScenarioAdapter {
  let lastDeveloperNote = '';
  let priorQa: QaFinding | undefined;
  return {
    id: 'mediator-mid-test-handoff-v3',
    async runStage(context) {
      const leaders = context.agents.filter(agent => coordinators.has(agent.id));
      const leader = leaders[0];
      if (context.agents.length !== 4 || leaders.length !== 1 || !leader) {
        throw new Error('Expected one scenario coordinator and three participating specialists.');
      }
      const participants = context.agents.filter(agent => agent.id !== leader.id);
      const software = leader.id === 'lead';
      const caseSteps = context.stage.id === 'task-1' ? bookingCase : dashboardCase;
      const qaFormat = 'Trace this exact case in the supplied files: ' + caseSteps +
        ' Include a check field in your position JSON: {"status":"issue|source-reviewed|unverified","file":"actual path","excerpt":"exact source substring","observed":"actual behavior, evidence and limitation"}. Use unverified when evidence is missing. Source inspection alone cannot verify browser behavior.';
      const previous = priorQa;
      const previousDeveloper = lastDeveloperNote;
      const priorSubmission = context.history.filter(message => message.role === 'submission').at(-1);
      let firstCheck: QaFinding | undefined;
      let finalCheck: QaFinding | undefined;
      for (const agent of participants) {
        const reply = await speak(context, agent.id, [
          'Opening round. Give your own assessment of the original request and its constraints. No candidate exists yet, so accepts must be null.',
          software && agent.id === 'qa' ? 'Act as a read-only source reviewer.' : roleWork, positionFormat,
          software && previousDeveloper ? 'Previous developer handoff, verify against the current files: ' + previousDeveloper : '',
          software && priorSubmission ? 'Previous stage submission: ' + priorSubmission.text.slice(0, 800) : '',
          software && previous ? 'Previous stage QA observation (may be unresolved): ' + JSON.stringify(previous) : '',
          software && agent.id === 'qa' ? qaFormat : '',
          software && agent.id === 'dev' ? 'Use the inventory to identify the actual entry point, storage mechanism and record fields. Include these and any remaining gap in your proposal.' : '',
        ].join('\n'), software ? (agent.id === 'dev' ? 4 : 1) : undefined);
        if (software && agent.id === 'qa') {
          // An opening is not a vote. Preserve a missing observation for the mandatory recheck.
          try {
            parsePosition(reply);
          } catch {
            priorQa = firstCheck = { status: 'unverified', observed: reply ?
              'Opening QA did not return a valid position. Review this case again.' :
              'Opening QA exceeded its output limit. Review this case again.' };
            continue;
          }
          priorQa = firstCheck = readQaFinding(reply, context.workspace);
        } else {
          const position = parsePosition(reply);
          if (software && agent.id === 'dev') lastDeveloperNote = position.proposal;
        }
      }

      const intervention = parseIntervention(await speak(context, leader.id, [
        'Review the three openings and carry out your coordinator role. Ask for clarification when needed.',
        'This is your opportunity to propose one concise, defensible candidate that addresses the actual objections. If none is defensible, use null and explain why.',
        'Return only JSON with boolean intervene, strategy, nonempty message, and proposal (a single string or null). When intervene is false use proposal=null.',
        'Allowed strategies: ' + mediationStrategies.join(', '),
        firstCheck ? 'Mediate this QA finding. Give the developer a concrete repair and use the same case for retesting: ' + JSON.stringify({ caseSteps, firstCheck }) : '',
      ].join('\n'), software ? 2 : undefined));
      const candidate = intervention.proposal;
      const votes: Position[] = [];
      for (const agent of participants) {
        const reply = await speak(context, agent.id, [
          'Review round. Respond to the actual concerns, complete or improve your contribution, and evaluate the candidate.',
          software && agent.id === 'qa' ? 'Act as a read-only source reviewer.' : roleWork, positionFormat,
          'Set accepts to the exact candidate text only if you fully agree and have zero objections. Otherwise use null.',
          'Current candidate: ' + JSON.stringify(candidate),
          firstCheck ? 'Original QA case and observation: ' + JSON.stringify({ caseSteps, firstCheck }) : '',
          software && agent.id === 'qa' ? qaFormat : '',
        ].join('\n'), software ? (agent.id === 'dev' ? 3 : agent.id === 'qa' ? 2 : 1) : undefined);
        const position = parsePosition(reply);
        votes.push(position);
        if (software && agent.id === 'dev') lastDeveloperNote = position.proposal;
        if (software && agent.id === 'qa') priorQa = finalCheck = readQaFinding(reply, context.workspace);
      }
      const unresolvedQa = finalCheck?.status === 'issue';
      const agreed = !unresolvedQa && candidate !== null && votes.every(vote => vote.accepts === candidate && vote.objections.length === 0);
      const outcome = agreed ? 'consensus' : 'no-consensus';
      const delivery = await speak(context, leader.id, [
        'Deliver the current stage to the requester. Inspect the files, finish your own contribution, and identify the actual deliverables, how to use them and any outstanding limitations.',
        'The recorded protocol outcome is ' + outcome + '. Preserve dissent. Never present an unapproved candidate as adopted. Do not invent evidence or tests.',
        software ? 'Report the entry file, actual data location, example record fields, remaining defects and QA evidence. Distinguish source review from functional testing. Stick to the current files and outstanding gaps.' : '',
      ].join('\n'), software ? 1 : undefined);
      const qaRecord = software ? '\nQA source review (no independent browser verdict): ' + JSON.stringify({ caseSteps, initial: firstCheck, recheck: finalCheck }) : '';
      return { answer: ['Protocol outcome: ' + outcome, 'Candidate considered: ' + (candidate ?? '(none)'), delivery + qaRecord].join('\n') };
    },
  };
}
