import{mkdirSync,writeFileSync,readFileSync,existsSync}from'node:fs';import{join}from'node:path';
import{canonical,digest}from'../../src/strategies/bounty/text-evidence/contracts.js';import type{PerformancePlan}from'./plan.js';
/** Content-addressed immutable copies make a dirty development tree reproducible after later edits. */
export function snapshotPlan(path:string,plan:PerformancePlan){
 const directory=`${path}.snapshot`;if(existsSync(directory))throw Error('PLAN_SNAPSHOT_EXISTS');mkdirSync(join(directory,'files'),{recursive:true});
 const files={...plan.identity.sourceFiles,...plan.identity.publicFiles,...plan.identity.scoringFiles,...plan.identity.protocolFiles};
 for(const[file,hash]of Object.entries(files)){const raw=readFileSync(file);if(digest(raw)!==hash)throw Error('PLAN_SNAPSHOT_SOURCE_CHANGED');const dest=join(directory,'files',hash);if(!existsSync(dest))writeFileSync(dest,raw,{flag:'wx',mode:0o600});}
 const manifest={version:'performance-plan-snapshot-v1',files};writeFileSync(join(directory,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});return{directory,files:Object.keys(files).length};
}
export function verifyPlanSnapshot(path:string,plan:PerformancePlan){const directory=`${path}.snapshot`,manifest=JSON.parse(readFileSync(join(directory,'manifest.json'),'utf8')),files={...plan.identity.sourceFiles,...plan.identity.publicFiles,...plan.identity.scoringFiles,...plan.identity.protocolFiles};
 if(manifest.version!=='performance-plan-snapshot-v1'||canonical(manifest.files)!==canonical(files))throw Error('PLAN_SNAPSHOT_MANIFEST');for(const hash of new Set(Object.values(files)))if(digest(readFileSync(join(directory,'files',hash)))!==hash)throw Error('PLAN_SNAPSHOT_BYTES');return directory;
}
