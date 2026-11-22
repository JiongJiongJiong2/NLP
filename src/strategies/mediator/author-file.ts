import type { StageContext } from '../../scenarios/contracts.js';

/** Resolve every author-supplied replacement against the same tested revision before applying any. */
export function applyAuthorEdits(base: string, edits: unknown): string | undefined {
  if (!Array.isArray(edits) || !edits.length) return;
  const ranges: {start:number; end:number; text:string}[] = [];
  for (const edit of edits) {
    if (!edit || typeof edit.old !== 'string' || !edit.old.trim() || typeof edit.new !== 'string' || edit.old === edit.new) return;
    const start = base.indexOf(edit.old);
    if (start < 0 || start !== base.lastIndexOf(edit.old)) return;
    ranges.push({start, end:start + edit.old.length, text:edit.new});
  }
  let tail = base.length;
  let result = '';
  for (const range of ranges.sort((a,b) => b.start-a.start)) {
    if (range.end > tail) return;
    result = range.text + base.slice(range.end,tail) + result;
    tail = range.start;
  }
  return base.slice(0,tail) + result;
}

/** Store only the payload supplied by the role responsible for the deliverable. */
export async function collectAuthorFile(ctx: StageContext, author: string, entry: string, task: string, allowEdit = false) {
  const lookup = () => ctx.workspace.list().find(file => file.path === entry);
  const before = lookup();
  const base = allowEdit && before ? ctx.workspace.read(entry).replace(/\r\n/g, '\n') : undefined;
  let feedback = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const format = entry.endsWith('.html') ? 'a complete standalone HTML document ending in </html>' : 'a publishable Markdown document starting with a # heading';
    const fullInstructions = task + '\nYou are now the author submitting ' + entry + '. Return ' + format +
      '. Treat the requester clarification and manager assignment as the brief. Describe remaining uncertainty in the deliverable. Do not respond with a questionnaire.' +
      ' Put the file between separate lines BEGIN_FILE and END_FILE. No outer code fences. The mediator saves your text verbatim. Deliver the actual contents, including references or working code as appropriate.';
    const prompt = base === undefined ? fullInstructions + feedback : [
      'Preferred reply: {"edits":[{"old":"exact unique code from the tested file","new":"your replacement code"}]}. Use separate edits for distant locations. Change executable behavior for the reported cases; preserve unrelated functionality.',
      'You are the developer repairing the existing file ' + entry + '. Return an actual source edit. For a plain-text edit you can start with BEGIN_OLD. Copy one unique contiguous block from the tested file and replace it. Choose a large enough block to fix the agreed issues.',
      'Use four marker lines: BEGIN_OLD, END_OLD, BEGIN_NEW, END_NEW. Alternatively enclose a changed complete file in BEGIN_FILE and END_FILE. Regenerating the tested version will be rejected.',
      task, feedback,
    ].join('\n');
    const result = await ctx.execute(author, prompt, 1, 'handoff');
    if (result.status !== 'success') {
      if (attempt === 0 && result.error === 'Model output token limit reached before completion') {
        feedback = base !== undefined ? '\nThe source edit was truncated. Reply only with small old/new edits for the first failing decision; do not regenerate the entire existing file.' : '\nYour reply was truncated. Resubmit the entire file compactly within 2500 output tokens. Prioritize required content, use concise prose and minimal styling.';
        continue;
      }
      throw Error(result.error ?? result.status);
    }
    let reply = result.answer.trim().replace(/\r\n/g, '\n');
    const blocks = [...reply.matchAll(/^```([^\n`]*)\n([\s\S]*?)\n```[ \t]*$/gm)];
    if (base !== undefined && blocks.length === 1 && /^BEGIN_OLD\b/.test(blocks[0]![2]!)) {
      reply = blocks[0]![2]!.trim();
    }
    let payload = /^BEGIN_FILE[ \t]*\n([\s\S]+?)\nEND_FILE[ \t]*$/m.exec(reply)?.[1];
    if (payload === undefined && entry.endsWith('.html') && !/^BEGIN_(?:FILE|OLD)\b/m.test(reply)) {
      if (blocks.length === 1 && /^(?:html)?$/i.test(blocks[0]![1]!.trim())) {
        payload = blocks[0]![2];
      }
    }
    if (payload === undefined && entry.endsWith('.md') && base === undefined) {
      reply = reply.replace(/\n+BEGIN_FILE[ \t]*\nEND_FILE[ \t]*$/, '').trimEnd();
    }
    if (payload === undefined && entry.endsWith('.md') && base === undefined &&
        /^# [^\n]+\n/.test(reply) && (reply.match(/^#\s+/gm) ?? []).length === 1 &&
        !/^(?:BEGIN_FILE|END_FILE)[ \t]*$/m.test(reply)) {
      // A single authored Markdown document can be submitted directly, without a transport envelope.
      payload = reply;
    }
    if (payload === undefined && base !== undefined) {
      const json = /^\x60\x60\x60json\s*\n([\s\S]*?)\n\x60\x60\x60$/i.exec(reply)?.[1] ?? reply;
      if (json.trimStart().startsWith('{')) {
        try { payload = applyAuthorEdits(base, JSON.parse(json)?.edits); }
        catch { /* Reject malformed edits without changing the workspace. */ }
      }
    }
    if (payload === undefined && base !== undefined) {
      const edit = /^BEGIN_OLD[ \t]*\n([\s\S]+?)\nEND_OLD[ \t]*\nBEGIN_NEW[ \t]*\n([\s\S]*?)\nEND_NEW$/.exec(reply);
      if (edit) {
        const old = edit[1]!;
        const at = base.indexOf(old);
        if (at >= 0 && at === base.lastIndexOf(old) && old !== edit[2]) {
          payload = base.slice(0, at) + edit[2]! + base.slice(at + old.length);
        }
      }
    }
    const complete = payload && (entry.endsWith('.html')
      ? /^(?:<!doctype html>\s*)?<html\b[\s\S]+<\/html>\s*$/i.test(payload.trim())
      : /^#\s+\S.+[\r\n]+[\s\S]*\S/.test(payload.trim()));
    if (payload !== undefined && complete && payload !== base) {
      ctx.workspace.write(entry, payload);
      const after = lookup()!;
      if (after.sha256 !== before?.sha256) return after;
    }
    if (complete && payload === base) {
      feedback = '\nThe submitted file is identical to the tested revision. None of the reported failures can have been fixed. Reply with the edits JSON only. Quote the smallest unique original expression that causes each failure and provide the changed expression. A description after END_FILE does not change the file.';
      continue;
    }
    feedback = '\nSubmission rejected because the delimited file was incomplete, missing, or unchanged. Resend the entire finished file using the format specified.';
  }
  throw Error('Author did not submit a complete changed file at ' + entry);
}
