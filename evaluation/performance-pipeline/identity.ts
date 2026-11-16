import{readFileSync}from'node:fs';
import{canonical,digest}from'../../src/strategies/bounty/text-evidence/contracts.js';
import type{PerformancePlan}from'./plan.js';
export function readBoundPlan(path:string){const raw=readFileSync(path),plan:PerformancePlan=JSON.parse(raw.toString('utf8')),sha256=digest(raw);if(readFileSync(`${path}.sha256`,'utf8').trim()!==sha256||plan.version!=='performance-plan-v1'||plan.authorized!==false||digest(canonical(plan.identity.sourceFiles))!==plan.identity.sourceSha256)throw Error('PLAN_IDENTITY');return{plan,sha256};}
export const revisionPaths=['src/strategies/bounty/performance-pipeline/pipeline.ts','src/strategies/bounty/performance-pipeline/scheduler.ts','src/strategies/bounty/performance-pipeline/session.ts'];
export interface Revision {version:'performance-one-revision-v1';planSha256:string;oldSourceSha256:string;newSourceSha256:string;candidate:'E3-fixed'|'E3-DAG';
 sourceFiles:Record<string,string>;evidence:{path:string;sha256:string;locatedImplementationError:boolean;handoffIntegrationFraction?:number;avoidableIdleFraction?:number;explanation:string;expectedEffect:string};
 offlineCheck:{path:string;sha256:string;exitCode:0};}
/** Worker checks public/source bytes only. Parent separately verifies normative plan and private scorer freeze. */
export function executionIdentity(plan:PerformancePlan,planSha256:string,revisionPath?:string,options:{verifyEvidence?:boolean}={}){
 let sourceFiles=plan.identity.sourceFiles,revision:Revision|undefined;
 if(revisionPath){revision=JSON.parse(readFileSync(revisionPath,'utf8'));
  if(!revision||revision.version!=='performance-one-revision-v1'||revision.planSha256!==planSha256||revision.oldSourceSha256!==plan.identity.sourceSha256||digest(canonical(revision.sourceFiles))!==revision.newSourceSha256||canonical(Object.keys(revision.sourceFiles).sort())!==canonical(Object.keys(sourceFiles).sort()))throw Error('REVISION_IDENTITY');
  const changed=Object.keys(sourceFiles).filter(p=>sourceFiles[p]!==revision!.sourceFiles[p]);if(!changed.length||changed.some(p=>!revisionPaths.includes(p)))throw Error('REVISION_SCOPE');
  if(!revision.evidence.explanation?.trim()||!revision.evidence.expectedEffect?.trim()||revision.offlineCheck.exitCode!==0||options.verifyEvidence!==false&&(digest(readFileSync(revision.evidence.path))!==revision.evidence.sha256||digest(readFileSync(revision.offlineCheck.path))!==revision.offlineCheck.sha256))throw Error('REVISION_EVIDENCE');
  sourceFiles=revision.sourceFiles;
 }
 const files={...sourceFiles,...plan.identity.publicFiles};for(const[path,expected]of Object.entries(files))if(digest(readFileSync(path))!==expected)throw Error(`FROZEN_EXECUTION_FILE_CHANGED:${path}`);
 return{files,sourceFiles,sourceSha256:digest(canonical(sourceFiles)),revision};
}
