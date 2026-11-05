import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadEnvFile } from 'node:process';
import { parseArgs } from 'node:util';
import { parseConfig, readJson, redact } from '../src/index.js';
import { parseTaskPackages } from './contracts.js';
import { runFoundation } from './foundation.js';
import { artifactFixture } from './fixtures/scripted-artifact.js';
import { freezeJson } from './io.js';

/** Manual same-foundation entry. The bounded live calibration uses its separate frozen plan. */
async function main(){
  if(existsSync('.env'))loadEnvFile('.env');
  const {values}=parseArgs({options:{method:{type:'string',default:'single'},config:{type:'string',default:'configs/bounty/code-mock.json'},
    tasks:{type:'string',default:'evaluation/fixtures/cooperation-dev-v2/tasks.json'},out:{type:'string'},fixture:{type:'boolean',default:false},
    'code-tokens':{type:'string',default:'8192'},'wall-ms':{type:'string',default:'600000'}}});
  if(!['single','fixed','bounty'].includes(values.method!))throw new Error('Method must be single/fixed/bounty');
  if(!values.out)throw new Error('Specify a new --out directory');const directory=resolve(values.out);mkdirSync(directory,{recursive:false});
  const config=parseConfig(readJson(values.config!));const tasks=parseTaskPackages(readJson(values.tasks!));
  const codeTokens=Number(values['code-tokens']),wallMs=Number(values['wall-ms']);
  if(!Number.isSafeInteger(codeTokens)||codeTokens<1||!Number.isSafeInteger(wallMs)||wallMs<1)throw new Error('Invalid output/time limit');
  freezeJson(join(directory,'manual-plan.json'),{version:2,method:values.method,tasks:tasks.map(t=>t.id),codeTokens,wallMs,fixture:values.fixture});
  const attempts=[];for(const original of tasks){const task={...original,limits:{logicalCalls:32,wallTimeMs:wallMs}};
    const run=await runFoundation({config,task,method:values.method as 'single'|'fixed'|'bounty',outputDir:directory,codeTokens,fixture:values.fixture?artifactFixture(values.method==='bounty'?'recovery':'normal'):undefined});
    attempts.push({directory:run.directory,runId:run.runId,frozen:true,artifactTerminal:run.artifactTerminal});console.log(JSON.stringify(attempts.at(-1)));
  }freezeJson(join(directory,'execution.json'),{version:2,attempts});
}
main().catch(e=>{console.error(redact(e.message,[process.env.UST_API_KEY??'']));process.exitCode=1;});
