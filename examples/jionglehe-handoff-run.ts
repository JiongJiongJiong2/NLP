import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parseConfig, readJson } from '../src/config.js';
import { safeId } from '../src/scenarios/pack.js';
import { assertArtifactPathNoLinks } from '../src/scenarios/workspace.js';
import { redact } from '../src/trace.js';
import { HANDOFF_FIXTURE, HANDOFF_PACK_ID, handoffScenario } from '../src/strategies/jionglehe/teacher-full/handoff-fixture.js';
import { TeacherFullBudgetLedger } from '../src/strategies/jionglehe/teacher-full/budget.js';
import { TEACHER_LEDGER, TEACHER_STATE, publicConfiguration, teacherInformationCutoff } from '../src/strategies/jionglehe/teacher-full/manifest.js';
import { runTeacherFullSession } from '../src/strategies/jionglehe/teacher-full/session.js';

export async function main(args = process.argv.slice(2)) {
  const { values } = parseArgs({ args, options: { help: { type: 'boolean' }, live: { type: 'boolean' }, attempt: { type: 'string' }, 'max-calls': { type: 'string' }, config: { type: 'string' } } });
  if (values.help || !values.live) {
    if (!values.help && Object.keys(values).length) throw new Error('An explicit --live operation is required');
    console.log('Offline help. Synthetic bounded development; no Mid_Test score. Uses existing development ledger; never initializes or resets it.');
    console.log('--live --attempt UNIQUE --max-calls 32 [--config configs/jionglehe/teacher-full.example.json]'); return;
  }
  const attemptId = safeId(values.attempt ?? '', 'attempt');
  const maxCalls = Number(values['max-calls']);
  if (!Number.isSafeInteger(maxCalls) || maxCalls < 1 || maxCalls > 128) throw new Error('Explicit --max-calls in 1..128 required');
  const root = resolve(TEACHER_STATE, 'attempts', attemptId); assertArtifactPathNoLinks(root);
  if (existsSync(root)) throw new Error('Attempt already exists');
  if (existsSync('.env')) process.loadEnvFile('.env');
  const config = { ...parseConfig(readJson(values.config ?? 'configs/jionglehe/teacher-full.example.json')), maxModelCalls: maxCalls };
  if (config.runtime.provider !== 'ust' || !/(deepseek|hkgai)/iu.test(config.runtime.model + ' ' + config.runtime.baseUrl)) throw new Error('Requires shared pinned Pi UST DeepSeek/HKGAI runtime');
  const ledger = new TeacherFullBudgetLedger(TEACHER_LEDGER);
  if (ledger.available('dev') < maxCalls) throw new Error('Insufficient existing development allowance');
  const scenario = handoffScenario();
  const pack = { id: HANDOFF_PACK_ID, version: '1.0.0', hash: createHash('sha256').update(JSON.stringify({ scenario, fixture: HANDOFF_FIXTURE })).digest('hex') };
  mkdirSync(root, { recursive: true });
  const secrets = [process.env.UST_API_KEY ?? '', config.runtime.apiKey ?? ''];
  writeFileSync(join(root, 'invocation.json'), JSON.stringify(redact({ kind: 'bounded-development-handoff', originalTeacherFull: false, pack, attemptId, maxCalls, configuration: publicConfiguration(config) }, secrets), null, 2), { flag: 'wx' });
  const controller = new AbortController(); const cancel = () => controller.abort(new Error('Development run cancelled'));
  process.once('SIGINT', cancel); process.once('SIGTERM', cancel);
  try {
    const result = await runTeacherFullSession({ config, scenario, pack, attemptId, developmentProfile: 'bounded-handoff-v1', phase: 'dev', ledger, maxCalls, stateRoot: root, informationCutoff: teacherInformationCutoff(), signal: controller.signal,
      onProgress: event => console.log(JSON.stringify(redact(event, secrets))) });
    const report = redact({ kind: 'bounded-development-handoff-result', originalTeacherFull: false, directory: result.directory, quality: result.quality, budget: result.budget }, secrets);
    writeFileSync(join(root, 'handoff-result.json'), JSON.stringify(report, null, 2), { flag: 'wx' });
    console.log(JSON.stringify(report)); if (!result.quality.passed) process.exitCode = 1;
  } finally { process.removeListener('SIGINT', cancel); process.removeListener('SIGTERM', cancel); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(error => { console.error(redact(String(error), [process.env.UST_API_KEY ?? ''])); process.exitCode = 1; });
