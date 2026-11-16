import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { RoleState } from '../src/strategies/bounty/performance-pipeline/state.js';
import { RoleGit } from '../src/strategies/bounty/performance-pipeline/git.js';
import { RfcNetwork } from '../src/strategies/bounty/performance-pipeline/network.js';
const parent = resolve('runs/performance-pipeline-20261111/tools-demo'); mkdirSync(parent, { recursive: true });
const directory = mkdtempSync(join(parent, 'demo-')), state = new RoleState(join(directory, 'state'), 'course-tools', () => {});
const gitResults = [];
for (const actor of ['owner','researcher','verifier'] as const) {
  state.write(actor, 'evidence.md', `# Local ${actor} tool demo\n\nExplicit agent-authored fixture, not a human contribution or model quality result.\n`);
  const bare = join(directory, `${actor}-bare.git`); mkdirSync(bare); execFileSync('git', ['init', '--bare', bare], { stdio: 'pipe' });
  const tool = new RoleGit(state, actor, bare), commit = await tool.commit(['evidence.md'], 'Record explicit local agent tool fixture'), push = await tool.pushLocal();
  gitResults.push({ ...commit, ...push });
}
const networkRequests: {url:string;at:string}[] = [];
const onRequest = (url: string) => networkRequests.push({ url, at: new Date().toISOString() });
let networkResult: unknown = { status: 'not_run', reason: 'Use --network for exactly two public RFC Editor GETs; no model requests.' };
if (process.argv.includes('--network')) {
  const network = new RfcNetwork();
  try { const search = await network.search('rfc8259 JSON', undefined, onRequest), read = await network.read(8259, 0, 6000, undefined, onRequest); networkResult = { status: 'completed', search, read }; }
  catch (error) { networkResult = { status: 'failed', error: error instanceof Error ? error.message : String(error), cause: error instanceof Error && error.cause instanceof Error ? error.cause.message : null, noRetry: true }; }
}
const result = { kind: 'course-tool-functional-demo', schoolHttp: 0, externalGitPush: false, networkHttpAttempts: networkRequests.length, networkRequests, realLocalGitPushes: gitResults.length, gitResults, networkResult, directory };
writeFileSync(join(directory, 'summary.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ ...result, gitResults: undefined, networkResult: { status: (networkResult as {status:string}).status } }));
