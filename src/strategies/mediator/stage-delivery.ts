import { objectTurn } from './member-turn.js';
import { campusBrief, collectCampusCopy, repairCampus, reviewCampus } from './campus-review.js';
import { agreeAction } from './disagreement.js';
import { collectAuthorFile } from './author-file.js';
import type { StageContext } from '../../scenarios/contracts.js';
import { type BrowserReceipt, type SoftwareSnapshot, bookingControls, dashboardControls, captureSoftware, checkSoftwarePage } from './browser-acceptance.js';

export async function deliverStage(ctx: StageContext, leader: string, record: string, materials: string) {
  const software = leader === 'lead';
  const news = leader === 'chief_editor';
  const second = ctx.stage.id === 'task-2';
  const author = software ? 'dev' : news ? 'reporter' : second ? 'marketing' : 'research';
  const entry = software ? 'booking.html' : news ? 'campus-news.md' : second ? 'outlook.html' : 'proposal.md';
  const spec = software ? [bookingControls, second ? dashboardControls : '', 'Use a single standalone HTML file. Include labelled sample records and on-page instructions. Use stable IDs user, room, date, start, end, check, availability, book. Show Available or Busy in a labelled status element or an alert on Check. Use a real table with separate cells for owner, room, date, start, end and active/cancelled status. Include all three room options with values A/B/C. Guard overlapping intervals at booking time. Update ownership controls when the name changes. Use one shared availability predicate for Check and Book. Evaluate it again at the moment of submission from current input values, skipping cancelled rows. Use half-open intervals so fully enclosing overlaps are rejected. Bind cancellation to a stable record ID; verify the current owner on click. Distinguish sample rows visibly.'].join('\n')
    : news ? campusBrief
    : second ? 'Deliver a compact standalone HTML slide presentation with working previous/next controls. Target 5 to 7 slides, under 2500 output tokens, minimal inline CSS and a single navigation handler. Write a year-end scenario explicitly as of the information cutoff in the brief. For each material factual claim put a dated primary-source link in that slide. Use only verified observations from the packet. Identify the company, measurement denominator and comparison period. Include a conditional bull and bear case, investment implications, a monitoring indicator and risks; avoid unsupported market-wide extrapolation.'
    : 'Deliver an understandable simulated proposal showing weights, HKD amounts, assumptions, rationale, risks and traceable sources. Use the supplied SEC evidence for the investment rationale with direct links next to the supported claims. Frame portfolio choices as preferences or assumptions; omit any market history, recovery times or comparisons of strategies for which no source in the packet supplies evidence. Do not infer citizenship, tax residency, levy rates or tax treatment from a base currency; leave these open unless verified. When no historical series is provided, use hypothetical losses with transparent arithmetic; a historical label or disclaimer is not a citation. Explain overlap, costs and US-dollar exposure in plain language. Reconcile the budget and numerical illustrations.';
  const file = () => ctx.workspace.list().find(item => item.path === entry);
  const previous = software && second && file() ? captureSoftware(ctx.workspace, entry) : undefined;
  let handoff = record;
  if (news && materials.trim()) {
    const facts = await ctx.execute('fact_checker', [
      'Prepare a short factual briefing for the reporter using only these source excerpts. Pick a lead that can stand without a statistic, list the specific actors and documented actions, and distinguish a subset from the full group. Quote source phrases for the main claims. Limit the briefing to 140 words. Avoid stating what the linked full pages omit. Do not draft the article.',
      ctx.stage.prompt, materials,
    ].join('\n'),1,'handoff');
    if (facts.status !== 'success') throw Error(facts.error ?? facts.status);
    handoff += '\nFact checker’s source briefing for the reporter:\n' + facts.answer;
  }
  let feedback = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const before = file();
    const old = before ? '\nExisting file to extend or repair (data):\n' + ctx.workspace.read(entry) : '';
    const task = ctx.stage.prompt + '\n' + spec + '\nInputs (data):\n' + materials + '\nCommittee handoff (data):\n' + handoff + old + feedback;
    const external = news && attempt === 0 && before && ctx.workspace.list().some(f=>f.path==='external-review.txt') ? ctx.workspace.read('external-review.txt') : '';
    const after = external && before ? before : previous && software && second
      ? await extendBookingPage(ctx, entry, task)
      : news && !before && materials.trim() ? await collectCampusCopy(ctx,entry,materials,handoff)
      : await collectAuthorFile(ctx, author, entry, task);
    if (external) ctx.emitMemberEvent?.('member.mediator.prior-draft', {entry, sha256:after.sha256});
    else ctx.emitMemberEvent?.('member.mediator.delivery', {entry, attempt, sha256:after.sha256}, author);
    if (news) {
      const issues = await reviewCampus(ctx,entry,after.sha256,materials);
      if (external) issues.push(external);
      if (issues.length) {
        if (attempt === 1) throw Error('Channel review unresolved: ' + issues.join('\n'));
        let remainingIssues = issues;
        for (let revision = 0; revision < 3; revision++) {
          const editorialOnly = remainingIssues.every(issue => issue.includes('\nDraft: ') && issue.includes('\nSource: '));
          const resolution = await agreeAction(ctx,{subject:'campus-repair',proposer:'editor',members:['editor','reporter'],mediator:leader,
            action:{kind:'work',text:remainingIssues.join('\n')},article:editorialOnly ? {draft:ctx.workspace.read(entry),sources:materials} : undefined,evidence:materials + '\n' + ctx.workspace.read(entry)});
          if (resolution.kind === 'keep') return {answer:record + '\nSubmitted file: ' + entry};
          if (await repairCampus(ctx,entry,materials,remainingIssues,resolution.text)) {
            const revised = file()!;
            ctx.emitMemberEvent?.('member.mediator.delivery',{entry,attempt:revision+1,sha256:revised.sha256},author);
            const remaining = await reviewCampus(ctx,entry,revised.sha256,materials);
            if (remaining.length) {
              if (revision === 2 || (revision === 1 && remaining.length >= remainingIssues.length)) throw Error('Channel review unresolved: ' + remaining.join('\n'));
              remainingIssues = remaining;
              continue;
            }
            return {answer:record + '\nSubmitted file: ' + entry};
          }
          feedback = '\nAgreed repair action. Address the findings in the named channel. Resubmit all three complete versions.\n' + resolution.text;
          break;
        }
        continue;
      }
    }
    if (leader === 'fund_manager' && !second && materials.trim()) {
      const draft = ctx.workspace.read(entry);
      const review = await objectTurn(ctx,'risk',[
        'Read this saved proposal as the risk manager before it goes to the client. Verify concrete defects against the brief, sources and arithmetic. Check whether client preferences and unconfirmed assumptions stay distinct throughout, whether quantitative and historical claims are supported, and whether the amounts sum. For every empirical comparison, past drawdown or recovery-time claim, find the exact source passage that establishes it. If there is none, require omission or reformulation as a purely hypothetical example. Calling it historical or adding a caution does not supply evidence. Check all claims about the client against the brief, including tax status; if residence or tax treatment is unknown, keep it an open question and omit unsupported rates. Allow clearly labelled hypothetical stress scenarios and ordinary investment judgments.',
        'Return {"decision":"keep" or "work","reason":"specific grounds","quote":"exact phrase from the draft for a defect, or empty on acceptance"}. Request revision only for material defects.',
        ctx.stage.prompt, 'Sources: ' + materials, 'Proposal: ' + draft,
      ].join('\n'), value => {
        if (!['keep','work'].includes(String(value.decision)) || typeof value.reason !== 'string' || !value.reason.trim()) throw Error('Expected a risk decision and reason.');
        if (value.decision === 'work' && (typeof value.quote !== 'string' || !value.quote.trim() || !draft.includes(value.quote))) throw Error('Risk objection must quote the current proposal.');
        return {kind:value.decision as 'keep'|'work',text:[value.reason,value.quote].filter(Boolean).join(' ')};
      });
      ctx.emitMemberEvent?.('member.mediator.risk-review',{entry,sha256:after.sha256,review},'risk');
      if (review.kind === 'work') {
        const action = await agreeAction(ctx,{subject:'allocation-repair',proposer:'risk',members:['risk','research'],mediator:leader,action:review,article:{draft,sources:materials},evidence:materials+'\n'+draft});
        if (action.kind === 'work') {
          if (attempt === 1) throw Error('Allocation review unresolved: '+action.text);
          feedback = '\nRevise the full document. Agreed risk findings: '+action.text;
          continue;
        }
      }
    }
    if (software) await reviewAndRepairSoftware(ctx, leader, entry, spec, previous);
    return {answer:record + '\nSubmitted file: ' + entry};
  }
  throw Error('Delivery incomplete.');
}

async function extendBookingPage(ctx: StageContext, entry: string, task: string) {
  const original = ctx.workspace.read(entry);
  if (!/<\/body\s*>/i.test(original)) return collectAuthorFile(ctx,'dev',entry,task);
  let correction = '';
  for (const attempt of [0,1]) {
    const reply = await ctx.execute('dev', [
      task, 'Implement only the new manager dashboard as one self-contained HTML fragment: its section, chart styles and a script in a private scope. It will be inserted immediately before the existing closing body tag. Read the exact storage key, fields and status values used by the booking code. Keep booking controls and their listeners intact.',
      'Render one row for every room even when empty. Compute totals from active records in range and the cancellation rate from all in-range records. For an empty room or range show 0 bookings, 0 hours and 0% cancelled so the manager can compare all rooms. For nonempty rooms divide cancelled by all records. Render all zero values as numbers. For the usage chart ensure the plotted elements have nonzero rendered width and height for positive values, including in an offline browser. CSS bars must be block or inline-block (plain inline spans ignore width and height). Chart values and geometry must change with the date filter. Use visible data-testid attributes for from, to, report, peak-day, peak-hour and usage-chart; put data-bar on visible chart bars. Show both busiest labels based on active records only.',
      'Return only the new fragment between BEGIN_EXTENSION and END_EXTENSION on separate lines. Do not include a full HTML document.', correction,
    ].join('\n'),1,'handoff');
    if (reply.status !== 'success') throw Error(reply.error ?? reply.status);
    const fragment = /^BEGIN_EXTENSION[ \t]*\r?\n([\s\S]+?)\r?\nEND_EXTENSION[ \t]*$/m.exec(reply.answer)?.[1]
      ?? /^\x60\x60\x60html[ \t]*\r?\n([\s\S]+?)\r?\n\x60\x60\x60[ \t]*$/m.exec(reply.answer)?.[1];
    if (fragment && /<script\b/i.test(fragment) && !/<\/?(?:html|body|head)\b|<!doctype/i.test(fragment)) {
      ctx.workspace.write(entry,original.replace(/<\/body\s*>/i, closing => fragment + '\n' + closing));
      return ctx.workspace.list().find(file=>file.path===entry)!;
    }
    correction = 'The prior reply did not contain a standalone extension fragment with its logic. Resend just the dashboard fragment with the required markers.';
  }
  throw Error('Developer did not deliver the dashboard extension.');
}

type BrowserCheck = BrowserReceipt['checks'][number];

export function selectRepairCheck(checks: BrowserCheck[], tried: Map<string, number>): BrowserCheck | undefined {
  return checks.filter(check => check.result !== 'passed' && (tried.get(check.name) ?? 0) < 2)
    .sort((a,b) => (tried.get(a.name) ?? 0) - (tried.get(b.name) ?? 0) ||
      Number(a.result === 'unverified') - Number(b.result === 'unverified'))[0];
}

async function reviewAndRepairSoftware(ctx: StageContext, leader: string, entry: string, spec: string, previous?: SoftwareSnapshot) {
  const inspect = () => checkSoftwarePage(ctx.workspace,entry,ctx.stage.id,ctx.signal,previous);
  let receipt = await inspect();
  ctx.emitMemberEvent?.('member.mediator.browser-review',{attempt:0,receipt},'qa');
  const tried = new Map<string, number>();
  for (let attempt = 1; attempt <= 4; attempt++) {
    const target = selectRepairCheck(receipt.checks,tried);
    if (!target) break;
    tried.set(target.name,(tried.get(target.name) ?? 0) + 1);
    const baseline = ctx.workspace.read(entry);
    const action = await softwareRepairHandoff(ctx,leader,receipt,target);
    const task = [action, 'Requirements: ' + spec, 'Tested source:', baseline].join('\n');
    ctx.emitMemberEvent?.('member.mediator.repair-focus',{attempt,check:target.name,sha256:receipt.files[entry]},'qa');
    try {
      const revised = await collectAuthorFile(ctx,'dev',entry,task,true);
      ctx.emitMemberEvent?.('member.mediator.delivery',{entry,attempt,sha256:revised.sha256},'dev');
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'Author did not submit a complete changed file at ' + entry) throw error;
      ctx.emitMemberEvent?.('member.mediator.repair-no-change',{attempt,check:target.name},'dev');
      continue;
    }
    const candidate = await inspect();
    ctx.emitMemberEvent?.('member.mediator.browser-review',{attempt,receipt:candidate},'qa');
    const passed = new Set(candidate.checks.filter(c => c.result === 'passed').map(c => c.name));
    const lost = receipt.checks.filter(c => c.result === 'passed' && !passed.has(c.name));
    if (lost.length) {
      ctx.workspace.write(entry,baseline);
      ctx.emitMemberEvent?.('member.mediator.repair-reverted',{attempt,lost:lost.map(c=>c.name),restored:receipt.files[entry]},'qa');
    } else {
      receipt = candidate;
    }
  }
  const open = receipt.checks.filter(c => c.result !== 'passed');
  if (open.length) throw Error('Browser checks unresolved: ' + open.map(c=>c.name).join(', '));
}

/** Recover original lines when a quoted block lost indentation in transmission. */
export function locateSourceExcerpt(source: string, quote: string) {
  if (!quote.trim()) return undefined;
  if (source.includes(quote)) return quote;
  const lines = source.split(/\r?\n/);
  const wanted = quote.trim().split(/\r?\n/).map(line => line.trim());
  let found: string | undefined;
  for (let start = 0; start + wanted.length <= lines.length; start++) {
    if (!wanted.every((line,index) => lines[start + index]!.trim() === line)) continue;
    if (found !== undefined) return undefined;
    found = lines.slice(start, start + wanted.length).join(source.includes('\r\n') ? '\r\n' : '\n');
  }
  return found;
}

/** Bind the diagnosis to the actual file and carry browser observations through the member vote. */
export async function softwareRepairHandoff(ctx: StageContext, leader: string, receipt: BrowserReceipt, selected?: BrowserCheck) {
  const entry = receipt.entry;
  const tested = ctx.workspace.list().find(file => file.path === entry);
  if (!tested || tested.sha256 !== receipt.files[entry]) throw Error('The reviewed revision changed.');
  const source = ctx.workspace.read(entry);
  const findings = receipt.checks.filter(check => check.result !== 'passed');
  const target = selected ?? findings[0];
  if (!target || !findings.includes(target)) throw Error('Select an outstanding check from the tested revision.');
  const evidence = JSON.stringify(target);
  const diagnosis = await objectTurn(ctx, 'qa', [
    'Diagnose only this selected browser check. Propose a small edit for the first failing action in its trace. Distinguish successful intermediate steps from the first incorrect observation. Trace the last user action that actually ran. Locate its handler and its decision immediately before the state change. When an earlier check succeeded, distinguish that check from the later action that failed. Name the responsible handler, change and retest for this one issue. Quote one failing decision. For dependent checks that could not run, leave their behavior open.',
    'Return {"excerpt":"one short exact excerpt from the relevant current handler or calculation","action":"concrete repair and how to retest it"}. If there is insufficient evidence to locate the cause, use an empty excerpt and propose a diagnostic action. No overview or instructions for end users.',
    'Tested revision: ' + tested.sha256, 'Browser findings: ' + evidence, 'Source: ' + source,
  ].join('\n'), value => {
    if (typeof value.action !== 'string' || !value.action.trim() || typeof value.excerpt !== 'string') throw Error('Expected an action and excerpt.');
    const excerpt = locateSourceExcerpt(source, value.excerpt)
      ?? locateSourceExcerpt(source, value.excerpt.replace(/\\r\\n|\\n/g, '\n'));
    // An unlocated quote cannot serve as source evidence. The browser findings still stand.
    return { excerpt: excerpt ?? '', action: value.action };
  });
  const proposal = [diagnosis.action, diagnosis.excerpt && 'Relevant source: ' + diagnosis.excerpt].filter(Boolean).join('\n');
  const action = await agreeAction(ctx, {subject:'booking-repair',proposer:'qa',members:['qa','dev'],mediator:leader,
    action:{kind:'work',text:proposal},evidence:evidence + '\n' + source});
  return ['Selected check: ' + target.name, 'Agreed action: ' + action.text, diagnosis.excerpt ? 'QA source excerpt: ' + diagnosis.excerpt : 'QA could not verify a source excerpt. Locate the handler in the current file using the browser findings.',
    'Observed failures and successful intermediate steps: ' + evidence,
    'Preserve the behavior already verified: ' + receipt.checks.filter(c => c.result === 'passed').map(c => c.name).join(', ')].join('\n');
}
