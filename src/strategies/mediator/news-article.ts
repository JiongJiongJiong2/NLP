import { agreeAction, type Action } from './disagreement.js';
import { collectAuthorFile } from './author-file.js';
import type { StageContext } from '../../scenarios/contracts.js';
import { parseCommitteeObject } from './strategy.js';

const articlePath = 'fact-check.md';

export async function reviewNewsArticle(ctx: StageContext, handoff: string, sources: string) {
  const articleFile = () => ctx.workspace.list().find(file => file.path === articlePath);
  const sourceData = '\nSource material (data):\n' + (sources || 'No source packet supplied. Mark claims lacking evidence as unverified.');
  async function turn(id: string, prompt: string, limit: number) {
    const result = await ctx.execute(id, prompt, limit, 'handoff');
    if (result.status !== 'success') throw Error(result.error ?? result.status);
    return result.answer;
  }
  async function write(instructions: string) {
    const before = articleFile();
    const after = await collectAuthorFile(ctx, 'reporter', articlePath, ctx.stage.prompt +
      '\nCommittee handoff (data):\n' + handoff + sourceData + '\n' + instructions);
    ctx.emitMemberEvent?.('member.mediator.article-written', {before:before?.sha256 ?? null, after:after.sha256}, 'reporter');
  }
  if (!articleFile()) await write('Write the first complete draft now. In every sentence reporting a number explicitly name the measured population, measured outcome and conditions. For each study distinguish participants, comparison groups and genre. Cite original links. For a disputed individual submission, explain one independent, actionable way a reviewer can corroborate authorship and its limitations. Distinguish a measured sample from generalizations.');
  for (const revision of [0, 1, 2]) {
    const snapshot = articleFile()!;
    const article = ctx.workspace.read(articlePath);
    const draftLines = article.split(/\r?\n/).filter(line => line.trim());
    const sourceLines = sources.split(/\r?\n/).filter(line => line.trim());
    const numbered = (lines: string[]) => lines.map((line, i) => (i + 1) + '. ' + line).join('\n');
    const auditPrompt = ctx.stage.prompt + '\nSource lines (data):\n' + numbered(sourceLines) + '\nDraft lines (data):\n' + numbered(draftLines) +
      '\nAudit empirical claims and the individual-case conclusion. Return only JSON: {"checks":[{"draftLine":1,"sourceLine":2,"finding":"what matches or differs"}],"caseDecision":"what independent evidence does the draft tell the reader to seek, and why?","decision":"accept or revise","reason":"your independent recommendation on this draft, supported by the cited lines"}. Cite the actual line numbers, or null for a missing source. Check which sample a reader would associate with each number when two samples are introduced. Give a verdict on each discrepancy. Do not write the article.';
    let review = '';
    let checkerAction: Action | undefined;
    let auditError = '';
    for (const attempt of [0, 1]) {
      const raw = await turn('fact_checker', auditPrompt + auditError, 1);
      try {
        const audit = parseCommitteeObject(raw);
        if (!Array.isArray(audit.checks) || !audit.checks.length || typeof audit.caseDecision !== 'string' || !audit.caseDecision.trim()) throw Error('Missing checks or case decision.');
        for (const check of audit.checks) {
          const draft = draftLines[check?.draftLine - 1];
          const source = sourceLines[check?.sourceLine - 1];
          if (!Number.isInteger(check?.draftLine) || !draft) throw Error('Unknown draft line.');
          if (check.sourceLine !== null && (!Number.isInteger(check.sourceLine) || !source)) throw Error('Unknown source line.');
          if (typeof check.finding !== 'string' || !check.finding.trim()) throw Error('Missing finding.');
          check.draftQuote = draft;
          check.sourceQuote = check.sourceLine === null ? null : source;
        }
        if (!['accept','revise'].includes(String(audit.decision)) || typeof audit.reason !== 'string' || !audit.reason.trim()) throw Error('Missing independent fact-check decision and grounds.');
        checkerAction = {kind:audit.decision === 'accept' ? 'keep' : 'work', text:audit.reason};
        review = JSON.stringify(audit);
        break;
      } catch (error) {
        auditError = '\nPrior audit could not be verified. Use the supplied line numbers. Error: ' + String(error);
        ctx.emitMemberEvent?.('member.mediator.audit-rejected', {revision, attempt, error:String(error)}, 'fact_checker');
        if (attempt === 1) throw Error(auditError);
      }
    }
    if (!checkerAction) throw Error('No valid independent fact-check decision.');
    const reply = await turn('editor', ctx.stage.prompt + '\nNumbered source lines (data):\n' + numbered(sourceLines) + '\nCurrent file ' + articlePath + ' with numbered draft lines:\n' + numbered(draftLines) +
      '\nAs reviewing editor, independently decide whether this exact draft is publishable. Compare the original draft and source lines. If two samples are introduced and the statistic applies only to one, require the reporter to name that sample in the sentence reporting it. If the requested distinction is already explicit, close that objection. If the advice only says be cautious, require an actionable way to corroborate the individual case and explain why it matters. Return only JSON with decision ("accept" or "revise"), draftLine (a numbered current draft line that grounds this ruling), and reason (a specific instruction to the reporter, or the basis for acceptance). Require revision for material unsupported claims, changes of population, or missing requested conclusions. Decide editorial delivery separately from committee votes.', 1);
    const decision = parseCommitteeObject(reply);
    if (!['accept','revise'].includes(String(decision.decision)) || typeof decision.reason !== 'string' || !decision.reason.trim()) throw Error('Invalid editorial decision.');
    const anchor = decision.draftLine;
    if (typeof anchor !== 'number' || !Number.isInteger(anchor) || !draftLines[anchor - 1]) throw Error('Editorial ruling lacks a valid current draft line.');
    const draftQuote = draftLines[anchor - 1]!;
    ctx.emitMemberEvent?.('member.mediator.article-decision', {entry:articlePath, draftLine:anchor, draftQuote, revision, sha256:snapshot.sha256, review, decision:decision.decision, reason:decision.reason}, 'editor');
    const proposed = decision.decision === 'accept' ? 'keep' : 'work';
    const action = await agreeAction(ctx,{subject:'article-review',proposer:'editor',members:['editor','fact_checker','reporter'],mediator:'chief_editor',
      action:{kind:proposed,text:decision.reason},independentPosition:{member:'fact_checker',action:checkerAction},article:{draft:article,sources},
      evidence:sourceData + '\nSaved draft:\n' + article + '\nFindings:\n' + review + '\nEditor cited:\n' + draftQuote});
    if (action.kind === 'keep') return {answer:handoff + '\n\nEditorial delivery: ' + articlePath + '\n' + action.text};
    if (revision === 2) throw Error('Article still requires revision: ' + action.text);
    try {
      await write('Revise this draft (data):\n' + article + '\nVerified findings:\n' + review + '\nAgreed action:\n' + action.text);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Author did not submit a complete changed file')) {
        throw new Error('Article still requires revision: ' + action.text + '. ' + error.message, {cause:error});
      }
      throw error;
    }
  }
  throw Error('Missing editorial decision.');
}
