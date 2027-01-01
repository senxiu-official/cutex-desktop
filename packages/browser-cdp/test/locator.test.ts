import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProtocolError, type BrowserLocatorQuery } from '@cutex-desktop/browser-protocol';
import { BrowserCdpExecutor, type CdpEvent } from '../src/index.js';
import { LOCATE } from '../src/locator-page.js';
import { READ_CONTENT } from '../src/content.js';
import { ARM_DOUBLE_CLICK } from '../src/edit-actions.js';
import { COMMIT_FACTS } from '../src/page-functions.js';
import { ARM_RECEIPT, FRAME_IDENTITY, INSPECT, SCROLL_INTO_VIEW } from '../src/page-functions.js';

const query: BrowserLocatorQuery = { locator: [{ by: 'css', value: '#save' }] };
const target = { count: 1, nodes: [{ role: 'button', name: 'Save' }], text: 'Save', visible: true, enabled: true };
const ready = { ...target, position: [0, 0, 60, 40, 12, 10] };
const empty = { count: 0, nodes: [] };
const two = { count: 2, nodes: [...target.nodes, ...target.nodes], anyEnabled: true, anyVisible: true };
type Json = Record<string, any>;

function setup(samples: Json[] = [ready]) {
  let generation = 0, notify!: (event: CdpEvent) => void;
  const calls: { method: string; params: Json }[] = [];
  const hooks = { allowed: true, id: 70, polls: 0, failRelease: false, stalled: false, scrolls: 0,
    afterSample: () => {}, ids: [] as number[], missingRoleOnce: false };
  const executor = new BrowserCdpExecutor({
    onEvent: cb => { notify = cb; return () => {}; }, onDetach: () => () => {},
    send: async (method, params: Json = {}) => {
      calls.push({ method, params });
      if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'root', url: 'about:blank' } } };
      if (method === 'Page.createIsolatedWorld') return { executionContextId: 81 };
      if (method === 'Accessibility.getFullAXTree') return { nodes: [
        { backendDOMNodeId: 70, role: { value: 'button' }, name: { value: 'Save' } },
        { frameId: 'child', backendDOMNodeId: 11, role: { value: 'button' }, name: { value: 'Save' } },
      ] };
      if (method === 'DOM.resolveNode' && hooks.missingRoleOnce) { hooks.missingRoleOnce = false; throw Error('node replaced'); }
      if (method === 'DOM.describeNode') return { node: { nodeType: 1, backendNodeId: hooks.ids.shift() ?? hooks.id } };
      if (method === 'DOM.resolveNode') return { object: { objectId: 'node', subtype: 'node' } };
      if (method === 'Runtime.evaluate') return { result: { objectId: 'window' } };
      if (method === 'Input.dispatchMouseEvent' && params.type === 'mouseReleased' && hooks.failRelease)
        throw Error('lost acknowledgment');
      if (method === 'Runtime.callFunctionOn') {
        const fn = params.functionDeclaration;
        if (fn === LOCATE) {
          hooks.polls++;
          if (hooks.stalled) return new Promise(() => {});
          return { result: { objectId: 'handle' } };
        }
        if (fn.includes('this.summary')) {
          hooks.afterSample();
          return { result: { value: samples[Math.min(hooks.polls, samples.length) - 1] } };
        }
        if (fn.includes('this.target')) return { result: { objectId: 'node', subtype: 'node' } };
        if (fn === FRAME_IDENTITY) return { result: { value: true } };
        if (fn.includes('HTMLInputElement') && fn.includes('webkitdirectory'))
          return { result: { value: { multiple: false, name: 'document', formOwner: true, count: 0 } } };
        if (fn === READ_CONTENT) return { result: { value: { scopeId: 'a'.repeat(32), text: 'Row contents', embeddedFrames: false } } };
        if (fn === INSPECT && params.arguments[0].value === 'commit') return { result: { objectId: 'hit', subtype: 'node' } };
        if (fn === COMMIT_FACTS) return { result: { value: { tag: 'button', name: 'Save' } } };
        if (fn === INSPECT && params.arguments[1]?.value === 'editable') return { result: { value: { error: 'not_actionable', reason: 'not_editable' } } };
        if (fn === INSPECT) return { result: { value: { x: 12, y: 10 } } };
        if (fn === ARM_DOUBLE_CLICK) return { result: { objectId: 'double' } };
        if (fn.includes('this.read()') && params.objectId === 'double') return { result: { value: { first: true, seen: true } } };
        if (fn === ARM_RECEIPT) return { result: { objectId: 'receipt' } };
        if (fn === SCROLL_INTO_VIEW) { hooks.scrolls++; return { result: { value: { ok: true } } }; }
        if (fn.includes('this.read()')) return { result: { value: { seen: true } } };
      }
      return {};
    },
  }, {
    authorize: () => { if (!hooks.allowed) throw new ProtocolError('permission_denied', 'Revoked'); },
    ensureVisible: () => {}, allowUrl: url => url === 'about:blank', nextPageGeneration: () => ++generation,
  });
  return { executor, hooks, calls, input: () => calls.filter(c => c.method.startsWith('Input.')).map(c => c.params.type),
    change: () => notify({ method: 'Page.frameStartedLoading', params: { frameId: 'root' } }) };
}

afterEach(() => { vi.useRealTimers(); });

describe('locator samples and exact ref authority', () => {
  it('binds a hidden enabled input only to file operations and rechecks before access', async () => {
    const hidden = { ...target, visible: false, fileInput: true };
    const f = setup([hidden, hidden, { ...hidden, enabled: false }]);
    const page = await f.executor.find({ ...query, state: 'enabled', strict: true });
    expect(page.match).toMatchObject({ count: 1, matched: true, visible: false, enabled: true });
    const ref = page.nodes[0]!.ref;
    await expect(f.executor.action({ kind: 'click', ref })).rejects.toMatchObject({ code: 'stale_ref' });
    await expect(f.executor.readContent({ format: 'text', within: ref })).rejects.toMatchObject({ code: 'stale_ref' });
    await expect(f.executor.fileInput(ref)).resolves.toMatchObject({ name: 'document' });
    await expect(f.executor.fileInput(ref)).rejects.toMatchObject({ code: 'stale_ref' });
    expect(f.input()).toEqual([]);
  });
  it.each(['replaced', 'disabled', 'ambiguous'] as const)(
    'revalidates a reserved hidden file locator at final dispatch when it is %s', async cause => {
      vi.useFakeTimers();
      const hidden = { ...target, visible: false, fileInput: true };
      const last = cause === 'ambiguous' ? two : { ...hidden, enabled: cause !== 'disabled' };
      const f = setup([hidden, hidden, hidden, last]);
      const ref = (await f.executor.find({ ...query, state: 'enabled', strict: true })).nodes[0]!.ref;
      const control = { signal: new AbortController().signal, fileReservation: {}, deadline: Date.now() + 225_000 };
      await f.executor.fileInput(ref, undefined, control);
      await vi.advanceTimersByTimeAsync(61_000);
      await expect(f.executor.fileInput(ref)).rejects.toMatchObject({ code: 'stale_ref' });
      if (cause === 'replaced') f.hooks.ids.push(70, 71);
      const verify = vi.fn(() => true);
      const select = () => f.executor.fileInput(ref, { paths: ['/fixture/file.txt'], verify }, control);
      await expect(select()).rejects.toMatchObject({ code: 'stale_ref' });
      expect(f.hooks.polls).toBe(4);
      await expect(select()).rejects.toMatchObject({ code: 'stale_ref' });
      expect(verify).not.toHaveBeenCalled();
      expect(f.calls.some(c => c.method === 'DOM.setFileInputFiles')).toBe(false);
    });
  it.each([['enabled', false, true], ['attached', true, true], ['enabled', true, false]] as const)(
    'withholds a hidden ref for %s strict=%s file=%s', async (state, strict, fileInput) => {
      const f = setup([{ ...target, fileInput, visible: false }]);
      const ref = (await f.executor.find({ ...query, state, strict })).nodes[0]!.ref;
      await expect(f.executor.fileInput(ref)).rejects.toMatchObject({ code: 'stale_ref' });
    });
  it.each([false, true])('projects only negotiated states and preserves ref across a scoped read (B=%s)', async actionEvidence => {
    const properties = [{ name: 'disabled', value: { value: false } }, { name: 'expanded', value: { value: true } }];
    const f = setup([{ ...ready, nodes: [{ ...target.nodes[0], properties, value: 'PRIVATE' }] }]);
    const page = await f.executor.find(query, { actionEvidence });
    const ref = page.nodes[0]!.ref;
    expect(page.nodes).toEqual([{ ...target.nodes[0], ref, ...(actionEvidence && { disabled: false, expanded: true }) }]);
    await expect(f.executor.readContent({ format: 'text', within: ref })).resolves.toMatchObject({ text: 'Row contents' });
    const result = await f.executor.action({ kind: 'dblclick', ref }, { actionEvidence, editActions: true });
    expect(f.input()).toEqual(['mousePressed', 'mouseReleased', 'mousePressed', 'mouseReleased']);
    expect(result.evidence).toEqual(actionEvidence ? { downAck: true, upAck: true, observed: true, trustedEvent: true } : undefined);
  });
  it('withholds the second pair when a previously unique locator becomes ambiguous after the first click', async () => {
    const f = setup([ready, ready, two]);
    const ref = (await f.executor.find(query)).nodes[0]!.ref;
    const outcome = await f.executor.action({ kind: 'dblclick', ref }, { actionEvidence: true, editActions: true }).catch(e => e);
    expect(outcome.code).toBe('outcome_unknown');
    expect(outcome.evidence).toEqual({ downAck: true });
    expect(f.input()).toEqual(['mousePressed', 'mouseReleased']);
  });
  it.each(['Ctrl+A', 'Meta+A', 'a'])('retains the editable guard for %s on locator refs', async key => {
    const f = setup(), ref = (await f.executor.find(query)).nodes[0]!.ref;
    await expect(f.executor.action({ kind: 'press', key, ref }, { editActions: true, actionEvidence: true }))
      .rejects.toMatchObject({ code: 'not_actionable', reason: 'not_editable' });
    const inspect = f.calls.find(c => c.params.functionDeclaration === INSPECT)!;
    expect(inspect.params.arguments.map((arg: Json) => arg.value)).toEqual(['press', 'editable', true]);
    expect(f.input()).toEqual([]);
  });
  it.each([
    [empty, undefined, false, 'not_found'], [two, undefined, false, 'ambiguous'], [two, false, true, undefined],
    [{ count: 104, nodes: Array(100).fill(target.nodes[0]) }, false, false, 'limit'],
    [{ limit: true }, false, false, 'limit'],
  ] as const)('one immediate probe without state, even with timeout %#', async (sample, strict, matched, reason) => {
    const f = setup([sample]);
    const found = await f.executor.find({ ...query, ...(strict !== undefined && { strict }), timeoutMs: 8000 });
    expect(found.match?.matched).toBe(matched);
    expect(found.match?.reason).toBe(reason);
    expect(found.truncated).toBe(reason === 'limit');
    expect(f.hooks.polls).toBe(1);
    expect(f.hooks.scrolls).toBe(0);
    for (const { ref } of found.nodes.slice(0, 2)) await expect(f.executor.act(ref, 'click')).rejects.toMatchObject({ code: 'stale_ref' });
    expect(f.input()).toEqual([]);
  });
  it.each([
    ['hidden', empty], ['hidden', { ...target, visible: false }], ['detached', empty],
    ['visible', target], ['enabled', target], ['attached', target],
  ] as const)('checks %s independently', async (state, sample) => {
    const f = setup([sample]);
    expect((await f.executor.find({ ...query, state })).match?.matched).toBe(true);
    expect(f.hooks.polls).toBe(1);
    expect(f.input()).toEqual([]);
  });
  it.each([
    [two, 'ambiguous'], [empty, 'not_found'], [{ ...target, visible: false }, 'hidden'],
    [{ ...target, enabled: false }, 'disabled'], [{ ...target, reason: 'outside_viewport' }, 'outside_viewport'],
    [{ ...target, reason: 'covered', blocker: { role: 'dialog', name: '' } }, 'covered'],
  ] as const)('never grants an actionable ref on %s', async (sample, reason) => {
    vi.useFakeTimers();
    const f = setup([sample]);
    const pending = f.executor.find({ ...query, state: 'actionable', timeoutMs: 150, strict: false });
    await vi.advanceTimersByTimeAsync(150);
    const found = await pending;
    expect(found.match).toMatchObject({ matched: false, reason, elapsedMs: 150 });
    expect(f.hooks.scrolls).toBe(['outside_viewport', 'covered'].includes(reason) ? 1 : 0);
    if (found.nodes.length) await expect(f.executor.act(found.nodes[0]!.ref, 'click')).rejects.toMatchObject({ code: 'stale_ref' });
    expect(f.input()).toEqual([]);
  });
  it('binds only after scroll, replacement and two matching geometry samples, then never replays a lost release', async () => {
    vi.useFakeTimers();
    const f = setup([empty, { ...target, reason: 'outside_viewport' }, ready, ready, ready]);
    f.hooks.ids = [69, 69, 70, 70];
    const pending = f.executor.find({ ...query, state: 'actionable', timeoutMs: 500 });
    await vi.advanceTimersByTimeAsync(220);
    const found = await pending;
    expect(found.match).toMatchObject({ matched: true, elapsedMs: 184 });
    expect(f.hooks.polls).toBe(5);
    expect(f.hooks.scrolls).toBe(1);
    expect(f.input()).toEqual([]);
    f.hooks.failRelease = true;
    const ref = found.nodes[0]!.ref;
    await expect(f.executor.act(ref, 'click')).rejects.toMatchObject({ code: 'outcome_unknown' });
    await expect(f.executor.act(ref, 'click')).rejects.toMatchObject({ code: 'stale_ref' });
    expect(f.input()).toEqual(['mousePressed', 'mouseReleased']);
    expect(f.calls.find(c => c.params.functionDeclaration === INSPECT)?.params.arguments.at(-1)).toEqual({ value: true });
  });
  it('prevents a stale click after a new same-name match appears', async () => {
    const f = setup([target, two]);
    const { nodes } = await f.executor.find(query);
    await expect(f.executor.act(nodes[0]!.ref, 'click')).rejects.toMatchObject({ code: 'stale_ref' });
    expect(f.hooks.polls).toBe(2); expect(f.input()).toEqual([]);
  });
  it('restarts a read-only role sample when a node disappears and never resolves a child-frame handle', async () => {
    vi.useFakeTimers();
    const f = setup([target]);
    f.hooks.missingRoleOnce = true;
    const pending = f.executor.find({ locator: [{ by: 'role', value: 'button', name: 'save' }], state: 'visible' });
    await vi.advanceTimersByTimeAsync(32);
    expect((await pending).match).toMatchObject({ matched: true, count: 1, elapsedMs: 32 });
    const ids = f.calls.filter(c => c.method === 'DOM.resolveNode').map(c => c.params.backendNodeId);
    expect(ids).toEqual([70, 70]);
    expect(f.input()).toEqual([]);
  });
  it('keeps the editable precondition in the second INSPECT argument on a locator ref', async () => {
    const f = setup();
    const ref = (await f.executor.find(query)).nodes[0]!.ref;
    // This branch predates the edit-key callers. Supply their second argument at
    // the same call boundary, without enabling any additional key in the executor.
    const call = f.executor['call'].bind(f.executor);
    f.executor['call'] = (ctx, objectId, fn, args, sideEffect) =>
      call(ctx, objectId, fn, fn === INSPECT && args?.[0] === 'press' ? ['press', 'editable'] : args, sideEffect);
    await expect(f.executor.action({ kind: 'press', key: 'Enter', ref }))
      .rejects.toMatchObject({ code: 'not_actionable', reason: 'not_editable' });
    const inspect = f.calls.find(c => c.params.functionDeclaration === INSPECT)!;
    expect(inspect.params.arguments.map((arg: Json) => arg.value)).toEqual(['press', 'editable', true]);
    expect(f.input()).toEqual([]);
  });
  it.each([{ limit: true }, { ...target, reason: 'limit' }, two])('refuses an incomplete or ambiguous recheck after a unique match %#', async sample => {
    const f = setup([target, sample]);
    const { nodes } = await f.executor.find(query);
    await expect(f.executor.act(nodes[0]!.ref, 'click')).rejects.toMatchObject({ code: 'stale_ref' });
    expect(f.input()).toEqual([]);
  });
  it('scrolls and rechecks the same unique node even with a shortened display name', async () => {
    vi.useFakeTimers();
    const nodes = [{ role: 'button', name: '🌏'.repeat(4096), truncated: true }];
    const f = setup([{ ...target, nodes, reason: 'outside_viewport' }, { ...ready, nodes }]);
    const pending = f.executor.find({ ...query, state: 'actionable', strict: true });
    await vi.advanceTimersByTimeAsync(100);
    const snapshot = await pending;
    expect(snapshot).toMatchObject({ truncated: false, nodes, match: { count: 1, matched: true, visible: true } });
    expect(snapshot.match).not.toHaveProperty('reason');
    expect(f.hooks.scrolls).toBe(1);
    expect(f.hooks.polls).toBe(3);
    const ref = snapshot.nodes[0]!.ref;
    await f.executor.act(ref, 'click');
    expect(f.hooks.polls).toBe(4);
    f.hooks.id++;
    await expect(f.executor.act(ref, 'click')).rejects.toMatchObject({ code: 'stale_ref' });
    expect(f.input()).toEqual(['mousePressed', 'mouseReleased']);
  });
  it.each([true, false])('uses the full count despite two shortened names (strict=%s)', async strict => {
    vi.useFakeTimers();
    const nodes = two.nodes.map(node => ({ ...node, name: '文'.repeat(256), truncated: true }));
    const f = setup([{ ...two, nodes }]);
    const pending = f.executor.find({ ...query, state: 'visible', strict, timeoutMs: 90 });
    await vi.advanceTimersByTimeAsync(90);
    const result = await pending;
    expect(result.truncated).toBe(false);
    expect(result.match).toMatchObject({ count: 2, matched: !strict });
    expect(result.match?.reason).toBe(strict ? 'ambiguous' : undefined);
    await expect(f.executor.act(result.nodes[0]!.ref, 'click')).rejects.toMatchObject({ code: 'stale_ref' });
    expect(f.input()).toEqual([]);
  });
  it('does not follow a replacement node or let any new attempt preserve old refs', async () => {
    const f = setup([target]);
    const { nodes } = await f.executor.find(query);
    f.hooks.id++;
    const first = nodes[0]!.ref;
    await expect(f.executor.act(first, 'click')).rejects.toMatchObject({ code: 'stale_ref' });
    const second = (await f.executor.find(query)).nodes[0]!.ref;
    expect(second).not.toBe(first);
    await expect(f.executor.act(first, 'click')).rejects.toMatchObject({ code: 'stale_ref' });
    await f.executor.act(second, 'click');
    expect(f.input()).toEqual(['mousePressed', 'mouseReleased']);
  });
  it.each(['revoke', 'navigate', 'abort'] as const)('rechecks %s before scroll', async race => {
    const controller = new AbortController(), f = setup([{ ...target, reason: 'covered' }]);
    f.hooks.afterSample = () => {
      if (race === 'revoke') f.hooks.allowed = false;
      if (race === 'navigate') f.change();
      if (race === 'abort') controller.abort();
    };
    await expect(f.executor.find({ ...query, state: 'actionable' }, { signal: controller.signal })).rejects.toMatchObject({
      code: { revoke: 'permission_denied', navigate: 'stale_ref', abort: 'cancelled' }[race],
    });
    expect(f.hooks.scrolls).toBe(0); expect(f.input()).toEqual([]);
  });
  it('interrupts a stalled CDP sample before the outer deadline and releases its object group', async () => {
    vi.useFakeTimers();
    const f = setup();
    f.hooks.stalled = true;
    const pending = f.executor.find({ ...query, state: 'visible', timeoutMs: 8000 }, { deadline: Date.now() + 400 });
    await vi.advanceTimersByTimeAsync(350);
    expect((await pending).match).toMatchObject({ elapsedMs: 350, matched: false, reason: 'limit' });
    expect(f.calls.filter(c => c.method === 'Runtime.releaseObjectGroup')).toHaveLength(1);
    expect(f.input()).toEqual([]);
  });
  it('passes query data only by value to one fixed private main-world function', async () => {
    const f = setup([empty]);
    const value = "'); alert('untrusted'); //";
    const request: BrowserLocatorQuery = { locator: [{ by: 'label', value }] };
    const pending = f.executor.find(request);
    request.locator[0]!.value = 'modified';
    await pending;
    const call = f.calls.find(c => c.params.functionDeclaration === LOCATE)!;
    expect(call.params.executionContextId).toBe(81);
    expect(call.params.arguments[0].value.locator[0].value).toBe(value);
    expect(f.calls.some(c => c.method === 'Runtime.evaluate' || c.params.functionDeclaration?.includes(value))).toBe(false);
    expect(f.input()).toEqual([]);
  });
});
