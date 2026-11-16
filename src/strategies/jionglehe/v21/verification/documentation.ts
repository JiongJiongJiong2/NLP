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

function commentsHaveNumbers(source: string): boolean {
  const scanner = ts.createScanner(ts.ScriptTarget.ESNext, false, ts.LanguageVariant.Standard, source);
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
    if ((token === ts.SyntaxKind.SingleLineCommentTrivia || token === ts.SyntaxKind.MultiLineCommentTrivia) &&
        /\d/.test(withoutNumericMetadata(scanner.getTokenText()))) return true;
  }
  return false;
}

interface InspectedExample { safe: boolean; asserted: boolean; source: string; imports: string[] }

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
  const visit = (node: ts.Node): void => {
    if (ts.isImportEqualsDeclaration(node) || ts.isExportDeclaration(node) || node.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node) && forbidden.has(node.text)) ||
        (ts.isPropertyAccessExpression(node) && node.name.text === 'constructor') ||
        (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === 'constructor')) safe = false;
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const assertion = (ts.isIdentifier(callee) && assertBindings.has(callee.text)) ||
        (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && assertBindings.has(callee.expression.text));
      if (assertion && node.arguments.some(argument => produced(argument))) asserted = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  let rewritten = source;
  for (const replacement of replacements.sort((a, b) => b.start - a.start)) rewritten = rewritten.slice(0, replacement.start) + replacement.text + rewritten.slice(replacement.end);
  const relevant = name.startsWith('booking-usage.md') ? './booking-v1.mjs' : './usage-v2.mjs';
  return { safe, asserted: asserted && assertBindings.size > 0 && imports.includes(relevant), source: rewritten, imports };
}

export async function verifyDocumentation(name: string, text: string, workspace: string, outputDirectory: string,
  moduleSafety: ReadonlyMap<string, boolean>, signal?: AbortSignal): Promise<{ checks: VerificationCheck[]; details: unknown[] }> {
  const checks: VerificationCheck[] = [];
  const details: unknown[] = [];
  const prefix = `documentation.${name}`;
  const expression = /(?:^|\n)[ \t]{0,3}```(js|javascript)[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]{0,3}```[ \t]*(?=\r?\n|$)/gi;
  const matches = [...text.matchAll(expression)];
  const outside = text.replace(expression, '\n');
  checks.push({ id: `${prefix}.examples`, passed: matches.length > 0 && !/(?:^|\n)[ \t]*```(?:js|javascript)\b/i.test(outside),
    message: 'Canonical usage documentation must contain at least one complete standalone js/javascript example.' });
  checks.push({ id: `${prefix}.numeric-prose`, passed: !/\d/.test(withoutNumericMetadata(outside)) && matches.every(match => !commentsHaveNumbers(match[2]!)),
    message: 'Put numeric example inputs and expected outputs in executable assertions, not prose/comments; only filename/version/stage/identifier metadata and list numbering are excepted.' });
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
      message: 'Every usage example assertion must pass in an isolated credential-free read-only process; incorrect claimed outputs, timeouts and abnormal exits fail.' });
    details.push({ id, script, originalSource: original, executionSource: example.source, stdout: outcome.stdout, stderr: outcome.stderr,
      error: outcome.error?.message, timeoutMs: remainingMs });
  }
  return { checks, details };
}
