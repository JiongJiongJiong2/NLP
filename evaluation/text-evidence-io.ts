import { readdirSync,readFileSync,lstatSync,writeFileSync,openSync,fsyncSync,closeSync,existsSync } from 'node:fs';
import { resolve,relative,join,isAbsolute } from 'node:path';
import { execFileSync } from 'node:child_process';
import { freezeJson,readFrozenJson,sha256 } from './io.js';
import { canonical } from '../src/strategies/bounty/text-evidence/contracts.js';
export function sourceIdentity(){
 const commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),status=execFileSync('git',['status','--porcelain'],{encoding:'utf8'});
 const paths=execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{encoding:'utf8'}).split('\0').filter(Boolean).sort();
 const files=Object.fromEntries(paths.filter(p=>lstatSync(p).isFile()).map(p=>[p,sha256(readFileSync(p))]));
 return{commit,dirty:!!status.trim(),treeSha256:sha256(canonical(files)),files,node:process.version,lockSha256:sha256(readFileSync('package-lock.json'))};
}
export function fileTree(directory:string):Record<string,string>{
 const files:Record<string,string>={};
 function visit(dir:string){for(const entry of readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)){
  const path=join(dir,entry.name),rel=relative(directory,path).split('\\').join('/');
  if(entry.isSymbolicLink())throw new Error('SEAL_SYMLINK_DENIED');
  if(entry.isDirectory())visit(path);else if(!['completion-seal.json','completion-seal.json.sha256'].includes(rel))files[rel]=sha256(readFileSync(path));
 }}visit(directory);return files;
}
export function sealAttempt(directory:string){return freezeJson(join(directory,'completion-seal.json'),{version:'text-evidence-seal-v1',files:fileTree(directory)});}
export function verifyAttempt(directory:string){
 const seal=readFrozenJson(join(directory,'completion-seal.json')) as any;
 for(const p of Object.keys(seal.files??{}))if(isAbsolute(p)||p.split('/').includes('..')||resolve(directory,p).startsWith(resolve(directory)+'/')===false)throw new Error('SEAL_PATH_DENIED');
 if(seal.version!=='text-evidence-seal-v1'||canonical(fileTree(directory))!==canonical(seal.files))throw new Error('ATTEMPT_SEAL_MISMATCH');
 const output=existsSync(join(directory,'output.json'))?readFrozenJson(join(directory,'output.json')) as any:
  {...readFrozenJson(join(directory,'fatal.json')) as any,version:'text-evidence-fatal-v1',answer:null,usage:{availability:'unavailable; inspect persistent reservations and phases'}};
 return{seal,output};
}
export function exclusiveText(path:string,text:string){const fd=openSync(path,'wx');try{writeFileSync(fd,text);fsyncSync(fd);}finally{closeSync(fd);}}
