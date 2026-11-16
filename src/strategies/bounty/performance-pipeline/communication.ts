import { mkdirSync, existsSync, lstatSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type } from '@sinclair/typebox';
import { actors, type Actor } from './contracts.js';
import { parse, id, str } from '../text-evidence/contracts.js';
import type { EmitEvent } from '../../../core/contracts.js';
type Participant = Actor | 'human';
type Message = { id: number; sender: Participant; channel: 'private' | 'group'; recipient?: Participant; text: string };
/** Local course conversation surface only: no external messaging or hidden transcript broadcast. */
export type HumanQuestion = { questionId: number; actor: Actor; question: string };
export type HumanReply = (question: HumanQuestion, signal?: AbortSignal) => Promise<string | undefined>;
export class Conversation {
  private readonly messages: Message[] = [];
  private readonly questions = new Map<number, { actor: Actor; question: string; answer?: string }>();
  private readonly taskStates = new Map<string, { taskId: string; actor: Actor; status: string }>();
  humanWaitMs = 0;
  constructor(readonly emit: EmitEvent, readonly options: { file?: string; onQuestion?: HumanReply } = {}) {
    if (options.file && existsSync(options.file)) {
      if (lstatSync(options.file).isSymbolicLink() || !lstatSync(options.file).isFile()) throw Error('CONVERSATION_FILE_SCOPE');
      const snapshot = JSON.parse(readFileSync(options.file, 'utf8'));
      if (snapshot.version !== 1 || !Array.isArray(snapshot.messages) || !Array.isArray(snapshot.questions) || !Number.isFinite(snapshot.humanWaitMs) || snapshot.humanWaitMs < 0) throw Error('CONVERSATION_FORMAT');
      for (const row of snapshot.messages) {
        if (row.id !== this.messages.length + 1) throw Error('CONVERSATION_SEQUENCE');
        this.validateMessage(row.sender, row.channel, row.text, row.recipient); this.messages.push(row);
      }
      for (const [id, q] of snapshot.questions) {
        const message = this.messages.find(m => m.id === id);
        if (!message || message.sender !== q.actor || message.recipient !== 'human' || message.channel !== 'private' || message.text !== q.question || q.answer !== undefined && (typeof q.answer !== 'string' || !q.answer.trim())) throw Error('CONVERSATION_QUESTION');
        this.questions.set(id, q);
      }
      for (const row of snapshot.statuses ?? []) this.setStatus(row.taskId, row.actor, row.status, false);
      this.humanWaitMs = snapshot.humanWaitMs;
    }
  }
  private validateMessage(sender: Participant, channel: 'private' | 'group', text: string, recipient?: Participant) {
    if (![...actors, 'human'].includes(sender) || !['private','group'].includes(channel) || typeof text !== 'string' || !text.trim() || text.length > 2000 || channel === 'private' && ![...actors, 'human'].includes(recipient ?? '')) throw Error('MESSAGE_SCOPE');
  }
  private persist() {
    if (!this.options.file) return;
    if (existsSync(this.options.file) && (lstatSync(this.options.file).isSymbolicLink() || !lstatSync(this.options.file).isFile())) throw Error('CONVERSATION_FILE_SCOPE');
    mkdirSync(dirname(this.options.file), { recursive: true });
    writeFileSync(`${this.options.file}.pending`, JSON.stringify({ version: 1, messages: this.messages, questions: [...this.questions], statuses: this.statuses(), humanWaitMs: this.humanWaitMs }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    renameSync(`${this.options.file}.pending`, this.options.file);
  }
  setStatus(taskId: string, actor: Actor, status: string, persist = true) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(taskId) || !actors.includes(actor) || !['running','completed','failed','skipped'].includes(status)) throw Error('PUBLIC_TASK_STATUS');
    this.taskStates.set(taskId, { taskId, actor, status }); if (persist) this.persist();
  }
  statuses() { return structuredClone([...this.taskStates.values()]); }
  send(sender: Participant, channel: 'private' | 'group', text: string, recipient?: Participant) {
    this.validateMessage(sender, channel, text, recipient);
    const row: Message = { id: this.messages.length + 1, sender, channel, ...(channel === 'private' ? { recipient } : {}), text };
    this.messages.push(row); this.persist(); this.emit('member.bounty.performance.message', { id: row.id, sender, channel, recipient: row.recipient ?? null, textBytes: Buffer.byteLength(text) });
    return structuredClone(row);
  }
  inbox(participant: Participant) { return structuredClone(this.messages.filter(m => m.channel === 'group' || m.sender === participant || m.recipient === participant)); }
  ask(actor: Actor, question: string) {
    const message = this.send(actor, 'private', question, 'human'); this.questions.set(message.id, { actor, question }); this.persist();
    return { questionId: message.id, status: 'waiting_for_human', instruction: 'Yield this work unit. Do not guess an answer or perform the critical action.' };
  }
  answer(questionId: number, answer: string) {
    const item = this.questions.get(questionId); if (!item || item.answer !== undefined || !answer.trim()) throw Error('HUMAN_ANSWER_SCOPE');
    if (answer.length > 2000) throw Error('HUMAN_ANSWER_LENGTH');
    item.answer = answer; this.send('human', 'private', answer, item.actor); this.persist();
  }
  async request(actor: Actor, question: string, signal?: AbortSignal) {
    const pending = this.ask(actor, question);
    if (!this.options.onQuestion) return pending;
    const started = performance.now(); let listener: (() => void) | undefined;
    try {
      signal?.throwIfAborted();
      const stopped = new Promise<never>((_resolve, reject) => {
        listener = () => reject(Error('HUMAN_WAIT_CANCELLED')); signal?.addEventListener('abort', listener, { once: true });
      });
      const answer = await Promise.race([this.options.onQuestion({ questionId: pending.questionId, actor, question }, signal), stopped]);
      signal?.throwIfAborted();
      if (answer === undefined) return pending;
      this.answer(pending.questionId, answer); return { questionId: pending.questionId, status: 'answered', answer };
    } finally { if (listener) signal?.removeEventListener('abort', listener); this.humanWaitMs += performance.now() - started; this.persist(); }
  }
  pending() { return [...this.questions].filter(([, q]) => q.answer === undefined).map(([questionId, q]) => ({ questionId, actor: q.actor, question: q.question })); }
  tools(actor: Actor): AgentTool[] {
    const make = (name: string, schema: any, description: string, fn: (p: any, signal?: AbortSignal) => unknown): AgentTool => ({ name, label: name, parameters: schema, description,
      execute: async (_id, input, signal) => { signal?.throwIfAborted(); return { content: [{ type: 'text', text: JSON.stringify(await fn(parse(schema, input), signal)) }], details: {} }; } });
    return [make('send_message', Type.Object({ channel: Type.Union([Type.Literal('private'), Type.Literal('group')]), recipient: Type.Optional(Type.Union([...actors, 'human'].map(a => Type.Literal(a)))), text: str(2000) }, { additionalProperties: false }),
      'Send a concise local private or group message. Private content is visible only to sender/recipient. Group includes human; do not broadcast private drafts.', p => this.send(actor, p.channel, p.text, p.recipient)),
      make('read_messages', Type.Object({}, { additionalProperties: false }), 'Read only your private inbox and the local human+agents group.', () => ({ messages: this.inbox(actor), statuses: this.statuses() })),
      make('ask_human', Type.Object({ question: str(2000) }, { additionalProperties: false }), 'Request clarification or permission for an actual ambiguity/critical action, then yield; unresolved requests block further model dispatch.', (p, signal) => this.request(actor, p.question, signal))];
  }
}
