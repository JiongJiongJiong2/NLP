import{mkdirSync,writeFileSync,readFileSync,readdirSync,openSync,fsyncSync,closeSync}from'node:fs';import{join,resolve}from'node:path';
import{generateKeyPairSync,sign,verify}from'node:crypto';import{canonical,digest}from'../../src/strategies/bounty/text-evidence/contracts.js';import{RequestJournal}from'./journal.js';
import type{StageSpec}from'./stage.js';
export function freezeJson(path:string,value:unknown){writeFileSync(path,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});const fd=openSync(path,'r');try{fsyncSync(fd);}finally{closeSync(fd);}}
interface Identity{version:'performance-controller-v1';planSha256:string;authorizationSha256:string;directory:string;publicKey:string;}
/** Exclusive parent writer plus immutable hash-linked state history. Paid request journal stays in the execution child. */
export class ControlStore<T>{
 readonly directory:string;readonly identityPath:string;private readonly mutex:RequestJournal;private readonly privateKeyPath:string;private sequence=0;private previousHash='0'.repeat(64);state:T;
 constructor(directory:string,readonly planSha256:string,readonly authorizationSha256:string,initial:T){
  this.directory=resolve(directory);mkdirSync(this.directory,{recursive:true});this.identityPath=join(this.directory,'identity.json');this.privateKeyPath=join(this.directory,'signing-key.pem');
  const lockDirectory=join(this.directory,'parent-lock');RequestJournal.recoverStoppedWriter(lockDirectory,planSha256);
  this.mutex=new RequestJournal(lockDirectory,{planSha256,mode:'fixture',logicalLimit:0,httpLimit:0,stageLimits:{},attempts:{},model:'no-model-parent-lock',baseUrl:'no-network'});
  try{
   let identity:Identity;try{identity=JSON.parse(readFileSync(this.identityPath,'utf8'));}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;const keys=generateKeyPairSync('ed25519');identity={version:'performance-controller-v1',planSha256,authorizationSha256,directory:this.directory,publicKey:keys.publicKey.export({type:'spki',format:'pem'}).toString()};writeFileSync(this.privateKeyPath,keys.privateKey.export({type:'pkcs8',format:'pem'}),{flag:'wx',mode:0o600});freezeJson(this.identityPath,identity);}
   if(identity.version!=='performance-controller-v1'||identity.planSha256!==planSha256||identity.authorizationSha256!==authorizationSha256||identity.directory!==this.directory)throw Error('CONTROLLER_IDENTITY');
   mkdirSync(join(this.directory,'steps'),{recursive:true});this.state=initial;
   for(const name of readdirSync(join(this.directory,'steps')).sort()){
    const raw=readFileSync(join(this.directory,'steps',name)),row=JSON.parse(raw.toString('utf8'));const{hash,...body}=row;
    if(row.sequence!==this.sequence+1||row.previousHash!==this.previousHash||row.planSha256!==planSha256||digest(canonical(body))!==hash)throw Error('CONTROLLER_STATE_CHAIN');this.sequence=row.sequence;this.previousHash=row.hash;this.state=row.state;
   }
   if(!this.sequence)this.save('initialize',initial);
  }catch(error){this.mutex.close();throw error;}
 }
 save(reason:string,state:T){const body={sequence:this.sequence+1,previousHash:this.previousHash,planSha256:this.planSha256,at:new Date().toISOString(),reason,state},row={...body,hash:digest(canonical(body))};freezeJson(join(this.directory,'steps',`${String(body.sequence).padStart(6,'0')}.json`),row);this.sequence=body.sequence;this.previousHash=row.hash;this.state=state;}
 gate(spec:StageSpec){if(resolve(spec.controlIdentityPath)!==this.identityPath)throw Error('CONTROLLER_GATE_IDENTITY');const body={version:'performance-stage-gate-v1',specSha256:digest(canonical(spec)),stateSequence:this.sequence,stateHash:this.previousHash};freezeJson(spec.gatePath,{...body,signature:sign(null,Buffer.from(canonical(body)),readFileSync(this.privateKeyPath)).toString('base64')});}
 close(){this.mutex.close();}
}
/** Signature verifies the parent validated prerequisites; private scoring files need not enter this process. */
export function verifyStageGate(spec:StageSpec,planSha256:string,authorizationSha256:string){
 const identity:Identity=JSON.parse(readFileSync(spec.controlIdentityPath,'utf8')),gate=JSON.parse(readFileSync(spec.gatePath,'utf8')),{signature,...body}=gate;
 if(identity.version!=='performance-controller-v1'||identity.planSha256!==planSha256||identity.authorizationSha256!==authorizationSha256||gate.version!=='performance-stage-gate-v1'||gate.specSha256!==digest(canonical(spec))||!Number.isSafeInteger(gate.stateSequence)||gate.stateSequence<1||!verify(null,Buffer.from(canonical(body)),identity.publicKey,Buffer.from(signature,'base64')))throw Error('CONTROLLER_STAGE_GATE');
 const directory=resolve(identity.directory);if(resolve(spec.directory)!==join(directory,'execution',spec.stage)||resolve(spec.journalDirectory)!==join(directory,'requests'))throw Error('CONTROLLER_STAGE_PATH');
}

/** Read-only history verification for offline reports; never opens credentials or request transport. */
export function readControlHistory<T>(directory:string,planSha256:string){const root=resolve(directory),identity=JSON.parse(readFileSync(join(root,'identity.json'),'utf8'));if(identity.planSha256!==planSha256)throw Error('REPORT_CONTROLLER_PLAN_IDENTITY');let sequence=0,previous='0'.repeat(64),state:T|undefined;
 for(const name of readdirSync(join(root,'steps')).sort()){const row=JSON.parse(readFileSync(join(root,'steps',name),'utf8')),{hash,...body}=row;if(row.sequence!==++sequence||row.previousHash!==previous||row.planSha256!==planSha256||digest(canonical(body))!==hash)throw Error('REPORT_STATE_HISTORY');previous=hash;state=row.state;}
 if(!state)throw Error('REPORT_MISSING_STATE');return{state,sequence,stateHash:previous,identity};
}
