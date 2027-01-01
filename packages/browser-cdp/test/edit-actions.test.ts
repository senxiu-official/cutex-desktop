import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { BROWSER_EDIT_KEYS, ProtocolError } from '@cutex-desktop/browser-protocol';
import { BrowserCdpExecutor, validatePressKey, type CdpEvent, type OperationOptions } from '../src/index.js';
import { ARM_DOUBLE_CLICK, RELEASE_OUTSIDE } from '../src/edit-actions.js';
import { ARM_RECEIPT, CHECK_FOCUS, COMMIT_FACTS, FRAME_IDENTITY, INSPECT } from '../src/page-functions.js';
import fixture from '../fixtures/cdp-shapes.json';

type Json = Record<string, any>;
async function setup() {
  let event!: (e: CdpEvent) => void, generation = 0;
  const input: Json[] = [];
  const guest = { key: vi.fn(), insertText: vi.fn() };
  const state = {
    now: 1000, id: 3, name: 'Send', first: true, seen: true, focused: true, granted: true, editable: true,
    onInput: (_p: Json) => {}, focus: 0, onFocus: () => {}, hostKeyboard: false,
    inspections: [] as unknown[][], omitEditorCheck: false, delayedCleanup: 0,
  };
  const executor = new BrowserCdpExecutor({
    onEvent(cb) { event = cb; return () => {}; }, onDetach() { return () => {}; },
    async send(method, p: Json = {}) {
      if (method === 'Page.getFrameTree') return fixture.frameTree;
      if (method === 'Accessibility.getFullAXTree') return fixture.ax;
      if (method === 'Page.createIsolatedWorld') return { executionContextId: 401 };
      if (method === 'DOM.resolveNode') return { object: { objectId: 'node' } };
      if (method === 'Runtime.evaluate') return { result: { objectId: 'window' } };
      if (method === 'DOM.describeNode') return { node: { backendNodeId: state.id } };
      if (method === 'DOM.focus') { state.focus++; state.onFocus(); }
      if (method.startsWith('Input.')) { input.push({ method, ...p }); state.onInput(p); }
      if (method !== 'Runtime.callFunctionOn') return {};
      const reply = (value: unknown) => ({ result: { value } });
      switch (p.functionDeclaration) {
        case FRAME_IDENTITY: return reply(true);
        case INSPECT:
          if (p.arguments[0].value === 'commit') return { result: { objectId: 'hit', subtype: 'node' } };
          state.inspections.push(p.arguments.map((arg: Json) => arg.value));
          const writable = !state.omitEditorCheck && p.arguments[1]?.value === 'editable';
          if (writable && !state.editable)
            return reply({ error: 'not_actionable', reason: 'not_editable' });
          return reply({ x: 20, y: 18, ...(writable && { fillKind: 'text' }) });
        case COMMIT_FACTS: return reply({ tag: 'button', type: 'submit', name: state.name, formOwner: true });
        case CHECK_FOCUS: return reply({ focused: state.focused });
        case ARM_DOUBLE_CLICK:
        case ARM_RECEIPT: return { result: { objectId: 'receipt' } };
        case 'function() { this.cleanup(true); }': state.delayedCleanup++; return reply({});
        case 'function() { return this.read(); }': return reply({ first: state.first, seen: state.seen });
        default: return reply({});
      }
    },
  }, {
    nextPageGeneration: () => ++generation, allowUrl: () => true, ensureVisible() {}, now: () => state.now,
    keyboard: () => state.hostKeyboard ? guest : undefined,
    authorize() { if (!state.granted) throw new ProtocolError('permission_denied', 'Lost grant'); },
  });
  const ref = (await executor.read()).nodes[1]!.ref;
  const dbl = (options?: OperationOptions) => executor.action({ kind: 'dblclick', ref }, { editActions: true, ...options });
  const press = (key: string, options?: OperationOptions) => executor.action({ kind: 'press', ref, key }, { editActions: true, ...options });
  const navigate = (method = 'Page.frameStartedLoading', frameId = 'main') =>
    event({ method, params: { frameId, frame: { id: frameId, url: 'http://localhost/next' } } });
  return { state, input, executor, dbl, press, navigate, guest };
}

describe('ref-bound double click', () => {
  it.each(['complete', 'first-release-lost', 'second-release-lost', 'second-navigation', 'first-navigation'])(
    'reports B evidence only for confirmed phases of a double click (%s)', async scenario => {
      const f = await setup();
      f.state.onInput = p => {
        if (p.type !== 'mouseReleased') return;
        const phase = p.clickCount === 1 ? 'first' : 'second';
        if (scenario === phase + '-release-lost') throw Error('lost response');
        if (scenario === phase + '-navigation') f.navigate('Page.navigatedWithinDocument');
      };
      const result = await f.dbl({ actionEvidence: true }).catch(e => e);
      const completed = scenario === 'complete' || scenario === 'second-navigation';
      expect(result.code).toBe(completed ? undefined : 'outcome_unknown');
      expect(result.evidence).toEqual({ downAck: true, ...(completed && { upAck: true }),
        ...(scenario.endsWith('navigation') && { navigation: 'same_document' }),
        ...(scenario === 'complete' && { observed: true, trustedEvent: true }) });
      expect(f.input.map(p => p.clickCount)).toEqual(scenario.startsWith('first') ? [1,1] : [1,1,2,2]);
    });
  it('requires opt-in and rechecks the actual control before each native pair', async () => {
    const f = await setup(), verifyClick = vi.fn(() => true);
    await expect(f.dbl({ editActions: false })).rejects.toMatchObject({ code: 'unsupported_operation' });
    await expect(f.dbl({ verifyClick })).resolves.toMatchObject({ observed: true });
    expect(verifyClick).toHaveBeenCalledTimes(2);
    expect(verifyClick).toHaveBeenLastCalledWith(expect.objectContaining({ backendNodeId: 3, name: 'Send' }));
    expect(f.input).toEqual([1, 2].flatMap(clickCount => ['mousePressed', 'mouseReleased'].map((type, i) => ({
      method: 'Input.dispatchMouseEvent', type, button: 'left', x: 20, y: 18, buttons: 1 - i, clickCount,
    }))));
  });
  it.each(['name', 'id', 'receipt', 'grant', 'navigation', 'deadline', 'approval'])('stops after pair one on %s', async why => {
    const f = await setup();
    f.state.onInput = p => {
      if (p.type !== 'mouseReleased') return;
      if (why === 'name') f.state.name = 'Pay';
      if (why === 'id') f.state.id++;
      if (why === 'receipt') f.state.first = false;
      if (why === 'grant') f.state.granted = false;
      if (why === 'navigation') f.navigate();
      if (why === 'deadline') f.state.now += 101;
    };
    await expect(f.dbl({ deadline: 1100, verifyClick: () => why !== 'approval' || !f.input.length }))
      .rejects.toMatchObject({ code: 'outcome_unknown' });
    expect(f.input.map(p => p.clickCount)).toEqual([1, 1]);
  });
  it.each([1, 2])('releases away from the control exactly once after interruption of down %i', async count => {
    for (const cause of ['stop', 'lost-ack', 'abort', 'revoked', 'navigation']) {
      const f = await setup(), cancel = new AbortController();
      f.state.onInput = p => {
        if (p.type !== 'mousePressed' || p.clickCount !== count) return;
        if (cause === 'stop') f.executor.stop();
        if (cause === 'lost-ack') throw Error('lost');
        if (cause === 'abort') cancel.abort();
        if (cause === 'revoked') f.state.granted = false;
        if (cause === 'navigation') f.navigate();
      };
      await expect(f.dbl({ signal: cancel.signal })).rejects.toMatchObject({ code: 'outcome_unknown' });
      expect(f.input).toHaveLength(2 * count);
      expect(f.input.at(-1)).toMatchObject({ type: 'mouseReleased', x: RELEASE_OUTSIDE, y: RELEASE_OUTSIDE, buttons: 0 });
      expect(f.state.delayedCleanup).toBe(1);
    }
  });
  it.each([1, 2])('does not replay release %i even if navigation races lost acknowledgement', async count => {
    const f = await setup();
    f.state.onInput = p => { if (p.type === 'mouseReleased' && p.clickCount === count) { f.navigate(); throw Error('lost'); } };
    await expect(f.dbl()).rejects.toMatchObject({ code: 'outcome_unknown' });
    expect(f.input).toHaveLength(2 * count);
    await expect(f.dbl()).rejects.toMatchObject({ code: 'stale_ref' });
  });
  it.each([['Page.frameStartedLoading', 'started'], ['Page.navigatedWithinDocument', 'same_document'], ['Page.frameNavigated', 'committed']])
    ('retains %s only with an acknowledged final release', async (method, navigation) => {
      const f = await setup();
      f.state.seen = false;
      f.state.onInput = () => { if (f.input.length === 4) f.navigate(method); };
      await expect(f.dbl()).resolves.toMatchObject({ status: 'dispatched', navigation });
    });
  it('cannot substitute a subframe navigation or a single click for the trusted double click', async () => {
    const f = await setup();
    f.state.seen = false;
    f.state.onInput = () => f.navigate('Page.frameStartedLoading', 'child');
    await expect(f.dbl()).rejects.toMatchObject({ code: 'outcome_unknown' });
    expect(f.input).toHaveLength(4);
  });
  it('rejects synthetic, out-of-order, replaced and missing events inside the fixed receipt', () => {
    const listeners: Json = {}, root = { addEventListener: (k: string, cb: unknown) => { listeners[k] = cb; },
      removeEventListener: (k: string) => { delete listeners[k]; }, elementFromPoint: () => leaf };
    const win = { addEventListener: vi.fn(), removeEventListener: vi.fn(), setTimeout: vi.fn(), clearTimeout: vi.fn() };
    const node = { isConnected: true, contains: () => true, getRootNode: () => root, ownerDocument: { defaultView: win } };
    let leaf = { isConnected: true, closest: () => null };
    const arm = () => runInNewContext(`(${ARM_DOUBLE_CLICK}).call(node, 1, 2)`, { node });
    const fire = (type: string, detail: number, isTrusted = true) => listeners[type]({ type, detail, isTrusted, target: leaf, button: 0 });
    let receipt = arm();
    fire('click', 1, false); expect(receipt.read().first).toBe(false);
    fire('click', 1); expect(receipt.read().first).toBe(true);
    leaf = { ...leaf }; expect(receipt.read().first).toBe(false);
    fire('click', 2); fire('dblclick', 2); expect(receipt.read().seen).toBe(false);
    receipt = arm(); fire('dblclick', 2); expect(receipt.read().seen).toBe(false);
    receipt = arm(); fire('click', 1); fire('click', 2); expect(receipt.read().seen).toBe(false);
    fire('dblclick', 2); expect(receipt.read().seen).toBe(true);
    const guard = win.addEventListener.mock.calls.at(-1)![1];
    receipt.cleanup(true);
    expect(listeners).toEqual({});
    expect(win.removeEventListener).not.toHaveBeenCalled();
    const event = { isTrusted: true, button: 0, buttons: 0, clientX: RELEASE_OUTSIDE, clientY: RELEASE_OUTSIDE,
      preventDefault: vi.fn(), stopImmediatePropagation: vi.fn() };
    guard({ ...event, clientX: 120 }); guard({ ...event, isTrusted: false });
    guard({ ...event, clientY: -1 }); guard({ ...event, button: 2 });
    guard({ ...event, clientY: -2048 }); guard({ ...event, buttons: 1 });
    expect(event.preventDefault).not.toHaveBeenCalled();
    const scales = [0.33, 1, 1.1, 1.25, 2, 3];
    for (const scale of scales) {
      const coord = Math.floor(RELEASE_OUTSIDE / scale);
      guard({ ...event, clientX: coord, clientY: coord });
    }
    expect(event.preventDefault).toHaveBeenCalledTimes(scales.length);
    expect(event.stopImmediatePropagation).toHaveBeenCalledTimes(scales.length);
    const [clearGuard, delay] = win.setTimeout.mock.calls.at(-1)!;
    expect(delay).toBe(0);
    clearGuard();
    expect(win.removeEventListener).toHaveBeenCalledWith('click', guard, true);
    expect(win.removeEventListener).toHaveBeenCalledWith('dblclick', guard, true);
  });
});

describe('negotiated editor keys', () => {
  it.each([{ tagName: 'BUTTON' }, { tagName: 'INPUT', type: 'checkbox' }, { tagName: 'INPUT', type: 'text', readOnly: true },
    { tagName: 'TEXTAREA', ariaReadOnly: 'true' }, { tagName: 'DIV', role: 'textbox' }, { tagName: 'DIV', role: 'row' }])
    ('rejects non-editable DOM targets even if focusable %j', props => {
      const win = {}, root: Json = { defaultView: win };
      const node = {
        ...props, nodeType: 1, isConnected: true, tabIndex: 0, ownerDocument: root,
        getRootNode: () => root, matches: () => false, closest: () => null,
        getAttribute: (name: string) => name === 'aria-readonly' && 'ariaReadOnly' in props ? props.ariaReadOnly : null,
        getClientRects: () => [1], getBoundingClientRect: () => ({ width: 10, height: 10, top: 0, left: 0, right: 10, bottom: 10 }),
      };
      root.elementFromPoint = () => node;
      // A third locator flag must leave the writable-target argument intact.
      expect(runInNewContext(`(${INSPECT}).call(node,'press','editable',true)`, {
        Node: class { get parentElement() { return null; } }, document: root,
        node, window: win, innerWidth: 100, innerHeight: 100, getComputedStyle: () => ({ visibility: 'visible', opacity: '1' }),
      })).toMatchObject({ error: 'not_actionable', reason: 'not_editable' });
    });
  it('requires matching trusted letter data and never reads the field value in the receipt', () => {
    const root = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
    const node = { getRootNode: () => root, get value() { throw Error('sensitive'); } };
    const receipt = runInNewContext(`(${ARM_RECEIPT}).call(node, 'letter', 'A')`, { node });
    const listener = root.addEventListener.mock.calls[0]![1];
    listener({ target: node, isTrusted: false, data: 'A' });
    listener({ target: node, isTrusted: true, data: 'a' });
    expect(receipt.read()).toEqual({ seen: false });
    listener({ target: node, isTrusted: true, data: 'A' });
    expect(receipt.read()).toEqual({ seen: true });
  });
  it.each([...BROWSER_EDIT_KEYS, 'a', 'A', 'z', 'Z'])('gates %s and delivers one exact input', async key => {
    expect(() => validatePressKey(key)).toThrow(expect.objectContaining({ reason: 'unsupported_key' }));
    const f = await setup();
    await expect(f.press(key)).resolves.toMatchObject({ observed: true });
    if (key.length === 1) expect(f.input).toEqual([{ method: 'Input.insertText', text: key }]);
    else {
      expect(f.input.map(i => i.type)).toEqual(['keyDown', 'keyUp']);
      expect(f.input[0]).toMatchObject(key.endsWith('+A') ? { key: 'a', modifiers: key === 'Ctrl+A' ? 2 : 4 }
        : key === 'Space' ? { key: ' ', code: 'Space', text: ' ' } : { key, code: key });
      expect(f.input[1]).not.toHaveProperty('text');
    }
  });
  it('keeps the help and shortcut boundary in step with negotiation', () => {
    for (const edits of [true, false]) {
      expect(() => validatePressKey('Alt+Enter', edits)).toThrow(/Tab, Backspace.*Ctrl or Meta/);
      try { validatePressKey('Alt+Enter', edits); } catch (error) {
        expect(String(error).includes('Home, End, Delete, PageUp, PageDown, Space, Ctrl+A, Meta+A, a-z or A-Z')).toBe(edits);
      }
      for (const key of ['Tab', 'ArrowDown', 'Enter', 'return', 'Shift+Enter', 'CTRL+Return', 'Command+Enter']) validatePressKey(key, edits);
    }
    for (const key of ['Ctrl+a', 'Meta+a', 'Control+A', 'Cmd+A', 'Shift+A', 'ctrl+A', 'A ', 'aA', 'ß', 'Ａ', '1', ' ', 'Home ', 'Spacebar', ' Ctrl+A', 'Ctrl+Alt+A', 'Win+R', 'F5', 'constructor'])
      expect(() => validatePressKey(key, true)).toThrow(expect.objectContaining({ reason: 'unsupported_key' }));
  });
  it.each(['Delete', 'A', 'z', 'Ctrl+A', 'Meta+A'])('requires an editable focused target for %s', async key => {
    const f = await setup(); f.state.editable = false;
    await expect(f.press(key)).rejects.toMatchObject({ code: 'not_actionable', reason: 'not_editable' });
    expect(f.state.focus).toBe(0);
    f.state.editable = true; f.state.focused = false;
    await expect(f.press(key)).rejects.toMatchObject({ code: 'outcome_unknown' });
    expect(f.input).toEqual([]);
  });
  it.each(['Delete', 'Ctrl+A', 'Meta+A', 'x'])('fails closed if an adapter loses the second INSPECT argument for %s', async key => {
    const f = await setup();
    f.state.omitEditorCheck = true;
    await expect(f.press(key)).rejects.toMatchObject({ code: 'not_actionable', reason: 'not_editable' });
    expect(f.state.inspections).toEqual([['press', 'editable']]);
    expect(f.state.focus).toBe(0);
    expect(f.input).toEqual([]);
  });
  it.each([false, true])('rechecks the editor after focus and before Delete (host keyboard=%s)', async hostKeyboard => {
    for (const change of ['read-only', 'lost-check', 'ref-expired', 'lost-grant', 'unchanged']) {
      const f = await setup();
      f.state.hostKeyboard = hostKeyboard;
      f.state.onFocus = () => {
        if (change === 'read-only') f.state.editable = false;
        if (change === 'lost-check') f.state.omitEditorCheck = true;
        if (change === 'ref-expired') f.state.now += 86_400_000;
        if (change === 'lost-grant') f.state.granted = false;
      };
      const result = f.press('Delete', { deadline: 100_000_000 });
      if (change === 'unchanged') {
        await expect(result).resolves.toMatchObject({ observed: true });
        expect(f.input.map(p => p.type)).toEqual(hostKeyboard ? [] : ['keyDown', 'keyUp']);
        expect(f.guest.key).toHaveBeenCalledTimes(hostKeyboard ? 1 : 0);
        if (hostKeyboard) expect(f.guest.key).toHaveBeenCalledWith(expect.objectContaining({ key: 'Delete' }));
      } else {
        await expect(result).rejects.toMatchObject({ code: 'outcome_unknown' });
        expect(f.input).toEqual([]);
        expect(f.guest.key).not.toHaveBeenCalled();
      }
      if (change !== 'lost-grant') expect(f.state.inspections).toEqual([['press', 'editable'], ['press', 'editable']]);
    }
  });
  it('does not activate a Space target whose approval expired after focus', async () => {
    const f = await setup(), verifyClick = vi.fn(() => false);
    await expect(f.press('Space', { verifyClick })).rejects.toMatchObject({ code: 'outcome_unknown' });
    expect(verifyClick).toHaveBeenCalledWith(expect.objectContaining({ name: 'Send' }));
    expect(f.input).toEqual([]);
  });
  it('releases a lost keydown once even on stop', async () => {
    const f = await setup();
    f.state.onInput = p => { if (p.type === 'keyDown') f.executor.stop(); };
    await expect(f.press('Ctrl+A')).rejects.toMatchObject({ code: 'outcome_unknown' });
    expect(f.input.map(i => [i.type, i.key])).toEqual([['keyDown', 'a'], ['keyUp', 'a']]);
  });
});
