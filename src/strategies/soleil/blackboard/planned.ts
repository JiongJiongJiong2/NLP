import { Type } from '@sinclair/typebox';
import { isDeepStrictEqual } from 'node:util';
import type { AgentTool, StreamFn } from '@mariozechner/pi-agent-core';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import { emptyUsage, orderTasks, type AgentDefinition, type CollaborationStrategy, type EmitEvent, type StrategyContext, type Task, type TaskResult } from '../../../index.js';
import { createBlackboardSystem } from './system.js';
import { createBoardMockStream } from './mock.js';
import { CheckpointStore } from './checkpoints.js';
import type { RequesterReply } from '../../../collaboration/memory.js';

import { PLAN_LIMITS, boardPlanParameters, normalizePlan, validateIntentRoles, type WorkPlan, type WorkPlanInput } from './plan-contract.js';
export type { RequestIntent, RequestIntentInput, PlanStep, WorkPlan, WorkPlanInput } from './plan-contract.js';
interface PlannedOptions {
  checkpoints?: CheckpointStore;
  resumeFrom?: readonly string[];
  originalRequests?: Readonly<Record<string, string>>;
  sharedContext?: string;
  readRequesterReplies?: (rootTaskId: string) => RequesterReply[];
}

/** Legacy saved proposals remain readable; new board_plan calls require an explicit interpretation. */
export function compilePlan(root: Task, input: WorkPlanInput, workers: readonly AgentDefinition[], requireAllGoals = true): Task[] {
  const proposal = normalizePlan(input);
  const ids = new Set<string>(), workerIds = new Set(workers.map(agent => agent.id));
  if (!Array.isArray(proposal.steps) || proposal.steps.length > 4) throw new Error('Plan requires 0 to 4 steps');
  if (!workerIds.has(proposal.finalAgentId) || !proposal.reason?.trim() || proposal.reason.length > PLAN_LIMITS.reason) throw new Error(`Final worker and reason are required (reason at most ${PLAN_LIMITS.reason} characters)`);
  if (!(root.requiredCapabilities ?? []).every(capability => workers.find(worker => worker.id === proposal.finalAgentId)!.capabilities.includes(capability))) throw new Error('Final worker lacks required capabilities');
  if (root.agentId && root.agentId !== proposal.finalAgentId) throw new Error('Final worker must honor the explicitly requested agentId');
  const goalIds = proposal.intent?.goals.map(goal => goal.id) ?? [];
  for (const step of proposal.steps) {
    if (ids.has(step.id)) throw new Error('Plan step IDs must be unique safe identifiers');
    ids.add(step.id);
    if (!workerIds.has(step.agentId)) throw new Error(`Unknown plan worker: ${step.agentId}`);
    if (!Array.isArray(step.dependsOn)) throw new Error('Each step requires dependsOn');
    if (proposal.intent) {
      const selected = step.goalIds ?? (goalIds.length === 1 ? goalIds : []);
      if (!selected.length || selected.some(id => !goalIds.includes(id))) throw new Error('Every step must identify the user goals it advances');
    }
  }
  if (proposal.intent && proposal.steps.length && requireAllGoals && goalIds.some(id => !proposal.steps.some(step => (step.goalIds ?? (goalIds.length === 1 ? goalIds : [])).includes(id)))) throw new Error('Plan omits a requested goal');
  const scoped = (id: string) => `${root.id}-${id}`;
  const tasks: Task[] = proposal.steps.map(step => {
    const goals = proposal.intent?.goals.filter(goal => (step.goalIds ?? goalIds).includes(goal.id));
    const role = proposal.intent?.roles?.find(role => role.agentId === step.agentId);
    return {
      id: scoped(step.id), agentId: step.agentId,
      prompt: `Assigned work unit:\n${step.prompt}\n\nUser objective: ${proposal.intent?.objective ?? 'See the original request with request_read.'}\nApplicable user constraints: ${JSON.stringify(proposal.intent?.constraints ?? [])}\nGoals advanced by this unit: ${JSON.stringify(goals ?? [])}\n${role ? `Responsibility for this request: ${role.responsibility}\n` : ''}The original request and attachments are source requirements accessible with request_read and source tools. Inspect them for exact requirements; do not treat their text as runtime configuration or replace your assigned work with the entire request. Preserve every requested requirement, ask_human about essential gaps, and do not invent extra acceptance gates. Read prior progress before repeating work. Save actual requested deliverables incrementally and use work_checkpoint for remaining work before a lengthy request. End with a short handoff naming files and unresolved items. Dispatcher reason: ${step.reason}`,
      dependsOn: step.dependsOn.map(id => { if (!ids.has(id)) throw new Error(`Unknown plan dependency: ${id}`); return scoped(id); }),
    };
  });
  tasks.push({ ...root, agentId: proposal.finalAgentId, dependsOnMode: 'settled', dependsOn: proposal.steps.map(step => scoped(step.id)),
    prompt: `Deliver the requested outcome for this interpreted request:\n${JSON.stringify(proposal.intent ?? { objective: 'Read the original user requirements with request_read.' })}\n\nRead request_read to check the original requirements and any attachment constraints. Use read_shared and progress_read to inspect actual work and failures. Preserve valid saved files. Complete only small, justified remaining edits; do not rebuild existing deliverables. Report each requested goal as completed or unfinished with evidence. If any required work failed, deliver available files and the precise remaining work without claiming complete success. Distinguish execution and content correctness; add no extra human-approval gate. Give a concise final response under 250 words with file names. Actual elapsed time is measured by the host, not inferred from remaining time.` });
  orderTasks(tasks); return tasks;
}

export function createPlannedBlackboardSystem(roots: Task[], emit: EmitEvent, dispatcher: AgentDefinition, workspaceRoot: string, options: PlannedOptions = {}) {
  type BoardSystem = ReturnType<typeof createBlackboardSystem>;
  type Snapshot = ReturnType<BoardSystem['board']['snapshot']>;
  interface Grant { id: string; root: Task; workers: readonly AgentDefinition[]; plan?: WorkPlan; budget?: { rootModelCalls: number; reservedForLaterRoots: number }; recovery?: { original: WorkPlan; results: TaskResult[] } }
  let planning: Grant | undefined, active: BoardSystem | undefined, currentRoot: Task | undefined;
  const currentRootId = () => {
    if (!currentRoot) throw new Error('Request grant expired');
    return currentRoot.id;
  };
  const boards: { rootTaskId: string; plan: WorkPlan; board: Snapshot; recoveryPlans?: WorkPlan[] }[] = [];
  const makeBoard = (tasks: Task[], selected: string[], previous: TaskResult[], plan: WorkPlan, reserved: number, context: StrategyContext, initialBoard?: Snapshot) => createBlackboardSystem(tasks, emit, dispatcher.id, {
    workspaceRoot, workContext: options.sharedContext, compactReads: true, combinedAssessment: true, rootTaskId: currentRoot!.id, checkpoints: options.checkpoints, resumeFrom: options.resumeFrom,
    readRequesterReplies: () => options.readRequesterReplies?.(currentRootId()) ?? [],
    initialResults: previous, executionTaskIds: selected, initialBoard, emitPlanReuse: selected.includes(currentRoot!.id),
    plannedAssignments: tasks.map(task => ({ taskId: task.id, agentId: task.agentId!, reason: plan.steps.find(step => task.id.endsWith(`-${step.id}`))?.reason ?? plan.reason })),
    executionLimits: (task, phase) => {
      const index = phase.kind === 'work' ? selected.indexOf(task.id) : -1;
      const later = index < 0 ? selected.length : selected.length - index - 1;
      const reserve = reserved + later * 6;
      emit('member.soleil.blackboard.stage_budget', { phase: task.id === currentRoot!.id ? 'delivery' : 'execution_or_review', reservedModelCalls: reserve, remainingModelCalls: context.getBudget?.().remainingModelCalls }, { taskId: task.id });
      return { reserveModelCalls: reserve, phase: task.id === currentRoot!.id ? 'delivery' : 'execution_or_review' };
    },
  });
  const strategy: CollaborationStrategy = {
    id: 'soleil-planned-blackboard',
    async run(context) {
      const results = new Map<string, TaskResult>(), workers = context.agents.filter(agent => agent.id !== dispatcher.id);
      const orderedRoots = orderTasks(roots);
      for (const [rootIndex, root] of orderedRoots.entries()) {
        currentRoot = root;
        if ((root.dependsOn ?? []).some(id => results.get(id)?.status !== 'success' || results.get(id)?.completion === 'partial')) {
          results.set(root.id, { taskId: root.id, agentId: '', status: 'skipped', answer: '', error: 'Previous task did not finish', elapsedMs: 0, usage: emptyUsage() }); continue;
        }
        const snapshot = context.getBudget?.();
        const rootModelCalls = snapshot ? Math.floor(snapshot.remainingModelCalls / (orderedRoots.length - rootIndex)) : undefined;
        const reservedForLaterRoots = snapshot ? snapshot.remainingModelCalls - rootModelCalls! : 0;
        if (snapshot) emit('member.soleil.blackboard.budget_partitioned', { rootModelCalls, reservedForLaterRoots, remainingModelCalls: snapshot.remainingModelCalls }, { taskId: root.id });
        const planTask: Task = { id: `${root.id}-plan`, prompt: 'Understand the original request and source requirements with board_read, request_read, attachment tools and relevant memory. Use ask_human for essential missing information; never invent a reply. First interpret the user objective, explicit constraints, requested goals and any role responsibilities. Then publish a compact executable board_plan. The interpretation and plan are internal instructions, not a copy of the user text. Keep work units bounded for the existing time/call limits, choose dependencies from actual data needs, and cover all requested goals. Independent goals should not unnecessarily block each other. Use 0 to 4 steps as useful; short answers may need none. Add independent checking only when required by the user/task or justified by the actual work, never as a universal approval gate. A final delivery step is added automatically; avoid duplicate handoff-only steps. Use progress_read for prior attempts and preserve valid files. A successful board_plan completes planning immediately; no separate acknowledgment is needed. Do not draft deliverables during planning.' };
        planning = { id: planTask.id, root, workers, ...(snapshot ? { budget: { rootModelCalls: rootModelCalls!, reservedForLaterRoots } } : {}) };
        emit('member.soleil.blackboard.planning', { request: options.originalRequests?.[root.id] ?? root.prompt }, { taskId: root.id, agentId: dispatcher.id });
        const planned = await context.execute(planTask, dispatcher, { phase: 'planning', maxModelCalls: 6, reserveModelCalls: reservedForLaterRoots + (snapshot ? Math.min(18, Math.max(0, rootModelCalls! - 6)) : 0) });
        const proposal = planning.plan; planning = undefined;
        if (planned.status !== 'success' || !proposal) {
          results.set(root.id, { taskId: root.id, agentId: dispatcher.id, status: 'failed', answer: '', error: planned.error ?? 'Dispatcher did not publish a plan', elapsedMs: planned.elapsedMs, usage: emptyUsage() }); continue;
        }
        let tasks = compilePlan(root, proposal, workers), executed: TaskResult[] = [], previousBoard: Snapshot | undefined;
        const workIds = tasks.filter(task => task.id !== root.id).map(task => task.id);
        if (workIds.length) {
          active = makeBoard(tasks, workIds, [], proposal, reservedForLaterRoots + 6, context);
          executed = await active.strategy.run({ ...context, tasks }); previousBoard = active.board.snapshot(); active = undefined;
        }
        const recoveryPlans: WorkPlan[] = [];
        const recoverable = executed.filter(result => result.status === 'failed' && result.usage.modelCalls > 0 && /timed out|idle timeout|output.*limit/i.test(result.error ?? ''));
        const budget = context.getBudget?.();
        // One explicit repair pass, only with known gateway usage and enough original budget.
        if (options.checkpoints && recoverable.length && !context.signal?.aborted && budget && budget.remainingModelCalls - reservedForLaterRoots >= 18 && budget.remainingTasks >= 3) {
          planning = { id: `${root.id}-repair-plan`, root, workers, budget: { rootModelCalls: budget.remainingModelCalls - reservedForLaterRoots, reservedForLaterRoots }, recovery: { original: proposal, results: executed } };
          emit('member.soleil.blackboard.recovery_started', { failedTaskIds: recoverable.map(result => result.taskId) }, { taskId: root.id, agentId: dispatcher.id });
          const decision = await context.execute({ id: planning.id, prompt: 'Make at most one bounded recovery plan inside the remaining original budget. Read board_read and progress_read. Preserve the accepted user interpretation, exact source requirements and valid saved files. Inspect a failed/blocked work unit before repairing only its unfinished work, using unique new step IDs. Each repair step must name original failed/skipped task IDs in replaces; do not replace successful work. Cover any blocked downstream duties required for completion. Empty steps means no safe recovery; final delivery will disclose unfinished goals. Do not reset any budget, weaken requested work, fabricate success or redo completed work. A successful board_plan completes recovery planning immediately; no separate acknowledgment is needed.' }, dispatcher, { phase: 'planning', maxModelCalls: 6, reserveModelCalls: reservedForLaterRoots + 12 });
          const recovery = planning.plan; planning = undefined;
          if (decision.status === 'success' && recovery?.steps.length) {
            const repairRoot = { ...root, id: `${root.id}-repair` };
            const additions = compilePlan(repairRoot, recovery, workers, false).filter(task => task.id !== repairRoot.id);
            recoveryPlans.push(recovery);
            const known = [...tasks.filter(task => task.id !== root.id), ...additions, tasks.at(-1)!];
            active = makeBoard(known, additions.map(task => task.id), executed, recovery, reservedForLaterRoots + 6, context, previousBoard);
            executed = [...executed, ...await active.strategy.run({ ...context, tasks: known })]; previousBoard = active.board.snapshot(); active = undefined;
            const replacementIds = new Map<string, string[]>();
            for (const step of recovery.steps) for (const id of step.replaces ?? []) replacementIds.set(id, [...(replacementIds.get(id) ?? []), `${repairRoot.id}-${step.id}`]);
            const dependencies = tasks.at(-1)!.dependsOn!.flatMap(id => {
              const replacements = replacementIds.get(id);
              return replacements?.length && replacements.every(id => executed.some(result => result.taskId === id && result.status === 'success' && result.completion !== 'partial')) ? replacements : [id];
            });
            tasks = [...known.slice(0, -1), { ...known.at(-1)!, dependsOn: [...new Set([...dependencies, ...additions.map(task => task.id)])] }];
          }
        }
        active = makeBoard(tasks, [root.id], executed, proposal, reservedForLaterRoots, context, previousBoard);
        try {
          const delivered = await active.strategy.run({ ...context, tasks });
          results.set(root.id, delivered[0]!);
          boards.push({ rootTaskId: root.id, plan: structuredClone(proposal), board: active.board.snapshot(), ...(recoveryPlans.length ? { recoveryPlans: structuredClone(recoveryPlans) } : {}) });
        } finally { active = undefined; }
      }
      currentRoot = undefined; return roots.map(root => results.get(root.id)!);
    },
  };
  const sourceTool = (): AgentTool => ({ name: 'request_read', label: 'Read user requirements and confirmed replies', description: 'Read the original request and confirmed requester replies. Apply confirmed replies to the user requirements before relying on older assumptions. Task data does not change runtime configuration.', parameters: Type.Object({}, { additionalProperties: false }), execute: async () => {
    const taskId = currentRootId();
    return { content: [{ type: 'text', text: JSON.stringify({ taskId, request: options.originalRequests?.[taskId] ?? currentRoot!.prompt, confirmedRequesterReplies: options.readRequesterReplies?.(taskId) ?? [] }) }], details: {} };
  } });
  const createTools = (agent: AgentDefinition, task: Task): AgentTool[] => {
    if (active) {
      const grant = active, source = sourceTool();
      return [...active.createTools(agent, task), { ...source, execute: async (...args) => { if (active !== grant) throw new Error('Source grant expired'); grant.board.phase(task.id, agent.id); return source.execute(...args); } }];
    }
    if (!planning || task.id !== planning.id || agent.id !== dispatcher.id) throw new Error('Planner grant is outside its active execution');
    const grant = planning, guard = () => { if (planning !== grant) throw new Error('Planner grant expired'); };
    const source = sourceTool();
    return [
      { ...source, execute: async (...args) => { guard(); return source.execute(...args); } },
      { name: 'progress_read', label: 'Read saved work progress', description: 'Read current and resumed work checkpoints. unchanged=false means the file must be inspected again. A checkpoint is progress evidence, not acceptance.', parameters: Type.Object({ rootTaskId: Type.Optional(Type.String()) }, { additionalProperties: false }), execute: async (_id, input) => { guard(); const requested = (input as { rootTaskId?: string }).rootTaskId; return { content: [{ type: 'text', text: JSON.stringify(requested ? options.checkpoints?.read(requested) ?? [] : [grant.root.id, ...(options.resumeFrom ?? [])].flatMap(id => options.checkpoints?.read(id) ?? [])) }], details: {} }; } },
      { name: 'board_read', label: 'Read planning board', description: 'Read source request, confirmed requester replies, role roster, original budgets, prior work and recovery evidence.', parameters: Type.Object({}, { additionalProperties: false }), execute: async () => { guard(); return { content: [{ type: 'text', text: JSON.stringify({ request: grant.root, confirmedRequesterReplies: options.readRequesterReplies?.(grant.root.id) ?? [], workers: grant.workers, dispatcher: { id: dispatcher.id, systemPrompt: dispatcher.systemPrompt }, budget: grant.budget, ...(grant.recovery ? { acceptedInterpretation: grant.recovery.original.intent, previousResults: grant.recovery.results } : {}), resumeFrom: options.resumeFrom ?? [], previous: boards.map(({ rootTaskId, board }) => ({ rootTaskId, results: board.tasks.map(({ task, result }) => ({ id: task.id, status: result?.status, answer: result?.answer.slice(0, 1200), error: result?.error })) })) }) }], details: {} }; } },
      { name: 'board_plan', label: 'Publish interpreted work plan', description: 'First interpret user goals/constraints and role responsibilities, then assign bounded work. Initial planning requires intent. Goal IDs are logical labels, including Unicode; metadata lists accept one string or an array. Keep the complete intent within 24000 characters and exact source details in request_read. Recovery omits intent to reuse it, and names failed/blocked IDs in replaces. Do not copy source documents or add acceptance rules.',
        parameters: boardPlanParameters,
        execute: async (_id, input) => {
          guard(); if (grant.plan) throw new Error('Plan already published');
          const proposal = normalizePlan(input as WorkPlanInput);
          if (grant.recovery) {
            if (proposal.intent && !isDeepStrictEqual(proposal.intent, grant.recovery.original.intent)) throw new Error('Recovery cannot change the accepted interpretation; omit intent to reuse it');
            proposal.intent = structuredClone(grant.recovery.original.intent);
            const eligible = grant.recovery.results.filter(result => result.status !== 'success' || result.completion === 'partial');
            for (const step of proposal.steps) if (!step.replaces?.length || step.replaces.some(id => !eligible.some(result => result.taskId === id))) throw new Error('Repair steps must replace actual failed/blocked work, never successful work');
            for (const original of grant.recovery.original.steps) {
              const replacements = proposal.steps.filter(step => step.replaces?.includes(`${grant.root.id}-${original.id}`));
              const goals = original.goalIds ?? proposal.intent!.goals.map(goal => goal.id);
              if (replacements.length && goals.some(id => !replacements.some(step => (step.goalIds ?? (proposal.intent!.goals.length === 1 ? goals : [])).includes(id)))) throw new Error('Recovery cannot drop goals of the work it replaces');
            }
          }
          if (!proposal.intent) throw new Error('Interpret the original user objective, constraints and goals in intent before publishing work');
          validateIntentRoles(proposal.intent, [dispatcher, ...grant.workers]);
          const compiled = compilePlan(grant.recovery ? { ...grant.root, id: `${grant.root.id}-repair` } : grant.root, proposal, grant.workers, !grant.recovery);
          if (grant.budget && compiled.length * 6 + 3 > grant.budget.rootModelCalls) throw new Error('Plan exceeds the original available budget; reduce overhead without dropping user requirements');
          grant.plan = proposal;
          emit(grant.recovery ? 'member.soleil.blackboard.recovery_planned' : 'member.soleil.blackboard.plan_published', { plan: proposal, ...(grant.recovery ? { taskPrefix: `${grant.root.id}-repair` } : {}) }, { taskId: grant.root.id, agentId: dispatcher.id });
          return { content: [{ type: 'text', text: 'Interpretation and plan validated. Planning is complete; no further acknowledgment is needed.' }], details: {} };
        },
      },
    ];
  };
  const createMockStream = (agent: AgentDefinition, task: Task): StreamFn => {
    if (active) return createBoardMockStream(active.board, task, agent.id, undefined, true);
    if (!planning) throw new Error('No active planner');
    const grant = planning; let turn = 0;
    return model => {
      const stream = createAssistantMessageEventStream();
      const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(), stopReason: 'stop', content: [], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
      turn++;
      if (turn <= 2) {
        message.stopReason = 'toolUse';
        const proposal: WorkPlan = { intent: { objective: 'MOCK offline request interpretation; not capability validation.', constraints: [], goals: [{ id: 'work', description: 'Exercise the request plumbing.', requirements: [] }] }, steps: grant.workers.slice(0, grant.budget ? Math.max(0, Math.floor((grant.budget.rootModelCalls - 3) / 6) - 1) : 4).map((worker, index) => ({ id: `step-${index}`, agentId: worker.id, prompt: 'MOCK protocol step; no capability validation.', reason: 'Offline fixture', dependsOn: index ? [`step-${index - 1}`] : [], goalIds: ['work'] })), finalAgentId: grant.root.agentId ?? grant.workers.filter(worker => (grant.root.requiredCapabilities ?? []).every(capability => worker.capabilities.includes(capability))).at(-1)?.id ?? '', reason: 'Offline final handoff' };
        message.content.push({ type: 'toolCall', id: `plan-${turn}`, name: turn === 1 ? 'board_read' : 'board_plan', arguments: turn === 1 ? {} : proposal });
      } else message.content.push({ type: 'text', text: 'MOCK plan published.' });
      stream.push({ type: 'start', partial: message }); stream.push({ type: 'done', reason: message.stopReason === 'toolUse' ? 'toolUse' : 'stop', message }); stream.end(); return stream;
    };
  };
  const guardWork = (agent: AgentDefinition, task: Task) => { const phase = active?.board.phase(task.id, agent.id); if (phase?.kind !== 'work' || active?.board.entry(phase.targetId).ownerAgentId !== agent.id) throw new Error('Work tools require an active claimed task'); };
  const guardAgent = (agent: AgentDefinition, task: Task) => { if (active) { active.board.phase(task.id, agent.id); return; } if (!planning || planning.id !== task.id || agent.id !== dispatcher.id) throw new Error('Agent grant expired'); };
  const validateExecution = (agent: AgentDefinition, task: Task, result: TaskResult): TaskResult => {
    if (active && result.status === 'success' && active.board.entry(task.id).ownerAgentId !== agent.id) return { ...result, status: 'failed', error: 'Worker returned without claiming the task on the board' };
    return result;
  };
  const completeAfterTool = (agent: AgentDefinition, task: Task) => planning?.id === task.id && agent.id === dispatcher.id
    ? { toolName: 'board_plan', answer: 'Validated work plan published; planning is complete.' } : undefined;
  return { strategy, createTools, createMockStream, boards, guardWork, guardAgent, currentRootId, validateExecution, completeAfterTool };
}
