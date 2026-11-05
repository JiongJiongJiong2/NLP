import { createHash } from 'node:crypto';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Value } from '@sinclair/typebox/value';
import type { ValueError } from '@sinclair/typebox/errors';
import { validateToolArguments } from '@mariozechner/pi-ai';
import { isDeepStrictEqual } from 'node:util';

export const toolRecoveryDefaults = { version: 'tool-recovery-v1', hintAfter: 2, stopAfter: 3, recentLimit: 8 };
export type ToolRecoveryConfig = typeof toolRecoveryDefaults;
export interface ToolDiagnostic {
  taskId: string; workUnitId: string; actor: string; logicalCall: number; toolCallId: string; toolName: string;
  stage: 'wire' | 'schema' | 'budget' | 'execution' | 'completed'; code: string;
  arguments: { bytes: number | null; sha256: string | null; fields: string[] };
  paths: string[]; missingFields: string[]; version: string | null; message: string;
  jsonComplete: boolean | null; schemaValid: boolean | null; budgetAuthorized: boolean;
  executed: boolean; fileChanged: boolean; repeatCount: number;
}
export function schemaDiagnostic(tool: AgentTool, args: unknown) {
  // Pi may coerce a clone. Our raw argument binding deliberately accepts no coercion.
  let errors:ValueError[]=[];
  try {errors=[...Value.Errors(tool.parameters,args)];}catch {/* SDK validation remains authoritative for extension schemas/formats. */}
  const leaves=(error:ValueError):ValueError[]=>error.errors?.length?error.errors.flatMap(branch=>[...branch].flatMap(leaves)):[error];
  errors=errors.flatMap(leaves);
  let sdkValid=true;
  try { sdkValid=isDeepStrictEqual(validateToolArguments(tool,{type:'toolCall',id:'preflight',name:tool.name,arguments:args as Record<string,unknown>}),args); }
  catch { sdkValid=false; }
  const fields = args && typeof args === 'object' && !Array.isArray(args) ? Object.keys(args) : [];
  return { valid: sdkValid, paths: sdkValid?[]:[...new Set(errors.length?errors.map(e => e.path || '/'):[ '/schema' ])].sort(),
    missingFields: sdkValid?[]:((tool.parameters.required ?? []) as string[]).filter(k => !fields.includes(k)).sort() };
}
export function argumentSummary(args: unknown) {
  const raw = JSON.stringify(args) ?? 'undefined';
  return { bytes: Buffer.byteLength(raw), sha256: createHash('sha256').update(raw).digest('hex'),
    fields: args && typeof args === 'object' && !Array.isArray(args) ? Object.keys(args).slice(0, 32).sort() : [] };
}
export function executionCode(error: string) {
  if (/cancel|abort/i.test(error)) return 'TOOL_CANCELLED';
  if (/stale.*hash|hash.*stale/i.test(error)) return 'STALE_BASE_HASH';
  if (/Operation ID reused/i.test(error)) return 'OPERATION_ID_CONFLICT';
  if (/budget|deadline/i.test(error)) return 'TOOL_BUDGET_DENIED';
  return 'TOOL_EXECUTION_ERROR';
}
const invalid = new Set(['WIRE_ARGUMENTS_INVALID','TOOL_SCHEMA_INVALID','TOOL_UNKNOWN','STALE_BASE_HASH','OPERATION_ID_CONFLICT']);
/** Per-work-unit failures. Reads do not clear failures; an actual changed version does. */
export class ToolDiagnostics {
  readonly recent: ToolDiagnostic[] = [];
  private readonly seen = new Map<string, ToolDiagnostic>();
  private readonly streaks = new Map<string, number>();
  private pendingHint = false;
  exhausted = false;
  constructor(readonly config: ToolRecoveryConfig = toolRecoveryDefaults) {
    if (![config.hintAfter,config.stopAfter,config.recentLimit].every(Number.isSafeInteger) || config.hintAfter<1 || config.stopAfter<=config.hintAfter || config.recentLimit<1 || config.recentLimit>32) throw new Error('Invalid tool recovery thresholds');
  }
  has(d: ToolDiagnostic) { return this.seen.has(`${d.logicalCall}:${d.toolCallId}`); }
  record(diagnostic: ToolDiagnostic) {
    const id = `${diagnostic.logicalCall}:${diagnostic.toolCallId}`;
    if (this.seen.has(id)) return this.seen.get(id)!;
    if (invalid.has(diagnostic.code)) {
      const key = JSON.stringify([diagnostic.toolName,diagnostic.code,diagnostic.paths.filter(p=>p!=='/operationId'),diagnostic.missingFields.filter(p=>p!=='operationId'),diagnostic.version]);
      diagnostic.repeatCount = (this.streaks.get(key) ?? 0) + 1; this.streaks.set(key, diagnostic.repeatCount);
      if(diagnostic.repeatCount===this.config.hintAfter)this.pendingHint=true;
      if (diagnostic.repeatCount >= this.config.stopAfter) this.exhausted = true;
    }
    this.seen.set(id,diagnostic); this.recent.push(diagnostic);
    if (this.recent.length>this.config.recentLimit) this.recent.shift();
    if (diagnostic.fileChanged) {this.streaks.clear();this.pendingHint=false;}
    return diagnostic;
  }
  feedback() {
    const hint=this.pendingHint;this.pendingHint=false;
    return { version: this.config.version, recentDiagnostics: this.recent,
      recoveryHint: hint ?
        'Correct the listed fields using the current artifact hash. Use get_state if needed and short complete edits. Reads and changed operation IDs do not repair invalid arguments. One further repeat ends this work unit; no automatic restart or help request.' : null,
      thresholds: this.config, exhausted: this.exhausted };
  }
}
