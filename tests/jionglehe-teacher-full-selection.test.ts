import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TeacherFullAttempt } from '../src/strategies/jionglehe/teacher-full/budget.js';
import { latestFinalizedTeacherAttempts, requireTeacherDeliverySelection, requireTeacherExportSelection } from '../src/strategies/jionglehe/teacher-full/selection.js';
const passed = (): TeacherFullAttempt[] => ['software','newsroom','fund'].map((scenarioId,index) => ({
  attemptId: scenarioId+'-pass', phase:'final', suiteId:'suite', scenarioId:scenarioId as TeacherFullAttempt['scenarioId'],
  status:'settled', usageComplete:true, passed:true, maxCalls:1, modelCalls:1, reservedAt:String(100-index),
}));
test('report selection and delivery use reservation order and never fall back after a failed retry', () => {
  const attempts=passed();
  attempts.push({...attempts[0]!,attemptId:'software-failed',passed:false,reservedAt:'0'});
  assert.equal(latestFinalizedTeacherAttempts(attempts,'suite').get('software')?.attemptId,'software-failed');
  assert.throws(()=>requireTeacherDeliverySelection(attempts,'suite'),/Latest finalized scenario/);
});
test('delivery rejects pending or unknown suite attempts even with three prior passes', () => {
  for(const status of ['reserved','unknown'] as const) {
    const attempts=passed();attempts.push({...attempts[0]!,attemptId:'retry',status});
    assert.throws(()=>requireTeacherDeliverySelection(attempts,'suite'),/All final suite attempts/);
  }
  const attempts=passed(); attempts[0]!.usageComplete=false;
  assert.throws(()=>requireTeacherDeliverySelection(attempts,'suite'),/complete usage/);
});
test('prepared export binds exact current selection and rejects unverifiable legacy metadata', () => {
  const ids=requireTeacherDeliverySelection(passed(),'suite').map(attempt=>attempt.attemptId);
  assert.doesNotThrow(()=>requireTeacherExportSelection({selectedAttemptIds:ids},ids));
  assert.throws(()=>requireTeacherExportSelection({},ids),/missing or changed/);
  assert.throws(()=>requireTeacherExportSelection({selectedAttemptIds:ids},[...ids.slice(0,2),'fund-retry']),/missing or changed/);
});
