import { parseReviewReply, parseWorkReply, type ReviewReply, type WorkReply } from '../protocol.js';

interface V2Progress { summary: string; evidence: string[] }

export type V2WorkReply = WorkReply
  | (V2Progress & { action: 'replan'; reason: string })
  | (V2Progress & { action: 'context'; query: string });

export interface V2ReviewReply extends ReviewReply {
  helpAssessments: Array<{ helper: string; outcome: 'useful' | 'unhelpful'; reason: string }>;
}

type JsonObject = Record<string, unknown>;

function object(value: unknown, label: string): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object`);
  }
  return value as JsonObject;
}

function readReply(text: string): JsonObject {
  if (typeof text !== 'string' || text.length > 32000) throw new Error('Reply must be text of at most 32000 characters');
  const source = text.trim();
  const fenced = /^```json[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(source);
  let value: unknown;
  try { value = JSON.parse(fenced ? fenced[1]! : source); }
  catch { throw new Error('Reply must contain one valid JSON object'); }
  return object(value, 'Reply');
}

function fields(reply: JsonObject, required: string[], optional: string[] = []): void {
  for (const name of required) {
    if (!Object.hasOwn(reply, name)) throw new Error(`Missing required field: ${name}`);
  }
  if (Object.keys(reply).some(name => !required.includes(name) && !optional.includes(name))) {
    throw new Error('Unexpected field in reply');
  }
}

function nonempty(value: unknown, label: string, max = 4000): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new Error(`${label} must be nonempty text of at most ${max} characters`);
  }
  return value;
}

function progress(reply: JsonObject, agentIds: readonly string[]): V2Progress {
  // Keep the v1 bounds and duplicate checks for the shared progress fields.
  const checked = parseWorkReply(JSON.stringify({ action: 'continue', summary: reply.summary, evidence: reply.evidence }), agentIds);
  return { summary: checked.summary, evidence: checked.evidence };
}

export function parseV2WorkReply(text: string, agentIds: readonly string[]): V2WorkReply {
  const reply = readReply(text);
  if (reply.action === 'replan') {
    fields(reply, ['action', 'summary', 'evidence', 'reason']);
    return { action: 'replan', ...progress(reply, agentIds), reason: nonempty(reply.reason, 'reason') };
  }
  if (reply.action === 'context') {
    fields(reply, ['action', 'summary', 'evidence', 'query']);
    return { action: 'context', ...progress(reply, agentIds), query: nonempty(reply.query, 'query', 1000) };
  }
  if (reply.action === 'help' && reply.to === 'auto') {
    const placeholder = agentIds[0];
    if (placeholder === undefined) throw new Error('Automatic help requires a role in this scenario');
    const checked = parseWorkReply(JSON.stringify({ ...reply, to: placeholder }), agentIds);
    if (checked.action !== 'help') throw new Error('Expected a help reply');
    return { ...checked, to: 'auto' };
  }
  return parseWorkReply(text, agentIds);
}

export function parseV2ReviewReply(text: string, agentIds: readonly string[]): V2ReviewReply {
  const reply = readReply(text);
  fields(reply, ['verdict', 'reason'], ['helpAssessments']);
  const review = parseReviewReply(JSON.stringify({ verdict: reply.verdict, reason: reply.reason }));
  const rawAssessments = Object.hasOwn(reply, 'helpAssessments') ? reply.helpAssessments : [];
  if (!Array.isArray(rawAssessments) || rawAssessments.length > agentIds.length) {
    throw new Error('helpAssessments must be an array with at most one entry per role');
  }
  const helpers = new Set<string>();
  const helpAssessments = rawAssessments.map<V2ReviewReply['helpAssessments'][number]>(value => {
    const assessment = object(value, 'Help assessment');
    fields(assessment, ['helper', 'outcome', 'reason']);
    if (typeof assessment.helper !== 'string' || !agentIds.includes(assessment.helper)) {
      throw new Error('helper must be a role in this scenario');
    }
    if (helpers.has(assessment.helper)) throw new Error('helpAssessments contains duplicate helpers');
    helpers.add(assessment.helper);
    if (assessment.outcome !== 'useful' && assessment.outcome !== 'unhelpful') {
      throw new Error('Unknown help assessment outcome');
    }
    return { helper: assessment.helper, outcome: assessment.outcome, reason: nonempty(assessment.reason, 'reason') };
  });
  return { ...review, helpAssessments };
}
