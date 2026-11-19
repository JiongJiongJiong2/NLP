import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parseConfig, readJson } from '../src/config.js';
import { safeId } from '../src/scenarios/pack.js';
import { assertArtifactPathNoLinks } from '../src/scenarios/workspace.js';
import { redact } from '../src/trace.js';
import { HANDOFF_FIXTURE, HANDOFF_PACK_ID, handoffScenario } from '../src/strategies/jionglehe/teacher-full/handoff-fixture.js';
import { HANDOFF_REPAIR_VALIDATION_SOURCE, HANDOFF_ONE_SHOT_PROFILES, handoffOneShotProfile, type HandoffOneShotSelection, HANDOFF_WORK_CONTRACTS_ADDITIONAL_48_AUTHORIZATION_REF, HANDOFF_WORK_CONTRACTS_64_AUTHORIZATION_REF, HANDOFF_VNEXT_48_AUTHORIZATION_REF, HandoffDevelopmentBudgetLedger, HANDOFF_DEVELOPMENT_AUTHORIZATION_REF, HANDOFF_ADDITIONAL_48_AUTHORIZATION_REF } from '../src/strategies/jionglehe/teacher-full/handoff-budget.js';
import { publicConfiguration, teacherInformationCutoff } from '../src/strategies/jionglehe/teacher-full/manifest.js';
import { loadAcceptedHandoffCheckpoint, auditRecoveredHandoffDelivery } from '../src/strategies/jionglehe/teacher-full/handoff-checkpoint.js';
import { runHandoffDeliveryRecovery } from '../src/strategies/jionglehe/teacher-full/handoff-recovery.js';
import { runTeacherFullSession } from '../src/strategies/jionglehe/teacher-full/session.js';
import { replayQaFirstSubmission } from '../src/strategies/jionglehe/teacher-full/work-contract-replay.js';
import { buildWorkContractMetrics } from '../src/strategies/jionglehe/teacher-full/work-contract-metrics.js';

export const HANDOFF_STATE = '.cache/jionglehe-handoff-development-64';
export const HANDOFF_LEDGER = HANDOFF_STATE + '/handoff-development-64.json';

/** Fingerprint actual mechanism/config bytes, excluding docs, tests and generated output. */
export function candidateMechanismVersion() {
  const files=execFileSync('git',['ls-files','-z','--','src','configs','examples','package.json','package-lock.json'],{encoding:'utf8'}).split('\0').filter(Boolean).sort();
  const hash=createHash('sha256');
  for(const file of files) { hash.update(file).update('\0'); hash.update(existsSync(file)?readFileSync(file):'<deleted>'); hash.update('\0'); }
  return hash.digest('hex');
}

export async function main(args = process.argv.slice(2)) {
  const { values } = parseArgs({ args, options: { 'repair-validation': { type: 'boolean' }, 'lead-review-trial': { type: 'boolean' }, 'qa-publication-retest': { type: 'boolean' }, 'qa-publication-trial': { type: 'boolean' }, 'replay-qa': { type: 'string' }, 'work-contracts': { type: 'boolean' }, vnext: { type: 'boolean' }, help: { type: 'boolean' }, 'initialize-budget': { type: 'boolean' }, 'authorize-additional-48': { type: 'boolean' }, 'show-budget': { type: 'boolean' }, 'resume-delivery': {type:'string'}, live: { type: 'boolean' }, attempt: { type: 'string' }, 'max-calls': { type: 'string' }, config: { type: 'string' } } });
  const repairValidation=Boolean(values['repair-validation']);
  const selections = (Object.keys(HANDOFF_ONE_SHOT_PROFILES) as HandoffOneShotSelection[]).filter(key => values[key]);
  if ((repairValidation && (selections.length || values['work-contracts'] || values.vnext || values['resume-delivery'] || values['authorize-additional-48'])) || selections.length > 1 || (selections.length && (values['work-contracts'] || values.vnext))) throw new Error('Select exactly one independent allowance');
  const selected = selections[0] ? handoffOneShotProfile(selections[0]) : undefined;
  if (values['replay-qa']) {
    if (!(values['work-contracts'] || selected || repairValidation) || Object.keys(values).some(k=>![...Object.keys(HANDOFF_ONE_SHOT_PROFILES),'repair-validation','work-contracts','replay-qa'].includes(k))) throw new Error('Replay requires only --work-contracts --replay-qa ATTEMPT');
    const id=safeId(values['replay-qa'], 'attempt');
    const replay = replayQaFirstSubmission(resolve(repairValidation ? '.cache/jionglehe-handoff-repair-validation-192/attempts' : selected ? selected.statePath + '/attempts' : '.cache/jionglehe-handoff-work-contracts-64/attempts', id));
    console.log(JSON.stringify(replay, null, 2));
    // Exit 0 means evidence replayed, not that the original run or matrix passed.
    if (replay.status === 'unknown') process.exitCode = 2;
    return;
  }
  const publicationTrial = Boolean(selected) || repairValidation;
  const workContracts = values['work-contracts'] || publicationTrial;
  if (publicationTrial && values['authorize-additional-48']) throw new Error('QA publication trial has no additional grant');
  if (workContracts && (values.vnext || values['resume-delivery'])) throw new Error('Work contracts requires its separate allowance and a fresh full scenario');
  const statePath = repairValidation ? '.cache/jionglehe-handoff-repair-validation-192' : selected?.statePath ?? (workContracts ? '.cache/jionglehe-handoff-work-contracts-64' : values.vnext ? '.cache/jionglehe-handoff-vnext-48' : HANDOFF_STATE);
  const ledgerPath = repairValidation ? statePath+'/handoff-repair-validation-192.json' : selected ? statePath + '/' + selected.filename : workContracts ? statePath + '/handoff-work-contracts-64.json' : values.vnext ? statePath + '/handoff-vnext-48.json' : HANDOFF_LEDGER;
  if (values.vnext && (values['resume-delivery'] || values['authorize-additional-48'])) throw new Error('Vnext requires a fresh full scenario and fixed 48-call allowance');
  if (values['initialize-budget'] || values['show-budget'] || values['authorize-additional-48']) {
    if (values.live || values.attempt || values['max-calls'] || values.config || values.help || values['resume-delivery']) throw new Error('Budget operations cannot be combined with run options');
    assertArtifactPathNoLinks(resolve(ledgerPath));
    if (values['initialize-budget'] && !existsSync(ledgerPath)) HandoffDevelopmentBudgetLedger.initialize(ledgerPath, repairValidation ? HANDOFF_REPAIR_VALIDATION_SOURCE : selected ? selected.source : workContracts ? HANDOFF_WORK_CONTRACTS_64_AUTHORIZATION_REF : values.vnext ? HANDOFF_VNEXT_48_AUTHORIZATION_REF : HANDOFF_DEVELOPMENT_AUTHORIZATION_REF);
    const ledger = new HandoffDevelopmentBudgetLedger(ledgerPath);
    if (values['authorize-additional-48']) {
      const grantSource = workContracts ? HANDOFF_WORK_CONTRACTS_ADDITIONAL_48_AUTHORIZATION_REF : HANDOFF_ADDITIONAL_48_AUTHORIZATION_REF;
      ledger.authorizeAdditional48(grantSource);
    }
    console.log(JSON.stringify({ ledger: ledgerPath, remaining: ledger.remaining(), budget: ledger.snapshot() }));
    return;
  }
  if (values.help || !values.live) {
    if (!values.help && Object.keys(values).length) throw new Error('An explicit --live operation is required');
    console.log('--repair-validation: independent maximum three distinct repaired candidate trees, one fresh <=64-call attempt each; stop after passed. Budget and read-only replay options supported.');
    console.log('Offline help. Synthetic bounded development; no Mid_Test score. Uses an independent persistent original 64-call development allowance (112 only after explicit one-time additional-48 grant); no original teacher ledger access.');
    console.log('--work-contracts --replay-qa ATTEMPT reads saved first-submission evidence only; exit 0 means replayed, exit 2 means unknown (neither means original acceptance).');
    console.log('--work-contracts selects the separate 64-call work-contracts release: fresh full handoff scenario, delivery reconciliation, no recovery.');
    console.log('--work-contracts --authorize-additional-48 explicitly grants supplementary 48 only after exactly one fresh settled 48-call run; preserves its 16 remaining, cumulative cap 112, one final fresh run capped at 64, no further run.');
    console.log('--lead-review-trial selects one independent final QA peer review trial, maximum 64 DeepSeek logical calls; no retry, recovery or additional grant. Spending requires user authority.');
    console.log('--qa-publication-retest selects the separately authorized one-shot 64-call retest of d3cf9d3; supports the same budget and replay options as the trial.');
    console.log('--qa-publication-trial selects a separate fixed maximum 64-call fresh full work-contracts run, one attempt only even if fewer calls used; no retry, recovery or additional grant. Supports --initialize-budget, --show-budget and --replay-qa ATTEMPT.');
    console.log('--vnext selects a separate fixed 48-call fresh full scenario allowance.');
    console.log('--initialize-budget | --show-budget | --authorize-additional-48 (explicit one-time additional 48 after settled 64; development only)');
    console.log('--resume-delivery SOURCE_ATTEMPT --live --attempt NEW_UNIQUE --max-calls N (linked owner-only delivery recovery)');
    console.log('--live --attempt UNIQUE --max-calls 32 [--config configs/jionglehe/teacher-full.example.json]'); return;
  }
  const attemptId = safeId(values.attempt ?? '', 'attempt');
  const maxCalls = Number(values['max-calls']);
  if (!Number.isSafeInteger(maxCalls) || maxCalls < 1 || maxCalls > 64) throw new Error('Explicit --max-calls in 1..64 required');
  const root = resolve(statePath, 'attempts', attemptId); assertArtifactPathNoLinks(root);
  if (existsSync(root)) throw new Error('Attempt already exists');
  if (existsSync('.env')) process.loadEnvFile('.env');
  const config = { ...parseConfig(readJson(values.config ?? 'configs/jionglehe/teacher-full.example.json')), maxModelCalls: maxCalls };
  if (config.runtime.provider !== 'ust' || !/(deepseek|hkgai)/iu.test(config.runtime.model + ' ' + config.runtime.baseUrl)) throw new Error('Requires shared pinned Pi UST DeepSeek/HKGAI runtime');
  const candidateVersion=repairValidation ? candidateMechanismVersion() : undefined;
  const ledger = new HandoffDevelopmentBudgetLedger(ledgerPath,candidateVersion);
  if (ledger.snapshot().attempts.some(a => a.attemptId === attemptId)) throw new Error('Attempt ID already exists in supplemental ledger');
  if (ledger.available('dev') < maxCalls) throw new Error('Insufficient independent development allowance');
  const sourceAttemptId = values['resume-delivery'] ? safeId(values['resume-delivery'], 'source attempt') : undefined;
  const sourceAttempt = sourceAttemptId ? ledger.snapshot().attempts.find(a => a.attemptId === sourceAttemptId) : undefined;
  if (sourceAttemptId && (!sourceAttempt || sourceAttempt.status !== 'settled' || !sourceAttempt.usageComplete || !sourceAttempt.runDirectory)) throw new Error('Recovery source must be a settled attempt in the same supplemental ledger');
  const checkpoint = sourceAttemptId ? loadAcceptedHandoffCheckpoint(resolve(statePath, 'attempts', sourceAttemptId)) : undefined;
  if (checkpoint && (checkpoint.priorAttemptId !== sourceAttemptId || resolve(sourceAttempt!.runDirectory!) !== resolve(checkpoint.runDirectory))) throw new Error('Recovery checkpoint does not match supplemental source run directory');
  const scenario = handoffScenario();
  const pack = { id: HANDOFF_PACK_ID, version: '1.0.0', hash: createHash('sha256').update(JSON.stringify({ scenario, fixture: HANDOFF_FIXTURE })).digest('hex') };
  mkdirSync(root, { recursive: true });
  const secrets = [process.env.UST_API_KEY ?? '', config.runtime.apiKey ?? ''];
  writeFileSync(join(root, 'invocation.json'), JSON.stringify(redact({ kind: 'bounded-development-handoff', originalTeacherFull: false, ...(checkpoint ? {recovery:{sourceAttemptId,priorAttemptDigest:checkpoint.priorAttemptDigest}} : {}), pack, attemptId, maxCalls, ...(candidateVersion?{candidateVersion}:{}), configuration: publicConfiguration(config) }, secrets), null, 2), { flag: 'wx' });
  const controller = new AbortController(); const cancel = () => controller.abort(new Error('Development run cancelled'));
  process.once('SIGINT', cancel); process.once('SIGTERM', cancel);
  try {
    if (checkpoint) {
      ledger.reserve({attemptId, phase:'dev', scenarioId:'software', maxCalls,recoverySourceAttemptId:checkpoint.priorAttemptId});
      const startedAt = new Date().toISOString();
      const started = performance.now();
      let modelCalls = 0;
      let usageComplete = false;
      let failure: unknown;
      let verified = false;
      let recovery: Awaited<ReturnType<typeof runHandoffDeliveryRecovery>> | undefined;
      let audit: ReturnType<typeof auditRecoveredHandoffDelivery> | undefined;
      try {
        recovery = await runHandoffDeliveryRecovery({checkpoint, config:config.runtime, attemptId, stateRoot:root, maxCalls, signal:controller.signal});
        modelCalls = recovery.modelCalls; usageComplete = recovery.usageComplete;
        audit = auditRecoveredHandoffDelivery(checkpoint, root);
        verified = audit.status === 'verified';
      } catch (error) { failure = error; }
      const budget = ledger.settle(attemptId, {modelCalls:Math.min(modelCalls,maxCalls), usageComplete:usageComplete && modelCalls<=maxCalls, passed:verified, ...(recovery && usageComplete ? {deliveryQueued:recovery.requestPaths.length>0} : {})});
      const report = redact({kind:'bounded-development-handoff-recovery-result', originalTeacherFull:false, attemptId, priorAttemptId:checkpoint.priorAttemptId, priorAttemptDigest:checkpoint.priorAttemptDigest,
        verified, modelCalls, usageComplete, startedAt, finishedAt:new Date().toISOString(), elapsedMs:Math.round(performance.now()-started), budget, remaining:ledger.remaining(), audit, recovery,
        ...(failure ? {error:String(failure)} : {})}, secrets);
      writeFileSync(join(root,'handoff-recovery-result.json'),JSON.stringify(report,null,2),{flag:'wx'});
      console.log(JSON.stringify(report)); if(!verified)process.exitCode=1;
      return;
    }
    const saveMetrics = () => {
      const observedMetrics=buildWorkContractMetrics(root);
      if(repairValidation) ledger.finalizeRepairVerification(attemptId,observedMetrics);
      const metrics = redact(observedMetrics, secrets);
      writeFileSync(join(root, 'work-contract-metrics.json'), JSON.stringify(metrics, null, 2), { flag: 'wx' });
      return metrics;
    };
    const result = await runTeacherFullSession({ config, scenario, pack, attemptId, developmentProfile: 'bounded-handoff-v1', ...(values.vnext || workContracts ? {vnextDeliveryReconciliation:true} : {}), ...(workContracts ? {workContracts:true} : {}), phase: 'dev', ledger, maxCalls, stateRoot: root, informationCutoff: teacherInformationCutoff(), signal: controller.signal,
      onProgress: event => console.log(JSON.stringify(redact(event, secrets))) }).catch(error => {
        if (workContracts) {
          const report = redact({ kind: 'bounded-development-handoff-result', originalTeacherFull: false,
            error: String(error), workContractMetrics: saveMetrics() }, secrets);
          writeFileSync(join(root, 'handoff-result.json'), JSON.stringify(report, null, 2), { flag: 'wx' });
          console.log(JSON.stringify(report));
        }
        throw error;
      });
    const report = redact({ kind: 'bounded-development-handoff-result', originalTeacherFull: false, directory: result.directory, quality: result.quality, budget: result.budget,
      ...(workContracts ? { workContractMetrics: saveMetrics() } : {}) }, secrets);
    if(repairValidation && report && typeof report==='object') Object.assign(report,{budget:ledger.snapshot().attempts.find(a=>a.attemptId===attemptId)});
    writeFileSync(join(root, 'handoff-result.json'), JSON.stringify(report, null, 2), { flag: 'wx' });
    console.log(JSON.stringify(report));
    const passed=repairValidation ? ledger.snapshot().attempts.find(a=>a.attemptId===attemptId)?.passed===true : result.quality.passed;
    if (!passed) process.exitCode = 1;
  } finally { process.removeListener('SIGINT', cancel); process.removeListener('SIGTERM', cancel); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(error => { console.error(redact(String(error), [process.env.UST_API_KEY ?? ''])); process.exitCode = 1; });
