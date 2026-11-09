import {parseArgs} from 'node:util';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {preparePilotV3,validatePilotV3} from './gap-pilot-plan.js';
import {hashFileV2} from './need-evidence-plan.js';
export async function mainPilotV3(args=process.argv.slice(2)){
 const {values:v}=parseArgs({args,options:{action:{type:'string'},id:{type:'string'},out:{type:'string'},bundle:{type:'string'},stage:{type:'string'},file:{type:'string'},variant:{type:'string'},'live-opt-in':{type:'string'}}});
 if(v.action==='plan-live'||v.action==='plan-fixture')return preparePilotV3(v.id!,v.out??'runs/gap-pilot-20261109',v.action==='plan-fixture',v.variant??'mixed');
 const bundle=resolve(v.bundle!);
 if(v.action==='dry-run'){const p=validatePilotV3(bundle);return {valid:true,fixture:p.bundle.fixture,bundleSha256:hashFileV2(bundle),maximum:p.bundle.maximum,credentialsLoaded:false,providerCalls:0};}
 if(!['P','Q'].includes(v.stage??''))throw Error('PILOT_STAGE_REQUIRED');const key=v.stage as 'P'|'Q';
 if(v.action==='run-fixture'||v.action==='run-live')return (await import('./gap-pilot-run.js')).runPilotV3(bundle,key,v.action==='run-fixture',v['live-opt-in']??'');
 if(v.action==='review-fixture')return (await import('./gap-pilot-fixture.js')).reviewPilotFixtureV3(bundle,key);
 const review=await import('./gap-pilot-review.js');
 if(v.action==='export-triggers')return review.exportPilotTriggersV3(bundle,key);
 if(v.action==='submit-triggers')return review.submitPilotTriggersV3(bundle,key,resolve(v.file!));
 if(v.action==='export-answers')return review.exportPilotAnswersV3(bundle,key);
 if(v.action==='submit-answers')return review.submitPilotAnswersV3(bundle,key,resolve(v.file!));
 if(v.action==='score')return review.scorePilotV3(bundle,key);
 if(v.action==='submit-contributions')return review.submitPilotContributionsV3(bundle,key,resolve(v.file!));
 if(v.action==='seal-summary')return review.sealPilotSummaryV3(bundle,key);
 throw Error('Use plan-live|plan-fixture|dry-run|run-live|run-fixture|review-fixture|export-triggers|submit-triggers|export-answers|submit-answers|score|submit-contributions|seal-summary');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)console.log(JSON.stringify(await mainPilotV3(),null,2));
