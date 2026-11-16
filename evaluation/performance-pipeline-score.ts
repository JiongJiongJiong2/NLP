import { parseArgs } from 'node:util';
import { readFileSync,writeFileSync,mkdirSync } from 'node:fs';
import {dirname}from'node:path';
import {gradeSealed,type Gold}from'./performance-pipeline/score.js';
import {loadPublic}from'./performance-pipeline/data.js';
import {digest}from'../src/strategies/bounty/text-evidence/contracts.js';
const args=parseArgs({options:{output:{type:'string'},task:{type:'string'},corpus:{type:'string'},gold:{type:'string'},out:{type:'string'},review:{type:'string'},plan:{type:'string'}}}).values;
for(const key of ['output','task','corpus','gold','out']as const)if(!args[key])throw Error(`--${key} required`);
if(args.plan){const bytes=readFileSync(args.plan),plan=JSON.parse(bytes.toString('utf8'));if(readFileSync(`${args.plan}.sha256`,'utf8').trim()!==digest(bytes))throw Error('SCORING_PLAN_IDENTITY');
 for(const[file,hash]of Object.entries({...plan.identity.scoringFiles,...plan.identity.publicFiles}))if(digest(readFileSync(file))!==hash)throw Error('SCORING_FROZEN_FILE_CHANGED');
 for(const path of [args.task!,args.corpus!])if(!Object.hasOwn(plan.identity.publicFiles,path))throw Error('SCORING_PUBLIC_PATH_NOT_FROZEN');
 if(!Object.hasOwn(plan.identity.scoringFiles,args.gold!))throw Error('SCORING_GOLD_NOT_FROZEN');}
const{task,corpus}=loadPublic(args.task!,args.corpus!),gold:Gold=JSON.parse(readFileSync(args.gold!,'utf8'));
const review=args.review?JSON.parse(readFileSync(args.review,'utf8')):undefined;
const grading={kind:'independent-rule-grading',version:'performance-rule-score-v1',taskId:task.id,...gradeSealed(args.output!,task,corpus,gold,review)};
mkdirSync(dirname(args.out!),{recursive:true});writeFileSync(args.out!,JSON.stringify(grading,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({path:args.out,rootPass:grading.rootPass,reviewStatus:grading.reviewStatus}));
