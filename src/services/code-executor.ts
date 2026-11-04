import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';

export interface Execution {
  status: 'completed' | 'failed' | 'timeout' | 'cancelled';
  cases: { ok: boolean; value?: unknown; error?: string }[];
  elapsedMs: number;
}
export const executorVersion = 'quickjs-emscripten-0.31.0-json-function-v1';
export interface SyntaxDiagnostic { status: 'valid' | 'invalid' | 'cancelled' | 'timeout'; message?: string; line: number | null; column: number | null }
const quickjsPath = createRequire(import.meta.url).resolve('quickjs-emscripten');
// Candidate source is DATA in workerData. No host function, module loader,
// filesystem, process, network or console bridge is installed in the guest.
const workerSource = `
const { parentPort, workerData } = require('node:worker_threads');
const { getQuickJS } = require(${JSON.stringify(quickjsPath)});
(async () => {
  const QuickJS = await getQuickJS();
  const cases = [];
  for (const input of workerData.inputs) {
    const vm = QuickJS.newContext();
    vm.runtime.setMemoryLimit(16 * 1024 * 1024);
    vm.runtime.setMaxStackSize(256 * 1024);
    const deadline = Date.now() + 150;
    vm.runtime.setInterruptHandler(() => Date.now() > deadline);
    const handles = [];
    const keep = result => {
      if (result.error) { result.error.dispose(); throw new Error('Guest execution failed or exceeded limits'); }
      handles.push(result.value); return result.value;
    };
    try {
      const arg = keep(vm.evalCode('JSON.parse(' + JSON.stringify(JSON.stringify(input)) + ')'));
      const freeze = keep(vm.evalCode('(function freeze(x){if(x && typeof x === "object"){Object.freeze(x);for(const v of Object.values(x))freeze(v);}return x;})'));
      keep(vm.callFunction(freeze, vm.undefined, arg));
      const exports = keep(vm.evalCode(workerData.code, 'candidate.js', { type: 'module' }));
      const solve = vm.getProp(exports, 'solve'); handles.push(solve);
      if (vm.typeof(solve) !== 'function') throw new Error('Export a synchronous solve(input) function');
      const value = keep(vm.callFunction(solve, vm.undefined, arg));
      const json = vm.getProp(vm.global, 'JSON'); handles.push(json);
      const stringify = vm.getProp(json, 'stringify'); handles.push(stringify);
      const serialized = keep(vm.callFunction(stringify, json, value));
      if (vm.typeof(serialized) !== 'string') throw new Error('Result must be JSON serializable');
      const text = vm.getString(serialized);
      if (text.length > 65536) throw new Error('Result exceeds 64 KiB');
      cases.push({ ok: true, value: JSON.parse(text) });
    } catch (_) { cases.push({ ok: false, error: 'Guest failed, returned an unsupported value, or exceeded resource limits' }); }
    finally { for (const handle of handles.reverse()) handle.dispose(); vm.dispose(); }
  }
  parentPort.postMessage(cases);
})().catch(() => parentPort.postMessage(null));
`;

/** Compile-only QuickJS module; no candidate body is evaluated, even at top level. */
export async function checkSyntax(code: string, signal?: AbortSignal): Promise<SyntaxDiagnostic> {
  if (signal?.aborted) return { status: 'cancelled', line: null, column: null };
  if (Buffer.byteLength(code) > 65536) return { status: 'invalid', message: 'Code exceeds 64 KiB', line: null, column: null };
  const source = `const {parentPort,workerData}=require('node:worker_threads');const {getQuickJS}=require(${JSON.stringify(quickjsPath)});
  (async()=>{const q=await getQuickJS(),vm=q.newContext();vm.runtime.setMemoryLimit(16*1024*1024);vm.runtime.setMaxStackSize(256*1024);
  const r=vm.evalCode(workerData,'candidate.js',{type:'module',compileOnly:true});let out={status:'valid',line:null,column:null};
  if(r.error){const e=vm.dump(r.error);out={status:'invalid',message:String(e.message||e).slice(0,500),line:e.lineNumber||null,column:e.columnNumber||null};
  const m=String(e.stack||'').match(/candidate.js:(\\d+)(?::(\\d+))?/);if(m){out.line=Number(m[1]);out.column=m[2]?Number(m[2]):null}r.error.dispose()}else r.value.dispose();vm.dispose();parentPort.postMessage(out)})().catch(()=>parentPort.postMessage({status:'invalid',message:'Compilation failed within limits',line:null,column:null}));`;
  const worker = new Worker(source, { eval: true, workerData: code, env: {}, execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 64 } });
  return new Promise((resolve) => {
    let done = false;
    const finish = async (value: SyntaxDiagnostic) => { if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener('abort', cancel); await worker.terminate(); resolve(value); };
    const cancel = () => { void finish({ status: 'cancelled', line: null, column: null }); };
    const timer = setTimeout(() => { void finish({ status: 'timeout', line: null, column: null }); }, 2000);
    worker.once('message', (value: SyntaxDiagnostic) => { void finish(value); });
    worker.once('error', () => { void finish({ status: 'invalid', message: 'Compilation worker failed', line: null, column: null }); });
    worker.once('exit', () => { if (!done) void finish({ status: 'invalid', message: 'Compilation worker exited', line: null, column: null }); });
    signal?.addEventListener('abort', cancel, { once: true }); if (signal?.aborted) cancel();
  });
}

/** Fresh guest per input; a terminable worker bounds the whole batch. */
export async function executeCode(code: string, inputs: unknown[], options: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<Execution> {
  const started = performance.now();
  if (options.signal?.aborted) return { status: 'cancelled', cases: [], elapsedMs: 0 };
  if (Buffer.byteLength(code) > 65536 || inputs.length > 64 || Buffer.byteLength(JSON.stringify(inputs)) > 1048576) {
    throw new Error('Code execution input exceeds limits.');
  }
  const worker = new Worker(workerSource, {
    eval: true, workerData: { code, inputs }, resourceLimits: { maxOldGenerationSizeMb: 64 },
    env: {}, execArgv: [],
  });
  return new Promise<Execution>((resolve) => {
    let finished = false;
    const finish = async (status: Execution['status'], cases: Execution['cases'] = []) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', cancel);
      await worker.terminate();
      resolve({ status, cases, elapsedMs: performance.now() - started });
    };
    const cancel = () => { void finish('cancelled'); };
    const timer = setTimeout(() => { void finish('timeout'); }, options.timeoutMs ?? 2000);
    worker.once('message', (value: Execution['cases'] | null) => { void finish(value ? 'completed' : 'failed', value ?? []); });
    worker.once('error', () => { void finish('failed'); });
    worker.once('exit', () => { if (!finished) void finish('failed'); });
    options.signal?.addEventListener('abort', cancel, { once: true });
    if (options.signal?.aborted) cancel();
  });
}
