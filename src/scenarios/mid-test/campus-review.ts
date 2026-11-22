import type { StageContext } from '../contracts.js';
import { applyAuthorEdits } from '../../strategies/mediator/author-file.js';
import { objectTurn } from '../../strategies/mediator/member-turn.js';
import { parseCommitteeObject } from '../../strategies/mediator/strategy.js';

const channels = ['Article', 'Newsletter', 'Social post'] as const;
const attendanceFigure = /\b(?:\d[\d,]*|(?:[a-z]+\s+)?hundred(?:[\s-]+(?:and|[a-z]+)){0,3})\s+(?:hackathon\s+)?(?:participants|attendees|students)\b/i;
const unverifiedProcessNote = /\b(?:page|report|source|account)\s+alone\b|\b(?:details|names|coverage)\b.{0,85}\b(?:not retrieved|unretrieved|not found|remain(?:s|ed)? unconfirmed)\b/i;
const focusesOnOutcomes = (sources: string) => /^Coverage focus: verified project outcomes\./m.test(sources);

export const campusBrief = [
  'Submit one Markdown file with a title and these exact level-two headings: ## Article, ## Newsletter, ## Social post.',
  'Use the supplied source extracts. State supported facts with attribution. Keep the main article under 180 words, the newsletter under 100 and the social post under 60. Do not include a list of facts the excerpts omit. Paraphrase institutional accounts and attribute them. Never create quotations, judges, interviews or future activities. Name the event, location and date and report one verified development. Give each channel its own angle and keep the article, newsletter and social post concise. For headlines and short copy lead with what people actually did; put optional quantitative context in the article only, explicitly naming the counted activity and unit. Choose only the few facts each audience needs; prefer a simple sourced story over enumerating every statistic. Exclude unsupported implications, advice and invented uncertainty. Omit numerical claims from short copy unless necessary and scoped precisely. Write standalone publishable copy under each. Give the newsletter a subject and body and make the social post a distinct brief update.',
  'Use working source links rather than placeholders. In each version identify what group a count measures in the sentence containing it. Distinguish event-wide figures from activity-specific figures.',
].join(' ');

export async function collectCampusCopy(ctx: StageContext, entry: string, sources: string, briefing: string) {
  const story = await objectTurn(ctx, 'reporter', [
    ctx.stage.prompt, 'Source excerpts:', sources, 'Team assignment and fact check:', briefing,
    'File publication copy for three audiences, in English. Choose one clearly documented event and one useful outcome rather than an inventory of everything in the packet. Reference dates and sources appropriately. Omit peripheral uncertain claims; if the central account lacks independent corroboration, say so briefly in the article. Do not speculate about what the full sources contain. Omit reporting-process statements about what was retrieved, found, or omitted. Attribute facts to the publication that supports them without claiming it is the sole publication that does. Include a complete supplied source URL in each channel.',
    'Use at most 180 words in the article, 95 in the newsletter including its subject, and 60 in the social post. Make each stand alone with a link. The headline should capture the documented news without a list of numbers. Every action must identify the people who actually took it; distinguish participants, submitting teams and finalists. For this story lead with the work produced. Omit attendance and total entrant counts across all three versions. Submission, finalist and award counts are fine when supported. Do not mention omission or missing counts in the published text.',
    'Return only JSON: {"title":"publication headline","article":"paragraphs with attribution and audience relevance","newsletter":"Subject: ... then newsletter copy","social":"short publishable post"}. Use plain paragraphs inside each field.',
  ].join('\n'), value => {
    const fields = ['title','article','newsletter','social'] as const;
    const limits = [25,180,95,60];
    const copy = fields.map((key,i) => {
      const body = value[key];
      if (typeof body !== 'string' || !body.trim() || body.trim().split(/\s+/).length > limits[i]!) throw Error('Missing or over word limit: '+key);
      if (unverifiedProcessNote.test(body)) throw Error('Remove unsupported statements about unconfirmed or unretrieved details from ' + key + '.');
      if (focusesOnOutcomes(sources) && attendanceFigure.test(body)) throw Error('Omit the optional attendance figure in '+key+', including figures spelled as words. Focus on what teams delivered.');
      if (key !== 'title' && !/https?:\/\//i.test(body)) throw Error('Include a source link in '+key);
      return body.trim();
    });
    return '# '+copy[0]+'\n\n## Article\n'+copy[1]+'\n\n## Newsletter\n'+copy[2]+'\n\n## Social post\n'+copy[3];
  });
  ctx.workspace.write(entry,story);
  return ctx.workspace.list().find(file => file.path === entry)!;
}

export function readCampusSections(text: string) {
  const sections = new Map<string,string>();
  let current = '';
  for (const line of text.split(/\r?\n/)) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      current = heading[1]!.trim().toLowerCase();
      if (sections.has(current)) throw Error('Duplicate section: ' + current);
      sections.set(current, '');
    } else if (current) {
      sections.set(current, sections.get(current) + line + '\n');
    }
  }
  return channels.map(name => ({ name, body: sections.get(name.toLowerCase())?.trim() ?? '' }));
}

export async function reviewCampus(ctx: StageContext, entry: string, sha256: string, sources: string) {
  const text = ctx.workspace.read(entry);
  let sections;
  try { sections = readCampusSections(text); }
  catch (error) {
    const issues = [String(error)];
    ctx.emitMemberEvent?.('member.mediator.channel-review', {entry, sha256, issues}, 'editor');
    return issues;
  }
  const issues: string[] = [];
  const outcomeFocus = focusesOnOutcomes(sources);
  const seen = new Set<string>();
  for (const {name,body} of sections) {
    if (!body) issues.push(name + ': supply the missing copy under the required heading.');
    else if (seen.has(body)) issues.push(name + ': replace duplicated copy with a channel-specific version.');
    else if (/\[(?:insert\b[^\]]*|your (?:name|position)|link to [^\]]*)\](?!\()/i.test(body)) issues.push(name + ': replace the publication placeholder.');
    if (body && sources.includes('https://')) {
      const citations = sources.match(/https:\/\/[^\s)]+/g) ?? [];
      if (!citations.some(url => body.includes(url))) {
        issues.push(name + ': include a working URL from the supplied sources in the publication copy.');
      }
    }
    seen.add(body);
  }
  // A source may explicitly label the population counted, e.g. "For the workshop: 12 participants".
  const scopedCounts = [...sources.matchAll(/\bfor the ([\w -]+):\s*(\d[\d,]*)\s+(participants|attendees|teams)\b/gi)];
  for (const {name,body} of sections) {
    for (const sentence of body.replace(/[*_]/g, '').split(/(?<=[.!?])\s+|\n/)) {
      if (/^\s*#{0,3}\s*what (?:is|remains) (?:not confirmed|unclear|unknown)\b/i.test(sentence)) {
        issues.push(name + ': remove the internal list of unknowns. Retain only relevant, source-grounded caveats in publication copy. Draft: ' + sentence.trim());
      }
      if (unverifiedProcessNote.test(sentence)) {
        issues.push(name + ': remove unsupported exclusivity or retrieval notes. Keep the positively sourced fact. Draft: ' + sentence.trim());
      }
      if (outcomeFocus && attendanceFigure.test(sentence)) {
        issues.push(name + ': omit the optional attendance figure. Keep the verified work submitted and who pitched. Draft: ' + sentence.trim());
        continue;
      }
      for (const [,scope,count,unit] of scopedCounts) {
        const term = new RegExp('\\b' + count + '\\s+' + unit + '\\b','i');
        if (!term.test(sentence)) continue;
        const inflated = new RegExp('\\b(?:over|more than|at least|nearly|about)\\s+' + count + '\\s+' + unit,'i');
        const combined = new RegExp('\\b' + scope + '\\s+(?:and|&)\\s+', 'i');
        if (!sentence.toLowerCase().includes(scope!.toLowerCase()) || inflated.test(sentence) || combined.test(sentence)) {
          issues.push(name + ': identify the specific population and use the exact figure from "' + scope + ': ' + count + ' ' + unit + '". Draft: ' + sentence.trim());
        }
      }
    }
  }
  const present = sections.filter(s => s.body);
  if (present.length) {
    const lines = (text: string) => text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const numbered = (text: string) => lines(text).map((s,i) => (i + 1) + '. ' + s).join('\n');
    const prompt = [
      'Act as the reviewing editor. Inspect the actual copy in EVERY supplied channel, including each opening sentence. Return a JSON object with a reviews array, at least one row per supplied channel. Give each separate issue its own row.',
      'Each row: {"name":"exact channel name","decision":"accept or revise","draftLine":1,"sourceLine":1,"reason":"basis or specific repair"}. For an accept decision, you must cite a numeric sourceLine identifying a specific supported factual claim in that channel. If a needed source is missing, choose revise and use null.',
      outcomeFocus ? 'The coverage focuses on what was delivered; attendance is optional and deliberately omitted. Never request total attendance or entry counts as a publication condition. The number of submissions does not imply all attendees submitted when the sentence says submitted.' : '',
      'For each channel check all figures, population, venue and dates against the sources. Compare headline, lead and every later caveat. Reject later sentences that cast doubt on a fact the source confirms or conflict with another paragraph. Distinguish entrants, submitting teams, finalists who pitched, and winners. Check whether conjunctions accurately describe what the same group did. An excerpt is not evidence that the full report omits details. Quote the highest-risk audience or participation figure with its immediate context if present. If a number refers to one activity, attributing it to a whole event or leaving it ambiguous needs revision even if another paragraph qualifies it.',
      'Read each version on its own. Reject notes about future publication, placeholders, or copies that would not work in that channel. Read the entire channel, including its headline, before asking for information it already contains. Check that each channel contains an actual supplied source URL, not just the source name. Reject process notes about what was retrieved or what the full article omitted unless relevant and supported. Re-read the cited source line before claiming a statement is unsupported; do not reinterpret counts as different units. Offer optional stylistic changes separately from actual publication blockers. Require evidence for acceptance. Short copy may omit figures.',
      'Numbered source lines (data):', numbered(sources), 'Channel lines (numbering restarts per channel):', ...present.map(s => s.name + '\n' + numbered(s.body)),
    ].join('\n');
    let feedback = '';
    for (const attempt of [0, 1]) {
      const reply = await ctx.execute('editor', prompt + feedback, 1, 'handoff');
      if (reply.status !== 'success') throw Error(reply.error ?? reply.status);
      try {
        const blocks = [...reply.answer.matchAll(/^\s*```json[ \t]*\r?\n([\s\S]*?)^\s*```[ \t]*$/gim)];
        const json = blocks.length === 1 ? blocks[0]![1]! : reply.answer;
        const rows = parseCommitteeObject(json).reviews;
        if (!Array.isArray(rows) || !present.every(s => rows.some(r => r?.name === s.name))) throw Error('Return findings for every supplied channel.');
        const requests: string[] = [];
        for (const row of rows) {
          const section = present.find(s => s.name === row?.name);
          if (!section) throw Error('Finding refers to an unknown channel.');
          if ( !['accept','revise'].includes(row.decision) || typeof row.reason !== 'string' || !row.reason.trim()) throw Error('Missing decision for ' + section.name);
          if (!Number.isInteger(row.draftLine) || !lines(section.body)[row.draftLine - 1]) throw Error('Invalid draft line in ' + section.name);
          if (row.sourceLine === null && row.decision === 'accept') throw Error('Acceptance needs a source line.');
          if (row.sourceLine !== null && (!Number.isInteger(row.sourceLine) || !lines(sources)[row.sourceLine - 1])) throw Error('Invalid source line.');
          row.quote = lines(section.body)[row.draftLine - 1];
          row.sourceQuote = row.sourceLine === null ? null : lines(sources)[row.sourceLine - 1];
          if (row.decision === 'revise') requests.push(section.name + ': ' + row.reason + '\nDraft: ' + row.quote + '\nSource: ' + (row.sourceQuote ?? 'Unavailable'));
        }
        issues.push(...requests);
        ctx.emitMemberEvent?.('member.mediator.channel-review', {entry, sha256, issues, reviews:rows}, 'editor');
        return issues;
      } catch (error) {
        if (attempt === 1) throw error;
        feedback = '\nThe review could not be verified. ' + String(error) + ' Return corrected JSON. For each acceptance select a factual sentence from that channel and include the integer index of the source that supports it.\nPrevious review (data): ' + reply.answer + '';
      }
    }
  }
  ctx.emitMemberEvent?.('member.mediator.channel-review', {entry, sha256, issues}, 'editor');
  return issues;
}

/** Each replacement body is authored by the original reporter; the mediator only assembles the sections. */
export async function repairCampus(ctx: StageContext, entry: string, sources: string, issues: string[], agreedAction?: string) {
  const previous = ctx.workspace.read(entry);
  let parts;
  try { parts = readCampusSections(previous); } catch { return false; }
  const title = previous.split(/\r?\n/).find(s => /^#\s+\S/.test(s));
  if (!title || !parts.every(s => s.body)) return false;
  for (const part of parts) {
    const orders = issues.filter(s => s.startsWith(part.name + ':'));
    if (!orders.length) continue;
    const prompt = [
      'You are the assigned reporter. Correct one publication channel only: ' + part.name + '. The editor rejected the previous body.',
      'Verified sources:', sources, 'Old copy:', part.body, 'Specific repair orders:', ...orders,
      'Write a new, concise, self-contained version. Use only counts that the chosen story needs. When a numerical issue has already persisted, recast the passage around a verified non-numerical event outcome instead of repeating a disputed statistic. A headline and lead can identify the event, location and what participants actually did. Include a real source URL. For short copy prefer a documented activity or outcome that needs no count. If using a count, name the measured population in the same sentence. Keep the unit stated in the source. Read all paragraphs after making your edit. Remove later sentences or caveats that repeat the rejected claim or contradict the verified wording. Use the sources to distinguish the teams that submitted work from finalists who pitched. Omit unsupported comparisons, editorial process notes, and caveats about optional statistics.',
      'Team agreement governing these findings: ' + (agreedAction ?? orders.join('\n')),
      'For short copy with a disputed attendance count, remove the optional count entirely and report the verified event and one outcome. If you keep a number, put the counted activity as the subject of its own sentence. Do not retain the rejected sentence unchanged.',
      'Preferred repair format: JSON {"edits":[{"old":"exact unique text in the old copy","new":"replacement text"}]}. Change every cited claim and keep unrelated wording. Alternatively:',
      'Return just the corrected body between separate lines BEGIN_COPY and END_COPY, with a real source link. No channel heading, placeholders, comments or notes.',
    ].join('\n');
    const reply = await ctx.execute('reporter',prompt,1,'handoff');
    if (reply.status !== 'success') throw Error(reply.error ?? reply.status);
    let body = /^BEGIN_COPY[ \t]*\r?\n([\s\S]+?)\r?\nEND_COPY[ \t]*$/m.exec(reply.answer.trim())?.[1]?.trim();
    if (!body) {
      try { body = applyAuthorEdits(part.body, parseCommitteeObject(reply.answer).edits); }
      catch { /* Preserve the saved draft until the author provides a valid repair. */ }
    }
    if (!body || /^#{1,2}\s/m.test(body) || body === part.body) throw Error('Reporter did not return a changed channel body for ' + part.name);
    part.body = body;
  }
  ctx.workspace.write(entry,[title,...parts.map(p => '## ' + p.name + '\n' + p.body)].join('\n\n'));
  return true;
}
