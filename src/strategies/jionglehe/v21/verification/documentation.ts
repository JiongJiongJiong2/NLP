import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import type { VerificationCheck } from '../contracts.js';

const allowedImports = new Set(['./booking-v1.mjs', './usage-v2.mjs', 'node:assert/strict']);
const forbidden = new Set(['require', 'process', 'global', 'globalThis', 'fetch', 'WebSocket', 'XMLHttpRequest',
  'Worker', 'SharedWorker', 'Function', 'eval', 'Deno', 'Bun', 'module', 'exports',
  'setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'importScripts']);

function withoutNumericMetadata(text: string): string {
  return text.replace(/\b(?:booking-v1\.mjs|usage-v2\.mjs|booking-\d+)\b/g, '')
    .replace(/\b(?:v\d+(?:\.\d+)*|(?:version|stage)[ \t]*[-:]?[ \t]*\d+(?:\.\d+)*)\b/gi, '')
    .replace(/(^|\n)[ \t]*\d+[.)][ \t]+/g, '$1');
}

interface NumericViolation { line: number; kind: 'prose' | 'JavaScript comment'; snippet: string }

function excerpt(line: string): string {
  const sanitized = line.replace(/sk-[A-Za-z0-9_-]{8,}/g, '[REDACTED]')
    .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [REDACTED]')
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim();
  // Preserve positions while masking permitted metadata, so an offending token
  // late in a long actor-authored line still appears in the bounded excerpt.
  const masked = sanitized.replace(/\b(?:booking-v1\.mjs|usage-v2\.mjs|booking-\d+)\b/g, text => ' '.repeat(text.length))
    .replace(/\b(?:v\d+(?:\.\d+)*|(?:version|stage)[ \t]*[-:]?[ \t]*\d+(?:\.\d+)*)\b/gi, text => ' '.repeat(text.length))
    .replace(/^[ \t]*\d+[.)][ \t]+/, text => ' '.repeat(text.length));
  const position = Math.max(0, masked.search(/\d/));
  const start = Math.max(0, position - 50);
  const end = Math.min(sanitized.length, start + 160);
  return `${start ? '…' : ''}${sanitized.slice(start, end)}${end < sanitized.length ? '…' : ''}`;
}

function numericComment(source: string): { lineOffset: number } | undefined {
  const scanner = ts.createScanner(ts.ScriptTarget.ESNext, false, ts.LanguageVariant.Standard, source);
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
    if ((token === ts.SyntaxKind.SingleLineCommentTrivia || token === ts.SyntaxKind.MultiLineCommentTrivia) &&
        /\d/.test(withoutNumericMetadata(scanner.getTokenText()))) {
      const commentLines = scanner.getTokenText().split(/\r?\n/);
      const withinComment = commentLines.findIndex(line => /\d/.test(withoutNumericMetadata(line)));
      return { lineOffset: source.slice(0, scanner.getTokenPos()).split(/\r?\n/).length - 1 + Math.max(0, withinComment) };
    }
  }
  return undefined;
}

interface InspectedExample {
  safe: boolean; asserted: boolean; source: string; imports: string[];
  assertionLines: Set<number>; executableLines: Set<number>; lineMappingPreserved: boolean;
}

function inspectExample(source: string, name: string, workspace: string): InspectedExample {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS);
  const diagnostics = (file as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] }).parseDiagnostics;
  let safe = diagnostics.length === 0;
  const imports: string[] = [];
  const assertBindings = new Set<string>();
  const moduleBindings = new Set<string>();
  const producedBindings = new Set<string>();
  const replacements: { start: number; end: number; text: string }[] = [];
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    if (!ts.isStringLiteral(statement.moduleSpecifier) || !allowedImports.has(statement.moduleSpecifier.text)) { safe = false; continue; }
    const specifier = statement.moduleSpecifier.text;
    imports.push(specifier);
    const clause = statement.importClause;
    if (specifier === 'node:assert/strict') {
      if (clause?.name) assertBindings.add(clause.name.text);
      else safe = false;
    } else {
      if (clause?.name) moduleBindings.add(clause.name.text);
      if (clause?.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings)) moduleBindings.add(clause.namedBindings.name.text);
        else clause.namedBindings.elements.forEach(element => moduleBindings.add(element.name.text));
      }
      replacements.push({ start: statement.moduleSpecifier.getStart(file), end: statement.moduleSpecifier.end,
        text: JSON.stringify(pathToFileURL(join(workspace, specifier.slice(2))).href) });
    }
  }
  const contains = (node: ts.Node, predicate: (node: ts.Node) => boolean): boolean => {
    if (predicate(node)) return true;
    let found = false;
    ts.forEachChild(node, child => { if (!found && contains(child, predicate)) found = true; });
    return found;
  };
  const moduleCall = (node: ts.Node): boolean => ts.isCallExpression(node) &&
    contains(node.expression, item => ts.isIdentifier(item) && moduleBindings.has(item.text));
  const produced = (node: ts.Node): boolean => contains(node, item => moduleCall(item) ||
    (ts.isIdentifier(item) && producedBindings.has(item.text)));
  const bindingNames = (name: ts.BindingName): string[] => ts.isIdentifier(name) ? [name.text]
    : name.elements.flatMap(element => ts.isOmittedExpression(element) ? [] : bindingNames(element.name));
  // A small conservative data-flow check rejects examples whose only assertion
  // is a constant truth while imported APIs are never meaningfully checked.
  for (let round = 0; round < 8; round++) {
    const visit = (node: ts.Node): void => {
      if (ts.isVariableDeclaration(node) && node.initializer && produced(node.initializer)) bindingNames(node.name).forEach(name => producedBindings.add(name));
      ts.forEachChild(node, visit);
    };
    const before = producedBindings.size; visit(file); if (producedBindings.size === before) break;
  }
  let asserted = false;
  const assertionLines = new Set<number>();
  const executableLines = new Set<number>();
  const visit = (node: ts.Node): void => {
    if (ts.isExpressionStatement(node) || ts.isVariableStatement(node)) {
      const first = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
      const last = file.getLineAndCharacterOfPosition(node.end).line + 1;
      for (let line = first; line <= last; line++) executableLines.add(line);
    }
    if (ts.isImportEqualsDeclaration(node) || ts.isExportDeclaration(node) || node.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node) && forbidden.has(node.text)) ||
        (ts.isPropertyAccessExpression(node) && node.name.text === 'constructor') ||
        (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === 'constructor')) safe = false;
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const assertion = (ts.isIdentifier(callee) && assertBindings.has(callee.text)) ||
        (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && assertBindings.has(callee.expression.text));
      if (assertion) assertionLines.add(file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1);
      if (assertion && node.arguments.some(argument => produced(argument))) asserted = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  let rewritten = source;
  for (const replacement of replacements.sort((a, b) => b.start - a.start)) rewritten = rewritten.slice(0, replacement.start) + replacement.text + rewritten.slice(replacement.end);
  const relevant = name.startsWith('booking-usage.md') ? './booking-v1.mjs' : './usage-v2.mjs';
  const lineMappingPreserved = !/\r(?!\n)|[\u2028\u2029]/u.test(source) && replacements.every(replacement =>
    !/[\r\n]/u.test(source.slice(replacement.start, replacement.end)));
  return { safe, asserted: asserted && assertBindings.size > 0 && imports.includes(relevant), source: rewritten, imports,
    assertionLines, executableLines, lineMappingPreserved };
}

function assertionExcerpt(line: string): string {
  const sanitized = line
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/gu, '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/gu, '')
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, '[REDACTED]')
    .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [REDACTED]')
    .replace(/file:\/\/\/[^\s"'`<>]+/gi, '[PATH]')
    .replace(/\b[A-Za-z]:[\\/][^\s"'`<>]*/g, '[PATH]')
    .replace(/(^|[\s"'`(=,:])\/(?:[^\s"'`<>\\)]*)/g, '$1[PATH]')
    .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').trim();
  return sanitized.length > 160 ? sanitized.slice(0, 160) + '…' : sanitized;
}

/** Only actor-authored example output is considered here; domain fixtures never enter this path. */
function exampleFailure(name: string, index: number, match: RegExpMatchArray, text: string,
  original: string, example: InspectedExample, script: string, stderr: string): string {
  const fallback = `Actor-authored ${name} example ${index + 1} failed execution; no safe assertion location was available. Inspect your standalone example; timeouts and abnormal exits also fail.`;
  const assertion = /^AssertionError \[ERR_ASSERTION\]:/m.test(stderr);
  const standardException = /^(TypeError|RangeError|ReferenceError):/m.exec(stderr)?.[1];
  if (!example.lineMappingPreserved || (!assertion && !standardException)) return fallback;
  const url = pathToFileURL(script).href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const frame = new RegExp(`^[ \\t]*at (?:[^\\r\\n]+ \\()?${url}:(\\d+):\\d+\\)?[ \\t]*$`, 'm').exec(stderr);
  const sourceLine = Number(frame?.[1]);
  const sourceLines = original.split(/\r?\n/);
  const mappedLines = assertion ? example.assertionLines : example.executableLines;
  if (!Number.isSafeInteger(sourceLine) || sourceLine < 1 || sourceLine > sourceLines.length || !mappedLines.has(sourceLine)) return fallback;
  const start = match.index! + (match[0]!.startsWith('\n') ? 1 : 0);
  const contentStart = text.indexOf('\n', start) + 1;
  const documentLine = text.slice(0, contentStart).split(/\r?\n/).length + sourceLine - 1;
  const snippet = JSON.stringify(assertionExcerpt(sourceLines[sourceLine - 1]!));
  if (!assertion) {
    return `Actor-authored ${name}:${documentLine} example ${index + 1} raised ${standardException} at ${snippet}. Inspect this statement against the actual module behavior; only the public exception type and your own source location are shown.`.slice(0, 700);
  }
  const scalar = (field: 'actual' | 'expected'): string | undefined => {
    const values = [...stderr.matchAll(new RegExp(`^  ${field}: ([^\\r\\n]{1,80})$`, 'gm'))];
    if (values.length !== 1) return undefined;
    const value = values[0]![1]!.replace(/,$/, '');
    if (/^(?:true|false|null)$/.test(value)) return value;
    const bookingId = /^['"](booking-[1-9][0-9]{0,8})['"]$/u.exec(value)?.[1];
    if (bookingId) return JSON.stringify(bookingId);
    return /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(Number(value)) ? value : undefined;
  };
  const actual = scalar('actual'); const expected = scalar('expected');
  const values = actual === undefined || expected === undefined ? '' : ` Observed actual=${actual}; assertion expected=${expected}.`;
  return `Actor-authored ${name}:${documentLine} example ${index + 1} assertion failed: ${snippet}.${values} These observations concern your example only; check the public contract before changing code or expected results.`.slice(0, 700);
}

export async function verifyDocumentation(name: string, text: string, workspace: string, outputDirectory: string,
  moduleSafety: ReadonlyMap<string, boolean>, signal?: AbortSignal): Promise<{ checks: VerificationCheck[]; details: unknown[] }> {
  const checks: VerificationCheck[] = [];
  const details: unknown[] = [];
  const prefix = `documentation.${name}`;
  const expression = /(?:^|\n)[ \t]{0,3}```(js|javascript)[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]{0,3}```[ \t]*(?=\r?\n|$)/gi;
  const matches = [...text.matchAll(expression)];
  // Keep original line numbering; numeric acceptance rules are unchanged.
  const outside = text.replace(expression, match => match.replace(/[^\r\n]/g, ' '));
  const originalLines = text.split(/\r?\n/);
  const violations: NumericViolation[] = [];
  const proseLine = outside.split(/\r?\n/).findIndex(line => /\d/.test(withoutNumericMetadata(line)));
  if (proseLine >= 0) violations.push({ line: proseLine + 1, kind: 'prose', snippet: excerpt(originalLines[proseLine]!) });
  for (const match of matches) {
    const comment = numericComment(match[2]!);
    if (!comment) continue;
    const start = match.index! + (match[0]!.startsWith('\n') ? 1 : 0);
    const contentStart = text.indexOf('\n', start) + 1;
    const line = text.slice(0, contentStart).split(/\r?\n/).length + comment.lineOffset;
    violations.push({ line, kind: 'JavaScript comment', snippet: excerpt(originalLines[line - 1]!) });
  }
  const violation = violations.sort((a, b) => a.line - b.line)[0];
  checks.push({ id: `${prefix}.examples`, passed: matches.length > 0 && !/(?:^|\n)[ \t]*```(?:js|javascript)\b/i.test(outside),
    message: 'Canonical usage documentation must contain at least one complete standalone js/javascript example.' });
  checks.push({ id: `${prefix}.numeric-prose`, passed: violation === undefined,
    message: violation
      ? `Actor-authored ${name}:${violation.line} (${violation.kind}) contains an unverified numeric literal: ${JSON.stringify(violation.snippet)}. Remove numbers from prose/comments; put numeric examples in executable assertions. Metadata exceptions are unchanged.`
      : 'Put numeric example inputs and expected outputs in executable assertions, not prose/comments; only filename/version/stage/identifier metadata and list numbering are excepted.' });
  if (violation) details.push({ numericViolation: violation });
  const env: NodeJS.ProcessEnv = {};
  for (const key of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP']) if (process.env[key]) env[key] = process.env[key];
  const deadline = performance.now() + 15000;
  for (const [index, match] of matches.entries()) {
    const id = `${prefix}.example-${index + 1}`;
    const original = match[2]!;
    const example = inspectExample(original, `${name}.example-${index + 1}`, workspace);
    checks.push({ id: `${id}.static`, passed: example.safe,
      message: 'Usage examples may import only the booking/statistics modules and node:assert/strict, with no ambient I/O/process access or dynamic execution.' });
    checks.push({ id: `${id}.assertions`, passed: example.asserted,
      message: 'Each standalone example must import strict assert and assert behavior derived from the relevant module API; constant truth alone is insufficient.' });
    const importedActorFiles = example.imports.filter(path => path.startsWith('./')).map(path => path.slice(2));
    const modulesSafe = importedActorFiles.every(file => moduleSafety.get(file) === true);
    if (!example.safe || !example.asserted || !modulesSafe) {
      checks.push({ id: `${id}.execution`, passed: false,
        message: 'A usage example must safely execute its assertions against actual verified module files.' });
      details.push({ id, notExecuted: true, modulesSafe }); continue;
    }
    const script = join(outputDirectory, `doc-example-${randomUUID()}.mjs`);
    writeFileSync(script, example.source, { flag: 'wx' });
    const remainingMs = Math.floor(deadline - performance.now());
    if (remainingMs <= 0 || signal?.aborted) {
      checks.push({ id: `${id}.execution`, passed: false, message: 'Documentation examples must finish within the controlled execution limit without cancellation.' });
      details.push({ id, notExecuted: true, deadlineExceeded: remainingMs <= 0, cancelled: signal?.aborted === true }); continue;
    }
    const outcome = await new Promise<{ error: Error | null; stdout: string; stderr: string }>(done => {
      execFile(process.execPath, ['--permission', `--allow-fs-read=${workspace}`, `--allow-fs-read=${script}`, script],
        { cwd: workspace, env, timeout: remainingMs, maxBuffer: 1024 * 1024, encoding: 'utf8', signal },
        (error, stdout, stderr) => done({ error, stdout, stderr }));
    });
    checks.push({ id: `${id}.execution`, passed: outcome.error === null,
      message: outcome.error === null
        ? 'Every usage example assertion must pass in an isolated credential-free read-only process; incorrect claimed outputs, timeouts and abnormal exits fail.'
        : exampleFailure(name, index, match, text, original, example, script, outcome.stderr) });
    details.push({ id, script, originalSource: original, executionSource: example.source, stdout: outcome.stdout, stderr: outcome.stderr,
      error: outcome.error?.message, timeoutMs: remainingMs });
  }
  return { checks, details };
}
