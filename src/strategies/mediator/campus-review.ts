import type { StageContext } from '../../scenarios/contracts.js';
import { objectTurn } from './member-turn.js';
import { applyAuthorEdits } from './author-file.js';
import { parseCommitteeObject } from './strategy.js';

const channels = ['Article', 'Newsletter', 'Social post'] as const;

export const campusBrief = [
  'Submit one Markdown file with a title and these exact level-two headings: ## Article, ## Newsletter, ## Social post.',
  'Use the supplied material as abbreviated excerpts. Report what they establish. You have not inspected the full linked pages. Never claim that a source omits details merely because an excerpt omits them. Leave optional missing details out of published copy. Say which source supports a fact. Never claim that only one of the linked reports mentions a fact. The same detail could appear elsewhere in the complete publications. Paraphrase institutional accounts and attribute them. Never create quotations, judges, interviews or future activities. Name the event, location and date and report one verified development. Give each channel its own angle and keep the article, newsletter and social post concise. When a source explicitly limits a statistic to one activity, make that activity the grammatical subject of the count. Put the full event title, venue and dates in a separate sentence. Write each version so the interpretation remains clear even without its headline. A headline must be true of its complete subject. Do not join two actions under one subject unless the evidence says the same group did both. For headlines and short copy lead with what people actually did; put optional quantitative context in the article only, explicitly naming the counted activity and unit. Choose only the few facts each audience needs; prefer a simple sourced story over enumerating every statistic. Exclude unsupported implications, advice and invented uncertainty. Omit numerical claims from short copy unless necessary and scoped precisely. Write standalone publishable copy under each. Give the newsletter a subject and body and make the social post a distinct brief update.',
  'Use working source links rather than placeholders. In each version identify what group a count measures in the sentence containing it. Distinguish event-wide figures from activity-specific figures.',
].join(' ');

export async function collectCampusCopy(ctx: StageContext, entry: string, sources: string, briefing: string) {
  const story = await objectTurn(ctx, 'reporter', [
    ctx.stage.prompt, 'Source excerpts:', sources, 'Team assignment and fact check:', briefing,
    'File publication copy for three audiences, in English. Choose one clearly documented event and one useful outcome rather than an inventory of everything in the packet. Reference dates and sources appropriately. Omit peripheral uncertain claims; if the central account lacks independent corroboration, say so briefly in the article. Do not speculate about what the full sources contain. Avoid a list of unknowns.',
    'Use at most 180 words in the article, 95 in the newsletter including its subject, and 60 in the social post. Make each stand alone with a link. The headline should capture the documented news without a list of numbers. Every action must identify the people who actually took it; distinguish participants, submitting teams and finalists.',
    'Return only JSON: {"title":"publication headline","article":"paragraphs with attribution and audience relevance","newsletter":"Subject: ... then newsletter copy","social":"short publishable post"}. Use plain paragraphs inside each field.',
  ].join('\n'), value => {
    const fields = ['title','article','newsletter','social'] as const;
    const limits = [25,180,95,60];
    const copy = fields.map((key,i) => {
      const body = value[key];
      if (typeof body !== 'string' || !body.trim() || body.trim().split(/\s+/).length > limits[i]!) throw Error('Missing or over word limit: '+key);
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
  const seen = new Set<string>();
  for (const {name,body} of sections) {
    if (!body) issues.push(name + ': supply the missing copy under the required heading.');
    else if (seen.has(body)) issues.push(name + ': replace duplicated copy with a channel-specific version.');
    else if (/\[(?:insert\b[^\]]*|your (?:name|position)|link to [^\]]*)\](?!\()/i.test(body)) issues.push(name + ': replace the publication placeholder.');
    seen.add(body);
  }
  // A source may explicitly label the population counted, e.g. "For the workshop: 12 participants".
  const scopedCounts = [...sources.matchAll(/\bfor the ([\w -]+):\s*(\d[\d,]*)\s+(participants|attendees|teams)\b/gi)];
  for (const {name,body} of sections) {
    for (const sentence of body.replace(/[*_]/g, '').split(/(?<=[.!?])\s+|\n/)) {
      // Excerpts establish positive attribution. They cannot establish what other entire publications omit.
      const exclusiveAttribution = /\b(?:appears?|reported|mentioned|found|documented|covered)\s+(?:in\s+)?only\s+(?:in|by|one)\b|\bonly\s+(?:one (?:of|report|source|account)|the .{1,70} (?:reports|mentions|documents))\b/i;
      const absenceClaim = /\b(?:the|both|these) (?:reports|sources|accounts) (?:do not|don't|never) (?:establish|specify|list|detail|say|mention)\b/i;
      const sourceContext = /\b(?:sources?|reports?|accounts?|publications?|detail appears?)\b/i.test(sentence);
      if (((sourceContext && exclusiveAttribution.test(sentence)) || absenceClaim.test(sentence)) && !/\b(?:excerpts?|notes|extracts?)\b/i.test(sentence)) {
        issues.push(name + ': these inputs are excerpts. Attribute the verified fact positively to the named publication; remove the claim about what any entire publication omitted. Draft: ' + sentence.trim());
      }
      for (const [,scope,count,unit] of scopedCounts) {
        const term = new RegExp('\\b' + count + '\\s+' + unit + '\\b','i');
        if (!term.test(sentence)) continue;
        const inflated = new RegExp('\\b(?:over|more than|at least|nearly|about)\\s+' + count + '\\s+' + unit,'i');
        const combinedActivity = new RegExp('\\b' + scope + '\\s+(?:and|&)\\s+[^.;:]{1,85}?(?:drew|attracted|welcomed|brought together|had|counted)\\s+(?:over\\s+)?' + count + '\\s+' + unit + '\\b','i');
        if (!sentence.toLowerCase().includes(scope!.toLowerCase()) || inflated.test(sentence) || combinedActivity.test(sentence)) {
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
      'For each channel check all figures, population, venue and dates against the sources. Quote the highest-risk audience or participation figure with its immediate context if present. If a number refers to one activity, attributing it to a whole event or leaving it ambiguous needs revision even if another paragraph qualifies it.',
      'Read each version on its own. Check for statements about what an entire source omits, whether events are the same, or whether details have been confirmed. Absence from an excerpt cannot establish such claims; ask the reporter to remove unnecessary speculation and stick to documented events. Reject notes about future publication, placeholders, or copies that would not work in that channel. Read the entire channel, including its headline, before asking for information it already contains. Re-read the cited source line before claiming a statement is unsupported; do not reinterpret counts as different units. Offer optional stylistic changes separately from actual publication blockers. Require evidence for acceptance. Short copy may omit figures.',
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
      'Write a new, concise, self-contained version. Repair the cited sentence, not the entire angle. Check each subject and each verb: the people who attended, the teams that submitted, and any smaller group that presented may be different. Keep reporter-verified material unchanged when it is outside the finding. Use only counts that the chosen story needs. When a numerical issue has already persisted, recast the passage around a verified non-numerical event outcome instead of repeating a disputed statistic. A headline and lead can identify the event, location and what participants actually did. Include a real source URL. For short copy prefer a documented activity or outcome that needs no count. If using a count, name the measured population in the same sentence. Keep the unit stated in the source. Omit unsupported comparisons, editorial process notes, and caveats about optional statistics.',
      'Team agreement governing these findings: ' + (agreedAction ?? orders.join('\n')),
      'Preferred response: JSON {"edits":[{"old":"exact words uniquely located in this channel","new":"author-written corrected wording"}]}. Address every cited sentence, including its heading if mentioned. Keep all material outside those edits. For an ambiguous population, insert the specific activity name directly beside the count in that very sentence, or remove the optional statistic. Do not just change a nearby sentence. For a full rewrite:',
      'Return just the corrected body between separate lines BEGIN_COPY and END_COPY, with a real source link. No channel heading, placeholders, internal editorial notes or lists of information missing from the excerpt.',
    ].join('\n');
    const reply = await ctx.execute('reporter',prompt,1,'handoff');
    if (reply.status !== 'success') throw Error(reply.error ?? reply.status);
    let body = /^BEGIN_COPY[ \t]*\r?\n([\s\S]+?)\r?\nEND_COPY[ \t]*$/m.exec(reply.answer.trim())?.[1]?.trim();
    if (!body) {
      try {
        const json = reply.answer.trim().replace(/^```json\s*\n|\n```$/gi,'');
        body = applyAuthorEdits(part.body, JSON.parse(json).edits);
      } catch { /* A malformed response does not modify the stored channel. */ }
    }
    if (!body || /^#{1,2}\s/m.test(body) || body === part.body) throw Error('Reporter did not return a changed channel body for ' + part.name);
    part.body = body;
  }
  ctx.workspace.write(entry,[title,...parts.map(p => '## ' + p.name + '\n' + p.body)].join('\n\n'));
  return true;
}
