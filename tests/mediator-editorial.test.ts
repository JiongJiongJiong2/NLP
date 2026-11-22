import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { emptyUsage } from '../src/core/contracts.js';
import type { StageContext } from '../src/scenarios/contracts.js';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import { reviewNewsArticle } from '../src/scenarios/mid-test/news-article.js';

for (const mode of ['new','unchanged','rejected','misquoted','withdraw','false-quote'] as const) {
  test('editorial handoff: ' + mode, async () => {
    const workspace = new ArtifactWorkspace(mkdtempSync(join(tmpdir(),'article-')));
    if (mode !== 'new') workspace.write('fact-check.md','# Draft\nDraft one');
    const roles: string[] = [];
    let writes = 0;
    const ctx: StageContext = {
      workspace, stage:{id:'task-2',title:'Review',prompt:'Investigate'}, history:[], agents:[], askHuman:async ()=>'',
      async execute(agentId,prompt) {
        roles.push(agentId);
        let answer = '';
        if (agentId === 'reporter' && !prompt.startsWith('Respond to the specific action')) {
          if (writes > 0 && mode !== 'unchanged') assert.match(prompt,/scope correction/);
          writes++;
          answer = 'BEGIN_FILE\n' + (mode === 'unchanged' || mode === 'new' && writes === 1 ? '# Draft\nDraft one' : '# Revised\nRevised draft') + '\nEND_FILE';
        } else if (prompt.startsWith('Respond to the specific action')) {
          const dispute = mode === 'withdraw' || mode === 'false-quote';
          const opposed = dispute && agentId === 'fact_checker' && prompt.includes('proposed by editor.');
          answer = JSON.stringify({stance:opposed ? 'dispute' : 'agree', reason:'scope correction', alternative:opposed ? 'Keep the current sourced wording.' : null});
        } else if (agentId === 'chief_editor') {
          answer = JSON.stringify({strategy:'reframing',message:'scope correction',kind:'keep',proposal:'Accept current draft.',draftQuote:mode === 'false-quote' ? 'Invented excerpt' : 'Draft one',sourceQuote:'Source material'});
        } else if (agentId === 'fact_checker') {
          for (const line of workspace.read('fact-check.md').split(/\r?\n/)) assert.ok(prompt.includes(line));
          answer = JSON.stringify({checks:[{draftLine:mode === 'misquoted' ? 99 : 1, sourceLine:1, finding:'Check the study population.'}],caseDecision:'scope'});
        } else {
          assert.ok(prompt.includes('Check the study population.'));
          answer = JSON.stringify({draftLine:1,decision: mode === 'new' && writes === 2 ? 'accept' : 'revise', reason:'scope correction'});
        }
        return {agentId,taskId:'test',answer,status:'success',usage:emptyUsage(),elapsedMs:0};
      },
    };
    const action = reviewNewsArticle(ctx,'Committee record','Source material');
    if (mode === 'new') {
      assert.match((await action).answer,/Editorial delivery/);
      assert.deepEqual(roles,['reporter','fact_checker','editor','fact_checker','reporter','reporter','fact_checker','editor','fact_checker','reporter']);
    } else if (mode === 'withdraw') {
      assert.match((await action).answer,/Editorial delivery/);
      assert.equal(writes,0);
      assert.equal(roles.filter(id => id === 'chief_editor').length,1);
      assert.deepEqual(roles.slice(-3),['editor','fact_checker','reporter']);
      assert.equal(workspace.read('fact-check.md'),'# Draft\nDraft one');
    } else if (mode === 'false-quote') await assert.rejects(action,/requires exact draft and source/);
    else if (mode === 'unchanged') await assert.rejects(action,/did not submit a complete changed file/);
    else if (mode === 'misquoted') await assert.rejects(action,/Unknown draft line/);
    else await assert.rejects(action,/still requires revision/);
  });
}
