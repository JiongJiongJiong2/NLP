import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { V22_AUTHORIZATION_REF } from '../src/strategies/jionglehe/v22/budget.js';
import { hasV22RecoveryWitness, v22DevelopmentFreezeMatches } from '../examples/jionglehe-v22-run.js';
import type { V22Freeze } from '../src/strategies/jionglehe/v22/budget.js';
import type { TraceEvent } from '../src/core/contracts.js';

const entry = fileURLToPath(new URL('../examples/jionglehe-v22-run.ts', import.meta.url));
const loader = import.meta.resolve('tsx');
test('frozen validation cannot borrow a dev pass from different execution or model settings',()=>{
  const current:V22Freeze={candidateCommit:'a'.repeat(40),configurationSha256:'b'.repeat(64),executionSha256:'c'.repeat(64),scenarioSha256:'d'.repeat(64),materialsSha256:'e'.repeat(64),verifierSha256:'f'.repeat(64),modelConfigurationSha256:'1'.repeat(64),comparisonSha256:'2'.repeat(64)};
  assert.equal(v22DevelopmentFreezeMatches(current,current),true);
  // A document-only commit and the authorized6/40 phase cap do not change execution or model evidence.
  assert.equal(v22DevelopmentFreezeMatches(current,{...current,candidateCommit:'b'.repeat(40),configurationSha256:'9'.repeat(64)}),true);
  for(const key of ['executionSha256','modelConfigurationSha256','scenarioSha256','materialsSha256','verifierSha256','comparisonSha256']as const)
    assert.equal(v22DevelopmentFreezeMatches(current,{...current,[key]:'9'.repeat(64)}),false);
});
test('recovery witness requires owner local patch after completed diagnosis matching accepted bytes', () => {
  const evidence=[{path:'usage.md',sha256:'a'.repeat(64),bytes:100}];
  const event=(sequence:number,type:string,agentId:string,taskId:string,data:Record<string,unknown>):TraceEvent=>({schemaVersion:1,runId:'offline',sequence,timestamp:new Date(0).toISOString(),type,agentId,taskId,data});
  const diagnosis=event(10,'task.completed','qa','help-1',{});
  const patch=event(20,'pi.tool_execution_end','release','repair-1',{toolName:'patch_artifact',isError:false,result:{details:{written:'usage.md',changed:true,afterSha256:'a'.repeat(64)}}});
  assert.equal(hasV22RecoveryWitness([diagnosis,patch],'release',evidence,['help-1']),true);
  for(const bad of [
    {...patch,sequence:5}, {...patch,agentId:'qa'}, {...patch,data:{...patch.data,toolName:'write_artifact'}},
    {...patch,data:{...patch.data,result:{details:{written:'usage.md',changed:false,afterSha256:'a'.repeat(64)}}}},
    {...patch,data:{...patch.data,result:{details:{written:'usage.md',changed:true,afterSha256:'b'.repeat(64)}}}},
  ])assert.equal(hasV22RecoveryWitness([diagnosis,bad],'release',evidence,['help-1']),false);
  assert.equal(hasV22RecoveryWitness([patch],'release',evidence,['help-1']),false);
  assert.equal(hasV22RecoveryWitness([diagnosis,patch],'release',evidence,['other-help']),false);
});
test('v2.2 CLI help, initialization and budget display stay offline and never load .env', t => {
  const directory=mkdtempSync(join(tmpdir(),'v22-cli-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
  mkdirSync(join(directory,'.env'));
  const invoke=(...args:string[])=>spawnSync(process.execPath,['--import',loader,entry,...args],{cwd:directory,encoding:'utf8',timeout:30000});
  for(const args of [[],['--help']]){const r=invoke(...args);assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/defaults offline/);assert.equal(existsSync(join(directory,'.cache')),false);}
  const missing=invoke('--show-budget');assert.notEqual(missing.status,0);assert.match(missing.stderr,/initialization/);assert.equal(existsSync(join(directory,'.cache')),false);
  const initialized=invoke('--initialize-budget','--authorization-ref',V22_AUTHORIZATION_REF);assert.equal(initialized.status,0,initialized.stderr);
  assert.deepEqual(JSON.parse(initialized.stdout).caps,{total:184,dev:80,paired:24,final:80});
  const ledger=join(directory,'.cache/jionglehe-v22/live-budget.json');const before=readFileSync(ledger,'utf8');
  const shown=invoke('--show-budget');assert.equal(shown.status,0,shown.stderr);assert.equal(JSON.parse(shown.stdout).ledger.attempts.length,0);
  assert.equal(readFileSync(ledger,'utf8'),before);
  const again=invoke('--initialize-budget','--authorization-ref',V22_AUTHORIZATION_REF);assert.notEqual(again.status,0);assert.match(again.stderr,/reinitialization/);assert.equal(readFileSync(ledger,'utf8'),before);
  assert.equal(existsSync(join(directory,'.cache/jionglehe-v21')),false);
});

test('v2.2 CLI rejects mixed operations and unapproved phases before secrets or API admission', t => {
  const directory=mkdtempSync(join(tmpdir(),'v22-cli-invalid-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));mkdirSync(join(directory,'.env'));
  const invoke=(...args:string[])=>spawnSync(process.execPath,['--import',loader,entry,...args],{cwd:directory,encoding:'utf8',timeout:30000});
  for(const args of [
    ['--initialize-budget'],['--authorization-ref',V22_AUTHORIZATION_REF],
    ['--initialize-budget','--authorization-ref',V22_AUTHORIZATION_REF,'--live'],
    ['--show-budget','--prepare-checkpoints'],['--verify','missing','--live'],['--prepare-checkpoints','--phase','dev'],
  ]) {const r=invoke(...args);assert.notEqual(r.status,0);assert.equal(existsSync(join(directory,'.cache')),false);}
  assert.equal(invoke('--initialize-budget','--authorization-ref',V22_AUTHORIZATION_REF).status,0);
  const ledger=join(directory,'.cache/jionglehe-v22/live-budget.json');const before=readFileSync(ledger,'utf8');
  for(const args of [
    ['--live','--phase','probe','--attempt','no-probe'],
    ['--live','--phase','final','--case','final-a','--attempt','old-case'],
    ['--live','--phase','paired','--checkpoint','b1-first-rejection','--arm','auto-peer','--attempt','wrong-order'],
  ]) {const r=invoke(...args);assert.notEqual(r.status,0);assert.equal(readFileSync(ledger,'utf8'),before);}
});
