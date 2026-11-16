/** Synthetic files only; this preparation is never imported by a live execution worker. */
import{mkdirSync,writeFileSync}from'node:fs';import{join,resolve}from'node:path';import{fixtureTask,fixtureCorpus}from'./fixture.js';
export function prepareControllerFixture(directory:string){
 const root=resolve(directory);mkdirSync(join(root,'public'),{recursive:true});mkdirSync(join(root,'private'),{recursive:true});
 const put=(path:string,value:unknown)=>writeFileSync(join(root,path),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
 put('public/corpus.json',fixtureCorpus().snapshot());
 const entries:(Record<string,string>)[]=[];
 const add=(split:string,family:string,structure:'easy'|'wide'|'dependent')=>{const base=fixtureTask(structure),task={...base,id:`fixture-${split}-${family}-${structure}`,family:`synthetic-${family}`,deliveryFormat:'structured-memo-v1',targets:base.targets.map(t=>({...t,requiredFields:['version','encryption']}))};
  const taskPath=`public/${task.id}.json`,gold=`private/${task.id}-gold.json`;put(taskPath,task);put(gold,{version:'performance-structured-gold-v1',taskId:task.id,targets:task.targets.map(t=>({targetId:t.id,verdict:'supported',findings:{version:['B'],encryption:['required']},evidencePackages:[['policy/p1']]}))});
  entries.push({split,taskId:task.id,family:task.family,structure,task:taskPath,corpus:'public/corpus.json',gold});};
 for(const[f,structures]of [['devA',['easy','wide']],['devB',['easy','dependent']],['devC',['wide','dependent']]]as const)for(const structure of structures)add('dev',f,structure);
 for(const f of ['confirmA','confirmB','confirmC','confirmD'])for(const structure of ['easy','wide','dependent']as const)add('confirmation',f,structure);
 for(const f of ['historyA','historyB'])for(const structure of ['easy','wide']as const)add('history',f,structure);
 for(const f of ['transferA','transferB','transferC'])for(const structure of ['easy','wide']as const)add('transfer',f,structure);
 for(const[name,splits]of [['dev-index.json',['dev']],['confirmation-index.json',['confirmation']],['memory-index.json',['history','transfer']]]as const)put(name,{warning:'Synthetic engineering fixture; no real model or protocol-performance evidence.',entries:entries.filter(e=>(splits as readonly string[]).includes(e.split!))});return root;
}
