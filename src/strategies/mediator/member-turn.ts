import type { StageContext } from '../../scenarios/contracts.js';
import { parseCommitteeObject } from './strategy.js';

export async function objectTurn<T>(ctx: StageContext, id: string, prompt: string, decode: (value: Record<string,unknown>) => T) {
  let correction = '';
  for (const attempt of [0,1]) {
    const result = await ctx.execute(id,prompt + correction,1,'handoff');
    if (result.status !== 'success') throw Error(result.error ?? result.status);
    try {
      const fenced = [...result.answer.matchAll(/^\s*\x60\x60\x60json\s*\r?\n([\s\S]*?)^\s*\x60\x60\x60[ \t]*$/gim)];
      return decode(parseCommitteeObject(fenced.length === 1 ? fenced[0]![1]! : result.answer));
    } catch (error) {
      if (attempt === 1) throw error;
      correction = '\nYour reply was unreadable. ' + String(error) + ' Return the requested JSON only.';
    }
  }
  throw Error('Missing member response.');
}
