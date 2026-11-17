import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { Type } from '@sinclair/typebox';
import type { AgentTool } from '@mariozechner/pi-agent-core';

export interface BrowserService { id: string; url: string; agentId: string }
export interface BrowserBrokerOptions {
  evidenceRoot: string;
  services: () => readonly BrowserService[];
  channel?: string;
}
interface Action {
  kind: 'click' | 'fill' | 'select' | 'press' | 'text' | 'attribute' | 'evaluate' | 'reload'
    | 'assert_text' | 'assert_value' | 'assert_count' | 'assert_visible' | 'assert_json';
  selector?: string; value?: string; name?: string; script?: string; expected?: unknown;
}
interface RunInput { serviceId: string; path?: string; actions: Action[] }
interface ActorBrowser { context: BrowserContext; page: Page; errors: string[] }
const selector = Type.String({ minLength: 1, maxLength: 600 });
const value = Type.String({ maxLength: 10000 });
const actionSchema = Type.Union([
  Type.Object({ kind: Type.Literal('reload') }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal('click'), selector }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal('fill'), selector, value }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal('select'), selector, value }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal('press'), selector, value }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal('text'), selector }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal('attribute'), selector, name: Type.String({ maxLength: 100 }) }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal('evaluate'), script: Type.String({ minLength: 1, maxLength: 6000 }) }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal('assert_text'), selector, value }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal('assert_value'), selector, value }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal('assert_visible'), selector }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal('assert_count'), selector, expected: Type.Integer({ minimum: 0, maximum: 10000 }) }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal('assert_json'), script: Type.String({ minLength: 1, maxLength: 6000 }), expected: Type.Any() }, { additionalProperties: false }),
]);

/** The system Agent supplies each interaction and assertion; the broker only executes it. */
export class BrowserBroker {
  private browser?: Browser;
  private launching?: Promise<Browser>;
  private closed = false;
  private readonly actors = new Map<string, ActorBrowser>();
  private readonly evidence: Record<string, unknown>[] = [];
  constructor(private readonly options: BrowserBrokerOptions) {}

  records(): Record<string, unknown>[] { return structuredClone(this.evidence); }
  private async actor(id: string): Promise<ActorBrowser> {
    let actor = this.actors.get(id);
    if (actor) return actor;
    this.launching ??= chromium.launch({ headless: true, channel: this.options.channel ?? 'msedge' });
    this.browser = await this.launching;
    if (this.closed) throw new Error('Browser broker is closed');
    const context = await this.browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    // Browser scripts run inside the page. Requests can reach only this run's registered applications.
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (['data:', 'blob:', 'about:'].includes(url.protocol)
          || this.options.services().some(service => new URL(service.url).origin === url.origin)) {
        await route.continue();
      } else await route.abort('blockedbyclient');
    });
    await context.routeWebSocket('**/*', async socket => {
      const url = new URL(socket.url());
      url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
      if (this.options.services().some(service => new URL(service.url).origin === url.origin)) socket.connectToServer();
      else await socket.close({ code: 1008, reason: 'Only registered run applications are accessible' });
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(String(error).slice(0, 600)));
    actor = { context, page, errors };
    this.actors.set(id, actor);
    return actor;
  }

  async run(agentId: string, input: RunInput, signal?: AbortSignal): Promise<Record<string, unknown>> {
    if (this.closed) throw new Error('Browser broker is closed');
    signal?.throwIfAborted();
    const service = this.options.services().find(candidate => candidate.id === input.serviceId);
    if (!service) throw new Error('Browser access requires an active service registered by this system run');
    const url = new URL(input.path ?? '/', service.url);
    if (url.origin !== new URL(service.url).origin) throw new Error('Browser navigation escaped its registered application');
    if (!Array.isArray(input.actions) || input.actions.length > 40) throw new Error('Supply at most forty browser actions');
    const actor = await this.actor(agentId);
    const id = 'browser-' + randomUUID();
    const started = performance.now();
    const results: Record<string, unknown>[] = [];
    let assertions = 0;
    let error: string | undefined;
    const errorOffset = actor.errors.length;
    const abort = () => { actor.page.close().catch(() => undefined); };
    signal?.addEventListener('abort', abort, { once: true });
    const deadline = setTimeout(abort, 60000);
    try {
      if (actor.page.url() !== url.href) await actor.page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 15000 });
      for (const action of input.actions) {
        signal?.throwIfAborted();
        if (action.kind.startsWith('assert_')) assertions++;
        const result = await this.perform(actor.page, action);
        results.push({ kind: action.kind, ...(action.selector ? { selector: action.selector } : {}), ...result });
      }
    } catch (cause) { error = (cause instanceof Error ? cause.message : String(cause)).slice(0, 2000); }
    finally { clearTimeout(deadline); signal?.removeEventListener('abort', abort); }
    mkdirSync(this.options.evidenceRoot, { recursive: true });
    const screenshot = join(this.options.evidenceRoot, id + '.png');
    let screenshotSaved = false;
    if (!actor.page.isClosed()) {
      await actor.page.screenshot({ path: screenshot, fullPage: true, timeout: 5000 }).then(() => { screenshotSaved = true; }).catch(() => undefined);
    }
    const result = { id, agentId, tool: 'browser_run', serviceId: service.id, url: url.href,
      execution: error ? 'failed' : 'completed', assertions,
      passed: assertions > 0 ? !error : null, results,
      ...(error ? { error } : {}), pageErrors: actor.errors.slice(errorOffset),
      ...(screenshotSaved ? { screenshot } : {}),
      elapsedMs: performance.now() - started, observedAt: new Date().toISOString(),
      scope: assertions ? 'Only the Agent-specified assertions were executed.' : 'Inspection only; no assertions executed.' };
    writeFileSync(join(this.options.evidenceRoot, id + '.json'), JSON.stringify({ ...result, requestedActions: input.actions }, null, 2) + '\n', { flag: 'wx' });
    this.evidence.push(result);
    if (actor.page.isClosed()) { await actor.context.close().catch(() => undefined); this.actors.delete(agentId); }
    return result;
  }

  private async perform(page: Page, action: Action): Promise<Record<string, unknown>> {
    const target = action.selector ? page.locator(action.selector) : undefined;
    switch (action.kind) {
      case 'reload': await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 }); return { completed: true };
      case 'click': await target!.click({ timeout: 5000 }); return { completed: true };
      case 'fill': await target!.fill(action.value!, { timeout: 5000 }); return { completed: true };
      case 'select': await target!.selectOption(action.value!, { timeout: 5000 }); return { completed: true };
      case 'press': await target!.press(action.value!, { timeout: 5000 }); return { completed: true };
      case 'text': return { text: (await target!.innerText({ timeout: 5000 })).slice(0, 8000) };
      case 'attribute': return { value: await target!.getAttribute(action.name!, { timeout: 5000 }) };
      case 'evaluate': return { value: await page.evaluate(action.script!) };
      case 'assert_text': await expect(target!).toContainText(action.value!, { timeout: 5000 }); return { passed: true };
      case 'assert_value': await expect(target!).toHaveValue(action.value!, { timeout: 5000 }); return { passed: true };
      case 'assert_visible': await expect(target!).toBeVisible({ timeout: 5000 }); return { passed: true };
      case 'assert_count': await expect(target!).toHaveCount(action.expected as number, { timeout: 5000 }); return { passed: true };
      case 'assert_json': {
        const actual = await page.evaluate(action.script!);
        expect(actual).toEqual(action.expected);
        return { passed: true, actual };
      }
      default: throw new Error('Unknown browser action');
    }
  }

  tools(agentId: string): AgentTool[] {
    return [{
      name: 'browser_run', label: 'Run browser actions and tests',
      description: 'Operate an active system application in a real browser. Supply serviceId, relative path and actions. Inspect DOM using text/evaluate; reload explicitly after updating source files; choose and execute your own assertions. Inspection without assertions is not a passed test. Receipts retain caller, actual results and screenshot. Only registered run applications are accessible.',
      parameters: Type.Object({ serviceId: Type.String({ minLength: 1 }), path: Type.Optional(Type.String({ maxLength: 1000 })),
        actions: Type.Array(actionSchema, { maxItems: 40 }) }, { additionalProperties: false }),
      execute: async (_id, params, signal) => {
        const result = await this.run(agentId, params as RunInput, signal);
        const text = JSON.stringify(result);
        return { content: [{ type: 'text', text: text.length > 16000 ? JSON.stringify({ ...result, results: 'Large result saved in evidence file', truncated: true }) : text }], details: result };
      },
    }];
  }
  async close(): Promise<void> {
    this.closed = true;
    const browser = this.browser ?? await this.launching?.catch(() => undefined);
    await browser?.close();
    this.browser = undefined;
    this.launching = undefined;
    this.actors.clear();
  }
}
