// Small paired live experiment with a scripted requester and an independently checked file.
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseConfig, readJson, runCollaboration, TraceRecorder } from '../../src/index.js';

const dispatcher = { id: 'lead', capabilities: ['dispatch'], systemPrompt: 'Plan the specified two-role handoff. Assign one preparation step to intake and final delivery to reviewer.' };
const intake = { id: 'intake', capabilities: ['files'], systemPrompt: 'Collect the requester details and save the requested ticket. Post a short handoff.' };
const reviewer = { id: 'reviewer', capabilities: ['review'], systemPrompt: 'Inspect the saved ticket, match it against the recorded requester reply, and deliver the requested values.' };
const roots = [{ id: 'ticket', agentId: reviewer.id, prompt: 'Synthetic release desk exercise. Intake must ask the requester for the ticket code and cutoff, then save ticket.json with string fields code and cutoff. Only intake has access to the requester. The reviewer must check the saved file against the recorded reply and state both values in the final answer. Use only this workspace. No web research.' }];
const expected = { code: 'PILOT-' + randomUUID().slice(0, 8), cutoff: '15:40 UTC' };
const trial = randomUUID();
const output = resolve('runs/context-pool-pilot', trial);
const cfg = parseConfig(readJson('configs/ust.example.json'));
cfg.agents = [dispatcher, intake, reviewer];
cfg.runtime.timeoutMs = 180000;
cfg.callPolicy = 'record-only';
const rows = [];
for (const contextPool of [false, true]) {
  const arm = contextPool ? 'on' : 'off';
  const runId = trial + '-' + arm;
  const trace = new TraceRecorder(runId, output, [cfg.runtime.apiKey ?? '']);
  trace.writeJson('config.json', { ...cfg, fusion: true, contextPool, streamIdleTimeoutMs: 0, deepseekThinking: true });
  trace.writeJson('tasks.json', roots);
  const workspaceRoot = join(trace.directory, 'artifacts');
  const events: { type: string; agentId?: string; ids: unknown }[] = [];
  let requesterReplies = 0;
  const { report } = await runCollaboration(cfg, roots, {
    runId, runDirectory: trace.directory, workspaceRoot, dispatcher, fusion: true, contextPool,
    researchDomains: [], streamIdleTimeoutMs: 0, deepseekThinking: true,
    emit: (type, data, scope) => {
      trace.emit(type, data, scope);
      if (type.startsWith('member.soleil.context.')) events.push({ type, agentId: scope?.agentId, ids: data.entryIds });
    },
    askHuman: async ({ agentId }) => {
      if (agentId !== intake.id) return 'Only intake receives the details. Consult the recorded reply.';
      requesterReplies++;
      return 'Scripted requester reply: ticket code ' + expected.code + ', cutoff ' + expected.cutoff + '.';
    },
  });
  trace.writeJson('report.json', report);
  let fileMatches = false;
  try {
    const ticket = JSON.parse(readFileSync(join(workspaceRoot, 'ticket.json'), 'utf8'));
    fileMatches = ticket.code === expected.code && ticket.cutoff === expected.cutoff;
  } catch { /* Missing or malformed ticket fails the file check. */ }
  const delivered = report.results[0];
  const row = { arm, runId, model: cfg.runtime.model, requesterReplies, fileMatches,
    answerMatches: [expected.code, expected.cutoff].every(s => delivered?.answer.includes(s)),
    reviewerDelivered: delivered?.agentId === reviewer.id && delivered.status === 'success', status: report.status,
    reviewerOffers: events.filter(e => e.agentId === reviewer.id && e.type.endsWith('.offered')).length,
    reviewerLookups: events.filter(e => e.agentId === reviewer.id && e.type.endsWith('.lookup')).length,
    elapsedMs: report.elapsedMs, ...report.usage };
  rows.push(row);
  writeFileSync(join(output, 'pilot.json'), JSON.stringify({ trial, expected, rows }, null, 2));
  console.log(JSON.stringify(row));
}
console.log(output);
