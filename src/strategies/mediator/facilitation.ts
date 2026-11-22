import type { StageContext } from '../../scenarios/contracts.js';
import type { Action, Motion } from './disagreement.js';
import { objectTurn } from './member-turn.js';
import { mediationStrategies } from './strategy.js';

/** Called only after the members have recorded incompatible positions. */
export async function facilitateDisagreement(ctx: StageContext, motion: Motion, history: readonly unknown[]) {
  const {mediator, evidence} = motion;
  return objectTurn(ctx,mediator,[
    'Facilitate the recorded disagreement. Identify the incompatible positions and suggest a concrete action the participants can vote on. They decide.',
    'Use the recorded objections to name the disputed claim or decision. For a factual dispute identify the evidence that can distinguish the positions. For a trade-off state which requirement guides the choice. If the evidence is inconclusive, propose the smallest check that would settle it. Keep points already agreed intact.',
    'Return {"strategy":"one of ' + mediationStrategies.join(', ') + '","message":"what separates these positions and how to reconcile them","kind":"work","proposal":"one candidate action"}.',
    motion.article ? 'You may propose kind keep for the current draft only with draftQuote and sourceQuote copied verbatim from the supplied article and source. For work state the exact change.' : 'Use kind work; the result remains subject to the normal quality checks.',
    'Task: ' + ctx.stage.prompt, 'Evidence: ' + evidence, 'Recorded positions: ' + JSON.stringify(history),
  ].join('\n'), obj => {
    if (!mediationStrategies.some(strategy => strategy === obj.strategy) || typeof obj.message !== 'string' || !obj.message.trim() || typeof obj.proposal !== 'string' || !obj.proposal.trim()) throw Error('Missing facilitation strategy, message or candidate.');
    if (obj.kind !== 'work' && obj.kind !== 'keep') throw Error('Unknown action.');
    if (obj.kind === 'keep') {
      if (!motion.article || typeof obj.draftQuote !== 'string' || !obj.draftQuote.trim() || !motion.article.draft.includes(obj.draftQuote) || typeof obj.sourceQuote !== 'string' || !obj.sourceQuote.trim() || !motion.article.sources.includes(obj.sourceQuote)) throw Error('Keeping this draft requires exact draft and source excerpts.');
    }
    const action: Action = {kind:obj.kind,text:obj.proposal};
    return {strategy:obj.strategy,message:obj.message,action,draftQuote:obj.draftQuote,sourceQuote:obj.sourceQuote};
  });
}
