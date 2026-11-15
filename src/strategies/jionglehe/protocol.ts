export interface WorkOrder {
  id: string;
  owner: string;
  reviewer: string;
  goal: string;
  acceptance: string;
  dependsOn: string[];
}

export interface Plan {
  summary: string;
  orders: WorkOrder[];
}

interface WorkProgress { summary: string; evidence: string[] }
export type WorkReply =
  | (WorkProgress & { action: 'done'; lesson?: string })
  | (WorkProgress & { action: 'help'; to: string; question: string })
  | (WorkProgress & { action: 'human'; question: string })
  | (WorkProgress & { action: 'continue' });

export interface ReviewReply { verdict: 'accept' | 'revise'; reason: string }
export interface HelpReply { advice: string }

type JsonObject = Record<string, unknown>;
const orderId = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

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

function fields(obj: JsonObject, required: string[], optional: string[] = []): void {
  for (const field of required) {
    if (!Object.hasOwn(obj, field)) throw new Error(`Missing required field: ${field}`);
  }
  if (Object.keys(obj).some(key => !required.includes(key) && !optional.includes(key))) {
    throw new Error('Unexpected field in reply');
  }
}

function nonempty(value: unknown, label: string, max = 4000): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new Error(`${label} must be nonempty text of at most ${max} characters`);
  }
  return value;
}

function role(value: unknown, label: string, agentIds: readonly string[]): string {
  if (typeof value !== 'string' || !agentIds.includes(value)) throw new Error(`${label} must be a role in this scenario`);
  return value;
}

function textList(value: unknown, label: string, maxLength: number): string[] {
  if (!Array.isArray(value) || value.length > 8) throw new Error(`${label} must be an array with at most 8 entries`);
  const entries = value.map(item => nonempty(item, label, maxLength));
  if (new Set(entries).size !== entries.length) throw new Error(`${label} contains duplicate entries`);
  return entries;
}

function readOrder(value: unknown, agentIds: readonly string[]): WorkOrder {
  const entry = object(value, 'Work order');
  fields(entry, ['id', 'owner', 'reviewer', 'goal', 'acceptance', 'dependsOn']);
  if (typeof entry.id !== 'string' || !orderId.test(entry.id)) throw new Error('Invalid work order ID');
  const owner = role(entry.owner, 'owner', agentIds);
  const reviewer = role(entry.reviewer, 'reviewer', agentIds);
  if (owner === reviewer) throw new Error('Reviewer must differ from owner');
  return {
    id: entry.id, owner, reviewer,
    goal: nonempty(entry.goal, 'goal'),
    acceptance: nonempty(entry.acceptance, 'acceptance'),
    dependsOn: textList(entry.dependsOn, 'dependsOn', 64),
  };
}

function checkDependencies(orders: WorkOrder[]): void {
  const byId = new Map(orders.map(order => [order.id, order]));
  if (byId.size !== orders.length) throw new Error('Work order IDs must be unique');
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function visit(order: WorkOrder): void {
    if (visited.has(order.id)) return;
    if (visiting.has(order.id)) throw new Error('Work order dependencies contain a cycle');
    visiting.add(order.id);
    for (const id of order.dependsOn) {
      const parent = byId.get(id);
      if (!parent) throw new Error('Work order refers to an unknown dependency');
      visit(parent);
    }
    visiting.delete(order.id);
    visited.add(order.id);
  }
  orders.forEach(visit);
}

export function parsePlan(text: string, agentIds: readonly string[]): Plan {
  const plan = readReply(text);
  fields(plan, ['summary', 'orders']);
  const summary = nonempty(plan.summary, 'summary');
  if (!Array.isArray(plan.orders) || plan.orders.length < agentIds.length || plan.orders.length > 8) {
    throw new Error('Provide at least one work order per role and at most 8 work orders');
  }
  const orders = plan.orders.map(order => readOrder(order, agentIds));
  if (!agentIds.every(id => orders.some(order => order.owner === id))) throw new Error('Each role must own a work order');
  checkDependencies(orders);
  return { summary, orders };
}

export function parseWorkReply(text: string, agentIds: readonly string[]): WorkReply {
  const reply = readReply(text);
  const progress = {
    summary: nonempty(reply.summary, 'summary'),
    evidence: textList(reply.evidence, 'evidence', 300),
  };
  const required = ['action', 'summary', 'evidence'];
  switch (reply.action) {
    case 'done':
      fields(reply, required, ['lesson']);
      if (progress.evidence.length === 0) throw new Error('Completed work requires at least one evidence path');
      return Object.hasOwn(reply, 'lesson')
        ? { action: 'done', ...progress, lesson: nonempty(reply.lesson, 'lesson', 2000) }
        : { action: 'done', ...progress };
    case 'help':
      fields(reply, [...required, 'to', 'question']);
      return { action: 'help', ...progress, to: role(reply.to, 'to', agentIds), question: nonempty(reply.question, 'question') };
    case 'human':
      fields(reply, [...required, 'question']);
      return { action: 'human', ...progress, question: nonempty(reply.question, 'question') };
    case 'continue':
      fields(reply, required);
      return { action: 'continue', ...progress };
    default: throw new Error('Unknown work reply action');
  }
}

export function parseReviewReply(text: string): ReviewReply {
  const reply = readReply(text);
  fields(reply, ['verdict', 'reason']);
  if (reply.verdict !== 'accept' && reply.verdict !== 'revise') throw new Error('Unknown review verdict');
  return { verdict: reply.verdict, reason: nonempty(reply.reason, 'reason') };
}

export function parseHelpReply(text: string): HelpReply {
  const reply = readReply(text);
  fields(reply, ['advice']);
  return { advice: nonempty(reply.advice, 'advice') };
}
