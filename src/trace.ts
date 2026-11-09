import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { EmitEvent, TraceEvent } from './core/contracts.js';

export function redact(value: unknown, secrets: readonly string[] = []): unknown {
  if (typeof value === 'string') {
    let result = value;
    for (const secret of secrets.filter(Boolean)) result = result.split(secret).join('[REDACTED]');
    // A public title such as "Bearer Token Usage" is not a credential.
    // Unknown bearer values require an explicit Authorization header context;
    // configured secrets above and structured sensitive keys below still mask
    // credentials regardless of their surrounding text.
    return result.replace(/(\b(?:proxy-)?authorization(?:\\?["'])?\s*:\s*(?:\\?["'])?\s*Bearer[ \t]+)[^\\\s"']+/gi, '$1[REDACTED]');
  }
  if (Array.isArray(value)) return value.map((item) => redact(item, secrets));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, /^(api[_-]?key|authorization|password|secret|access[_-]?token)$/i.test(key) ? '[REDACTED]' : redact(item, secrets)]));
  }
  return value;
}

/** Append events synchronously so a failed run still has an inspectable trace. */
export class TraceRecorder {
  readonly directory: string;
  readonly path: string;
  private sequence = 0;

  constructor(readonly runId: string, outputDir: string, private readonly secrets: readonly string[] = []) {
    this.directory = resolve(outputDir, runId);
    mkdirSync(this.directory, { recursive: true });
    this.path = resolve(this.directory, 'events.jsonl');
    writeFileSync(this.path, '', { flag: 'wx' });
  }

  readonly emit: EmitEvent = (type, data, scope = {}) => {
    const event: TraceEvent = {
      schemaVersion: 1, runId: this.runId, sequence: ++this.sequence,
      timestamp: new Date().toISOString(), type, ...scope,
      data: redact(data, this.secrets) as Record<string, unknown>,
    };
    appendFileSync(this.path, `${JSON.stringify(event)}\n`, 'utf8');
  };

  writeJson(name: 'report.json' | 'config.json' | 'tasks.json', value: unknown): void {
    writeFileSync(resolve(this.directory, name), `${JSON.stringify(redact(value, this.secrets), null, 2)}\n`, 'utf8');
  }
}

export function readTrace(path: string): TraceEvent[] {
  const lines = readFileSync(path, 'utf8').split(/\r?\n/).filter((line) => line.trim());
  if (lines.length === 0) throw new Error('Trace is empty');
  let runId: string | undefined;
  return lines.map((line, index) => {
    let event: TraceEvent;
    try { event = JSON.parse(line) as TraceEvent; }
    catch { throw new Error(`Invalid JSON in trace at line ${index + 1}`); }
    if (!event || event.schemaVersion !== 1 || event.sequence !== index + 1 || typeof event.type !== 'string' || typeof event.runId !== 'string' || typeof event.timestamp !== 'string' || !event.data || typeof event.data !== 'object' || Array.isArray(event.data)) {
      throw new Error(`Invalid v1 trace event at line ${index + 1}`);
    }
    runId ??= event.runId;
    if (event.runId !== runId) throw new Error(`Mixed run IDs at line ${index + 1}`);
    return event;
  });
}
