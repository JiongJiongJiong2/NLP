import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test, { type TestContext } from 'node:test';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import { createTeacherCollaboration } from '../src/strategies/jionglehe/teacher-full/collaboration.js';
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
class FakePeer {
  readonly files=new Map<string,string>();
  failImport=false;
  async listFiles(){return [...this.files].map(([path,content])=>({path,bytes:Buffer.byteLength(content),sha256:hash(content)}));}
  async exportFiles(paths:readonly string[]){
    return paths.map(path=>{
      const content=this.files.get(path);if(content===undefined)throw new Error('Private file missing');
      return {path,content,bytes:Buffer.byteLength(content),sha256:hash(content)};
    });
  }
  async importFiles(files:readonly {path:string;content:string}[]){
    for(const file of files){
      this.files.set(file.path,file.content);
      if(this.failImport){this.failImport=false;throw new Error('Injected private import failure');}
    }
    return (await this.listFiles()).filter(file=>files.some(input=>input.path===file.path));
  }
  async deleteFile(path:string){this.files.delete(path);return{deleted:path};}
}
function fixture(t:TestContext){
  const root=mkdtempSync(join(tmpdir(),'teacher-collaboration-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const peers=new Map(['dev','qa','lead','release'].map(id=>[id,new FakePeer()]));
  const workspace=new ArtifactWorkspace(join(root,'workspace'),['TEST_CONFIGURED_SECRET']);
  const control=join(root,'private-control');
  const options={root:control,workspace,manager:{createAgent:async(id:string)=>{
    const peer=peers.get(id);if(!peer)throw new Error('Unknown owner');return peer;
  }},agentIds:[...peers.keys()]};
  return {root,control,workspace,peers,options,collaboration:createTeacherCollaboration(options)};
}
test('publishing preserves exact versions and explicit imports expose only selected published files',async t=>{
  const f=fixture(t);const dev=f.peers.get('dev')!;
  dev.files.set('app.py','version one');dev.files.set('private.md','unpublished private detail');
  const first=await f.collaboration.publish('dev',['app.py']);
  dev.files.set('app.py','version two');await f.collaboration.publish('dev',['app.py']);
  assert.equal(f.workspace.read('app.py'),'version two');
  assert.equal(first[0]!.sha256,hash('version one'));
  await f.collaboration.import('qa',[{path:'app.py',version:1}]);
  assert.equal(f.peers.get('qa')!.files.get('app.py'),'version one');
  assert.equal(f.peers.get('qa')!.files.has('private.md'),false);
  await f.collaboration.import('qa',[{path:'app.py',version:2}]);
  assert.equal(f.peers.get('qa')!.files.get('app.py'),'version two');
  const restarted=createTeacherCollaboration(f.options);
  assert.equal(restarted.view('qa').artifacts[0]!.version,2);
  assert.equal(restarted.view('qa').imports.at(-1)!.version,2);
});
test('another publisher requires original owner handover or a new artifact path',async t=>{
  const f=fixture(t);
  f.peers.get('dev')!.files.set('article.md','original');
  f.peers.get('qa')!.files.set('article.md','reviewed');
  await f.collaboration.publish('dev',['article.md']);
  await assert.rejects(f.collaboration.publish('qa',['article.md']),/another agent/);
  await assert.rejects(f.collaboration.handover('lead','article.md','qa'),/current publisher/);
  await f.collaboration.handover('dev','article.md','qa');
  const updated=await f.collaboration.publish('qa',['article.md']);
  assert.equal(updated[0]!.owner,'qa');assert.equal(updated[0]!.version,2);
  await assert.rejects(f.collaboration.publish('dev',['article.md']),/another agent/);
  f.peers.get('dev')!.files.set('new-proposal.md','new proposal');
  await f.collaboration.publish('dev',['new-proposal.md']);
  assert.equal(f.workspace.read('article.md'),'reviewed');
});

test('cancelled imports roll back a backend write even if the backend ignored cancellation',async t=>{
  const f=fixture(t);const dev=f.peers.get('dev')!;const qa=f.peers.get('qa')!;
  dev.files.set('app.py','published source');await f.collaboration.publish('dev',['app.py']);
  qa.files.set('app.py','original private edit');
  const controller=new AbortController();const originalImport=qa.importFiles.bind(qa);let first=true;
  qa.importFiles=async files=>{
    const result=await originalImport(files);
    if(first){first=false;controller.abort(new Error('MOCK cancelled during import'));}
    return result;
  };
  await assert.rejects(f.collaboration.import('qa',[{path:'app.py',version:1}],{overwrite:true,signal:controller.signal}),/cancelled during import/);
  assert.equal(qa.files.get('app.py'),'original private edit');
  assert.equal(f.collaboration.view('qa').imports.length,0);
  assert.equal(f.workspace.read('app.py'),'published source');
});

test('a memory export completing after cancellation cannot save a late lesson',async t=>{
  const f=fixture(t);const dev=f.peers.get('dev')!;dev.files.set('result.txt','MOCK test observation');
  const controller=new AbortController();const originalExport=dev.exportFiles.bind(dev);
  dev.exportFiles=async paths=>{const files=await originalExport(paths);controller.abort(new Error('MOCK cancelled during export'));return files;};
  await assert.rejects(f.collaboration.note('dev','MOCK lesson',['result.txt'],[],controller.signal),/cancelled during export/);
  assert.equal(f.collaboration.view('dev').memory.length,0);
});

test('a cancelled queued message cannot change later-stage team state',async t=>{
  const f=fixture(t);const dev=f.peers.get('dev')!;dev.files.set('app.py','MOCK source');
  let release!:()=>void;let started!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve;});const exporting=new Promise<void>(resolve=>{started=resolve;});
  const originalExport=dev.exportFiles.bind(dev);
  dev.exportFiles=async paths=>{started();await pending;return originalExport(paths);};
  const publication=f.collaboration.publish('dev',['app.py']);await exporting;
  const controller=new AbortController();
  const send=f.collaboration.tools('dev').find(tool=>tool.name==='send_message')!;
  const message=send.execute('cancelled-message',{to:'group',text:'MOCK stale previous-stage message'},controller.signal);
  const rejected=assert.rejects(message,/cancelled queue/);
  controller.abort(new Error('MOCK cancelled queue'));release();
  await publication;await rejected;
  assert.equal(f.collaboration.view('qa').messages.length,0);
});
test('group and private messages use actual sender and filter recipients before building views',async t=>{
  const f=fixture(t);
  const send=f.collaboration.tools('dev').find(tool=>tool.name==='send_message')!;
  await send.execute('actual-tool-id',{to:'qa',text:'Private failing test',from:'lead'});
  await f.collaboration.send('lead','group','Shared task update');
  const qa=f.collaboration.view('qa').messages;
  assert.equal(qa.length,2);assert.equal(qa[0]!.from,'dev');
  assert.equal(f.collaboration.view('release').messages.length,1);
  assert.equal(f.collaboration.view('dev').messages.length,2);
  await assert.rejects(f.collaboration.send('dev','outsider','not allowed'),/Unknown original/);
  const read=f.collaboration.tools('release').find(tool=>tool.name==='read_messages')!;
  const receipt=await read.execute('read-private',{agentId:'qa'});
  assert.doesNotMatch(JSON.stringify(receipt),/Private failing test/);
});
test('memory remains private and provisional until actual matching evidence is accepted',async t=>{
  const f=fixture(t);const dev=f.peers.get('dev')!;
  dev.files.set('test-result.txt','Observed real test result');
  const note=await f.collaboration.note('dev','Retry only the changed test.',['test-result.txt'],[]);
  assert.equal(note.state,'provisional');
  assert.equal(f.collaboration.view('qa').memory.length,0);
  assert.deepEqual((await f.collaboration.accept('dev','order-1',[])).promoted,[]);
  dev.files.set('test-result.txt','Changed after provisional lesson');
  assert.deepEqual((await f.collaboration.accept('dev','order-1',['test-result.txt'])).promoted,[]);
  dev.files.set('test-result.txt','Observed real test result');
  const accepted=await f.collaboration.accept('dev','order-1',['test-result.txt'],{scope:'system'});
  assert.deepEqual(accepted.promoted,[note.id]);
  assert.equal(f.collaboration.view('dev').memory[0]!.acceptance!.scope,'system');
  const restart=createTeacherCollaboration(f.options);
  assert.equal(restart.view('dev').memory[0]!.state,'accepted');
  assert.equal(restart.view('qa').memory.length,0);
  assert(!f.workspace.list().some(file=>file.path.includes('memory')));
});
test('receipt-only QA experiences require the controller to supply the actual accepted receipt IDs',async t=>{
  const f=fixture(t);
  const lesson=await f.collaboration.note('qa','Date filter test found an overlap boundary.',[''].filter(Boolean),['tool-qa-browser-1']);
  assert.deepEqual((await f.collaboration.accept('qa','qa-check',[])).promoted,[]);
  assert.deepEqual((await f.collaboration.accept('qa','qa-check',[],{scope:'system',receiptIds:['different-tool']})).promoted,[]);
  assert.deepEqual((await f.collaboration.accept('qa','qa-check',[],{scope:'system',receiptIds:['tool-qa-browser-1']})).promoted,[lesson.id]);
  assert.equal(f.collaboration.view('qa').memory[0]!.state,'accepted');
  assert(!f.collaboration.tools('qa').some(tool=>tool.name==='accept'));
  await assert.rejects(f.collaboration.note('qa','Unsupported success',[],[]),/actual evidence/);
});
test('failed multi-file publication rolls back current files and does not register partial versions',async t=>{
  const f=fixture(t);
  f.peers.get('dev')!.files.set('first.md','new text');
  f.peers.get('dev')!.files.set('second.md','TEST_CONFIGURED_SECRET');
  await assert.rejects(f.collaboration.publish('dev',['first.md','second.md']),/configured secret/);
  assert.equal(f.workspace.list().length,0);
  assert.equal(f.collaboration.view('qa').artifacts.length,0);
  await assert.rejects(f.collaboration.import('qa',[{path:'first.md',version:1}]),/not been published/);
  f.peers.get('dev')!.files.set('second.md','safe second text');
  const published=await f.collaboration.publish('dev',['first.md','second.md']);
  assert.equal(published.length,2);
  assert.equal(published[0]!.version,1);
});
test('registry commit failure also rolls back public bytes',async t=>{
  const f=fixture(t);const dev=f.peers.get('dev')!;
  dev.files.set('app.py','new version');
  const originalWrite=f.workspace.writeAtomic.bind(f.workspace);
  let interrupted=false;
  f.workspace.writeAtomic=(path,content)=>{
    originalWrite(path,content);
    if(!interrupted){
      interrupted=true;
      renameSync(join(f.control,'registry.json'),join(f.control,'registry.backup'));
      mkdirSync(join(f.control,'registry.json'));
    }
  };
  await assert.rejects(f.collaboration.publish('dev',['app.py']));
  assert.equal(f.workspace.list().length,0);
  rmdirSync(join(f.control,'registry.json'));
  renameSync(join(f.control,'registry.backup'),join(f.control,'registry.json'));
  assert.equal(f.collaboration.view('dev').artifacts.length,0);
});
test('failed private import restores prior files and local edits require explicit overwrite',async t=>{
  const f=fixture(t);
  f.peers.get('dev')!.files.set('a.txt','A');f.peers.get('dev')!.files.set('b.txt','B');
  await f.collaboration.publish('dev',['a.txt','b.txt']);
  const qa=f.peers.get('qa')!;qa.failImport=true;
  await assert.rejects(f.collaboration.import('qa',[{path:'a.txt',version:1},{path:'b.txt',version:1}]),/Injected/);
  assert.equal(qa.files.size,0);
  qa.files.set('a.txt','local changes');
  await assert.rejects(f.collaboration.import('qa',[{path:'a.txt',version:1}]),/locally edited/);
  assert.equal(qa.files.get('a.txt'),'local changes');
  await f.collaboration.import('qa',[{path:'a.txt',version:1}],{overwrite:true});
  assert.equal(qa.files.get('a.txt'),'A');
});
test('corrupt version blobs, aliases and private state inside the public workspace are rejected',async t=>{
  const f=fixture(t);f.peers.get('dev')!.files.set('app.py','A');
  const published=await f.collaboration.publish('dev',['app.py']);
  f.peers.get('dev')!.files.set('App.py','ambiguous');
  await assert.rejects(f.collaboration.publish('dev',['App.py']),/case aliases/);
  writeFileSync(join(f.control,'versions',published[0]!.sha256+'.txt'),'changed');
  await assert.rejects(f.collaboration.import('qa',[{path:'app.py',version:1}]),/evidence changed/);
  assert.throws(()=>createTeacherCollaboration({...f.options,root:join(f.workspace.root,'private-state')}),/outside the public/);
  const state=JSON.parse(readFileSync(join(f.control,'registry.json'),'utf8'));
  assert.equal(state.artifacts.length,1);
});
