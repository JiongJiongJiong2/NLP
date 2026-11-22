import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyUsage } from '../src/core/contracts.js';
import type { StageContext } from '../src/scenarios/contracts.js';
import { repairCampus, reviewCampus } from '../src/scenarios/mid-test/campus-review.js';

for (const mode of ['ready','missing','scope','wrong-quote','inflated','two-findings'] as const) {
  test('campus channel review: ' + mode, async () => {
    const copy = {Article:'The workshop drew 12 students.',Newsletter:'A dozen students joined the workshop.', 'Social post': 'Meet the workshop team!'};
    if (mode === 'inflated') copy.Newsletter = 'The event drew over 12 participants.';
    const parts = Object.entries(copy).filter(([name]) => name !== 'Newsletter' || mode !== 'missing');
    const draft = parts.map(([k,v]) => '## ' + k + '\n' + v).join('\n');
    const sources = 'For the workshop: 12 participants.';
    const ctx = {
      workspace:{read:()=>draft},
      async execute() {
        const reviews = parts.map(([name]) => ({
          name, decision: mode === 'scope' && name === 'Article' ? 'revise' : 'accept',
          draftLine:mode === 'wrong-quote' ? 99 : 1, sourceLine:1,reason:'Check the measured population.',
        }));
        if (mode === 'two-findings') reviews.push({...reviews[0]!,decision:'revise',reason:'Second finding from the same reviewer.'});
        return {status:'success',answer:'Review follows.\n```json\n' + JSON.stringify({reviews}) + '\n```\nFinished.',usage:emptyUsage()};
      },
    } as unknown as StageContext;
    const audit = reviewCampus(ctx,'campus-news.md','fixture',sources);
    if (mode === 'wrong-quote') await assert.rejects(audit,/Invalid draft line/);
    else {
      const issues = await audit;
      if (mode === 'inflated') assert.match(issues.join(' '),/Newsletter: identify the specific population/);
      if (mode === 'two-findings') assert.match(issues.join(' '),/Second finding/);
      if (mode === 'ready') assert.deepEqual(issues,[]);
      if (mode === 'missing') assert.match(issues.join(' '),/Newsletter: supply/);
      if (mode === 'scope') assert.match(issues.join(' '),/Article: Check the measured population/);
    }
  });
}

test('reporter copy tolerates Markdown line-ending spaces and preserves the other channels', async () => {
  let saved = '# Report\n\n## Article\nOriginal.\n\n## Newsletter\nMail.\n\n## Social post\nShort.';
  const ctx = {
    workspace:{read:()=>saved,write:(_entry:string,text:string)=>{saved=text;}},
    execute:async()=>({status:'success',answer:'BEGIN_COPY  \r\nThe revised article.\r\nEND_COPY  '}),
  } as unknown as StageContext;
  assert.equal(await repairCampus(ctx,'campus-news.md','Source',['Article: fix the reference']),true);
  assert.match(saved,/## Article\nThe revised article\./);
  assert.ok(saved.endsWith('## Newsletter\nMail.\n\n## Social post\nShort.'));
});

test('campus review catches missing source links and unsupported reporting notes', async () => {
  const draft = '# Workshop\n## Article\nThe workshop took place on Monday. The first report alone covers it.\n## Newsletter\nA workshop ran on Monday. https://example.com/workshop\n## Social post\nWorkshop recap. https://example.com/workshop';
  const ctx = {
    workspace:{read:()=>draft},
    async execute() {
      const reviews = ['Article','Newsletter','Social post'].map(name => ({
        name, decision:'accept', draftLine:1, sourceLine:1, reason:'Verified the workshop.',
      }));
      return {status:'success',answer:JSON.stringify({reviews})};
    },
  } as unknown as StageContext;
  const issues = await reviewCampus(ctx,'campus-news.md','fixture','The workshop took place on Monday. https://example.com/workshop');
  assert.ok(issues.some(issue => issue.startsWith('Article: include a working URL')));
  assert.ok(issues.some(issue => issue.startsWith('Article: remove unsupported exclusivity')));
  assert.ok(issues.every(issue => issue.startsWith('Article:')));
});

test('outcome-focused campus review detects a spelled-out attendance count after repair', async () => {
  const draft = '# Workshop\n## Article\nTwo hundred twenty-nine participants registered for the workshop.\n## Newsletter\nTeams presented their work.\n## Social post\nSee the workshop prototypes.';
  const ctx = {
    workspace:{read:()=>draft},
    async execute() {
      const reviews = ['Article','Newsletter','Social post'].map(name => ({
        name, decision:'accept', draftLine:1, sourceLine:2, reason:'Checked.',
      }));
      return {status:'success',answer:JSON.stringify({reviews})};
    },
  } as unknown as StageContext;
  const issues = await reviewCampus(ctx,'campus-news.md','fixture','Coverage focus: verified project outcomes.\nFor the workshop: 229 participants.');
  assert.equal(issues.length,1);
  assert.match(issues[0]!,/^Article: omit the optional attendance figure/);
});
