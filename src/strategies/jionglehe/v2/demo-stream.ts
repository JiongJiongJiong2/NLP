import type { StreamFn } from '@mariozechner/pi-agent-core';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import type { ArtifactFile } from '../../../scenarios/workspace.js';
import type { WorkOrder } from '../protocol.js';

interface DemoRequest {
  mode: 'plan' | 'work' | 'help' | 'review' | 'replan';
  stageId: string;
  agents: { id: string }[];
  flags: { dynamicPlan: boolean; scopedContext: boolean; cooperationRouting: boolean; useMemory: boolean };
  order?: WorkOrder;
  attempt?: number;
  pending?: WorkOrder[];
  evidence?: ArtifactFile[];
  assistance?: { helper: string }[];
}

/** One fresh stream per PiRuntime invocation; all tools still execute in shared Pi. */
export function createJiongleHeV2DemoStream(): StreamFn {
  let call = 0;
  return (model, context) => {
    const prompt = context.messages.filter(message => message.role === 'user')
      .flatMap(message => typeof message.content === 'string' ? [message.content]
        : message.content.filter(part => part.type === 'text').map(part => part.text)).join('\n');
    const encoded = /JIONGLEHE_V2_REQUEST\n([^\n]+)\nEND_JIONGLEHE_V2_REQUEST/u.exec(prompt)?.[1];
    if (!encoded) throw new Error('MOCK fixture requires a JiongleHe v2 request');
    const request = JSON.parse(encoded) as DemoRequest;
    const ids = request.agents.map(agent => agent.id);
    if (ids.length !== 4) throw new Error('MOCK fixture requires the four original roles');
    const output: AssistantMessage = {
      role: 'assistant', api: model.api, provider: model.provider, model: model.id,
      timestamp: Date.now(), stopReason: 'stop', content: [],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    };
    const reply = (value: unknown) => { output.content = [{ type: 'text', text: JSON.stringify(value) }]; };
    const tool = (name: 'write_artifact' | 'read_artifact', args: Record<string, string>): boolean => {
      const toolId = `jionglehe-v2-demo-${name}`;
      if (call === 0) {
        output.stopReason = 'toolUse';
        output.content = [{ type: 'toolCall', id: toolId, name, arguments: args }];
        return true;
      }
      const result = context.messages.filter(message => message.role === 'toolResult' && message.toolCallId === toolId).at(-1);
      if (!result || result.role !== 'toolResult' || result.isError) throw new Error(`MOCK fixture ${name} did not succeed`);
      return false;
    };
    const order = request.order;
    switch (request.mode) {
      case 'plan':
        reply({
          summary: 'MOCK plumbing plan: four original owners, versioned artifacts and peer review; no real task implementation.',
          orders: ids.map((owner, index) => ({
            id: `work-${index + 1}`, owner, reviewer: ids[(index + 1) % ids.length]!,
            goal: ['Inspect booking records', 'Prepare booking data changes', 'Inspect cancellation evidence', 'Prepare release handoff'][index]!,
            acceptance: 'An explicitly MOCK artifact can be read; independent task quality remains pending.',
            dependsOn: index === 0 ? [] : [`work-${index}`],
          })),
        });
        break;
      case 'replan': {
        if (!request.pending) throw new Error('MOCK replan requires the complete pending graph');
        const orders = structuredClone(request.pending);
        const blocked = orders.find(candidate => candidate.id === 'work-2');
        if (!blocked) throw new Error('MOCK replan requires pending work-2');
        blocked.dependsOn = ['work-5'];
        blocked.reviewer = ids[3]!;
        orders.push({ id: 'work-5', owner: ids[2]!, reviewer: ids[0]!,
          goal: 'Prepare booking evidence before data changes',
          acceptance: 'A labelled MOCK prerequisite file exists; no task correctness is inferred.', dependsOn: ['work-1'] });
        reply({ summary: 'MOCK finding adds evidence preparation before work-2 and changes its reviewer; accepted work is preserved.', orders });
        break;
      }
      case 'help':
        reply({ advice: 'MOCK timestamp advice: normalize fixture booking timestamps to UTC before comparing intervals. No production parser or task correctness is validated.' });
        break;
      case 'work': {
        if (!order) throw new Error('MOCK work requires an order');
        if (order.id === 'work-1' && request.attempt === 1) {
          reply({ action: 'help', summary: 'MOCK fixture requests booking timestamp advice while preserving the original work goal.',
            evidence: [], to: request.stageId === 'task-1' ? ids[3]! : 'auto',
            question: 'How should fixture booking timestamp boundaries be interpreted?' });
        } else if (request.stageId === 'task-1' && order.id === 'work-2' && request.attempt === 1 && request.flags.dynamicPlan) {
          reply({ action: 'replan', summary: 'MOCK finding: evidence preparation must precede booking data changes.', evidence: [],
            reason: 'Exercise one bounded pending-graph replacement without modifying accepted work.' });
        } else if (request.stageId === 'task-1' && order.id === 'work-3' && request.attempt === 1 && request.flags.scopedContext) {
          reply({ action: 'context', summary: 'MOCK fixture requests cancellation source context before producing its labelled artifact.',
            evidence: [], query: 'cancellations' });
        } else {
          const path = `deliverables/${request.stageId}/${order.id}-v${request.attempt}.md`;
          if (!tool('write_artifact', { path, content: [
            '# MOCK v2 plumbing fixture',
            `Stage: ${request.stageId}; work order: ${order.id}; owner: ${order.owner}; attempt: ${request.attempt}.`,
            order.id === 'work-1' ? 'MOCK advice applied: interpret fixture booking timestamps as UTC before comparing intervals.'
              : 'MOCK fixture artifact exercises the current graph and allocated context.',
            'This file only exercises real Pi tool calls and scenario plumbing; it does not implement the teacher task.',
            'Peer acceptance and help usefulness are scripted fixture judgments. Independent task quality remains pending.',
          ].join('\n\n') + '\n' })) {
            reply({ action: 'done', summary: `MOCK versioned artifact written for ${order.id}; no task correctness validated.`, evidence: [path],
              lesson: 'MOCK evidence and prior peer assessments require fresh applicability checks; independent quality remains pending.' });
          }
        }
        break;
      }
      case 'review': {
        const path = request.evidence?.[0]?.path;
        if (!order || !path) throw new Error('MOCK review requires the exact candidate evidence path');
        if (!tool('read_artifact', { path })) {
          reply({ verdict: 'accept',
            reason: 'MOCK fixture read the exact candidate artifact; acceptance verifies plumbing only. Independent task quality remains pending.',
            helpAssessments: (request.assistance ?? []).filter(help => help.helper !== order.reviewer).map(help => ({
              helper: help.helper, outcome: 'useful',
              reason: 'MOCK candidate records the suggested UTC timestamp convention; this scripted peer judgment does not validate task correctness.',
            })),
          });
        }
        break;
      }
      default: throw new Error('Unsupported MOCK JiongleHe v2 fixture mode');
    }
    call += 1;
    const stream = createAssistantMessageEventStream();
    stream.push({ type: 'start', partial: output });
    stream.push({ type: 'done', reason: output.stopReason === 'toolUse' ? 'toolUse' : 'stop', message: output });
    stream.end();
    return stream;
  };
}
