import assert from 'node:assert/strict';
import test from 'node:test';
import { parseV21WorkReply } from '../src/strategies/jionglehe/v21/protocol.js';
const roles=['lead','dev','qa','release'];
test('actual extra-reason failure gets an exact removal instruction while strict done validation stays intact',()=>{
  const reply={action:'done',summary:'Existing generated source',evidence:['usage-v2.mjs'],reason:'Static review explanation'};
  assert.throws(()=>parseV21WorkReply(JSON.stringify(reply),roles),/Remove unexpected fields for done: reason\. Allowed keys: action, summary, evidence, lesson/);
  const {reason:ignored,...fixed}=reply;
  assert.equal(parseV21WorkReply(JSON.stringify(fixed),roles).action,'done');
  assert.throws(()=>parseV21WorkReply(JSON.stringify({...fixed,evidence:[]}),roles),/at least one evidence/);
  assert.throws(()=>parseV21WorkReply(JSON.stringify({...fixed,status:'success'}),roles),/status/);
});
test('reason remains valid only for replan and action-specific fields never leak across actions',()=>{
  assert.equal(parseV21WorkReply('```json\n'+JSON.stringify({action:'replan',summary:'New prerequisite',evidence:[],reason:'Evidence requires new dependency'})+'\n```',roles).action,'replan');
  assert.throws(()=>parseV21WorkReply(JSON.stringify({action:'continue',summary:'Work',evidence:[],lesson:'Wrong action'}),roles),/Remove unexpected fields for continue: lesson/);
  assert.throws(()=>parseV21WorkReply(JSON.stringify({action:'help',summary:'Need peer',evidence:[],to:'auto',question:'Boundary?',reason:'Extra'}),roles),/reason/);
  assert.equal(parseV21WorkReply(JSON.stringify({action:'help',summary:'Need peer',evidence:[],to:'auto',question:'Boundary?'}),roles).action,'help');
});
