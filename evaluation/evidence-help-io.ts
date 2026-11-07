import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readFrozenJson, sha256 } from './io.js';
export function verifyEvidenceAttempt(directory:string){
 const seal=readFrozenJson(join(directory,'completion.json')) as any;
 for(const[name,hash]of Object.entries(seal.files)){const target=resolve(directory,name);if(!target.startsWith(resolve(directory)+'/')||sha256(readFileSync(target))!==hash)throw new Error('EVIDENCE_ATTEMPT_SEAL_MISMATCH');}
 return{manifest:readFrozenJson(join(directory,'manifest.json')) as any,output:readFrozenJson(join(directory,'output.json')) as any,
  events:readFileSync(join(directory,'events.jsonl'),'utf8').split('\n').filter(Boolean).map(l=>JSON.parse(l)),sealedFiles:Object.keys(seal.files).length};
}
