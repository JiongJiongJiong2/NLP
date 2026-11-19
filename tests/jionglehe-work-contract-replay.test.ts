import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { HANDOFF_FIXTURE, HANDOFF_PACK_ID, handoffScenario } from '../src/strategies/jionglehe/teacher-full/handoff-fixture.js';
import { replayQaFirstSubmission } from '../src/strategies/jionglehe/teacher-full/work-contract-replay.js';
import type { AgentToolReceipt } from '../src/strategies/jionglehe/teacher-full/runtime.js';
const digest = (text: string) => createHash('sha256').update(text).digest('hex');
function fixture(history: unknown = undefined, typed = false) {
  const root = mkdtempSync(join(tmpdir(), 'qa-replay-'));
  const write = (path: string, value: unknown) => writeFileSync(join(root, path), JSON.stringify(value));
  for (const path of ['controller/task-1', 'evidence', 'collaboration/versions'])
    mkdirSync(join(root, path), {
      recursive: true
    });
  write('invocation.json', {
    kind: 'bounded-development-handoff', originalTeacherFull: false, attemptId: basename(root), pack: {
      id: HANDOFF_PACK_ID, hash: digest(JSON.stringify({
        scenario: handoffScenario(), fixture: HANDOFF_FIXTURE
      }))
    }
  });
  write('fixture-provenance.json', {
    kind: 'controlled-preexisting-input', version: 'A', agentId: 'dev', path: HANDOFF_FIXTURE.path, sha256: digest(HANDOFF_FIXTURE.content), bytes: Buffer.byteLength(HANDOFF_FIXTURE.content)
  });
  const candidatePath = HANDOFF_FIXTURE.path;
  const testPath = 'qa/range-total.test.mjs';
  const testContent = 'synthetic observation only';
  const source = (sha256: string, version: number) => ({
    path: candidatePath, sha256, bytes: 129, version, publicationId: 'pub-' + version, owner: 'dev'
  });
  const a = source(digest(HANDOFF_FIXTURE.content), 1);
  const b = source(digest('synthetic B'), 2);
  const privateTest = {
    path: testPath, sha256: digest(testContent), bytes: Buffer.byteLength(testContent)
  };
  const receipts: AgentToolReceipt[] = [];
  const events: {
    sequence: number;
    type: string;
    detail: unknown;
  }[] = [];
  function event(type: string, detail: unknown) { events.push({
    sequence: events.length + 1, type, detail
  }); }
  function add(toolName: string, agentId: string, taskId: string, details: unknown, args: unknown = {}, orderId = 'dev-order', mode: AgentToolReceipt['mode'] = agentId === 'qa' ? 'review' : 'work') {
    const receipt: AgentToolReceipt = {
      id: 'tool-' + randomUUID(), agentId, taskId, toolName, arguments: args, result: {
        details
      }, stageId: 'task-1', orderId, mode, observedAt: new Date(1700000000000 + receipts.length * 1000).toISOString()
    };
    receipts.push(receipt);
    return receipt;
  }
  function turn(taskId: string, agentId: string, mode: string) { event('model.returned', {
    taskId, agentId, mode
  }); }
  add('publish_artifacts', 'dev', 'a', [a]);
  turn('a', 'dev', 'work');
  add('import_artifacts', 'qa', 'fail', [{
      ...a, targetPath: candidatePath
    }]);
  add('sandbox_write', 'qa', 'fail', {
    sha256: privateTest.sha256
  }, {
    path: testPath, content: testContent
  });
  const failure = add('sandbox_exec', 'qa', 'fail', {
    exitCode: 1, timedOut: false
  }, {
    argv: ['node', testPath]
  });
  failure.publishedBefore = [a];
  failure.privateFilesBefore = [a, privateTest];
  turn('fail', 'qa', 'review');
  const revise = {
    taskId: 'fail', orderId: 'dev-order', stageId: 'task-1', owner: 'dev', reviewer: 'qa', verdict: 'revise', receiptIds: receipts.filter(r => r.taskId === 'fail').map(r => r.id)
  };
  event('review.decision', revise);
  add('publish_artifacts', 'dev', 'b', [b]);
  turn('b', 'dev', 'work');
  add('import_artifacts', 'qa', 'pass', [{
      ...b, targetPath: candidatePath
    }]);
  const pass = add('sandbox_exec', 'qa', 'pass', {
    exitCode: 0, timedOut: false
  }, {
    argv: ['node', testPath]
  });
  pass.publishedBefore = [b];
  pass.privateFilesBefore = [b, privateTest];
  turn('pass', 'qa', 'review');
  event('review.decision', {
    ...revise, taskId: 'pass', verdict: 'accept', receiptIds: receipts.filter(r => r.taskId === 'pass').map(r => r.id)
  });
  event('work.accepted', {
    orderId: 'dev-order'
  });
  const delivery = add('request_github_delivery', 'dev', 'delivery', {
    status: 'pending-not-pushed', requestId: 'queue', artifacts: [b]
  });
  delivery.publishedBefore = [b];
  turn('delivery', 'dev', 'work');
  event('work.delivery-queued', {
    orderId: 'dev-order', status: 'pending-not-pushed', artifacts: [b]
  });
  const check = add('sandbox_exec', 'qa', 'final', {
    exitCode: 0, timedOut: false
  }, {
    argv: ['node', testPath]
  }, 'qa-order', 'work');
  check.publishedBefore = [b];
  check.privateFilesBefore = [b, privateTest];
  const manualContent = JSON.stringify({
    schemaVersion: 1, scenarioId: 'software', stageId: 'task-1', author: 'qa', checks: [{
        id: 'private-qa-repair-retest', status: 'passed', evidence: ['receipt:' + check.id], message: 'Synthetic plumbing'
      }], history: history ?? [{
        evidence: ['receipt:' + failure.id], message: 'Recorded failure'
      }]
  });
  const typedInput={executionReceiptId:check.id,status:'passed',message:'Synthetic personally judged observation and limits'};
  const content=typed ? JSON.stringify({schemaVersion:1,scenarioId:'software',stageId:'task-1',author:'qa',checks:[{id:'private-qa-repair-retest',status:typedInput.status,message:typedInput.message,evidence:['receipt:'+check.id]}]},null,2)+'\n' : manualContent;
  const report = {
    path: 'acceptance/task-1.json', sha256: digest(content), bytes: Buffer.byteLength(content), version: 1, publicationId: 'report', owner: 'qa'
  };
  const writer=typed ? add('sandbox_write','qa','final',{path:report.path,sha256:report.sha256,bytes:report.bytes},{path:report.path,content},'qa-order','work') : undefined;
  const publication=add('publish_artifacts', 'qa', 'final', [report], {paths:[report.path]}, 'qa-order', 'work');
  writeFileSync(join(root, 'collaboration/versions', report.sha256 + '.txt'), content);
  const evidence = [report.path, 'receipt:' + check.id];
  const submission = add('submit_work', 'qa', 'final', {
    workAction: {
      action: 'done', evidence
    }
  }, {
    workAction: {
      action: 'done', evidence
    }
  }, 'qa-order', 'work');
  submission.publishedBefore = typed ? [b] : [b, report];
  if(typed) {
    submission.toolCallId='typed-parent';
    submission.arguments={qaReport:typedInput};
    submission.result={details:{workAction:{action:'done',summary:typedInput.message,evidence}}};
    writer!.parentToolCallId='typed-parent';publication.parentToolCallId='typed-parent';
  }
  turn('final', 'qa', 'work');
  event('work.native-submission', {
    agentId: 'qa', taskId: 'final', receiptId: submission.id
  });
  event('work-contract.qa-first-submission', {
    agentId: 'qa', taskId: 'final', orderId: 'qa-order', evidence
  });
  event('work.evidence-rejected', {
    orderId: 'qa-order', reason: 'Malformed labelled QA history'
  });
  function save() {
    for (const receipt of receipts)
      write('evidence/' + receipt.id + '.json', receipt);
    write('controller/task-1/board.json', {
      decisions: events, state: 'failed'
    });
    write('collaboration/registry.json', {
      artifacts: [a, b, report]
    });
  }
  save();
  return {
    root, save, receipts, report, events, write
  };
}
test('offline replay separates present validator from original rejected first draft', t => {
  const f = fixture();
  t.after(() => rmSync(f.root, {
    recursive: true, force: true
  }));
  const result = replayQaFirstSubmission(f.root);
  assert.equal(result.status, 'replayed');
  if (result.status !== 'replayed')
    return;
  assert.equal(result.currentExecution?.status, 'verified');
  assert.equal(result.currentValidatorMatrix?.status, 'verified');
  assert.equal(result.originalOptionalHistoryRejected, true);
  assert.equal(result.originalPeerVerdict, 'not-observed');
  assert.equal(result.originalWholeRun?.boardState, 'failed');
});
test('missing archived first report remains unknown despite a later report', t => {
  const f = fixture();
  t.after(() => rmSync(f.root, {
    recursive: true, force: true
  }));
  rmSync(join(f.root, 'collaboration/versions', f.report.sha256 + '.txt'));
  writeFileSync(join(f.root, 'collaboration/versions', digest('later') + '.txt'), 'later');
  assert.equal(replayQaFirstSubmission(f.root).status, 'unknown');
});
test('altered saved receipt cannot inherit first submission publication provenance', t => {
  const f = fixture();
  t.after(() => rmSync(f.root, {
    recursive: true, force: true
  }));
  f.receipts.find(r => r.toolName === 'submit_work')!.publishedBefore = [];
  f.save();
  assert.equal(replayQaFirstSubmission(f.root).status, 'unknown');
});
test('wrong fixture seed cannot authenticate a replay', t => {
  const f = fixture();
  t.after(() => rmSync(f.root, {
    recursive: true, force: true
  }));
  f.write('fixture-provenance.json', {
    kind: 'controlled-preexisting-input', version: 'A', agentId: 'dev', path: HANDOFF_FIXTURE.path, sha256: digest('wrong'), bytes: 129
  });
  assert.equal(replayQaFirstSubmission(f.root).status, 'unknown');
});
test('optional malformed history cannot validate the report through execution alone', t => {
  const f = fixture('malformed');
  t.after(() => rmSync(f.root, {
    recursive: true, force: true
  }));
  const result = replayQaFirstSubmission(f.root);
  assert.equal(result.status, 'replayed');
  if (result.status !== 'replayed')
    return;
  assert.equal(result.currentExecution?.status, 'verified');
  assert.equal(result.originalReportPublication?.status, 'verified');
  assert.equal(result.currentValidatorMatrix?.status, 'unverified');
  assert.equal(result.currentValidatorHistoryRejected, true);
});
test('atomic submit publication children bind the first report after the pre-call snapshot', t => {
  const f = fixture();
  t.after(() => rmSync(f.root, {
    recursive: true, force: true
  }));
  const submission = f.receipts.find(r => r.toolName === 'submit_work')!;
  submission.toolCallId = 'native-call';
  (submission.arguments as Record<string, unknown>).publishPaths = [f.report.path];
  submission.publishedBefore = submission.publishedBefore!.filter(file => file.path !== f.report.path);
  const publication = f.receipts.find(r => r.toolName === 'publish_artifacts' && r.agentId === 'qa')!;
  publication.parentToolCallId = 'native-call';
  publication.arguments={paths:[f.report.path]};
  publication.observedAt = submission.observedAt;
  f.save();
  assert.equal(replayQaFirstSubmission(f.root).status, 'replayed');
});
test('later repaired submission peer acceptance cannot become the first draft verdict', t => {
  const f = fixture();
  t.after(() => rmSync(f.root, {
    recursive: true, force: true
  }));
  f.events.push({
    sequence: f.events.length + 1, type: 'model.returned', detail: {
      agentId: 'qa', mode: 'work', taskId: 'later'
    }
  });
  f.events.push({
    sequence: f.events.length + 1, type: 'review.decision', detail: {
      orderId: 'qa-order', verdict: 'accept'
    }
  });
  f.save();
  const result = replayQaFirstSubmission(f.root);
  assert.equal(result.status, 'replayed');
  if (result.status === 'replayed')
    assert.equal(result.originalPeerVerdict, 'not-observed');
});
for (const alteration of ['native-error', 'native-result', 'native-stage', 'publication-error', 'publication-stage'] as const) {
  test('unknown when saved successful provenance is altered: ' + alteration, t => {
    const f = fixture();
    t.after(() => rmSync(f.root, {
      recursive: true, force: true
    }));
    const native = f.receipts.find(r => r.toolName === 'submit_work')!;
    const publication = f.receipts.find(r => r.agentId === 'qa' && r.toolName === 'publish_artifacts')!;
    if (alteration === 'native-error')
      native.result = {
        isError: true, details: {
          workAction: (native.arguments as Record<string, unknown>).workAction
        }
      };
    if (alteration === 'native-result')
      native.result = {
        details: {
          workAction: {
            action: 'continue', evidence: []
          }
        }
      };
    if (alteration === 'native-stage')
      native.stageId = 'other';
    if (alteration === 'publication-error')
      publication.result = {
        isError: true, details: [f.report]
      };
    if (alteration === 'publication-stage')
      publication.stageId = 'other';
    f.save();
    assert.equal(replayQaFirstSubmission(f.root).status, 'unknown');
  });
}

test('requested native publication cannot reuse old snapshot when child is missing', t => {
  const f=fixture(); t.after(()=>rmSync(f.root,{recursive:true,force:true}));
  const native=f.receipts.find(r=>r.toolName==='submit_work')!;
  native.toolCallId='native-request';
  (native.arguments as Record<string,unknown>).publishPaths=[f.report.path];
  f.save();
  assert.equal(replayQaFirstSubmission(f.root).status,'unknown');
});

for (const mutation of ['none', 'missing-private', 'failed-direct', 'wrong-id', 'wrong-version', 'wrong-direct-path', 'no-request'] as const) {
  test('explicit native publication coalescence proof: ' + mutation, t => {
    const f = fixture();
    t.after(() => rmSync(f.root, { recursive: true, force: true }));
    const native = f.receipts.find(receipt => receipt.toolName === 'submit_work')!;
    const direct = f.receipts.find(receipt => receipt.agentId === 'qa' && receipt.toolName === 'publish_artifacts')!;
    native.toolCallId = 'coalesced-call';
    (native.arguments as Record<string, unknown>).publishPaths = [f.report.path];
    native.privateFilesBefore = [{path:f.report.path,sha256:f.report.sha256,bytes:f.report.bytes}];
    direct.arguments = {paths:[f.report.path]};
    const proof = {...f.report, receiptId:direct.id};
    native.result = {details:{workAction:(native.arguments as Record<string, unknown>).workAction,reusedPublications:[proof]}};
    if (mutation === 'missing-private') native.privateFilesBefore = [];
    if (mutation === 'failed-direct') direct.result = {isError:true,details:[f.report]};
    if (mutation === 'wrong-id') proof.receiptId = 'tool-' + randomUUID();
    if (mutation === 'wrong-version') proof.version++;
    if (mutation === 'wrong-direct-path') direct.arguments = {paths:['other.json']};
    if (mutation === 'no-request') delete (native.arguments as Record<string,unknown>).publishPaths;
    f.save();
    assert.equal(replayQaFirstSubmission(f.root).status, mutation === 'none' ? 'replayed' : 'unknown');
  });
}

for(const tamper of ['none','message','writer','parent','timestamp','manifest'] as const) test(`strict typed replay ${tamper}`,t=>{
 const f=fixture(undefined,true);t.after(()=>rmSync(f.root,{recursive:true,force:true}));
 const submission=f.receipts.find(r=>r.toolName==='submit_work')!;
 const writer=f.receipts.find(r=>r.toolName==='sandbox_write' && r.parentToolCallId)!;
 const publication=f.receipts.find(r=>r.toolName==='publish_artifacts' && r.parentToolCallId)!;
 if(tamper==='message') (submission.arguments as {qaReport:{message:string}}).qaReport.message='tampered';
 if(tamper==='writer') (writer.arguments as {content:string}).content+='tampered';
 if(tamper==='parent') writer.parentToolCallId='other';
 if(tamper==='timestamp') writer.observedAt=new Date(Date.parse(submission.observedAt)+1000).toISOString();
 f.save();
 if(tamper==='manifest') f.write('collaboration/registry.json',{artifacts:[]});
 const result=replayQaFirstSubmission(f.root);
 assert.equal(result.status,tamper==='none'?'replayed':'unknown');
 if(tamper==='none' && result.status==='replayed') assert.equal(result.currentValidatorMatrix?.status,'verified');
});
