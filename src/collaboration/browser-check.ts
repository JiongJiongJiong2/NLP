import { createHash, randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, writeFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type, type Static } from '@sinclair/typebox';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { artifactPath, listArtifacts, readArtifact } from '../strategies/soleil/raft-workspace/artifacts.js';

const origin = 'https://workspace.invalid';
const formats: Record<string, string> = {
  '.html': 'text/html', '.htm': 'text/html', '.js': 'application/javascript', '.mjs': 'application/javascript',
  '.css': 'text/css', '.json': 'application/json', '.csv': 'text/csv', '.txt': 'text/plain',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp',
};
const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const csp = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'";

export function findFusionChromium(): string | undefined {
  const paths = [process.env.FUSION_CHROMIUM_PATH, chromium.executablePath(),
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/chromium', '/usr/bin/google-chrome'];
  return paths.find((p): p is string => !!p && existsSync(p));
}

const actionNames = ['inspect', 'click', 'fill', 'select', 'press', 'expect'] as const;
const stepSchema = Type.Object({
  action: Type.Union(actionNames.map(name => Type.Literal(name))),
  selector: Type.Optional(Type.String({ minLength: 1, maxLength: 300, description: 'A Playwright locator, e.g. #total or text=Create.' })),
  value: Type.Optional(Type.String({ maxLength: 1200, description: 'Text, option value, key, or expected visible substring.' })),
}, { additionalProperties: false });
const params = Type.Object({
  entry: Type.String({ minLength: 1, maxLength: 400, description: 'A workspace-relative HTML file.' }),
  reviewArtifact: Type.Optional(Type.String({ minLength: 1, maxLength: 500, description: 'Workspace path of the artifact under review. Defaults to entry. To review a separate JS/CSS file, it must actually be loaded during this call.' })),
  steps: Type.Array(stepSchema, { maxItems: 18, description: 'Use [] to inspect controls and visible page text.' }),
  session: Type.Optional(Type.String({ pattern: '^[a-zA-Z0-9_-]{1,64}$', description: 'Reuse a name across calls/stages to preserve this scenario browser’s localStorage.' })),
  dialog: Type.Optional(Type.Union([Type.Literal('accept'), Type.Literal('dismiss')], { description: 'Response to a JavaScript confirmation dialog during the steps. Defaults to dismiss.' })),
  screenshot: Type.Optional(Type.Boolean({ description: 'Save the final viewport as evidence in the run directory.' })),
}, { additionalProperties: false });
type Storage = Awaited<ReturnType<BrowserContext['storageState']>>;
type Step = Static<typeof stepSchema>;

function snapshot(root: string, entry: string) {
  const safeEntry = artifactPath(root, entry);
  const entryName = relative(root, safeEntry).split(sep).join('/');
  if (!/\.html?$/i.test(entryName)) throw Error('Browser entry must be an HTML artifact.');
  const files = new Map<string, { body: Buffer; sha256: string; contentType: string }>();
  let bytes = 0;
  for (const { path } of listArtifacts(root)) {
    const name = path.split(sep).join('/');
    const contentType = formats[extname(name).toLowerCase()];
    if (!contentType || name.split('/').some(part => part.startsWith('.'))) continue;
    if (lstatSync(artifactPath(root, path)).nlink !== 1) continue;
    const body = readArtifact(root, path);
    bytes += body.length;
    if (bytes > 4_000_000) throw Error('Browser snapshot exceeds 4 MB.');
    files.set(name, { body, contentType, sha256: hash(body) });
  }
  if (!files.has(entryName)) throw Error('Entry is not an available browser artifact.');
  return { files, entryName };
}

async function stepOn(page: Page, step: Step) {
  const { action, selector, value } = step;
  if (!actionNames.some(name => name === action)) throw Error('Unsupported browser action.');
  if (!selector && action !== 'inspect' && action !== 'expect') throw Error('Action requires a selector.');
  const target = page.locator(selector ?? 'body');
  switch (action) {
    case 'inspect': return { visibleText: (await target.innerText()).slice(0, 1800) };
    case 'expect': {
      if (!value) throw Error('Expected text is required.');
      await target.waitFor({ state: 'attached' });
      const visible = await target.isVisible();
      const observed = visible ? await target.innerText() : '';
      return { expected: value, matched: visible && observed.includes(value), visible, visibleText: observed.slice(0, 1800) };
    }
    case 'click': await target.click(); break;
    case 'fill': if (value === undefined) throw Error('Fill requires a value.'); await target.fill(value); break;
    case 'select': if (value === undefined) throw Error('Select requires an option value.'); await target.selectOption(value); break;
    case 'press':
      if (!value || !['Enter','Space','Escape','Tab','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(value)) throw Error('Unsupported key.');
      await target.press(value); break;
  }
  return { executed: true };
}

async function describe(page: Page) {
  const controls = await page.locator('input, select, textarea, button, a[href], [role=button]').evaluateAll(nodes => nodes.slice(0, 45).map(node => ({
    tag: node.tagName.toLowerCase(), id: node.id, name: node.getAttribute('name'), type: node.getAttribute('type'),
    label: (node.getAttribute('aria-label') ?? node.textContent ?? '').trim().slice(0, 80),
    options: node instanceof HTMLSelectElement ? [...node.options].slice(0, 12).map(o => o.value.slice(0, 100)) : undefined,
  })));
  return { visibleText: (await page.locator('body').innerText()).slice(0, 3200), controls };
}

/** Construct once per clean scenario. Workers share an origin's storage only by explicitly using the same session name. */
export function createBrowserTool(workspaceRoot: string, runDirectory: string): AgentTool<typeof params> {
  const sessions = new Map<string, Storage>();
  const busy = new Set<string>();
  return {
    name: 'browser_check', label: 'Operate a workspace web page',
    description: 'Open a static HTML artifact in isolated real Chromium, inspect or interact using selected steps, and observe visible output. Use expect for a concrete displayed value. Named sessions preserve this scenario’s localStorage across calls; each call opens entry afresh. Remote network and server backends are unavailable.',
    parameters: params,
    async execute(_id, { entry, reviewArtifact, steps, session, screenshot, dialog }, signal) {
      signal?.throwIfAborted();
      const { files, entryName } = snapshot(workspaceRoot, entry);
      const executablePath = findFusionChromium();
      if (!executablePath) throw Error('Chromium unavailable. Configure FUSION_CHROMIUM_PATH.');
      if (session && (!/^[a-zA-Z0-9_-]{1,64}$/.test(session) || busy.has(session))) throw Error('Browser session name is invalid or busy.');
      if (session && !sessions.has(session) && sessions.size + busy.size >= 24) throw Error('Scenario browser session limit reached.');
      if (steps.length > 18) throw Error('Too many browser actions.');
      if (session) busy.add(session);
      const used: Record<string, string> = {};
      const observations: object[] = [];
      let browser: Browser | undefined;
      const deadline = AbortSignal.timeout(45_000);
      const stop = AbortSignal.any([deadline, ...(signal ? [signal] : [])]);
      const close = () => { void browser?.close().catch(() => {}); };
      stop.addEventListener('abort', close, { once: true });
      try {
        browser = await chromium.launch({ executablePath, headless: true, chromiumSandbox: true, timeout: 12_000 });
        stop.throwIfAborted();
        const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false, offline: true,
          storageState: session ? sessions.get(session) : undefined });
        await context.routeWebSocket('**/*', socket => socket.close());
        await context.route('**/*', async route => {
          const url = new URL(route.request().url());
          let name: string;
          try { name = decodeURIComponent(url.pathname.slice(1)); } catch { return route.abort(); }
          const resource = url.origin === origin && route.request().method() === 'GET' ? files.get(name) : undefined;
          if (!resource) return route.abort();
          await route.fulfill({ body: resource.body, contentType: resource.contentType, headers: { 'Content-Security-Policy': csp } });
          used[name] = resource.sha256;
        });
        const page = await context.newPage();
        page.setDefaultTimeout(3200);
        const dialogs: { message: string; response: string }[] = [];
        page.on('dialog', event => {
          if (dialogs.length < 12) dialogs.push({ message: event.message().slice(0, 400), response: dialog ?? 'dismiss' });
          void (dialog === 'accept' ? event.accept() : event.dismiss()).catch(() => {});
        });
        await page.goto(origin + '/' + entryName.split('/').map(encodeURIComponent).join('/'), { timeout: 7000, waitUntil: 'domcontentloaded' });
        await page.locator('body').waitFor({ state: 'attached' });
        let stepError: string | undefined;
        for (const [index, step] of steps.entries()) {
          try {
            const result = await stepOn(page, step);
            observations.push({ index, ...step, ...result });
            if ('matched' in result && result.matched === false) { stepError = 'Expected visible text was not found.'; break; }
          } catch (error) {
            stop.throwIfAborted();
            stepError = String(error instanceof Error ? error.message : error).slice(0, 650);
            observations.push({ index, ...step, error: stepError }); break;
          }
        }
        const pageState = await describe(page);
        let screenshotFile: { path: string; sha256: string } | undefined;
        if (screenshot) {
          const bytes = await page.screenshot({ timeout: 3500, animations: 'disabled' });
          const name = 'browser-evidence/' + randomUUID() + '.png';
          mkdirSync(join(runDirectory, 'browser-evidence'), { recursive: true });
          writeFileSync(join(runDirectory, name), bytes, { flag: 'wx' });
          screenshotFile = { path: name, sha256: hash(bytes) };
        }
        if (session) {
          const local = (await context.storageState()).origins.filter(o => o.origin === origin);
          if (Buffer.byteLength(JSON.stringify(local)) > 96_000) throw Error('Session storage exceeds 96 KB and could not be saved.');
          stop.throwIfAborted();
          sessions.set(session, { cookies: [], origins: local });
        }
        const servedFiles = { ...used };
        const target = reviewArtifact ?? entryName;
        const reviewArtifactHash = Object.hasOwn(servedFiles, target) ? servedFiles[target] : undefined;
        if (!reviewArtifactHash) stepError = 'The requested review artifact was not served during this browser call.';
        const details = { status: stepError ? 'failed' : 'observed', entry: entryName, entryHash: files.get(entryName)!.sha256,
          reviewArtifact: target, reviewArtifactHash, session: session ?? null, servedFiles, observations, dialogs, page: pageState, screenshotFile, error: stepError };
        return { details, content: [{ type: 'text', text: JSON.stringify(details) }] };
      } finally {
        if (session) busy.delete(session);
        stop.removeEventListener('abort', close);
        await browser?.close().catch(() => {});
      }
    },
  };
}
