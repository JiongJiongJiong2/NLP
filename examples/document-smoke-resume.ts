/** Authorized single document-smoke attempt with sealed cumulative accounting. */
import { readFileSync, writeFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { parseConfig } from '../src/config.js';
import { documentHash } from '../src/strategies/bounty/handoff/delivery.js';
import { auditHandoffLedger, HandoffRequestGate } from '../evaluation/handoff/request-gate.js';
import { verifyHandoffPlan } from '../evaluation/handoff/plan.js';
import { runHandoffBatch, assertHandoffRuntime } from '../evaluation/handoff/batch.js';
const read = (p: string) => JSON.parse(readFileSync(resolve(p), 'utf8'));
const spec = read(process.argv[2]!);
const plan = read(spec.plan), parentPlan = read(spec.parentPlan), seal = read(spec.parentSeal), authorization = read(spec.authorization);
verifyHandoffPlan(plan);
const { planHash, ...parentBody } = parentPlan;
if (documentHash(JSON.stringify(parentBody)) !== planHash || seal.planHash !== planHash) throw Error('SMOKE_PARENT_PLAN');
const audit = auditHandoffLedger(spec.parentLedger);
if (audit.journalHash !== seal.journalHash || audit.logical !== seal.logical || audit.http !== seal.http) throw Error('SMOKE_PARENT_SEAL');
if (authorization.logicalLimit !== 204 || authorization.httpLimit !== 204 || authorization.planHash !== plan.planHash) throw Error('SMOKE_AUTH_LIMIT');
const config = parseConfig(read(spec.config)); assertHandoffRuntime(plan, config);
if (config.runtime.model !== 't2_hkgai-v3_fp8_1m_e7' || config.runtime.baseUrl !== 'https://api1.hkgai.net/v1') throw Error('SMOKE_MODEL_SCOPE');
const calibration = read(spec.calibration);
for (const id of ['cal-text','cal-tool','cal-delivery']) if (!calibration.results.some((r: any) => r.id === id && r.submitted && r.artifactChecksPassed && r.toolChecksPassed && r.usageCompleteness === 'complete')) throw Error('DOCUMENT_CAPABILITY_GATE');
mkdirSync(spec.directory, { recursive: false });
writeFileSync(spec.parentSeal + '.consumed', JSON.stringify({ type: 'authorized_document_smoke_resume', planHash: plan.planHash, authorization: resolve(spec.authorization) }) + '\n', { flag: 'wx' });
const gate = new HandoffRequestGate(join(spec.directory, 'requests.jsonl'), authorization, plan.planHash, undefined,
 { journalHash: audit.journalHash, planHash, logical: audit.logical, http: audit.http });
writeFileSync(join(spec.directory, 'lineage.json'), JSON.stringify({ spec, inherited: audit, calibrationGate: 'document_only', reusedCalibrationVersion: planHash, jsCalibration: 'failed_preserved_not_required' }, null, 2));
const controller = new AbortController(); process.once('SIGINT', () => controller.abort());
try {
 const result = await runHandoffBatch({ plan, authorization, config, directory: join(spec.directory, 'attempt'), split: 'smoke', taskIds: ['SMOKE-001'], sharedGate: gate, signal: controller.signal,
  emit: (type, data, scope) => { const event = JSON.stringify({ type, data, scope }); appendFileSync(join(spec.directory, 'events.jsonl'), event.replaceAll(config.runtime.apiKey!, '[REDACTED]') + '\n'); if(type==='task.started'||type==='task.failed') console.error(type,scope?.taskId); } });
 console.log(JSON.stringify(result,null,2));
} finally { gate.seal(join(spec.directory, 'requests.seal.json')); }
