import type { StageContext } from '../../scenarios/contracts.js';
import { objectTurn } from './member-turn.js';
import { facilitateDisagreement } from './facilitation.js';

export interface Action { kind: 'work' | 'keep'; text: string }
export interface Motion {
  subject: string;
  proposer: string;
  members: string[];
  mediator: string;
  action: Action;
  evidence: string;
  // Returning a saved article unchanged requires a grounded editorial decision.
  article?: { draft: string; sources: string };
}
/** Use the same electorate and voting rules in live discussions and controlled replays. */
export async function memberPositions(ctx: StageContext, motion: Motion, electorate: readonly string[], proponent: string, candidate: Action, history: readonly unknown[]) {
  const {subject, evidence} = motion;
  const positions = [];
  for (const id of electorate) {
    const vote = await objectTurn(ctx,id,[
      'Respond to the specific action proposed by ' + proponent + '.',
      'Agree if you would proceed with this action. Shared concerns, additional checks and missing information can be compatible with agreement.',
      'Dispute only if you actually disagree on a fact, a proposed action or whether repair is necessary. State your incompatible position and why. Do not invent disagreement.',
      'Return {"stance":"agree" or "dispute","reason":"your reason","alternative":"your incompatible position if disputing, otherwise null"}.',
      'Subject: ' + subject, 'Task: ' + ctx.stage.prompt, 'Evidence: ' + evidence,
      'Earlier discussion: ' + JSON.stringify(history), 'Current action: ' + JSON.stringify(candidate),
    ].join('\n'), obj => {
      if (!['agree','dispute'].includes(String(obj.stance)) || typeof obj.reason !== 'string' || !obj.reason.trim()) throw Error('Expected stance and reason.');
      if (obj.stance === 'agree' && obj.alternative != null) throw Error('Agreement must not include an incompatible alternative.');
      if (obj.stance === 'dispute' && (typeof obj.alternative !== 'string' || !obj.alternative.trim())) throw Error('Identify your opposing position.');
      return {id,stance:obj.stance,reason:obj.reason,alternative:obj.stance === 'dispute' ? obj.alternative : null};
    });
    positions.push(vote);
  }
  return positions;
}

/** A concrete proposal, actual member replies, then at most two facilitated rounds. */
export async function agreeAction(ctx: StageContext, motion: Motion): Promise<Action> {
  const {subject, proposer, members, mediator} = motion;
  if (!members.includes(proposer) || (members.includes(mediator) && proposer !== mediator) || members.length < 2 || new Set(members).size !== members.length) throw Error('Invalid discussion participants.');
  let candidate = motion.action;
  let electorate = members.filter(id => id !== proposer);
  let proponent = proposer;
  const history: unknown[] = [];
  for (let round = 0; round < 3; round++) {
    const positions = await memberPositions(ctx, motion, electorate, proponent, candidate, history);
    const record = {subject, round, proponent, candidate, positions};
    history.push(record);
    ctx.emitMemberEvent?.('member.mediator.member-positions',record);
    if (positions.every(p => p.stance === 'agree')) {
      ctx.emitMemberEvent?.('member.mediator.route',{subject,route:round ? 'resolved' : 'direct',round,candidate});
      return candidate;
    }
    if (round === 2) break;
    const facilitated = await facilitateDisagreement(ctx,motion,history);
    ctx.emitMemberEvent?.('member.mediator.observation',{subject,round,intervene:true,...facilitated,proposal:facilitated.action.text},mediator);
    history.push(facilitated);
    candidate = facilitated.action;
    proponent = mediator;
    // The coordinator cannot ratify a candidate they put forward as mediator.
    electorate = members.filter(id => id !== mediator);
  }
  ctx.emitMemberEvent?.('member.mediator.route',{subject,route:'unresolved',history});
  throw Error('Unresolved member disagreement: ' + subject);
}
