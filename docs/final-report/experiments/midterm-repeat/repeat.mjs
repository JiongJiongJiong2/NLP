// Runs one instructor scenario with the archived Pi candidate. No model runs by default.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { spawnSync } from 'node:child_process';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const manifestDigest = '1e605707f3ed2f3efc29fafd6195f447e6be8fcc6860c5f0eec13ec7204647f7';
const sha = data => createHash('sha256').update(data).digest('hex');
const args = process.argv.slice(2);
const candidate = process.env.FROZEN_FUSION_WORKSPACE;
assert(candidate, 'Set FROZEN_FUSION_WORKSPACE to the archived workspace directory.');
const workspace = resolve(candidate);
const manifest = readFileSync(join(workspace, '../source-manifest.json'));
assert.equal(sha(manifest), manifestDigest);
for (const [name, digest] of Object.entries(JSON.parse(manifest).files)) {
  assert.equal(sha(readFileSync(join(workspace, name))), digest, name);
}
const runRoot = join(repo, '.cache', 'report-midterm-repeat-20261207');
if (args[0] === '--live') {
  assert.match(args[1] ?? '', /^[123]$/);
  // Bind the TS loader and package resolution to the frozen checkout.
  const child = spawnSync(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), '--child', args[1]], {
    cwd: workspace, env: process.env, stdio: 'inherit', windowsHide: true,
  });
  process.exit(child.status ?? 1);
}
if (args[0] !== '--child') {
  console.log('116 candidate files match the frozen manifest. No provider calls.');
  process.exit(0);
}
const index = args[1];
assert.match(index, /^[123]$/);
const base = 'https://api1.hkgai.net/v1';
const school = parseEnv(readFileSync(join(repo, '.cache', 'midtest-20261122.env'), 'utf8'));
assert.equal(school.UST_BASE_URL.replace(/\/$/, ''), base);
assert.equal(school.UST_MODEL, 't2_hkgai-v3_fp8_1m_e7');
assert(school.UST_API_KEY?.trim());
for (const name of Object.keys(process.env)) {
  if (/^(UST_|DEEPSEEK_|OPENAI_|DEBUG$|NODE_DEBUG$)/i.test(name)) delete process.env[name];
}
for (const key of ['UST_BASE_URL', 'UST_MODEL', 'UST_API_KEY']) process.env[key] = school[key];
const live = join(runRoot, 'scenario-' + index);
mkdirSync(live, { recursive: true });
const ledger = join(live, 'transport.jsonl');
// A scenario's cumulative cap includes transport retries and any intervening restarts.
const previous = existsSync(ledger) ? readFileSync(ledger, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(x => JSON.parse(x)) : [];
let requests = previous.filter(x => x.kind === 'attempt').length;
const record = fields => appendFileSync(ledger, JSON.stringify({ at: new Date().toISOString(), ...fields }) + '\n');
const fetchOriginal = globalThis.fetch.bind(globalThis);
let offline = 0;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (url.origin !== 'https://api1.hkgai.net') return fetchOriginal(input, init);
  assert.equal(url.href, base + '/chat/completions');
  if (requests >= 300) { record({ kind: 'budget_stop' }); process.exit(72); }
  const id = ++requests;
  record({ kind: 'attempt', id });
  let response;
  try { response = await fetchOriginal(input, init); }
  catch (error) {
    record({ kind: 'network_error', id, code: String(error?.cause?.code ?? 'FETCH_ERROR').replace(/[^A-Z_0-9]/g, '') });
    if (++offline >= 3) process.exit(73);
    throw error;
  }
  record({ kind: 'http', id, status: response.status });
  if ([401, 402, 403, 404].includes(response.status)) process.exit(74);
  if (response.status === 429 || response.status >= 500) {
    if (++offline >= 3) process.exit(75);
  } else { offline = 0; }
  return response;
};
const { readScenario, runScenario } = await import(pathToFileURL(join(workspace, 'evaluation/mid-test/run.ts')).href);
const inputs = ['scenario_1_software_engineering 2', 'scenario_2_newsroom 2', 'scenario_3_securities_fund 2'];
const scenario = readScenario(join(repo, 'benchmarks/mid-test/source', inputs[Number(index) - 1]));
const baseline = JSON.parse(readFileSync(join(repo, 'output/cxq-test-artifacts/runs/cxq-claim-first-acceptance-20261124/experiment.json')));
assert.equal(baseline.manifestSha256, manifestDigest);
const result = await runScenario(scenario, 'ust', live, undefined, undefined, undefined, true, 600000, 0, false, true,
  { checkpoints: true, workGuard: true, thinkingGuard: true });
console.log(JSON.stringify({ scenario: result.scenario, runtimeStatus: result.runtimeStatus, roles: result.results.length,
  logicalModelCalls: result.modelCalls, toolCalls: result.toolCalls, elapsedMs: result.elapsedMs, attempts: requests }));
