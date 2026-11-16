import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { RunConfig, EmitEvent } from '../../src/core/contracts.js';
import { runHandoff } from '../../src/strategies/bounty/handoff/run.js';
import type { HandoffRequestGate } from './request-gate.js';
/** Four bounded calibration roots; every call uses the same shared scope gate. */
export async function calibrateHandoff(options: { config: RunConfig; directory: string; gate: HandoffRequestGate; emit: EmitEvent; signal?: AbortSignal }) {
 const cases = [
  { id: 'cal-text', request: 'Read the supplied source and submit report.md containing its exact calibration marker and an explicit statement that this is a synthetic calibration.' },
  { id: 'cal-tool', request: 'Read the source using read_sources, then submit report.md stating which source ID you actually read and the marker.' },
  { id: 'cal-js', request: 'This calibration has at most three model responses. Read the calibration source for its marker, execute export function solve(x){return x+1} on inputs [1,2] using run_isolated_js, then submit report.md with the actual observed outputs and marker. After a completed execution, do not repeat the same successful test: use the next response to call submit_documents with sourceIds and adoptedEvidence. Reading and execution may be requested together. If execution fails, report the actual failure rather than inventing outputs. Do not claim hidden correctness.' },
  { id: 'cal-delivery', request: 'Read the source then submit two files: report.md with the marker and note.txt stating this is a synthetic calibration. Do not repeat the files after submission.' }
 ];
 mkdirSync(options.directory, { recursive: true });
 const before = options.gate.snapshot();
 const results = [];
 for (const entry of cases) {
  if (options.signal?.aborted) break;
  const used = options.gate.snapshot().logical - before.logical;
  if (used >= 12) break;
  const completedTools: string[] = [];
  const result = await runHandoff({ id: entry.id, request: entry.request, method: 'S',
   sources: [{ id: 'calibration', title: 'Synthetic calibration', body: 'Calibration marker: HANDOFF-CAL-20261111. No external factual claim.' }],
   directory: join(options.directory, entry.id), config: { ...options.config, maxModelCalls: Math.min(3, 12 - used), runtime: { ...options.config.runtime, maxTurns: 3 } },
   requestGate: options.gate, emit: (type, data, scope) => {
    if (type === 'member.bounty.handoff.tool_completed') completedTools.push(String(data.name));
    options.emit(type, data, scope);
   }, signal: options.signal });
  writeFileSync(join(options.directory, `${entry.id}.json`), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  let artifactChecksPassed = false;
  try {
   const receipt = result.report.results[0]?.artifact;
   if (receipt) {
    const manifest = JSON.parse(readFileSync(receipt.ref, 'utf8'));
    const filenames = manifest.files.map((f: { filename: string }) => f.filename).sort();
    const expected = entry.id === 'cal-delivery' ? ['note.txt', 'report.md'] : ['report.md'];
    artifactChecksPassed = JSON.stringify(filenames) === JSON.stringify(expected) &&
      readFileSync(join(dirname(receipt.ref), 'report.md'), 'utf8').includes('HANDOFF-CAL-20261111');
   }
  } catch { artifactChecksPassed = false; }
  const toolChecksPassed = entry.id === 'cal-js' ? completedTools.includes('run_isolated_js') : completedTools.includes('read_sources');
  results.push({ artifactChecksPassed, toolChecksPassed, completedTools, id: entry.id, submitted: result.artifactSubmitted, usageCompleteness: result.usageCompleteness, serviceStop: result.serviceStop,
   calls: result.report.usage.modelCalls, http: result.httpAttempts, executionStatus: result.report.results[0]?.status });
  if (result.serviceStop || result.usageCompleteness !== 'complete') break;
 }
 const after = options.gate.snapshot();
 const record = { version: 'handoff-calibration-v1', results, logical: after.logical - before.logical, http: after.http - before.http,
  outputTokensCandidate: options.config.runtime.maxOutputTokens, semanticAcceptance: 'requires_inspection',
  allSubmitted: results.length === cases.length && results.every(r => r.submitted && r.artifactChecksPassed && r.toolChecksPassed) };
 writeFileSync(join(options.directory, 'calibration-result.json'), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
 return record;
}
