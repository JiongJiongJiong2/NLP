import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { runHandoffBatch, assertHandoffRuntime } from './batch.js';
import { verifyHandoffPlan } from './plan.js';
import { HandoffRequestGate } from './request-gate.js';
/** Resumes only a terminal sealed scope; does not rerun the prefix or refund it. */
export async function continueHandoff(options: Omit<Parameters<typeof runHandoffBatch>[0], 'sharedGate' | 'taskLimit' | 'taskOffset'> & { ledgerPath: string; sealPath: string }) {
 verifyHandoffPlan(options.plan); assertHandoffRuntime(options.plan, options.config);
 if (options.split === 'smoke') throw Error('CONTINUATION_CANNOT_REPLAY_SMOKE');
 mkdirSync(options.directory, { recursive: true });
 const gate = new HandoffRequestGate(options.ledgerPath, options.authorization, options.plan.planHash, options.sealPath);
 try {
  return await runHandoffBatch({ ...options, sharedGate: gate, taskOffset: options.split === 'development' ? 2 : 0 });
 } finally { gate.seal(join(options.directory, 'requests.seal.json')); }
}
