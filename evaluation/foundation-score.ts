import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { isDeepStrictEqual } from 'node:util';
import { freezeJson, readFrozenJson, sha256 } from './io.js';
import { foundationScorerIdentity } from './foundation.js';
import { verifyArtifactSignature } from '../src/services/artifacts.js';
import { scoreCooperationDev } from './scorers/cooperation-dev.js';
import type { ArtifactReceipt } from '../src/core/contracts.js';
import { contentHash } from '../src/services/workspaces.js';
import { parseTaskPackages } from './contracts.js';

/** New artifact criterion: a real signed submission is required; prose completion is irrelevant. */
export async function scoreFoundation(directory: string) {
  const seal = readFrozenJson(join(directory,'completion.json')) as { version: number; files: Record<string,string> };
  if (seal.version !== 2) throw new Error('Use the versioned legacy grader for old attempts');
  for (const [name, digest] of Object.entries(seal.files)) {
    if (name.includes('..') || name.startsWith('/') || sha256(readFileSync(join(directory,name))) !== digest) throw new Error('Invalid or changed completion seal');
  }
  const manifest = readFrozenJson(join(directory,'manifest.json')) as any;
  if (manifest.scorerVersion !== foundationScorerIdentity()) throw new Error('Foundation scorer version mismatch');
  const task = parseTaskPackages([readFrozenJson(join(directory,'task-package.json'))])[0]!;
  const output = readFrozenJson(join(directory,'output.json')) as any;
  const artifact = readFrozenJson(join(directory,'final-artifact.json')) as any;
  if(contentHash(artifact.code)!==artifact.sha256||artifact.ref!==`sha256:${artifact.sha256}`)throw new Error('Final artifact hash mismatch');
  const valid = (receipt: ArtifactReceipt) => receipt.rootTaskId === task.id && verifyArtifactSignature(receipt,manifest.publicKey)
    && Object.keys(seal.files).includes(`workspaces/receipts/${receipt.id}.json`)
    && isDeepStrictEqual(JSON.parse(readFileSync(join(directory,`workspaces/receipts/${receipt.id}.json`),'utf8')),receipt);
  const content = async (receipt: ArtifactReceipt) => {
    if (!valid(receipt)) throw new Error('Unverifiable artifact receipt');
    const path=`workspaces/published/${receipt.artifactHash}.js`; if (!seal.files[path]) throw new Error('Submitted code is not sealed');
    const code=readFileSync(join(directory,path),'utf8');
    // Explicit artifact-only evaluation under the new criterion, after proof validation.
    return scoreCooperationDev(task, { taskId:task.id, finalAnswer:'', artifactRefs:[receipt.ref], executionStatus:'completed' },
      {code,sha256:receipt.artifactHash,ref:receipt.ref});
  };
  const rootReceipt=output.receipt as ArtifactReceipt|undefined;
  if (rootReceipt && (rootReceipt.scope!=='root' || rootReceipt.actor!==manifest.config.agents[0].id || rootReceipt.baseHash!==manifest.initialHash || rootReceipt.artifactHash!==artifact.sha256)) throw new Error('Root artifact binding mismatch');
  const grade=rootReceipt ? await content(rootReceipt) : { passed:false, reason:'no_service_root_submission' };
  const work=[];
  for (const name of Object.keys(seal.files).filter((name)=>name.startsWith('workspaces/receipts/'))) {
    const receipt=JSON.parse(readFileSync(join(directory,name),'utf8')) as ArtifactReceipt;
    if (receipt.scope==='work') work.push({receipt,grade:await content(receipt)});
  }
  return { taskId:task.id, runId:manifest.runId, scorerVersion:foundationScorerIdentity(), artifactTerminal:output.artifactTerminal,
    rootStatus:output.rootStatus, execution:output.execution, passed:grade.passed, reason:grade.reason, work,
    syntax:output.syntax, elapsedMs:output.elapsedMs, prior:manifest.prior, usage:output.resources };
}
async function main() {
  const {values}=parseArgs({options:{attempt:{type:'string'},plan:{type:'string'}}});
  const directories=values.attempt?[resolve(values.attempt)]:values.plan?
    (readFrozenJson(join(resolve(values.plan),'execution.json')) as any).attempts.filter((a:any)=>a.frozen).map((a:any)=>a.directory):[];
  if(!directories.length)throw new Error('Use --attempt DIRECTORY or --plan DIRECTORY after execution');
  const grades=[];for(const directory of directories)grades.push({directory,...await scoreFoundation(directory)});
  const out=values.plan?join(resolve(values.plan),'grading.json'):join(resolve(values.attempt!),'grading.json');freezeJson(out,{version:2,grades});
  console.log(`Artifact grading ${grades.filter(g=>g.passed).length}/${grades.length}; ${out}`);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(e.message);process.exitCode=1;});
