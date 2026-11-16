import { parseArgs } from 'node:util';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { randomUUID } from 'node:crypto';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import { Conversation } from '../src/strategies/bounty/performance-pipeline/communication.js';
import { runPipeline, roleDefinitions } from '../src/strategies/bounty/performance-pipeline/pipeline.js';
import { fixtureTask, fixtureCorpus, scriptedPipelineStream } from '../evaluation/performance-pipeline/fixture.js';
import { TraceRecorder } from '../src/trace.js';
const args = parseArgs({ allowPositionals: true, options: { file: { type: 'string' }, to: { type: 'string' }, text: { type: 'string' }, group: { type: 'boolean' }, interactive: { type: 'boolean' } } });
const command = args.positionals[0] ?? 'demo';
if (command === 'send' || command === 'history') {
  if (!args.values.file) throw Error('--file is required');
  const conversation = new Conversation(() => {}, { file: resolve(args.values.file) });
  if (command === 'send') {
    if (!args.values.text || Boolean(args.values.group) === Boolean(args.values.to)) throw Error('Use --text and exactly one of --group/--to');
    conversation.send('human', args.values.group ? 'group' : 'private', args.values.text, args.values.to as 'owner' | 'researcher' | 'verifier');
  }
  console.log(JSON.stringify({ messages: conversation.inbox('human'), statuses: conversation.statuses(), pending: conversation.pending() }, null, 2));
} else if (command === 'demo') {
  const parent = resolve('runs/performance-pipeline-20261111/chat-demo'); mkdirSync(parent, { recursive: true });
  const directory = mkdtempSync(join(parent, 'demo-')), trace = new TraceRecorder(randomUUID(), join(directory, 'trace'));
  const terminal = args.values.interactive ? createInterface({ input: process.stdin, output: process.stdout }) : undefined;
  try {
    const conversation = new Conversation(trace.emit.bind(trace), { file: join(directory, 'conversation.json'),
      onQuestion: async (q, signal) => terminal ? terminal.question(`${q.actor}: ${q.question}\nHuman> `, { signal }) : 'Use the version B rule for this synthetic demonstration.' });
    conversation.send('human', 'group', 'Produce the protocol memo; ask me if the requested version is ambiguous.');
    conversation.send('human', 'private', 'Keep any private clarification out of other roles unless explicitly shared.', 'owner');
    let calls = 0;
    const result = await runPipeline({ config: { name: 'offline-chat-hitl', strategy: 'single', agents: roleDefinitions, maxTasks: 12, maxModelCalls: 24, outputDir: directory,
      runtime: { provider: 'mock', model: 'mock', maxTurns: 24, maxOutputTokens: 4096, timeoutMs: 60000, contextWindow: 32768, temperature: 0 } },
      task: fixtureTask('easy'), corpus: fixtureCorpus(), method: 'S', width: 1, emit: trace.emit.bind(trace), conversation,
      stateDirectory: join(directory, 'state'), runtimeOptions: { createMockStream: (actor, unit) => {
        const normal = scriptedPipelineStream!(actor, unit);
        return (model, context, options) => {
          if (++calls !== 1) return normal(model, context, options);
          const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(), stopReason: 'toolUse',
            content: [{ type: 'toolCall', id: 'human-clarification', name: 'ask_human', arguments: { question: 'For this synthetic task, should version A or B govern?' } }],
            usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
          const stream = createAssistantMessageEventStream(); stream.push({ type: 'start', partial: message }); stream.push({ type: 'done', reason: 'toolUse', message }); stream.end(); return stream;
        };
      } } });
    writeFileSync(join(directory, 'output.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
    console.log(`OFFLINE scripted HITL: root=${result.report.results[0]!.taskId}; status=${result.report.status}; calls=${result.report.usage.modelCalls}; pending=${result.pendingHumanQuestions.length}; humanWaitMs=${result.telemetry.humanWaitMs.toFixed(1)}; same root,0 school HTTP. ${directory}`);
    if (!args.values.interactive) console.log('Human reply was scripted; this proves plumbing, not real user consent or autonomous clarification quality.');
  } finally { terminal?.close(); }
} else throw Error('Commands: send, history, demo');
