import type { ScenarioAdapter, StageContext } from '../../../scenarios/contracts.js';
import { RESPONSE_STREAM_DISCONNECTED } from '../../../runtime/wire-stream.js';

interface Assignment { actor: string; work: string }
interface Plan { work: Assignment[] }
interface Check { issue: string; author: string }
function json<T>(text: string): T {
  const trimmed = text.trim().replace(/^\x60\x60\x60(?:json)?\s*/i, '');
  try { return JSON.parse(trimmed) as T; }
  catch (error) {
    // A model may attach review notes after the leading object. Its fields
    // are still checked by the phase consuming that decision.
    if (!trimmed.startsWith('{')) throw error;
    for (const match of trimmed.matchAll(/}[^\S\r\n]*(?:\r?\n|$)/g)) {
      try { return JSON.parse(trimmed.slice(0, match.index + 1)) as T; }
      catch { /* A nested or quoted brace can precede the full object. */ }
    }
    throw error;
  }
}

export function createAdapter(options: { requireReceipts?: boolean } = {}): ScenarioAdapter {
  const feedback = new Map<string, string>();
  let priorCompleted = false;
  return {
    id: 'course-natural-collaboration',
    async runStage(context: StageContext) {
      if (context.agents.length !== 4) throw Error('Expected four original teacher roles.');
      const [owner, author, reviewer, delivery] = context.agents.map(a => a.id) as [string, string, string, string];
      const followsSoftware = owner === 'lead' && context.stage.id === 'task-2';
      const retained = followsSoftware && !priorCompleted
        ? context.workspace.list().map(file => file.path).filter(path =>
          /(?:^|\/)(?:index\.html|(?:app|server|main)\.(?:py|js|mjs|ts))$/i.test(path) &&
          /booking|reservation|availability/i.test(context.workspace.read(path)))
        : [];
      if (followsSoftware && !priorCompleted && !retained.length) {
        throw Error('Software Task 2 depends on the Task 1 application; no recognizable booking application entry exists in its snapshot.');
      }
      const execute = async (actor: string, prompt: string) => {
        const memory = feedback.get(actor);
        const planning = /^(Propose concrete|Review the Owner proposal|Set the actual assignments)/.test(prompt);
        const request = [
          prompt,
          options.requireReceipts && !planning ? 'Finish with submit_work as soon as your result is ready. Put the requested answer in its answer field and list your exact artifact paths in paths. The tool ends this work unit. Submit as soon as you have sufficient evidence for this assignment. Avoid unrelated reads or checks. For targeted verification in long files, use find_in_artifact before reading a specific excerpt when available.' : '', 
          retained.length ? `Task 1 did not finish formal submission. Its existing application entry files are ${retained.join(', ')}. Verify and extend the existing application and its records. Preserve the distinction between an existing artifact and a successful Task 1 submission.` : '',
          memory ? `Private feedback from your previous work: ${memory}` : '',
          'Files shared with the team are in the scenario workspace. Use write_artifact for actual deliverables. Use ask_human if a missing answer is essential; state reasonable assumptions for reversible choices.',
          'For research use the bounded source collection under sources/ when present. Cite exact URLs and dates in the work. Keep facts, predictions, and unknowns separate.',
        ].filter(Boolean).join('\n');
        let answer = await context.execute(actor, request);
        const disconnected = answer.error === RESPONSE_STREAM_DISCONNECTED;
        if (!context.signal?.aborted && answer.status === 'failed' &&
            (disconnected || /timed out|fetch failed|Agent produced no text answer|CONTEXT_BUDGET_INSUFFICIENT_BEFORE_HTTP/i.test(answer.error ?? ''))) {
          const recovery = disconnected
            ? 'The prior response stream disconnected. Preserve completed tool checks and continue only unfinished verification. Submit a receipt once ready.'
            : /CONTEXT_BUDGET/.test(answer.error ?? '')
            ? 'The preceding execution exceeded visible context. Use existing workspace files. Inspect only the files essential to unfinished work and return a concise result.'
            : planning
            ? 'Retry of an incomplete read-only decision. Return the concise answer in the required format.'
            : 'Your previous execution was incomplete. Inspect the current workspace and preserve any usable files you already wrote. Complete only unfinished work and submit a concise result.';
          answer = await context.execute(actor, (/CONTEXT_BUDGET/.test(answer.error ?? '') ? prompt + (options.requireReceipts && !planning ? '\nFinish with submit_work and reference exact artifact paths.' : '') : request) + '\n' + recovery);
        }
        if (answer.status !== 'success') throw Error(`${actor}: ${answer.error ?? answer.status}`);
        if (options.requireReceipts && !planning && answer.completedBy !== 'work_unit_service') {
          throw Error(`${actor}: formal work receipt missing`);
        }
        return answer.answer;
      };
      const roles = [author, reviewer, delivery];
      const requirePlan = (raw: string) => {
        const plan = json<Plan>(raw);
        if (!Array.isArray(plan.work) || plan.work.some(item =>
          !item || !roles.includes(item.actor) || typeof item.work !== 'string' || !item.work.trim()) ||
          roles.some(actor => !plan.work.some(item => item.actor === actor))) {
          throw Error('Invalid work assignments for the original teacher roles.');
        }
        return { work: roles.map(actor => ({
          actor, work: plan.work.filter(item => item.actor === actor).map(item => item.work).join('\n'),
        })) };
      };
      const initial = requirePlan(await execute(owner, `Propose concrete assignments, one per original member ${roles.join(', ')}. Keep independent review with ${reviewer}. Assign ${author} primary production and ${delivery} a separate deliverable or integration responsibility. State dependencies in the work text. Return JSON {"work":[{"actor":"role ID","work":"scope"}]}.`));
      const response = await execute(reviewer, `Review the Owner proposal for scope and evidence dependencies. Suggest specific changes or explicitly accept in at most three sentences. Proposal: ${JSON.stringify(initial)}`);
      const confirmed = json<{ choice: 'retain' | 'replace'; work?: Assignment[] }>(await execute(owner,
        `Set the actual assignments. Reply {"choice":"retain"} if the proposed assignments stand. If you change assignments, reply {"choice":"replace","work":[{"actor":"role ID","work":"scope"}]}. Prior plan: ${JSON.stringify(initial)}. Response: ${response}`));
      if (!['retain', 'replace'].includes(confirmed.choice)) throw Error('Invalid assignment confirmation.');
      const plan = confirmed.choice === 'retain' ? initial : requirePlan(JSON.stringify(confirmed));
      const work = (actor: string) => plan.work.find(a => a.actor === actor)!.work;
      let produce = await execute(author, `Execute your confirmed assignment and publish usable work. ${work(author)} If your assignment names a dependency on ${delivery}, call delegate_task with your exact question before investigating it independently, then yield. Otherwise finish your work.`);
      const delegated = produce.match(/^DELEGATE:\s*(.+)$/);
      if (delegated) {
        const handoff = await execute(delivery, `Investigate only this bounded request and return the evidence to the requester. Cite the available source path and offset or line; a working excerpt is sufficient. Defer release work until later. Request: ${delegated[1]}`);
        produce = await execute(author, `Resume your assignment using this returned evidence. Publish the finished work. ${work(author)}\nReturned evidence: ${handoff}`);
      }
      const reviewText = await execute(reviewer, `Independently inspect the primary production artifacts before delivery. Start with the user-visible acceptance criteria in your assignment, locate the implementing sections and check those sections. Avoid paging through unrelated code and documentation. Once there is evidence of a blocking issue, submit that finding and state any checks still outstanding. Return only JSON {"issue":"specific issue or empty string","author":"${author} or ${delivery}","evidence":"actual checks and paths"}. ${work(reviewer)}`);
      const review = json<Check>(reviewText);
      let reviewOutcome = reviewText;
      if (typeof review.issue !== 'string') throw Error('Invalid independent check result.');
      if (review.issue) {
        if (![author, delivery].includes(review.author)) throw Error('Invalid revision author.');
        const revision = await execute(review.author, `Revise your artifact to address this independent finding: ${review.issue}. Write the corrected files and summarize the change.`);
        const recheck = await execute(reviewer, `Recheck the original finding against the revised files. Finding: ${review.issue}\nRevision: ${revision}\nReturn only JSON {"passed":true or false,"evidence":"method, result and affected paths"}.`);
        if (options.requireReceipts && json<{ passed: boolean }>(recheck).passed !== true) {
          throw Error('Independent recheck did not clear the blocking finding.');
        }
        reviewOutcome = recheck;
        feedback.set(review.author, `Finding: ${review.issue}\nRecheck: ${recheck}`);
        feedback.set(reviewer, recheck);
      }
      const beforeIntegration = new Map(context.workspace.list().map(file => [file.path, file.sha256]));
      await execute(delivery, `Produce or integrate your own required deliverables using the independent review. Respect remaining conditions or blocked items. ${work(delivery)}\nIndependent review: ${reviewOutcome}`);
      const integrated = context.workspace.list();
      const reviewedManifest = JSON.stringify(integrated);
      if (options.requireReceipts) {
        const afterIntegration = new Map(integrated.map(file => [file.path, file.sha256]));
        const changed = integrated.filter(file => beforeIntegration.get(file.path) !== file.sha256);
        const removed = [...beforeIntegration.keys()].filter(path => !afterIntegration.has(path));
        const finalCheck = await execute(reviewer, [
          'Independently check final integrated artifact versions and any prior correction. Do not edit.',
          `Actual integration changes: ${JSON.stringify({ changed, removed })}.`,
          `Your earlier review: ${reviewOutcome}`,
          'Check the actual integration files and verify that the prior finding remains resolved. Reuse your earlier evidence for application files with unchanged hashes. Open targeted excerpts for any remaining uncertainty and report it in the receipt.',
          'Return only JSON {"passed":true or false,"evidence":"methods, paths and unresolved findings"}.',
        ].join('\n'));
        if (json<{ passed: boolean }>(finalCheck).passed !== true || reviewedManifest !== JSON.stringify(context.workspace.list())) {
          throw Error('Final integration did not pass independent review on an unchanged version.');
        }
      }
      const answer = await execute(owner, 'Inspect the actual workspace. Deliver the final response, cite shared files, explain how to use the deliverables, and state any unresolved limitations. Report blockers and leave reviewed files unchanged.');
      if (options.requireReceipts && reviewedManifest !== JSON.stringify(context.workspace.list())) {
        throw Error('Owner changed artifacts after independent review.');
      }
      priorCompleted = true;
      feedback.set(owner, answer.slice(0, 3000));
      feedback.set(delivery, `Previous integration scope: ${work(delivery)}`);
      return { answer };
    },
  };
}
