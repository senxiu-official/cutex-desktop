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
    if (method === 'DOM.describeNode' && params.objectId) return { node: { backendNodeId: 3 } };
    if (method === 'Runtime.evaluate') return { result: { objectId: 'main-window' } };
    if (method === 'Runtime.callFunctionOn') {
      const fn = params.functionDeclaration as string;
      if (params.arguments?.[0]?.value === 'commit') return { result: { objectId: 'hit-3', subtype: 'node' } };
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

describe('fixed file input control', () => {
  async function fileFixture() {
    const clock = { now: 1000 };
    const { executor, transport } = setup({ now: () => clock.now });
    const { nodes } = await executor.read();
    const id = nodes.find(n => n.name === 'Submit')!.ref, other = nodes.find(n => n.name === 'Message')!.ref;
    const state = { multiple: false, name: 'document', formOwner: true, count: 0 };
    let sent = 0;
    transport.handler = (method, params) => {
      if (method === 'Runtime.callFunctionOn' && params.functionDeclaration.includes('HTMLInputElement'))
        return { result: { value: state } };
      if (method === 'Runtime.callFunctionOn' && params.functionDeclaration.includes('files?.item'))
        return { result: { objectId: 'file-1' } };
      if (method === 'DOM.getFileInfo' && params.objectId === 'file-1') return { path: '/test/one.pdf' };
      if (method === 'DOM.setFileInputFiles') { sent++; state.count = params.files.length; }
    };
    const events: string[] = [];
    const control = { onInput: () => { events.push('input'); } };
    const data = { paths: ['/test/one.pdf'], verify: () => { events.push('verify'); return true; } };
    const controller = new AbortController();
    const command = { ...control, signal: controller.signal, deadline: clock.now + 225_000, fileReservation: {} };
    return { executor, transport, id, other, clock, command, controller, state, control, data, events, sent: () => sent };
  }
  it('retains one freshly inspected ref for consent and one selection, without changing any ordinary TTL', async () => {
    const f = await fileFixture();
    const before = await f.executor.fileInput(f.id, undefined, f.command);
    f.clock.now += 30_000;
    for (const attempt of [
      () => f.executor.fileInput(f.id, undefined, f.control),
      () => f.executor.fileInput(f.id, f.data, f.control),
      () => f.executor.fileInput(f.id, undefined, { ...f.command, fileReservation: {} }),
      () => f.executor.act(f.id, 'click', '', f.command),
      () => f.executor.action({ kind: 'hover', ref: f.id }, f.command),
      () => f.executor.describeCommit({ kind: 'click', ref: f.id }, f.command),
    ]) await expect(attempt()).rejects.toMatchObject({ code: 'stale_ref' });
    await expect(f.executor.fileInput(f.id, undefined, { ...f.command })).resolves.toEqual(before);
    f.clock.now = f.command.deadline - 1;
    await expect(f.executor.fileInput(f.id, undefined, f.command)).resolves.toEqual(before);
    await expect(f.executor.fileInput(f.id, f.data, f.command)).resolves.toEqual(before);
    for (const selection of [undefined, f.data])
      await expect(f.executor.fileInput(f.id, selection, f.command)).rejects.toMatchObject({ code: 'stale_ref' });
    expect(f.events).toEqual(['verify', 'input']);
    expect(f.sent()).toBe(1);
  });
  it.each(['no-signal', 'no-deadline', 'over-limit', 'non-finite', 'first-write', 'initial-expiry', 'expired-during-inspection'])
    ('does not create or restart a file command after %s', async mode => {
      const f = await fileFixture();
      const original = f.transport.handler!;
      if (mode === 'initial-expiry') f.clock.now += 30_000;
      f.transport.handler = (method, p) => {
        if (mode === 'expired-during-inspection' && p.functionDeclaration?.includes('HTMLInputElement')) f.clock.now += 30_000;
        return original(method, p);
      };
      const command = { ...f.command,
        signal: mode === 'no-signal' ? undefined : f.command.signal,
        deadline: mode === 'no-deadline' ? undefined : mode === 'over-limit' ? f.command.deadline + 1
          : mode === 'non-finite' ? Infinity : f.command.deadline };
      await expect(f.executor.fileInput(f.id, mode === 'first-write' ? f.data : undefined, command)).rejects.toMatchObject({
        code: ['first-write', 'initial-expiry', 'expired-during-inspection'].includes(mode) ? 'stale_ref' : 'invalid_request',
      });
      const fresh = await ref(f.executor, 'Submit');
      await expect(f.executor.fileInput(fresh, undefined, f.command)).rejects.toMatchObject({ code: 'stale_ref' });
      expect(f.sent()).toBe(0);
    });
  it.each(['ref', 'signal', 'deadline', 'generation', 'snapshot', 'invalidated', 'other-executor', 'aborted', 'expired'])
    ('cannot repurpose a reserved ref after %s changes', async mode => {
      const f = await fileFixture();
      await f.executor.fileInput(f.id, undefined, f.command);
      let id = mode === 'ref' ? f.other : f.id;
      if (mode === 'generation') f.transport.event('DOM.documentUpdated', {});
      if (mode === 'snapshot') id = await ref(f.executor, 'Submit');
      if (mode === 'invalidated') f.executor.expireRefs();
      if (mode === 'aborted') f.controller.abort();
      if (mode === 'expired') f.clock.now = f.command.deadline;
      const next = mode === 'other-executor' ? await fileFixture() : f;
      if (next !== f) id = next.id;
      const attempt = { ...f.command };
      if (mode === 'signal') attempt.signal = new AbortController().signal;
      if (mode === 'deadline') attempt.deadline--;
      await expect(next.executor.fileInput(id, undefined, attempt)).rejects.toMatchObject({
        code: mode === 'aborted' ? 'cancelled' : mode === 'expired' ? 'deadline_exceeded' : 'stale_ref',
      });
      await expect(f.executor.fileInput(f.id, f.data, f.command)).rejects.toThrow();
      expect(f.events).toEqual([]);
      expect(f.sent() + next.sent()).toBe(0);
    });
  it.each(['multiple', 'name', 'form', 'disabled', 'wrong-frame', 'late-disable', 'late-expiry', 'late-abort', 'denied'])
    ('revalidates the reserved file control before dispatch on %s', async mode => {
      const f = await fileFixture(), original = f.transport.handler!;
      const before = await f.executor.fileInput(f.id, undefined, f.command);
      f.clock.now += 60_000;
      if (mode === 'multiple') f.state.multiple = true;
      if (mode === 'name') f.state.name = 'replacement';
      if (mode === 'form') f.state.formOwner = false;
      if (mode === 'wrong-frame') f.transport.mainFrame = false;
      if (mode === 'denied') f.data.verify = () => false;
      // Mutating a returned description must not alter the private record.
      Object.assign(before, f.state);
      let checks = 0;
      f.transport.handler = (method, p) => {
        if (p.functionDeclaration?.includes('HTMLInputElement')) {
          checks++;
          if (mode === 'disabled' || (checks === 2 && mode === 'late-disable'))
            return { result: { value: { error: 'not_actionable' } } };
          if (checks === 2 && mode === 'late-expiry') f.clock.now = f.command.deadline;
          if (checks === 2 && mode === 'late-abort') f.controller.abort();
        }
        return original(method, p);
      };
      await expect(f.executor.fileInput(f.id, f.data, f.command)).rejects.toThrow();
      f.transport.handler = original;
      Object.assign(f.state, { name: 'document', formOwner: true, multiple: false });
      f.transport.mainFrame = true;
      await expect(f.executor.fileInput(f.id, undefined, f.command)).rejects.toThrow();
      expect(f.events).toEqual([]);
      expect(f.sent()).toBe(0);
    });
  it.each(['verify', 'attribution', 'ref-expiry'])('does not dispatch on synchronous revocation at %s', async phase => {
    const f = await fileFixture();
    await f.executor.fileInput(f.id, undefined, f.command);
    f.clock.now += 60_000;
    if (phase === 'attribution') f.command.onInput = () => f.controller.abort();
    else f.data.verify = () => {
      if (phase === 'verify') f.controller.abort();
      else f.executor.expireRefs();
      return true;
    };
    await expect(f.executor.fileInput(f.id, f.data, f.command)).rejects.toMatchObject({
      code: phase === 'ref-expiry' ? 'stale_ref' : 'cancelled',
    });
    expect(f.sent()).toBe(0);
    expect(f.events).toEqual(phase === 'attribution' ? ['verify'] : []);
  });
  it('consumes the command before dispatch, including concurrent reuse and a lost acknowledgement', async () => {
    const f = await fileFixture();
    await f.executor.fileInput(f.id, undefined, f.command);
    const original = f.transport.handler!;
    f.transport.handler = (method, p) => {
      const result = original(method, p);
      if (method === 'DOM.setFileInputFiles') throw Error('ack lost');
      return result;
    };
    const first = expect(f.executor.fileInput(f.id, f.data, f.command)).rejects.toMatchObject({ code: 'outcome_unknown' });
    await expect(f.executor.fileInput(f.id, f.data, f.command)).rejects.toMatchObject({ code: 'stale_ref' });
    await first;
    const fresh = await ref(f.executor, 'Submit');
    await expect(f.executor.fileInput(fresh, undefined, f.command)).rejects.toMatchObject({ code: 'stale_ref' });
    expect(f.sent()).toBe(1);
  });
  it('reads facts without input and sets the exact isolated object only after verification', async () => {
    const f = await fileFixture();
    const facts = await f.executor.fileInput(f.id, undefined, f.control);
    expect(facts).toMatchObject({ name: 'document', backendNodeId: 3, type: 'file', multiple: false });
    expect(f.sent()).toBe(0);
    expect(f.events).toEqual([]);
    await f.executor.fileInput(f.id, f.data, f.control);
    expect(f.events).toEqual(['verify', 'input']);
    expect(f.sent()).toBe(1);
    const writes = f.transport.calls.filter(c => c.method === 'DOM.setFileInputFiles' || isInput(c.method));
    expect(writes).toEqual([{ method: 'DOM.setFileInputFiles', params: { objectId: 'node-3', files: f.data.paths } }]);
    expect(f.transport.calls.filter(c => c.method === 'Runtime.callFunctionOn').every(c => !JSON.stringify(c).includes('one.pdf'))).toBe(true);
  });
  it.each(['wrong_frame', 'empty', 'single', 'denied', 'stale'])('does not dispatch after %s', async mode => {
    const f = await fileFixture();
    if (mode === 'wrong_frame') f.transport.mainFrame = false;
    if (mode === 'empty') f.data.paths = [];
    if (mode === 'single') f.data.paths.push('/test/two.pdf');
    if (mode === 'denied') f.data.verify = () => false;
    await expect(f.executor.fileInput(mode === 'stale' ? 'stale' : f.id, f.data, f.control)).rejects.toThrow();
    expect(f.events).toEqual([]);
    expect(f.sent()).toBe(0);
  });
  it.each(['lost', 'count', 'replacement'])('never repeats or reports success on an uncertain %s response', async mode => {
    const f = await fileFixture();
    const original = f.transport.handler!;
    f.transport.handler = (method, params) => {
      const result = original(method, params);
      if (method === 'DOM.getFileInfo' && mode === 'replacement') return { path: '' };
      if (method === 'DOM.setFileInputFiles') {
        if (mode === 'lost') throw Error('Lost acknowledgement');
        if (mode === 'count') f.state.count = 0;
      }
      return result;
    };
    await expect(f.executor.fileInput(f.id, f.data, f.control)).rejects.toMatchObject({ code: 'outcome_unknown' });
    expect(f.sent()).toBe(1);
  });
});

describe('describeCommit', () => {
  it('describes the ref\'d node from fixed isolated-world facts and its AX role / name, without input', async () => {
    const { executor, transport, operations } = setup();
    const submit = await ref(executor, 'Submit');
    transport.calls = []; operations.length = 0;
    const target = await executor.describeCommit({ kind: 'click', ref: submit });
    expect(target).toEqual({ backendNodeId: 3, tag: 'button', type: 'submit', role: 'button', name: 'Submit', editable: false, formOwner: true, formHasSubmit: true, formTextFields: 1 });
    expect(transport.calls.some(call => isInput(call.method))).toBe(false);
    const facts = transport.calls.find(call => String(call.params.functionDeclaration).includes('formTextFields'))!;
    // Resolved into the private world, never the page's default context.
    expect(facts.params.objectId).toBe('hit-3');
    expect(facts.params.arguments).toEqual([{ value: COMMIT_FORM_CAP }, { value: true }]);
    expect(transport.calls.find(call => call.method === 'DOM.resolveNode')!.params).toEqual({ backendNodeId: 3, executionContextId: 401 });
    expect(transport.calls.find(call => call.method === 'Accessibility.getPartialAXTree')!.params).toEqual({ backendNodeId: 3, fetchRelatives: false });
    expect(new Set(operations)).toEqual(new Set(['read']));
    // The ref stays usable for the action itself.
    await expect(executor.describeCommit({ kind: 'click', ref: submit })).resolves.not.toBeNull();
  });
  it('uses the hit control rather than the selected ref and fails closed on a missing hit', async () => {
    const { executor, transport } = setup();
    const selected = await ref(executor, 'Message');
    await expect(executor.describeCommit({ kind: 'click', ref: selected })).resolves.toMatchObject({ backendNodeId: 3, name: 'Submit' });
    transport.handler = (method, params) => method === 'Runtime.callFunctionOn' && params.arguments?.[0]?.value === 'commit' ? { result: { value: null } } : undefined;
    await expect(executor.describeCommit({ kind: 'click', ref: selected })).rejects.toMatchObject({ code: 'not_actionable' });
  });
  it.each(['outside_viewport', 'covered'])('keeps the click inspection reason: %s', async reason => {
    const { executor, transport } = setup();
    const selected = await ref(executor, 'Submit');
    transport.handler = (method, params) => {
      if (method !== 'Runtime.callFunctionOn') return;
      if (params.arguments?.[0]?.value === 'commit') return { result: { objectId: 'failure' } };
      if (params.objectId === 'failure' && params.returnByValue) return { result: { value: { error: 'not_actionable', reason } } };
    };
    await expect(executor.describeCommit({ kind: 'click', ref: selected })).rejects.toMatchObject({ code: 'not_actionable', reason });
    expect(transport.calls).toContainEqual({ method: 'Runtime.releaseObject', params: { objectId: 'failure' } });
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
      backendNodeId: 3, tag: null, type: null, role: null, name: null, editable: null, formOwner: null, formHasSubmit: null, formTextFields: null });
    // Without AX the explicit / implicit DOM role stands in; malformed fields stay null.
    transport.facts = { tag: 'a', type: 7, domRole: 'link', editable: 'yes', formOwner: false, formHasSubmit: false, formTextFields: -1 };
    await expect(executor.describeCommit({ kind: 'click', ref: submit })).resolves.toEqual({
      backendNodeId: 3, tag: 'a', type: null, role: 'link', name: null, editable: null, formOwner: false, formHasSubmit: false, formTextFields: null });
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
