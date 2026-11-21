import assert from 'node:assert/strict';
import test from 'node:test';
import { checklistEnabled, duplicateChecklistIds } from '../src/strategies/jionglehe/teacher-full/checklist.js';
import type { TeacherRequest } from '../src/strategies/jionglehe/teacher-full/runtime.js';

test('OFFLINE checklist policy follows the designated current owner duty', () => {
  const request = {mode:'work',stageId:'task-1',order:{owner:'risk'},acceptanceChecklist:{scenarioId:'fund',testerId:'risk',requirementIds:[]}} as unknown as TeacherRequest;
  assert.equal(checklistEnabled(request,'risk'),true);
  assert.equal(checklistEnabled(request,'qa'),false);
  assert.equal(checklistEnabled({...request,acceptedDelivery:{orderId:'x',artifacts:[]}},'risk'),false);
  assert.equal(checklistEnabled({...request,mode:'review'},'risk'),false);
});
test('OFFLINE duplicate checklist patch IDs do not invalidate unrelated IDs', () => {
  assert.deepEqual([...duplicateChecklistIds([{id:'a'},{id:'b'},{id:'a'}])],['a']);
  assert.deepEqual([...duplicateChecklistIds([])],[]);
});
