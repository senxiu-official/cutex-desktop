import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserCdpExecutor, type CdpEvent, type ExecutorOptions, type OperationOptions } from '../src/index.js';
import { ARM_DIALOG_POINTER } from '../src/click-dialog.js';
import { ARM_RECEIPT, FRAME_IDENTITY, INSPECT } from '../src/page-functions.js';
import type { BrowserClickDialog } from '@cutex-desktop/browser-protocol';

type Params = Record<string, unknown>;
const url = 'https://fixture.invalid/';
const expected = { type: 'prompt', message: 'Question?', response: 'accept', text: 'private', timeoutMs: 500 } as const;
const opening = { type: 'prompt', message: 'Question?', frameId: 'root', url };
const dismiss = { accept: false };
const accept = { accept: true, promptText: 'private' };
const deferred = () => {
  let finish!: () => void;
  const promise = new Promise<void>(resolve => { finish = resolve; });
  return { promise, finish };
};
const turn = async () => { for (let i = 0; i < 400; i++) await Promise.resolve(); };

async function fixture(settings: Partial<ExecutorOptions> = {}) {
  const responses: Params[] = [], mouse: Params[] = [], calls: string[] = [];
  let generation = 0, listener!: (e: CdpEvent) => void, detach!: () => void;
  let pointer: Params = {};
  const event = (method: string, params: Params = {}) => listener({ method, params });
  const open = (params: Params = {}) => event('Page.javascriptDialogOpening', { ...opening, ...params });
  const close = (params: Params) => event('Page.javascriptDialogClosed', { frameId: 'root', result: params.accept,
    userInput: params.promptText ?? '', ...params });
  const down = (override: Params = {}) => event('Runtime.bindingCalled', { ...pointer, payload: 'down', ...override });
  const hooks = {
    press: (): unknown => down(),
    release: (): unknown => open(),
    respond: (params: Params): unknown => close(params),
    setup: () => {},
    seen: true,
  };
  const executor = new BrowserCdpExecutor({
    onEvent(fn) { listener = fn; return () => {}; },
    onDetach(fn) { detach = fn; return () => {}; },
    async send(method, params = {}) {
      calls.push(method);
      if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'root', url } } };
      if (method === 'Accessibility.getFullAXTree') return { nodes: [
        { backendDOMNodeId: 2, name: { value: 'Button' }, role: { value: 'button' } },
      ] };
      if (method === 'Page.createIsolatedWorld') return { executionContextId: 12 };
      if (method === 'DOM.resolveNode') return { object: { objectId: 'node' } };
      if (method === 'Runtime.evaluate') return { result: { objectId: 'window' } };
      if (method === 'Runtime.addBinding') { pointer = params; hooks.setup(); }
      if (method === 'Runtime.callFunctionOn') {
        const fn = params.functionDeclaration;
        if (fn === FRAME_IDENTITY) return { result: { value: true } };
        if (fn === INSPECT) return { result: { value: { x: 50, y: 20 } } };
        if (fn === ARM_RECEIPT || fn === ARM_DIALOG_POINTER) return { result: { objectId: 'observer' } };
        if (String(fn).includes('return this.read()')) return { result: { value: { seen: hooks.seen } } };
      }
      if (method === 'Input.dispatchMouseEvent') {
        mouse.push(params);
        return params.type === 'mousePressed' ? hooks.press() : hooks.release();
      }
      if (method === 'Page.handleJavaScriptDialog') { responses.push(params); return hooks.respond(params); }
      return {};
    },
  }, { nextPageGeneration: () => ++generation, ensureVisible() {}, authorize() {}, allowUrl: () => true, ...settings });
  const ref = (await executor.read()).nodes[0]!.ref;
  const click = (dialog: BrowserClickDialog = expected, options: OperationOptions = {}) =>
    executor.action({ kind: 'click', ref, dialog }, options);
  return { executor, calls, click, open, close, mouse, responses, hooks, down, event, detach };
}
afterEach(() => { vi.useRealTimers(); });

describe('one authorized click, one dialog event', () => {
  it.each([false, true])('does not infer a trusted click or a release from a settled prompt (lost up %s)', async lost => {
    const f = await fixture();
    const receipts: unknown[] = [];
    f.hooks.release = async () => {
      f.open();
      await turn();
      if (lost) throw Error('lost release');
    };
    const result = await f.click(expected, { actionEvidence: true, onDialogReceipt: r => receipts.push(r) }).catch(e => e);
    expect(result.code).toBe(lost ? 'outcome_unknown' : undefined);
    expect(result.evidence).toEqual({ downAck: true, ...(!lost && { upAck: true, observed: true, trustedEvent: true }) });
    expect(receipts).toEqual([expect.objectContaining({ matched: true, responseApplied: true })]);
    expect(f.responses).toEqual([accept]);
    expect(f.mouse.map(p => p.type)).toEqual(['mousePressed', 'mouseReleased']);
  });
  it.each(['press', 'release'] as const)('unblocks a modal inside %s without losing the release', async phase => {
    const f = await fixture(), blocker = deferred();
    f.hooks.release = () => {};
    f.hooks[phase] = () => { if (phase === 'press') f.down(); f.open(); return blocker.promise; };
    f.hooks.respond = params => { f.close(params); blocker.finish(); };
    const result = await f.click();
    expect(result).toMatchObject({ observed: true, dialog: { matched: true, handled: true,
      responseApplied: true, expired: false, actualType: 'prompt', dialogId: expect.stringMatching(/^[a-z0-9-]+$/) } });
    expect(JSON.stringify(result)).not.toMatch(/private|Question/);
    expect(f.responses).toEqual([accept]);
    expect(f.mouse.map(p => p.type)).toEqual(['mousePressed', 'mouseReleased']);
    expect(f.calls.filter(m => m === 'Runtime.removeBinding')).toHaveLength(1);
  });
  it.each([
    [undefined, undefined, ''],
    ['page default', undefined, 'page default'],
    ['page default', '', ''],
    ['page default', 'override', 'override'],
    ['🧪'.repeat(4096), undefined, '🧪'.repeat(4096)],
  ] as const)('applies the matched prompt default only for omitted input #%#', async (defaultPrompt, text, promptText) => {
    const f = await fixture();
    f.hooks.release = () => f.open({ defaultPrompt });
    const result = await f.click({ type: 'prompt', response: 'accept', ...(text !== undefined && { text }) });
    expect(result.dialog).toMatchObject({ matched: true, handled: true, responseApplied: true });
    expect(f.responses).toEqual([{ accept: true, promptText }]);
    expect(JSON.stringify(result)).not.toMatch(/page default|override|🧪/);
  });
  it.each([null, 42, '🧪'.repeat(4097)])('dismisses once when the requested default is invalid #%#', async defaultPrompt => {
    const f = await fixture();
    f.hooks.release = () => f.open({ defaultPrompt });
    expect((await f.click({ type: 'prompt', response: 'accept' })).dialog)
      .toMatchObject({ matched: true, handled: true, responseApplied: false, reason: 'response_failed' });
    expect(f.responses).toEqual([dismiss]);
  });
  it('does not confirm an accepted default when CDP reports different input', async () => {
    const f = await fixture();
    f.hooks.release = () => f.open({ defaultPrompt: 'page default' });
    f.hooks.respond = p => f.close({ ...p, userInput: '' });
    expect((await f.click({ type: 'prompt', response: 'accept' })).dialog)
      .toMatchObject({ handled: false, responseApplied: false, reason: 'response_failed' });
    expect(f.responses).toEqual([{ accept: true, promptText: 'page default' }]);
  });
  it.each(['alert', 'prompt', 'confirm'] as const)('can explicitly dismiss %s', async type => {
    const f = await fixture();
    f.hooks.release = () => f.open({ type });
    expect((await f.click({ type, response: 'dismiss' })).dialog).toMatchObject({ actualType: type, responseApplied: true });
    expect(f.responses).toEqual([dismiss]);
  });
  it.each([{ frameId: 'child' }, { frameId: undefined }, { url: url + 'new' }, { message: 'Question? ' },
    { message: undefined }, { type: 'beforeunload' }, { type: 'confirm' }, { type: 'other' }])('safely dismisses mismatch %j once', async params => {
    const f = await fixture();
    f.hooks.release = () => f.open(params);
    f.hooks.respond = p => { f.close({ ...p, frameId: params.frameId ?? 'root' }); if (f.responses.length === 1) f.open(); };
    expect((await f.click()).dialog).toMatchObject({ matched: false, handled: true, responseApplied: false, reason: 'mismatch' });
    expect(f.responses).toEqual([dismiss, dismiss]);
  });
  it.each(['no pointer', 'wrong context', 'wrong name', 'wrong hit', 'next input'] as const)('refuses a forged or stale trigger (%s)', async what => {
    const f = await fixture();
    f.hooks.press = () => {
      if (what === 'wrong context') f.down({ executionContextId: 42 });
      if (what === 'wrong name') f.down({ name: 'forged' });
      if (what === 'wrong hit') f.down({ payload: 'other' });
      if (what === 'next input') { f.down(); f.down(); }
    };
    expect((await f.click()).dialog?.responseApplied).toBe(false);
    expect(f.responses).toEqual([dismiss]);
  });
  it('ignores openings before dispatch and fences a second event arriving before the first command ack', async () => {
    const f = await fixture();
    f.hooks.setup = () => f.open();
    f.hooks.respond = p => { f.close(p); if (p.accept) f.open(); };
    expect((await f.click()).dialog?.responseApplied).toBe(true);
    expect(f.responses).toEqual([dismiss, accept, dismiss]);
  });
  it('does not leave a previous preset behind after a bound click', async () => {
    const f = await fixture();
    await f.executor.action({ kind: 'dialog', response: 'accept', promptText: 'legacy' });
    await f.click({ type: 'prompt', response: 'dismiss' });
    f.open(); await turn();
    await f.executor.action({ kind: 'dialog', response: 'accept', promptText: 'legacy' });
    f.open(); await turn();
    expect(f.responses).toEqual([dismiss, dismiss, { accept: true, promptText: 'legacy' }]);
  });
  it.each(['cancel', 'stop', 'detach', 'lost press', 'lost release', 'lost receipt'] as const)('never repeats uncertain input on %s', async what => {
    const f = await fixture(), abort = new AbortController();
    f.hooks.press = () => {
      f.down();
      if (what === 'lost press') throw Error('lost');
      if (what === 'cancel') abort.abort();
      if (what === 'stop') f.executor.stop();
      if (what === 'detach') f.detach();
    };
    f.hooks.release = () => { if (what === 'lost release') throw Error('lost'); };
    f.hooks.seen = what !== 'lost receipt';
    await expect(f.click(expected, { signal: abort.signal })).rejects.toMatchObject({ code: 'outcome_unknown' });
    expect(f.mouse.filter(p => p.type === 'mousePressed')).toHaveLength(1);
    expect(f.mouse.filter(p => p.type === 'mouseReleased')).toHaveLength(what === 'detach' ? 0 : 1);
    if (['lost press', 'cancel', 'stop'].includes(what)) expect(f.mouse[1]).toMatchObject({ x: -1, y: -1, buttons: 0, clickCount: 0 });
    f.open(); await turn();
    expect(f.responses).toEqual([dismiss]);
  });
  it.each(['revoked', 'closed', 'navigation', 'expired', 'cancelled'] as const)('rechecks after a delayed guard (%s)', async what => {
    vi.useFakeTimers();
    const gate = deferred(), abort = new AbortController();
    const f = await fixture({ ensureDialogVisible: () => gate.promise });
    let allowed = true;
    const pending = f.click(expected, { signal: abort.signal, checkDialog: () => { if (!allowed) throw Error('revoked'); } });
    await turn();
    expect(f.responses).toEqual([]);
    if (what === 'revoked') allowed = false;
    if (what === 'closed') { f.close(dismiss); f.open(); }
    if (what === 'navigation') f.event('Page.frameStartedLoading', { frameId: 'root' });
    if (what === 'expired') await vi.advanceTimersByTimeAsync(501);
    if (what === 'cancelled') abort.abort();
    gate.finish();
    if (what === 'cancelled') await expect(pending).rejects.toMatchObject({ code: 'outcome_unknown' });
    else expect((await pending).dialog).toMatchObject({ matched: true, responseApplied: false,
      reason: what === 'navigation' || what === 'expired' ? what : 'cancelled' });
    await turn();
    expect(f.responses).toEqual([dismiss]);
  });
  it.each(['ack lost', 'close lost', 'input changed', 'result changed', 'ack failed'] as const)('requires consistent CDP confirmation (%s)', async what => {
    vi.useFakeTimers();
    const f = await fixture();
    f.hooks.respond = p => {
      if (what !== 'close lost') f.close({ ...p, ...(what === 'input changed' && { userInput: '' }),
        ...(what === 'result changed' && { result: false }) });
      if (what === 'ack lost') return deferred().promise;
      if (what === 'ack failed') throw Error('unconfirmed');
    };
    const result = f.click(); await vi.advanceTimersByTimeAsync(1001);
    expect((await result).dialog).toMatchObject({ matched: true, handled: false, responseApplied: false, reason: 'response_failed' });
    expect(f.responses).toEqual([accept]);
  });
  it('clips the observation to the command deadline, never consumes a late opening', async () => {
    vi.useFakeTimers();
    const f = await fixture(); f.hooks.release = () => {};
    const result = f.click({ ...expected, timeoutMs: 5000 }, { deadline: Date.now() + 800 });
    await vi.advanceTimersByTimeAsync(799);
    expect((await result).dialog).toMatchObject({ matched: false, handled: false, expired: true, reason: 'not_opened' });
    f.open(); await turn();
    expect(f.responses).toEqual([dismiss]);
    expect(f.mouse).toHaveLength(2);
  });
  it('uses the clock even when a timer callback is late', async () => {
    let now = 100;
    const f = await fixture({ now: () => now });
    f.hooks.release = () => { now += 500; f.open(); };
    expect((await f.click()).dialog).toMatchObject({ reason: 'expired', expired: true, responseApplied: false });
    expect(f.responses).toEqual([dismiss]);
  });
  it('does not press when preflight consumed the dialog budget', async () => {
    let now = 200;
    const f = await fixture({ now: () => now });
    f.hooks.setup = () => { now += 600; };
    await expect(f.click(expected, { deadline: 1000 })).rejects.toMatchObject({ code: 'deadline_exceeded' });
    expect(f.mouse).toHaveLength(0);
  });
  it('breaks a stuck release when the response and close are both missing', async () => {
    vi.useFakeTimers();
    const f = await fixture(), blocker = deferred();
    f.hooks.release = () => { f.open(); return blocker.promise; };
    f.hooks.respond = () => blocker.promise;
    const rejected = expect(f.click()).rejects.toMatchObject({ code: 'outcome_unknown' });
    await vi.advanceTimersByTimeAsync(1001);
    await rejected;
    blocker.finish();
    expect(f.mouse).toHaveLength(2);
    expect(f.responses).toEqual([accept]);
  });
  it('retains confirmed handling if release acknowledgement is lost afterward', async () => {
    const f = await fixture(), onDialogReceipt = vi.fn();
    f.hooks.release = async () => { f.open(); await turn(); throw Error('lost'); };
    await expect(f.click(expected, { onDialogReceipt })).rejects.toMatchObject({ code: 'outcome_unknown' });
    expect(onDialogReceipt).toHaveBeenCalledWith(expect.objectContaining({ handled: true, responseApplied: true }));
    expect(f.mouse).toHaveLength(2);
    expect(f.responses).toEqual([accept]);
  });
});
