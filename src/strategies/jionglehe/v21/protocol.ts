import { parseV2WorkReply, type V2WorkReply } from '../v2/protocol.js';

const fields: Record<string, readonly string[]> = {
  done: ['action', 'summary', 'evidence', 'lesson'],
  continue: ['action', 'summary', 'evidence'],
  help: ['action', 'summary', 'evidence', 'to', 'question'],
  human: ['action', 'summary', 'evidence', 'question'],
  replan: ['action', 'summary', 'evidence', 'reason'],
  context: ['action', 'summary', 'evidence', 'query'],
};

export const WORK_REPLY_SCHEMA = [
  'Return exactly ONE action object, using ONLY its listed fields:',
  'done: {"action":"done","summary":"brief progress","evidence":["actual-file"],"lesson":"optional lesson"}. reason is NOT allowed for done.',
  'continue: {"action":"continue","summary":"progress","evidence":[]}.',
  'help: {"action":"help","summary":"progress","evidence":[],"to":"original role or auto","question":"question"}.',
  'human: {"action":"human","summary":"progress","evidence":[],"question":"question"}.',
  'replan: {"action":"replan","summary":"finding","evidence":[],"reason":"why remaining work changes"}.',
  'context: {"action":"context","summary":"progress","evidence":[],"query":"missing information"}.',
  'Do not add reason/verdict/validation/status to done. Put progress in summary; only lesson is optional.',
].join('\n');

/** Same strict v2 semantics, with actionable bounded diagnostics rather than permissive repair. */
export function parseV21WorkReply(text: string, agentIds: readonly string[]): V2WorkReply {
  if (text.length <= 32000) {
    const source = text.trim().replace(/^```json[ \t]*\r?\n([\s\S]*?)\r?\n```$/i, '$1');
    let value: unknown;
    try { value = JSON.parse(source); } catch { /* Base parser supplies the bounded syntax error. */ }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const reply = value as Record<string, unknown>;
      const allowed = typeof reply.action === 'string' ? fields[reply.action] : undefined;
      if (allowed) {
        const extra = Object.keys(reply).filter(key => !allowed.includes(key));
        if (extra.length) {
          const names = extra.map(key => /^[a-zA-Z0-9_-]{1,40}$/.test(key) ? key : '(unrecognized key)').slice(0, 4).join(', ');
          throw new Error(`Remove unexpected fields for ${reply.action}: ${names}. Allowed keys: ${allowed.join(', ')}.`);
        }
      }
    }
  }
  return parseV2WorkReply(text, agentIds);
}
