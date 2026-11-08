import { resolve,join } from 'node:path';
import { existsSync,mkdirSync } from 'node:fs';
import { parseConfig,readJson } from '../src/config.js';
import { TextMemoryStore } from '../src/strategies/bounty/text-evidence/memory.js';
import { loadTextTask } from './adapters/text-evidence.js';
import { textEvidenceFixture } from './fixtures/text-evidence-scripted.js';
import { runTextAttempt } from './text-evidence-run.js';
import { freezeJson } from './io.js';

// Separate history-only engineering demonstration, never used by an R1 execution.
const directory=resolve(process.argv[2]??'runs/text-evidence-development/memory-demo');
if(existsSync(directory))throw new Error('MEMORY_DEMO_REQUIRES_NEW_DIRECTORY');
mkdirSync(directory,{recursive:true});
const path=join(directory,'history.json'),writer=new TextMemoryStore(path);
await writer.put({id:'history-abbreviation',ownerAgentId:'A',scope:'private',
 content:'Try the full protocol name when abbreviation search finds no material.',sourceTaskIds:['history-query-01'],
 metadata:{version:'history-v1',applicableWhen:'abbreviation query misses',queryType:'full-name expansion',observedFeedback:'scripted history query matched only after expansion',limitations:'engineering script; not general model learning'}});
const memory=new TextMemoryStore(path,true),config=parseConfig(readJson('configs/bounty/text-evidence-mock.json'),{});
const task=loadTextTask('evaluation/fixtures/text-evidence-v1/complement-task.json','evaluation/fixtures/text-evidence-v1/complement-corpus.json');
const run=await runTextAttempt({config,...task,method:'S',directory:join(directory,'attempt'),memory,memoryQuery:'abbreviation',fixture:textEvidenceFixture('complement')});
const summary={scope:'scripted history-memory integration, not model learning or heldout improvement',memoryIdentity:memory.identity(),
 written:1,retrieved:(await memory.search('abbreviation','A')).map(e=>e.id),injectedPackets:run.output.packets.filter(p=>JSON.parse((p.prompt as string).split('TEXT_EVIDENCE_PACKET\n')[1]!).memory.length).length,
 firstActualQuery:run.output.audit.accesses.find(a=>a.kind==='search')!.data.query,baselineScriptQuery:'Aster sensor specification',
 behaviorChanged:'script used injected history to choose Aster sensor official specification',httpAttempts:run.output.usage.httpAttempts,usage:run.output.usage};
freezeJson(join(directory,'memory-summary.json'),summary);console.log(JSON.stringify(summary,null,2));
