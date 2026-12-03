import { describe, expect, it } from 'vitest';
import { BrowserCdpExecutor, COMMIT_FORM_CAP } from '../src/index.js';
import type { CdpEvent, CdpTransport } from '../src/index.js';
import fixture from '../fixtures/cdp-shapes.json';

type Json = Record<string, any>;
const FACTS = { tag: 'button', type: 'submit', domRole: 'button', editable: false, formOwner: true, formHasSubmit: true, formTextFields: 1 };
class FakeTransport implements CdpTransport {
  calls: { method: string; params: Json }[] = [];
  listeners = new Set<(event: CdpEvent) => void>();
  detachers = new Set<(reason?: string) => void>();
  handler?: (method: string, params: Json) => unknown;
  facts: unknown = FACTS;
  mainFrame = true;
  async send(method: string, params: Json = {}): Promise<unknown> {
    this.calls.push({ method, params });
    const result = this.handler?.(method, params);
    if (result !== undefined) return result;
    if (method === 'Page.getFrameTree') return fixture.frameTree;
    if (method === 'Accessibility.getFullAXTree') return fixture.ax;
    if (method === 'Accessibility.getPartialAXTree')
      return { nodes: fixture.ax.nodes.filter(node => node.backendDOMNodeId === params.backendNodeId) };
    if (method === 'Page.createIsolatedWorld') return { executionContextId: 401 };
    if (method === 'DOM.resolveNode') return { object: { objectId: `node-${params.backendNodeId}` } };
    if (method === 'Runtime.evaluate') return { result: { objectId: 'main-window' } };
    if (method === 'Runtime.callFunctionOn') {
      const fn = params.functionDeclaration as string;
      if (fn.includes('function(mainWindow)')) return { result: { value: this.mainFrame } };
      if (fn.includes('formTextFields')) return { result: { value: this.facts } };
      return { result: { value: { ok: true } } };
    }
    return {};
  }
  onEvent(callback: (event: CdpEvent) => void): () => void { this.listeners.add(callback); return () => this.listeners.delete(callback); }
  onDetach(callback: (reason?: string) => void): () => void { this.detachers.add(callback); return () => this.detachers.delete(callback); }
  event(method: string, params: Json): void { for (const callback of this.listeners) callback({ method, params }); }
  detach(): void { for (const callback of this.detachers) callback('gone'); }
}
function setup(options: { now?: () => number; snapshotTtlMs?: number } = {}) {
  const transport = new FakeTransport();
  let generation = 0;
  const operations: string[] = [];
  const executor = new BrowserCdpExecutor(transport, {
    nextPageGeneration: () => ++generation,
    authorize: operation => { operations.push(operation); }, ensureVisible: () => {}, allowUrl: () => true, ...options,
  });
  return { transport, executor, operations };
}
async function ref(executor: BrowserCdpExecutor, name: string) {
  return (await executor.read()).nodes.find(node => node.name === name)!.ref;
}
const isInput = (method: string) => method.startsWith('Input.') || method === 'DOM.focus' || method.startsWith('Emulation.');

describe('describeCommit', () => {
  it('describes the ref\'d node from fixed isolated-world facts and its AX role / name, without input', async () => {
    const { executor, transport, operations } = setup();
    const submit = await ref(executor, 'Submit');
    transport.calls = []; operations.length = 0;
    const target = await executor.describeCommit({ kind: 'click', ref: submit });
    expect(target).toEqual({ tag: 'button', type: 'submit', role: 'button', name: 'Submit', editable: false, formOwner: true, formHasSubmit: true, formTextFields: 1 });
    expect(transport.calls.some(call => isInput(call.method))).toBe(false);
    const facts = transport.calls.find(call => String(call.params.functionDeclaration).includes('formTextFields'))!;
    // Resolved into the private world, never the page's default context.
    expect(facts.params.objectId).toBe('node-3');
    expect(facts.params.arguments).toEqual([{ value: COMMIT_FORM_CAP }]);
    expect(transport.calls.find(call => call.method === 'DOM.resolveNode')!.params).toEqual({ backendNodeId: 3, executionContextId: 401 });
    expect(transport.calls.find(call => call.method === 'Accessibility.getPartialAXTree')!.params).toEqual({ backendNodeId: 3, fetchRelatives: false });
    expect(new Set(operations)).toEqual(new Set(['read']));
    // The ref stays usable for the action itself.
    await expect(executor.describeCommit({ kind: 'click', ref: submit })).resolves.not.toBeNull();
  });
  it('describes the press target (the ref\'d node, which the press focuses)', async () => {
    const { executor, transport } = setup();
    const message = await ref(executor, 'Message');
    transport.facts = { tag: 'input', type: 'text', domRole: null, editable: true, formOwner: true, formHasSubmit: false, formTextFields: 1 };
    await expect(executor.describeCommit({ kind: 'press', ref: message, key: 'Enter' })).resolves.toEqual({
      tag: 'input', type: 'text', role: 'textbox', name: 'Message', editable: true, formOwner: true, formHasSubmit: false, formTextFields: 1 });
    expect(transport.calls.filter(call => call.method === 'DOM.resolveNode').at(-1)!.params.backendNodeId).toBe(2);
  });
  it('returns null for actions that are not click / press, and rejects what action() rejects', async () => {
    const { executor, transport } = setup();
    const message = await ref(executor, 'Message');
    transport.calls = [];
    await expect(executor.describeCommit({ kind: 'fill', ref: message, text: 'x' })).resolves.toBeNull();
    await expect(executor.describeCommit({ kind: 'scroll', direction: 'down' })).resolves.toBeNull();
    expect(transport.calls).toHaveLength(0);
    await expect(executor.describeCommit({ kind: 'press', ref: message, key: 'F13' })).rejects.toMatchObject({ code: 'invalid_request' });
    await expect(executor.describeCommit({ kind: 'click' } as never)).rejects.toMatchObject({ code: 'invalid_request' });
  });
  it('a stale, expired or replaced ref throws stale_ref like the action would', async () => {
    let now = 1000;
    const { executor, transport } = setup({ now: () => now, snapshotTtlMs: 50 });
    const old = await ref(executor, 'Submit');
    await executor.read();
    await expect(executor.describeCommit({ kind: 'click', ref: old })).rejects.toMatchObject({ code: 'stale_ref' });
    const fresh = await ref(executor, 'Submit');
    now += 50;
    await expect(executor.describeCommit({ kind: 'click', ref: fresh })).rejects.toMatchObject({ code: 'stale_ref' });
    const navigated = await ref(executor, 'Submit');
    transport.event('Page.frameNavigated', { frame: { id: 'main', url: 'http://127.0.0.1:25399/next' } });
    await expect(executor.describeCommit({ kind: 'click', ref: navigated })).rejects.toMatchObject({ code: 'stale_ref' });
    // The node left the DOM after the read.
    const detached = await ref(executor, 'Submit');
    transport.facts = { error: 'stale_ref' };
    await expect(executor.describeCommit({ kind: 'click', ref: detached })).rejects.toMatchObject({ code: 'stale_ref' });
    const unresolved = await ref(executor, 'Submit');
    transport.handler = method => method === 'DOM.resolveNode' ? Promise.reject(new Error('No node')) : undefined;
    await expect(executor.describeCommit({ kind: 'click', ref: unresolved })).rejects.toMatchObject({ code: 'stale_ref' });
  });
  it('iframe refs throw unsupported_frame like the action would', async () => {
    const { executor, transport } = setup();
    await expect(executor.describeCommit({ kind: 'click', ref: await ref(executor, 'OOP child') })).rejects.toMatchObject({ code: 'unsupported_frame' });
    transport.mainFrame = false;
    await expect(executor.describeCommit({ kind: 'click', ref: await ref(executor, 'Submit') })).rejects.toMatchObject({ code: 'unsupported_frame' });
  });
  it('unreadable facts become null fields instead of throwing', async () => {
    const { executor, transport } = setup();
    const submit = await ref(executor, 'Submit');
    transport.handler = method => method === 'Accessibility.getPartialAXTree' ? Promise.reject(new Error('AX unavailable')) : undefined;
    transport.facts = 'not an object';
    await expect(executor.describeCommit({ kind: 'click', ref: submit })).resolves.toEqual({
      tag: null, type: null, role: null, name: null, editable: null, formOwner: null, formHasSubmit: null, formTextFields: null });
    // Without AX the explicit / implicit DOM role stands in; malformed fields stay null.
    transport.facts = { tag: 'a', type: 7, domRole: 'link', editable: 'yes', formOwner: false, formHasSubmit: false, formTextFields: -1 };
    await expect(executor.describeCommit({ kind: 'click', ref: submit })).resolves.toEqual({
      tag: 'a', type: null, role: 'link', name: null, editable: null, formOwner: false, formHasSubmit: false, formTextFields: null });
    // An ignored AX node says nothing about role or name.
    transport.handler = method => method === 'Accessibility.getPartialAXTree' ? { nodes: [{ nodeId: '3', backendDOMNodeId: 3, ignored: true, role: { value: 'none' } }] } : undefined;
    await expect(executor.describeCommit({ kind: 'click', ref: submit })).resolves.toMatchObject({ role: 'link', name: null });
  });
  it('cancellation and detach still fail the description', async () => {
    const { executor, transport } = setup();
    const submit = await ref(executor, 'Submit');
    const controller = new AbortController();
    transport.handler = method => {
      if (method === 'Accessibility.getPartialAXTree') { controller.abort(); return new Promise(() => {}); }
      return undefined;
    };
    await expect(executor.describeCommit({ kind: 'click', ref: submit }, { signal: controller.signal })).rejects.toMatchObject({ code: 'cancelled' });
    const again = await ref(executor, 'Submit');
    transport.handler = method => {
      if (method === 'Accessibility.getPartialAXTree') { transport.detach(); return Promise.reject(new Error('detached')); }
      return undefined;
    };
    await expect(executor.describeCommit({ kind: 'click', ref: again })).rejects.toMatchObject({ code: 'transport_error' });
  });
  it('shares the single command slot', async () => {
    const { executor, transport } = setup();
    const submit = await ref(executor, 'Submit');
    let release!: () => void;
    transport.handler = method => method === 'Accessibility.getPartialAXTree' ? new Promise(resolve => { release = () => resolve({ nodes: [] }); }) : undefined;
    const running = executor.describeCommit({ kind: 'click', ref: submit });
    await expect(executor.read()).rejects.toMatchObject({ code: 'busy' });
    for (let i = 0; i < 100 && !release; i++) await Promise.resolve();
    release();
    await expect(running).resolves.toMatchObject({ tag: 'button', role: 'button', name: null });
  });
});
