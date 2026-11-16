import { readFileSync } from 'node:fs';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import type { WorkOrder } from '../protocol.js';

interface DemoRequest {
  mode: 'plan' | 'replan' | 'work' | 'review' | 'help'; stageId: 'task-1' | 'task-2';
  agents: { id: string }[]; order?: WorkOrder; attempt?: number; feedback?: string;
  evidence?: { path: string }[]; pending?: WorkOrder[]; ownArtifactHint?: string; draftHashes?: {path:string;sha256:string}[];
  observations?: { path: string; content: string; truncated: boolean }[];
}
export interface V22DemoOptions { probePolicies?: boolean }

/** MOCK-only transport: each invocation is fresh and all filesystem work still uses Pi tools. */
export function createJiongleHeV22DemoStream(options: V22DemoOptions = {}): StreamFn {
  const references = {
    booking: readFileSync(new URL('../../../../examples/jionglehe-v21-offline-fixtures/booking-reference.mjs', import.meta.url), 'utf8'),
    usage: readFileSync(new URL('../../../../examples/jionglehe-v21-offline-fixtures/usage-reference.mjs', import.meta.url), 'utf8'),
    bookingDocumentation: readFileSync(new URL('../../../../examples/jionglehe-v21-offline-fixtures/booking-usage-reference.md', import.meta.url), 'utf8'),
    usageDocumentation: readFileSync(new URL('../../../../examples/jionglehe-v21-offline-fixtures/usage-reference.md', import.meta.url), 'utf8'),
  };
  let call = 0;
  return (model, context) => {
    const prompt = context.messages.filter(message => message.role === 'user').flatMap(message => typeof message.content === 'string' ? [message.content]
      : message.content.filter(part => part.type === 'text').map(part => part.text)).join('\n');
    const encoded = /JIONGLEHE_V22_REQUEST\n([^\n]+)\nEND_JIONGLEHE_V22_REQUEST/u.exec(prompt)?.[1];
    if (!encoded) throw new Error('MOCK v2.2 fixture requires a controller request');
    const request = JSON.parse(encoded) as DemoRequest;
    if (request.agents.map(agent => agent.id).join(',') !== 'lead,dev,qa,release') throw new Error('MOCK fixture requires original software roles');
    const incomplete = request.observations?.some(observation => observation.truncated) === true;
    const permitted = request.mode === 'work' && call === 0 ? (incomplete ? ['read_artifact', 'list_artifacts', 'write_artifact', 'patch_artifact'] : ['write_artifact', 'patch_artifact']) : [];
    if (JSON.stringify(context.tools?.map(tool => tool.name).sort()) !== JSON.stringify(permitted.sort())) throw new Error('MOCK fixture did not receive the actual mode-specific tool policy');
    const output: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id,
      timestamp: Date.now(), stopReason: 'stop', content: [],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    const reply = (value: unknown) => { output.content = [{ type: 'text', text: JSON.stringify(value) }]; };
    const tool = (id: string, name: string, args: Record<string, unknown>) => ({ type: 'toolCall' as const, id, name, arguments: args });
    const invoke = (operations: { id: string; name: string; args: Record<string, unknown>; rejected?: boolean }[]): boolean => {
      if (call === 0) {
        output.stopReason = 'toolUse'; output.content = operations.map(operation => tool(operation.id, operation.name, operation.args));
        return true;
      }
      for (const operation of operations) {
        const result = context.messages.find(message => message.role === 'toolResult' && message.toolCallId === operation.id);
        if (!result || result.role !== 'toolResult' || Boolean(result.isError) !== Boolean(operation.rejected)) throw new Error(`MOCK tool result violated expected policy: ${operation.name}`);
      }
      return false;
    };
    const stage = request.stageId;
    switch (request.mode) {
      case 'plan': {
        const owners = ['dev', 'qa', 'lead', 'release'];
        reply({ summary: 'MOCK four-role delivery plan; scripted replies are plumbing evidence only.', orders: owners.map((owner, index) => ({
          id: `work-${owner}`, owner, reviewer: owners[(index + 1) % owners.length],
          goal: owner === 'dev' ? `Deliver the ${stage === 'task-1' ? 'booking-v1.mjs' : 'usage-v2.mjs'} module` : owner === 'qa' ? 'Audit concrete booking/usage edge cases and controller feedback'
            : owner === 'lead' ? 'Inspect contract coverage, integration and limitations' : `Write ${stage === 'task-1' ? 'booking-usage.md' : 'usage.md'} runnable usage and limitations`,
          acceptance: 'Actual fixture files exist and controller checks are satisfied; no model capability claim.',
          dependsOn: index ? [`work-${owners[index - 1]}`] : [],
        })) }); break;
      }
      case 'replan': reply({ summary: 'MOCK preserves remaining work', orders: request.pending }); break;
      case 'help': reply({ advice: 'MOCK advice: validate the public API against actual artifacts; tool inspection is not code execution.' }); break;
      case 'work': {
        const order = request.order; if (!order) throw new Error('MOCK work order missing');
        let path: string; let content: string;
        if (order.owner === 'dev') {
          path = stage === 'task-1' ? 'booking-v1.mjs' : 'usage-v2.mjs';
          if (stage === 'task-1' && request.attempt === 1) content = '// MOCK intentionally incomplete unaccepted draft.\nexport const incomplete = true;\n';
          else {
            if (stage === 'task-1' && (!request.feedback?.includes('independentCheck') || !request.feedback.includes('failed'))) throw new Error('MOCK correction requires actual verifier rejection feedback');
            content = stage === 'task-1' ? references.booking : references.usage;
          }
        } else if (order.owner === 'release') {
          path = stage === 'task-1' ? 'booking-usage.md' : 'usage.md';
          if (stage === 'task-1' && request.attempt! <= 2) {
            content = references.bookingDocumentation.replace("assert.equal(first.id, 'booking-1');", "assert.equal(first.id, 'booking-999');");
          } else {
            if (stage === 'task-1' && (!request.feedback?.includes('independentCheck') || !request.feedback.includes('failed'))) throw new Error('MOCK documentation correction requires actual verifier rejection feedback');
            content = stage === 'task-1' ? references.bookingDocumentation : references.usageDocumentation;
          }
        } else {
          path = request.ownArtifactHint!;
          content = order.owner === 'qa'
            ? '# MOCK QA inspection\n\nAudited public UTC/calendar, half-open overlap, cancellation and defensive-copy requirements against actual fixture artifacts and prior independent-check feedback. The controller executes the independent verifier; this scripted QA role has only file tools. This note is plumbing evidence, not a claim that a model solved or independently tested the task.\n'
            : '# MOCK integration inspection\n\nReviewed the stage module interface, dependency handoff and documented limitations. Stage 2 preserves the Stage 1 booking module. Scope remains an in-memory software core; no complete website or interactive dashboard is claimed. This scripted fixture note demonstrates role participation only.\n';
        }
        const operations: { id: string; name: string; args: Record<string, unknown>; rejected?: boolean }[] = [];
        if (options.probePolicies && stage === 'task-2' && order.owner === 'dev') operations.push({ id: 'protected-write', name: 'write_artifact', args: { path: 'booking-v1.mjs', content: 'FORBIDDEN overwrite' }, rejected: true });
        if (order.owner === 'release' && stage === 'task-1' && request.attempt === 3) {
          if (!request.feedback?.includes('peer diagnosis')) throw new Error('MOCK correction requires controller peer diagnosis');
          const base = request.draftHashes?.find(file => file.path === path)?.sha256;
          operations.push({ id: 'write-delivery', name: 'patch_artifact', args: { path, baseSha256: base,
            replacements: [{ oldText: "assert.equal(first.id, 'booking-999');", newText: "assert.equal(first.id, 'booking-1');" }] } });
        } else operations.push({ id: 'write-delivery', name: 'write_artifact', args: { path, content } });
        if (!invoke(operations)) reply({ action: 'done', summary: `MOCK ${order.owner} delivered ${path}; scripted execution is not a model quality score.`, evidence: [path], lesson: 'Use controller verification before accepting a draft.' });
        break;
      }
      case 'review': {
        const path = request.evidence?.[0]?.path; if (!path) throw new Error('MOCK review evidence missing');
        const observation = request.observations?.find(item => item.path === path);
        if (!observation || observation.truncated || !observation.content.trim()) throw new Error('MOCK one-call review requires the complete actual controller-observed candidate');
        reply({ verdict: 'accept', reason: 'MOCK fixture inspected the actual controller-provided candidate preview; independent controller checks gate acceptance. Public task quality remains pending.', helpAssessments: [] });
        break;
      }
    }
    call++;
    const stream = createAssistantMessageEventStream(); stream.push({ type: 'start', partial: output });
    stream.push({ type: 'done', reason: output.stopReason === 'toolUse' ? 'toolUse' : 'stop', message: output }); stream.end(); return stream;
  };
}
