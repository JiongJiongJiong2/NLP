import type { RunConfig, EmitEvent } from '../../../core/contracts.js';
import { runExperiment } from '../../../core/runner.js';
import type { PiRuntimeOptions } from '../../../runtime/pi-runtime.js';
import { DocumentDelivery, documentHash } from './delivery.js';
import { EvidenceStore } from './evidence-store.js';
import { HandoffSources, type HandoffSource } from './sources.js';
import { HandoffRuntime } from './runtime.js';
import { handoffStrategy, type HandoffState } from './strategy.js';
import { completeWireUsage } from '../performance-pipeline/usage.js';
import type { RequestGate } from '../performance-pipeline/request-gate.js';

export interface HandoffRunOptions {
  id: string; request: string; constraints?: string; sources: HandoffSource[];
  method: 'S' | 'B' | 'R'; directory: string; config: RunConfig;
  emit: EmitEvent; signal?: AbortSignal; requestGate?: RequestGate;
  runtimeOptions?: Pick<PiRuntimeOptions, 'createMockStream' | 'onWireRequest'>;
}
export async function runHandoff(options: HandoffRunOptions) {
  const started = performance.now();
  if (options.config.runtime.provider !== 'mock' && !options.requestGate) throw Error('HANDOFF_LIVE_REQUEST_GATE_REQUIRED');
  const controller = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
  let serviceStop: string | null = null;
  const timeline: { type: string; elapsedMs: number; taskId?: string; actor?: string }[] = [];
  let httpAttempts = 0;
  const wireUsage: boolean[] = [];
  const emit: EmitEvent = (type, data, scope) => {
    if (type === 'pi.http_request.started') httpAttempts++;
    if (type === 'pi.wire_response') {
      const complete = completeWireUsage(data); wireUsage.push(complete);
      if (options.config.runtime.provider !== 'mock' && !complete && ['stop', 'toolUse'].includes(String(data.stopReason))) {
        serviceStop = 'metering_unavailable'; controller.abort(Error(serviceStop));
      }
    }
    if (type === 'pi.deployment_error' || type === 'pi.http_response' && [401, 403].includes(Number(data.status))) {
      serviceStop = 'service_auth_or_deployment'; controller.abort(Error(serviceStop));
    }
    if (type.startsWith('task.') || type.startsWith('pi.http_') || type.startsWith('member.bounty.handoff.'))
      timeline.push({ type, elapsedMs: performance.now() - started, taskId: scope?.taskId, actor: scope?.agentId });
    options.emit(type, data, scope);
  };
  const sources = new HandoffSources(options.sources);
  const inputHash = documentHash(JSON.stringify({ id: options.id, request: options.request, constraints: options.constraints ?? '', sources: sources.index() }));
  const delivery = new DocumentDelivery(options.id, options.directory, inputHash);
  const evidence = new EvidenceStore(options.id, new Set(options.sources.map(s => s.id)));
  const state: HandoffState = { request: options.request, constraints: options.constraints ?? '', sourceIndex: sources.index(),
    repairs: new Map(), delivery, evidence };
  const runtime = new HandoffRuntime(options.config.runtime, state,
    (actor, task, context) => sources.tools(actor, task.id, context.budget!), options.runtimeOptions, options.requestGate,
    (actor, sourceId) => sources.hasRead(actor, sourceId));
  const agents = ['owner', 'researcher', 'verifier'].map(id => ({ id, systemPrompt: '', capabilities: ['documents'] }));
  const deadlineTimer = setTimeout(() => controller.abort(Error('HANDOFF_ROOT_DEADLINE')), Math.max(1, 600000 - (performance.now() - started)));
  let report;
  try { report = await runExperiment({ ...options.config, agents, maxTasks: Math.min(options.config.maxTasks, 8), maxModelCalls: Math.min(options.config.maxModelCalls, 24) }, [{ id: options.id, prompt: options.request, agentId: 'owner', outputKind: 'artifact' }],
    runtime, emit, { strategy: handoffStrategy(options.method, state), signal,
      artifacts: delivery, workUnits: runtime.units, maxInFlight: 2, reserveModelCalls: 0,
      resources: { deadline: started + 600000, maxTools: 120 } });
  } finally { clearTimeout(deadlineTimer); }
  const packets = evidence.project('full');
  const methodCompliant = options.method === 'S' || !!state.plan && ['researcher', 'verifier'].every(actor => packets.some(p => p.actor === actor));
  return { version: 'document-handoff-v1', kind: options.config.runtime.provider === 'mock' ? 'scripted-engineering-fixture' : 'model-execution-unreviewed',
    method: options.method, inputHash, report, plan: state.plan ?? null, packets, reads: evidence.reads, sourceAccesses: sources.accesses,
    repairs: [...state.repairs], finalProvenance: state.finalProvenance ?? null, codeObservations: state.codeObservations ?? [], methodCompliant, artifactSubmitted: !!report.results[0]?.artifact,
    serviceStop, httpAttempts, usageCompleteness: options.config.runtime.provider === 'mock' ? 'synthetic' : httpAttempts > 0 && wireUsage.length === httpAttempts && wireUsage.every(Boolean) ? 'complete' : 'unavailable',
    timeline, semanticAcceptance: 'not_run', elapsedMs: performance.now() - started };
}
