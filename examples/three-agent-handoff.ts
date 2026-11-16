import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadHandoffInput } from '../src/strategies/bounty/handoff/input.js';
import { documentHash } from '../src/strategies/bounty/handoff/delivery.js';
import { scoreDocumentBundle, type IndependentRubric, type HumanReview } from '../evaluation/handoff/score.js';
import { createHandoffPlan, verifyHandoffPlan, type PlanTask } from '../evaluation/handoff/plan.js';
import { scoreCodeArtifact } from '../evaluation/handoff/code-score.js';
import { scoreHandoffResult } from '../evaluation/handoff/score-result.js';
import { parseConfig } from '../src/config.js';
import { runHandoffBatch } from '../evaluation/handoff/batch.js';
import { runDevelopmentSequence } from '../evaluation/handoff/sequence.js';
import { freezeCandidate } from '../evaluation/handoff/freeze.js';
import { summarizeHandoff } from '../evaluation/handoff/report.js';
import { continueHandoff } from '../evaluation/handoff/continue.js';
import { runHandoffRevision } from '../evaluation/handoff/revision.js';
const [command, ...args] = process.argv.slice(2);
if (command === 'revise') {
  if (args.length !== 1) throw Error('Usage: revise REVISION_SPEC.json');
  const read = (path: string) => JSON.parse(readFileSync(resolve(path), 'utf8'));
  const spec = read(args[0]!);
  const controller = new AbortController(); process.once('SIGINT', () => controller.abort());
  console.log(JSON.stringify(await runHandoffRevision({ plan: read(spec.plan), parentPlan: read(spec.parentPlan), authorization: read(spec.authorization), config: parseConfig(read(spec.config)), directory: resolve(spec.directory), parentLedger: resolve(spec.parentLedger), parentSeal: resolve(spec.parentSeal), taskIds: spec.taskIds, reason: spec.reason, signal: controller.signal, emit: (type, _data, scope) => { if (type === 'task.started') console.error(type, scope?.taskId); } }), null, 2));
} else if (command === 'continue') {
  if (args.length < 7 || args.length > 8) throw Error('Usage: continue PLAN AUTH CONFIG NEW_DIRECTORY LEDGER SEAL development|confirmation [FREEZE]');
  const split = args[6];
  if (split !== 'development' && split !== 'confirmation') throw Error('Invalid continuation stage');
  const read = (path: string) => JSON.parse(readFileSync(resolve(path), 'utf8'));
  const controller = new AbortController(); process.once('SIGINT', () => controller.abort());
  console.log(JSON.stringify(await continueHandoff({ plan: read(args[0]!), authorization: read(args[1]!), config: parseConfig(read(args[2]!)), directory: resolve(args[3]!), ledgerPath: resolve(args[4]!), sealPath: resolve(args[5]!), split, candidateFreeze: args[7] ? read(args[7]) : undefined, signal: controller.signal, emit: (type, _data, scope) => { if (type === 'task.started') console.error(type, scope?.taskId); } }), null, 2));
} else if (command === 'report') {
  if (args.length < 1 || args.length > 2) throw Error('Usage: report PLAN.json [OBSERVED_ROWS.json]');
  console.log(JSON.stringify(summarizeHandoff(JSON.parse(readFileSync(resolve(args[0]!), 'utf8')), args[1] ? JSON.parse(readFileSync(resolve(args[1]), 'utf8')) : []), null, 2));
} else if (command === 'freeze') {
  if (args.length !== 2) throw Error('Usage: freeze PLAN.json NEW_FREEZE.json');
  console.log(JSON.stringify(freezeCandidate(JSON.parse(readFileSync(resolve(args[0]!), 'utf8')), resolve(args[1]!)), null, 2));
} else if (command === 'run-prefix') {
  if (args.length !== 4) throw Error('Usage: run-prefix PLAN.json AUTHORIZATION.json CONFIG.json NEW_DIRECTORY');
  const plan = JSON.parse(readFileSync(resolve(args[0]!), 'utf8'));
  const authorization = JSON.parse(readFileSync(resolve(args[1]!), 'utf8'));
  const config = parseConfig(JSON.parse(readFileSync(resolve(args[2]!), 'utf8')));
  const controller = new AbortController();
  process.once('SIGINT', () => controller.abort(Error('user_cancelled')));
  console.log(JSON.stringify(await runDevelopmentSequence({ plan, authorization, config, directory: resolve(args[3]!), signal: controller.signal, emit: (type, _data, scope) => { if (type === 'task.started') console.error(type, scope?.taskId); } }), null, 2));
} else if (command === 'run') {
  if (args.length !== 5) throw Error('Usage: run PLAN.json AUTHORIZATION.json CONFIG.json NEW_DIRECTORY smoke|development|confirmation');
  const split = args[4];
  if (!['smoke', 'development', 'confirmation'].includes(split!)) throw Error('Invalid split');
  const plan = JSON.parse(readFileSync(resolve(args[0]!), 'utf8'));
  const authorization = JSON.parse(readFileSync(resolve(args[1]!), 'utf8'));
  const config = parseConfig(JSON.parse(readFileSync(resolve(args[2]!), 'utf8')));
  const controller = new AbortController();
  process.once('SIGINT', () => controller.abort(Error('user_cancelled')));
  const result = await runHandoffBatch({ plan, authorization, config, directory: resolve(args[3]!),
    split: split as 'smoke' | 'development' | 'confirmation', signal: controller.signal,
    emit: (type, _data, scope) => { if (type === 'task.started' || type === 'task.failed') console.error(type, scope?.taskId); } });
  console.log(JSON.stringify(result, null, 2));
} else if (command === 'plan') {
  if (args.length !== 1) throw Error('Usage: plan SPEC.json');
  const spec = JSON.parse(readFileSync(resolve(args[0]!), 'utf8')) as { tasks: PlanTask[]; versionFiles: string[]; model: Parameters<typeof createHandoffPlan>[2] };
  console.log(JSON.stringify(createHandoffPlan(spec.tasks, spec.versionFiles, spec.model), null, 2));
} else if (command === 'verify-plan') {
  if (args.length !== 1) throw Error('Usage: verify-plan PLAN.json');
  console.log(JSON.stringify(verifyHandoffPlan(JSON.parse(readFileSync(resolve(args[0]!), 'utf8'))), null, 2));
} else if (command === 'dry-run') {
  if (args.length !== 1) throw Error('Usage: dry-run INPUT.json');
  const path = resolve(args[0]!);
  const loaded = loadHandoffInput(path);
  console.log(JSON.stringify({ version: 'handoff-input-preflight-v1', inputPath: path, inputHash: documentHash(readFileSync(path)),
    input: loaded.input, sourceManifest: loaded.sourceManifest, schoolRequests: 0,
    executionStatus: 'not_run', planStatus: 'not_generated', authorization: 'not_bound' }, null, 2));
} else if (command === 'score-result') {
  if (args.length < 2 || args.length > 3) throw Error('Usage: score-result RESULT.json RUBRIC.json [REVIEW.json]');
  console.log(JSON.stringify(scoreHandoffResult(resolve(args[0]!), JSON.parse(readFileSync(resolve(args[1]!), 'utf8')), args[2] ? JSON.parse(readFileSync(resolve(args[2]), 'utf8')) : undefined), null, 2));
} else if (command === 'score-code') {
  if (args.length !== 2) throw Error('Usage: score-code MANIFEST.json CASES.json');
  console.log(JSON.stringify(await scoreCodeArtifact(resolve(args[0]!), JSON.parse(readFileSync(resolve(args[1]!), 'utf8'))), null, 2));
} else if (command === 'score') {
  if (args.length < 2 || args.length > 3) throw Error('Usage: score MANIFEST.json RUBRIC.json [REVIEW.json]');
  const rubric = JSON.parse(readFileSync(resolve(args[1]!), 'utf8')) as IndependentRubric;
  const review = args[2] ? JSON.parse(readFileSync(resolve(args[2]), 'utf8')) as HumanReview : undefined;
  console.log(JSON.stringify(scoreDocumentBundle(resolve(args[0]!), rubric, review), null, 2));
} else if (!command || command === '--help') {
  console.log('three-agent-handoff\n  run PLAN.json AUTHORIZATION.json CONFIG.json NEW_DIRECTORY smoke|development|confirmation\n  run-prefix PLAN.json AUTHORIZATION.json CONFIG.json NEW_DIRECTORY\n  freeze PLAN.json NEW_FREEZE.json\n  report PLAN.json [OBSERVED_ROWS.json]\n  score-result RESULT.json RUBRIC.json [REVIEW.json]\n  plan SPEC.json\n  verify-plan PLAN.json\n  dry-run INPUT.json\n  score-code MANIFEST.json CASES.json\n  score MANIFEST.json RUBRIC.json [REVIEW.json]\nrun requires explicit plan-bound authorization and UST environment credentials. Confirmation freeze wiring and batch report remain pending.');
} else throw Error(`Unsupported command: ${command}. Use --help.`);
