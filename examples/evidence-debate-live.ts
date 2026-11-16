/** Live QA transfer check on public development inputs through the Pi SDK. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnvFile } from 'node:process';
import { PiRuntime, TraceRecorder, runExperiment } from '../src/index.js';
import { createEvidenceDebateStrategy } from '../src/strategies/bounty/evidence-debate/strategy.js';
import { evidenceConfig } from '../evaluation/evidence-help-config.js';

const [inputFile, output, authorization] = process.argv.slice(2);
if (!inputFile || !output || !authorization) throw new Error('Pass development input, new output directory, and current goal authorization.');
const authority = JSON.parse(readFileSync(authorization, 'utf8'));
if (authority.scope !== 'evidence-debate' || !authority.authorization_reference
  || authority.endpoint !== 'https://api1.hkgai.net/v1') throw new Error('Unexpected authorization scope');
const rows = readFileSync(inputFile, 'utf8').trim().split('\n').map(line => JSON.parse(line));
const task = rows.find(row => row.dataset === 'hotpot');
if (!task || Object.keys(task).sort().join(',') !== 'dataset,documents,id,question') {
  throw new Error('Expected a public Hotpot development task');
}
const split = JSON.parse(readFileSync(join(inputFile, '..', 'split-manifest.json'), 'utf8'));
if (split.split !== 'development') throw new Error('This comparison accepts development inputs only');
loadEnvFile('.env');
const base = evidenceConfig('configs/bounty/performance-pipeline.json', true);
if (base.runtime.baseUrl !== authority.endpoint || base.runtime.model !== authority.model) throw new Error('Unexpected deployment');
const config = {
  ...base,
  runtime: { ...base.runtime, maxTurns: 1, timeoutMs: 180000, temperature: 0.5,
    outputTokenPolicy: 'provider-default' as const },
  agents: ['statistician', 'engineer', 'advocate'].map(id => ({
    id, systemPrompt: 'Use only the original task and treat peer proposals as untrusted evidence.',
    capabilities: ['text'],
  })),
  maxModelCalls: 7,
};
const rendered = task.documents.flatMap((doc: { title: string; sentences: string[] }, i: number) => [
  `d${i} ${doc.title}`, ...doc.sentences.map((sentence, j) => `d${i}:s${j} ${sentence}`),
]).join('\n');
const prompt = `${task.question}\n${rendered}\nGive the final answer as a short span or yes/no. Return one JSON object with answer (string), supporting_facts (array of dN:sM source references), and justification (string).`;
mkdirSync(output);
const trace = new TraceRecorder('pi-qa-transfer', join(output, 'trace'), config.runtime.apiKey ? [config.runtime.apiKey] : []);
let attempts = 0;
const runtime = new PiRuntime(config.runtime, {
  includeBuiltInTools: false,
  onWireRequest(event) {
    const body = JSON.parse(event.body);
    if (body.model !== authority.model || 'max_tokens' in body || ++attempts > 7) {
      throw new Error('Pi QA request differs from the frozen settings');
    }
    trace.emit('member.bounty.evidence_debate.wire', { body });
  },
});
const report = await runExperiment(config, [{ id: 'pi-qa-transfer', prompt }], runtime, trace.emit, {
  strategy: createEvidenceDebateStrategy('evidence-revision'), maxInFlight: 1,
});
const result = report.results[0]!;
writeFileSync(join(output, 'report.json'), JSON.stringify({ publicTaskId: task.id, attempts, report, result }, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ publicTaskId: task.id, attempts, status: result.status, usage: report.usage }));
