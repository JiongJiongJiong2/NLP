import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { FusionReviewLedger, type FusionReviewEvent, type ReviewObservation } from '../src/collaboration/fusion-review.js';

function fixture() {
  const events: FusionReviewEvent[] = [];
  let contents = 'first draft';
  const artifact = 'demo.txt';
  const ledger = new FusionReviewLedger(() => Buffer.from(contents), event => events.push(event));
  function write(agentId: string, text: string, callId: string) {
    contents = text;
    return ledger.recordWrite({ agentId, taskId: 'author-task', toolCallId: callId, tool: 'workspace_write', artifact }, text);
  }
  function check(agentId: string, taskId: string, toolCallId: string, tool: ReviewObservation['tool'] = 'workspace_read', passed?: boolean, checkKey?: string) {
    const sha256 = createHash('sha256').update(contents).digest('hex');
    return ledger.recordObservation({ agentId, taskId, toolCallId, tool, artifact, sha256,
      resources: tool === 'browser_check' ? { [artifact]: sha256 } : undefined, observed: `fixture observation on ${contents}`, passed, checkKey });
  }
  function invoke(agentId: string, taskId: string, name: string, callId: string, args: Record<string, unknown>) {
    return ledger.toolsFor(agentId, taskId, () => {}).find(item => item.name === name)!.execute(callId, args);
  }
  return { ledger, events, write, check, invoke, externalChange(text: string) { contents = text; } };
}

const issue = { artifact: 'demo.txt', finding: 'Fixture shows the earlier label.' };
const fix = { findingId: 'review-1', change: 'Changed fixture label.' };
const verdict = { findingId: 'review-1', finding: 'Checked the revised label.', passed: true };

test('independent issue, author write, and fresh same-reviewer check retain actual call and version evidence', async () => {
  const { ledger, events, write, check, invoke, externalChange } = fixture();
  assert.ok(write('author', 'first draft', 'write1'));
  assert.ok(check('reader', 'review', 'read1'));
  await invoke('reader', 'review', 'review_issue', 'issue1', issue);
  assert.deepEqual(ledger.openFindings().map(f => [f.producerId, f.reviewerId, f.status]), [['author', 'reader', 'open']]);
  assert.ok(write('author', 'updated draft', 'write2'));
  await invoke('author', 'fix', 'review_fixed', 'fix1', fix);
  assert.ok(check('reader', 'retest', 'read2'));
  await invoke('reader', 'retest', 'review_recheck', 'retest1', { ...verdict, evidenceCallId: 'read2' });
  assert.equal(ledger.openFindings().length, 0);
  const result = ledger.list()[0]!;
  assert.equal(result.status, 'verified');
  assert.equal(result.originalWrite.toolCallId, 'write1');
  assert.equal(result.originalCheck.toolCallId, 'read1');
  assert.equal(result.repair?.write.toolCallId, 'write2');
  assert.equal(result.recheck?.observation.observed, 'fixture observation on updated draft');
  assert.equal(result.recheck?.observation.sha256, result.repair?.write.sha256);
  assert.notEqual(result.originalCheck.sha256, result.repair?.write.sha256);
  assert.deepEqual(events.map(e => [e.kind, e.agentId, e.toolCallId]), [
    ['issue', 'reader', 'issue1'], ['fixed', 'author', 'fix1'], ['recheck', 'reader', 'retest1'],
  ]);
  externalChange('untracked newer contents');
  assert.equal(ledger.openFindings()[0]!.status, 'stale');
});

test('wrong authors, cross-task observations, unchanged bytes, and unobserved statements cannot complete review', async () => {
  const { ledger, write, check, invoke } = fixture();
  write('author', 'a', 'write1');
  assert.equal(write('other', 'a', 'no-op'), false);
  check('author', 'review', 'author-read');
  await assert.rejects(invoke('author', 'review', 'review_issue', 'issue1', issue), /independent/);
  check('reader', 'old-task', 'old-read');
  await assert.rejects(invoke('reader', 'review', 'review_issue', 'issue1', issue), /fresh/);
  check('reader', 'review', 'read1');
  await assert.rejects(invoke('reader', 'review', 'review_issue', 'issue1', { ...issue, evidenceCallId: 'invented' }), /fresh/);
  await invoke('reader', 'review', 'review_issue', 'issue1', issue);
  await assert.rejects(invoke('author', 'fix', 'review_fixed', 'fix1', fix), /actual changed/);
  await assert.rejects(invoke('other', 'fix', 'review_fixed', 'fix1', fix), /original author/);
  write('other', 'wrong author edit', 'wrong-write');
  await assert.rejects(invoke('author', 'fix', 'review_fixed', 'fix1', fix), /actual changed/);
  write('author', 'changed', 'write2');
  check('reader', 'retest', 'too-early');
  await invoke('author', 'fix', 'review_fixed', 'fix1', fix);
  await assert.rejects(invoke('other', 'retest', 'review_recheck', 'retest1', verdict), /original reviewer/);
  await assert.rejects(invoke('reader', 'retest', 'review_recheck', 'retest1', verdict), /fresh/);
  assert.equal(ledger.openFindings()[0]!.status, 'fixed');
});

test('failed browser checks remain failed and need a new repair plus matching check; static reads cannot substitute', async () => {
  const { ledger, write, check, invoke } = fixture();
  write('author', 'a', 'write1');
  check('reader', 'review', 'browser1', 'browser_check', false, 'original interaction');
  await invoke('reader', 'review', 'review_issue', 'issue1', issue);
  write('author', 'b', 'write2');
  await invoke('author', 'fix', 'review_fixed', 'fix1', fix);
  check('reader', 'retest', 'read');
  await assert.rejects(invoke('reader', 'retest', 'review_recheck', 'retest1', verdict), /fresh/);
  check('reader', 'retest', 'easy-check', 'browser_check', true, 'unrelated interaction');
  await assert.rejects(invoke('reader', 'retest', 'review_recheck', 'retest1', verdict), /fresh/);
  check('reader', 'retest', 'browser2', 'browser_check', false, 'original interaction');
  await assert.rejects(invoke('reader', 'retest', 'review_recheck', 'retest1', verdict), /does not support/);
  await invoke('reader', 'retest', 'review_recheck', 'retest1', { ...verdict, passed: false });
  assert.equal(ledger.openFindings()[0]!.status, 'failed');
  await assert.rejects(invoke('author', 'fix2', 'review_fixed', 'fix2', fix), /changed/);
  write('author', 'c', 'write3');
  await invoke('author', 'fix2', 'review_fixed', 'fix2', fix);
  check('reader', 'retest2', 'browser3', 'browser_check', true, 'original interaction');
  await invoke('reader', 'retest2', 'review_recheck', 'retest2', verdict);
  assert.equal(ledger.openFindings().length, 0);
});

test('records require matching bytes; cancelled and unclaimed tool calls create no finding', async () => {
  const { ledger, events, write, check } = fixture();
  write('author', 'abc', 'write1');
  assert.equal(ledger.recordWrite({ agentId: 'author', taskId: 'fix', toolCallId: 'bad', artifact: 'demo.txt', tool: 'workspace_write' }, 'different'), false);
  assert.equal(ledger.recordObservation({ agentId: 'reader', taskId: 'review', toolCallId: 'read', artifact: 'demo.txt', tool: 'workspace_read', observed: 'observed', sha256: 'bad' }), false);
  assert.ok(check('reader', 'review', 'good'));
  assert.equal(check('reader', 'review', 'good'), false);
  const denied = ledger.toolsFor('reader', 'review', () => { throw Error('Unclaimed'); })[0]!;
  await assert.rejects(denied.execute('issue', issue), /Unclaimed/);
  const allowed = ledger.toolsFor('reader', 'review', () => {})[0]!;
  await assert.rejects(allowed.execute('issue', issue, AbortSignal.abort()), /abort/i);
  assert.equal(events.length, 0);
});

test('browser repair targets a loaded component, while evidence tracks every served resource through final review', async () => {
  const files = new Map([['page.html', 'fixture page'], ['app.js', 'old component'], ['theme.css', 'v1']]);
  const ledger = new FusionReviewLedger(path => {
    if (!files.has(path)) throw Error('File removed');
    return Buffer.from(files.get(path)!);
  }, () => {});
  const hashes = () => Object.fromEntries([...files].map(([path, value]) => [path, createHash('sha256').update(value).digest('hex')]));
  const recordWrite = (agentId: string, path: string, toolCallId: string) => ledger.recordWrite({ agentId, taskId: 'write', toolCallId, tool: 'workspace_write', artifact: path }, files.get(path));
  const browser = (taskId: string, toolCallId: string, passed: boolean, resources?: Record<string, string>) =>
    ledger.recordObservation({ agentId: 'reviewer', taskId, toolCallId, artifact: 'app.js', sha256: hashes()['app.js']!,
      tool: 'browser_check', observed: 'Observed fixture label', checkKey: 'click then check label', resources, passed });
  const invoke = (agent: string, taskId: string, name: string, toolCallId: string, args: Record<string, unknown>) =>
    ledger.toolsFor(agent, taskId, () => {}).find(t => t.name === name)!.execute(toolCallId, args);
  assert.ok(recordWrite('page-author', 'page.html', 'page-1'));
  assert.ok(recordWrite('script-author', 'app.js', 'script-1'));
  assert.equal(browser('inspect', 'unbound', false), false);
  assert.equal(browser('inspect', 'unserved-target', false, { 'page.html': hashes()['page.html']! }), false);
  assert.equal(browser('inspect', 'bad-dependency', false, { ...hashes(), 'theme.css': 'unexpected' }), false);
  assert.ok(browser('inspect', 'inspect-1', false, hashes()));
  files.set('theme.css', 'v2');
  await assert.rejects(invoke('reviewer', 'inspect', 'review_issue', 'issue', { ...issue, artifact: 'app.js' }), /fresh/);
  assert.ok(browser('inspect', 'inspect-2', false, hashes()));
  await invoke('reviewer', 'inspect', 'review_issue', 'issue', { ...issue, artifact: 'app.js' });
  assert.equal(ledger.list()[0]!.producerId, 'script-author');
  files.set('theme.css', 'v3');
  recordWrite('page-author', 'theme.css', 'style-1');
  await assert.rejects(invoke('page-author', 'repair', 'review_fixed', 'fix', fix), /original author/);
  await assert.rejects(invoke('script-author', 'repair', 'review_fixed', 'fix', fix), /actual changed/);
  files.set('app.js', 'fixed script');
  assert.ok(recordWrite('script-author', 'app.js', 'script-2'));
  await invoke('script-author', 'repair', 'review_fixed', 'fix', fix);
  assert.ok(browser('retest', 'retest-1', true, hashes()));
  files.set('theme.css', 'v4');
  await assert.rejects(invoke('reviewer', 'retest', 'review_recheck', 'recheck', verdict), /fresh/);
  const served = hashes();
  assert.ok(browser('retest', 'retest-2', true, served));
  await invoke('reviewer', 'retest', 'review_recheck', 'recheck', verdict);
  assert.equal(ledger.list()[0]!.status, 'verified');
  files.set('outside-browser.txt', 'unserved file can change');
  assert.equal(ledger.list()[0]!.status, 'verified');
  delete served['theme.css']; // Mutating the caller's object cannot erase the recorded dependency.
  files.delete('theme.css');
  assert.equal(ledger.list()[0]!.status, 'stale');
  assert.equal(ledger.openFindings()[0]!.status, 'stale');
  await assert.rejects(invoke('script-author', 'repair', 'review_fixed', 'late', fix), /actual changed/);
});
