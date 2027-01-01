import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { ProtocolError, type BrowserActionReadback } from '@cutex-desktop/browser-protocol';
import { BrowserCdpExecutor, type CdpEvent } from '../src/index.js';
import { ActionEvidence, controlState } from '../src/evidence.js';
import { ARM_RECEIPT, CONTROL_PRIVACY, CHECKED_STATE, CHECK_FOCUS, INSPECT, FRAME_IDENTITY, SELECT_OPTIONS,
  READ_APPLIED_CONTROL, SET_TEMPORAL_VALUE } from '../src/page-functions.js';

const enabled = { actionEvidence: true };
type Json = Record<string, any>;
function fixture() {
  const inputs: string[] = [];
  let event!: (event: CdpEvent) => void, generation = 0;
  const page = {
    indeterminate: false, x: 1, privacy: [] as boolean[],
    inspect: undefined as ((id: number) => Json) | undefined,
    granted: true, sensitive: false, checked: false, checkReads: 0, seen: true, before: 'old', after: 'typed', fillKind: 'text',
    nodes: [{ nodeId: '1', backendDOMNodeId: 1, role: { value: 'checkbox' }, name: { value: '' } }] as Json[],
    onInput: (_type: string) => {}, onInspect: () => {}, onReset: () => {},
  };
  const executor = new BrowserCdpExecutor({
    onEvent(fn) { event = fn; return () => {}; }, onDetach() { return () => {}; },
    async send(method, p: Json = {}) {
      if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'main', url: 'about:blank' } } };
      if (method === 'Accessibility.getFullAXTree') return { nodes: page.nodes };
      if (method === 'Page.createIsolatedWorld') return { executionContextId: 11 };
      if (method === 'DOM.resolveNode') return { object: { objectId: String(p.backendNodeId) } };
      if (method === 'DOM.describeNode') return { node: { nodeName: 'INPUT', attributes: ['type','text'] } };
      if (method === 'Runtime.evaluate') return { result: { objectId: 'window' } };
      if (method === 'Emulation.setFocusEmulationEnabled' && !p.enabled) page.onReset();
      if (method.startsWith('Input.')) {
        inputs.push(p.type ?? method);
        page.onInput(p.type);
        if (p.type === 'mouseReleased') page.checked = !page.checked;
      }
      if (method === 'Runtime.callFunctionOn') {
        const fn = p.functionDeclaration;
        const result = (value: unknown) => ({ result: { value } });
        if (fn === CONTROL_PRIVACY) {
          page.privacy.push(p.arguments[0]?.value === true);
          return result(page.inspect ? page.inspect(Number(p.objectId)) : { safe: !page.sensitive });
        }
        if (fn === FRAME_IDENTITY) return result(true);
        if (fn === INSPECT) {
          page.checkReads++; page.onInspect();
          return result({ x: page.x, y: 2, checked: page.checked, sensitive: page.sensitive, fillKind: page.fillKind });
        }
        if (fn === ARM_RECEIPT) return { result: { objectId: 'receipt' } };
        if (fn === CHECK_FOCUS) return result({ focused: true });
        if (fn === CHECKED_STATE) return result({ checked: page.checked, indeterminate: page.indeterminate, sensitive: page.sensitive });
        if (fn === SELECT_OPTIONS) return result({ before: ['x'], values: ['typed'], expected: ['typed'], sensitive: page.sensitive });
        if (fn === SET_TEMPORAL_VALUE) return result({ before: page.before, value: '10:00' });
        if (fn === READ_APPLIED_CONTROL) return result({ value: page.after, values: [page.after], sensitive: page.sensitive });
        if (fn.includes('return this.read()')) return result({ seen: page.seen, value: page.after, connected: true,
          before: page.before, sensitive: page.sensitive });
        return result({});
      }
      return {};
    },
  }, { nextPageGeneration: () => ++generation, authorize() { if (!page.granted) throw new ProtocolError('permission_denied','revoked'); },
    ensureVisible() {}, allowUrl: () => true, emulateFocusBeforeInput: true });
  const ref = async () => (await executor.read(enabled)).nodes[0]!.ref;
  return { page, executor, inputs, ref, nav(method: string, frameId = 'main') {
    event({ method: 'Page.' + method, params: { frameId, frame: { id: frameId, url: 'about:blank' } } });
  } };
}

describe('action evidence', () => {
  it.each(['revocation', 'replaced', 'lost-up', 'lost-down', 'unseen', 'child-only'] as const)(
    'reports only acknowledged phases on %s without retry', async scenario => {
      const f = fixture(), target = await f.ref();
      f.page.seen = false;
      f.page.onInput = type => {
        if (type === 'mousePressed') {
          if (scenario === 'revocation') f.page.granted = false;
          if (scenario === 'replaced') f.nav('frameNavigated');
          if (scenario === 'lost-down') throw Error();
        }
        if (type === 'mouseReleased') {
          if (scenario === 'lost-up') { f.nav('frameStartedLoading'); throw Error(); }
          if (scenario === 'child-only') f.nav('navigatedWithinDocument', 'child');
        }
      };
      const partial = ['revocation', 'replaced', 'lost-down'].includes(scenario);
      const result = await f.executor.action({ kind: 'click', ref: target }, enabled).catch(e => e);
      expect(result.code).toBe('outcome_unknown');
      expect(result.evidence).toEqual(scenario === 'lost-down' ? undefined : { downAck: true,
        ...(!partial && scenario !== 'lost-up' && { upAck: true }), ...(scenario === 'replaced' && { navigation: 'committed' }),
        ...(scenario === 'lost-up' && { navigation: 'started' }) });
      f.page.granted = true;
      await expect(f.executor.action({ kind: 'click', ref: target }, enabled)).rejects.toMatchObject({ code: 'stale_ref' });
      expect(f.inputs).toEqual(partial ? ['mousePressed'] : ['mousePressed', 'mouseReleased']);
    });
  it.each([['frameNavigated','committed'], ['navigatedWithinDocument','same_document'], ['frameStartedLoading','started']])(
    'keeps %s separate from trusted event', async (name, navigation) => {
      const f = fixture();
      f.page.onInput = type => { if (type === 'mouseReleased') f.nav('frameStartedLoading'); };
      f.page.onReset = () => f.nav(name);
      const result = await f.executor.action({ kind: 'click', ref: await f.ref() }, enabled);
      expect(result.evidence).toEqual({ downAck: true, upAck: true, navigation });
      expect(result.navigation).toBe(navigation);
    });
  it.each(['check', 'uncheck'] as const)('does not toggle after a concurrent %s', async kind => {
    const f = fixture(), desired = kind === 'check';
    f.page.checked = !desired;
    f.page.onInspect = () => { if (f.page.checkReads === 2) f.page.checked = desired; };
    for (let i = 0; i < 2; i++) {
      const result = await f.executor.action({ kind, ref: await f.ref() }, enabled);
      expect(result.evidence).toEqual({ before: desired, after: desired, observed: true, verified: true, changed: false });
    }
    expect(f.inputs).toEqual([]);
  });
  it.each([true, false])('only negotiated checks re-inspect for movement before dispatch (evidence=%s)', async actionEvidence => {
    const f = fixture(), options = { actionEvidence };
    const target = (await f.executor.read(options)).nodes[0]!;
    expect(f.page.privacy).toEqual(actionEvidence ? [true] : []);
    f.page.onInspect = () => { if (f.page.checkReads === 2) f.page.x++; };
    const click = f.executor.action({ kind: 'check', ref: target.ref }, options);
    if (actionEvidence) await expect(click).rejects.toMatchObject({ code: 'not_actionable' });
    else await expect(click).resolves.toMatchObject({ readback: true });
    expect(f.inputs).toEqual(actionEvidence ? [] : ['mousePressed', 'mouseReleased']);
    expect(f.page.checkReads).toBe(actionEvidence ? 2 : 1);
  });
  it.each([true, false])('uses the legacy checked result or negotiated mixed state without retry (evidence=%s)', async actionEvidence => {
    const f = fixture(), options = { actionEvidence };
    const target = (await f.executor.read(options)).nodes[0]!;
    f.page.onInput = type => { if (type === 'mouseReleased') f.page.indeterminate = true; };
    const click = f.executor.action({ kind: 'check', ref: target.ref }, options);
    if (actionEvidence) await expect(click).rejects.toMatchObject({ code: 'outcome_unknown', evidence: { after: 'mixed', verified: false } });
    else await expect(click).resolves.toMatchObject({ readback: true });
    expect(f.inputs).toEqual(['mousePressed', 'mouseReleased']);
  });
  it.each([true, false])('does not click a satisfied checkbox in either mode (evidence=%s)', async actionEvidence => {
    const f = fixture(), options = { actionEvidence };
    f.page.checked = true;
    const target = (await f.executor.read(options)).nodes[0]!;
    const result = await f.executor.action({ kind: 'check', ref: target.ref }, options);
    expect(result.readback).toBe(true);
    expect(f.inputs).toEqual([]);
    expect(f.page.checkReads).toBe(1);
  });
  it('only a trusted key receipt can confirm a press, with distinct key acks', async () => {
    const f = fixture();
    const result = await f.executor.action({ kind: 'press', key: 'Enter', ref: await f.ref() }, enabled);
    expect(result.evidence).toEqual({ downAck: true, upAck: true, trustedEvent: true, observed: true, before: 'old', after: 'typed', changed: true });
    expect(f.inputs).toEqual(['keyDown','keyUp']);
  });
  it.each(['fill', 'select'] as const)('a controlled %s rollback is observed but unverified', async kind => {
    const f = fixture(), ref = await f.ref();
    f.page.after = 'other';
    const result = await f.executor.action(kind === 'fill' ? { kind, text: 'typed', ref }
      : { kind, by: 'value', values: ['typed'], ref }, enabled).catch(e => e);
    expect(result.code).toEqual('outcome_unknown');
    expect(result.evidence).toEqual({ observed: true, verified: false, changed: true,
      ...(kind === 'fill' ? { trustedEvent: true, before: 'old', after: 'other' } : { before: ['x'], after: ['other'] }) });
    expect(f.inputs).toEqual(kind === 'fill' ? ['Input.insertText'] : []);
  });
  it('rechecks temporal inputs after synthetic handlers without replaying the setter', async () => {
    const f = fixture();
    Object.assign(f.page, { fillKind: 'time', before: '09:00', after: '09:00' });
    await expect(f.executor.action({ kind: 'fill', text: '10:00', ref: await f.ref() }, enabled))
      .rejects.toMatchObject({ code: 'outcome_unknown',
        evidence: { observed: true, verified: false, changed: false, before: '09:00', after: '09:00' } });
    expect(f.inputs).toEqual([]);
  });
  it.each([true, false])('protects old value, text descendants, find and readback including after reclassification (evidence=%s)', async flag => {
    const f = fixture(), options = { actionEvidence: flag };
    f.page.sensitive = true;
    f.page.nodes = [{ nodeId: '1', parentId: '0', childIds: ['2'], backendDOMNodeId: 1, role: { value: 'textbox' },
      name: { value: 'Field' }, value: { value: 'PRIVATE' } },
      { nodeId: '2', parentId: '1', backendDOMNodeId: 2, role: { value: 'StaticText' }, name: { value: 'PRIVATE' } }];
    expect((await f.executor.find({ text: 'PRIVATE' }, options)).nodes).toEqual([]);
    const page = await f.executor.read(options);
    expect(JSON.stringify(page)).not.toContain('PRIVATE');
    f.page.sensitive = false;
    const result = await f.executor.action({ kind: 'fill', text: 'typed', ref: page.nodes[0]!.ref }, options);
    expect(result).not.toHaveProperty('readback');
    expect(result.evidence).toEqual(flag ? { trustedEvent: true, observed: true, verified: true, redacted: true } : undefined);
  });
  it.each([true, false])('preserves public prose and scopes privacy to fields in named groups (evidence=%s)', async actionEvidence => {
    const f = fixture(), options = { actionEvidence };
    for (const [role, title, field, restricted] of [
      ['region', 'Identity and Access Management', 'Display name', false],
      ['form', 'Sign in with your password manager', 'Field', false],
      ['dialog', 'Reset your password', 'Field', false],
      ['form', 'Verification code', 'Field', false],
      ['heading', 'Change password', 'Password', true],
      ['link', 'Payment', 'Card number', true],
      ['form', 'Public', 'OTP', true],
      ['dialog', 'Public', 'Sign in', actionEvidence],
    ] as const) {
      f.page.nodes = [
        { nodeId: '1', childIds: ['2', '3'], backendDOMNodeId: 1, role: { value: role }, name: { value: title } },
        { nodeId: '2', parentId: '1', backendDOMNodeId: 2, role: { value: 'StaticText' }, name: { value: 'Public instructions' } },
        { nodeId: '3', parentId: '1', childIds: ['4'], backendDOMNodeId: 3, role: { value: 'textbox' },
          name: { value: field }, value: { value: 'Sample' } },
        { nodeId: '4', parentId: '3', backendDOMNodeId: 4, role: { value: 'StaticText' }, name: { value: 'Sample' } },
      ];
      const page = await f.executor.read(options);
      expect(page.nodes.map(n => n.name), title).toContain('Public instructions');
      expect(page.nodes.find(n => n.role === 'textbox')?.value, title).toBe(restricted ? undefined : 'Sample');
      expect((await f.executor.find({ text: 'instructions' }, options)).nodes).toHaveLength(1);
      const found = await f.executor.find({ role: 'textbox' }, options);
      expect(found.nodes[0]?.value, title).toBe(restricted ? undefined : 'Sample');
      const result = await f.executor.action({ kind: 'fill', text: 'typed', ref: found.nodes[0]!.ref }, options);
      expect(result.readback).toBe(restricted ? undefined : 'typed');
      expect(result.evidence?.redacted).toBe(actionEvidence && restricted ? true : undefined);
      if (restricted) expect((await f.executor.find({ text: 'Sample' }, options)).nodes).toEqual([]);
    }
  });
  // Electron 44 / Chromium getFullAXTree from the R2 fixture. The host owns the
  // flattened value. Paragraphs AND their text inherit richtext without a value.
  function wiki() {
    const richtext = [{ name: 'editable', value: { type: 'token', value: 'richtext' } }];
    const part = (id: number, parent: number, role: string, name: string, children: number[]): Json => ({
      nodeId: String(id), parentId: String(parent), childIds: children.map(String), backendDOMNodeId: id,
      role: { value: role }, name: { value: name }, properties: richtext,
    });
    return [
      { ...part(23, 5, 'generic', 'Wiki', [24,25]), value: { value: 'Public wiki paragraph one.\n\nSecond public paragraph.' } },
      part(24, 23, 'paragraph', '', [71]), part(25, 23, 'paragraph', '', [72]),
      part(71, 24, 'StaticText', 'Public wiki paragraph one.', []),
      part(72, 25, 'StaticText', 'Second public paragraph.', []),
    ];
  }
  describe.each([true, false])('editor privacy (evidence=%s)', actionEvidence => {
    const options = { actionEvidence };
    it.each(['chromium', 'unnamed', 'textbox', 'searchbox'])('preserves verified %s prose for read and find', async shape => {
      const f = fixture(), nodes = wiki();
      if (shape !== 'chromium') delete nodes[0]!.value;
      if (shape === 'unnamed') nodes[0]!.name.value = '';
      if (shape.endsWith('box')) nodes[0]!.role.value = shape;
      f.page.nodes = nodes;
      const inspected: number[] = [];
      f.page.inspect = id => { inspected.push(id); return { safe: true }; };
      const read = await f.executor.read(options);
      const prose = ['Public wiki paragraph one.', 'Second public paragraph.'];
      expect(read.nodes.filter(n => n.role === 'StaticText').map(n => n.name)).toEqual(prose);
      expect((await f.executor.find({ text: 'paragraph' }, options)).nodes.map(n => n.name)).toEqual(prose);
      expect(inspected).toEqual([23, 23]);
    });
    it.each(['protected', 'missing-id', 'ignored', 'unresolved', 'error', 'sensitive', 'name', 'malformed', 'partial'])(
      'fails closed on a %s editor even without AX value or a direct query hit', async reason => {
        const f = fixture(), nodes = wiki(), root = nodes[0]!;
        delete root.value;
        if (reason === 'protected') root.protected = true;
        if (reason === 'missing-id') delete root.backendDOMNodeId;
        if (reason === 'ignored') root.ignored = true;
        if (reason === 'name') root.name.value = 'Password';
        if (reason === 'partial') Object.assign(root, { role: { value: 'textbox' }, properties: [], childIds: [] });
        f.page.nodes = nodes;
        f.page.inspect = () => {
          if (reason === 'error') throw Error('Detached');
          if (reason === 'malformed') return { safe: true, separate: 'unknown' };
          return reason === 'unresolved' ? {} : { safe: reason !== 'sensitive' };
        };
        expect((await f.executor.read(options)).nodes.some(n => n.name.includes('paragraph'))).toBe(false);
        expect((await f.executor.find({ text: 'paragraph' }, options)).nodes).toEqual([]);
      });
    it.each(['ax', 'dom'])('isolates %s nested fields and their aggregate, while keeping verified siblings', async boundary => {
      const f = fixture(), nodes = wiki();
      if (boundary === 'ax') nodes[1]!.role.value = 'textbox';
      f.page.nodes = nodes;
      f.page.inspect = id => id === 23 && boundary === 'dom' ? { safe: true, separate: true } : { safe: id !== 24 };
      const read = await f.executor.read(options);
      expect(JSON.stringify(read)).not.toContain('Public wiki paragraph one.');
      expect(read.nodes[0]?.value).toBeUndefined();
      expect(read.nodes.some(n => n.name === 'Second public paragraph.')).toBe(true);
      const result = await f.executor.action({ kind: 'fill', ref: read.nodes[0]!.ref, text: 'typed' }, options);
      expect(result.readback).toBeUndefined();
      expect(result.evidence?.redacted).toBe(actionEvidence ? true : undefined);
      expect((await f.executor.find({ text: 'paragraph' }, options)).nodes.map(n => n.name)).toEqual(['Second public paragraph.']);
    });
    it('hides the subtree when the budget for valueless checks runs out', async () => {
      const f = fixture(), nodes = wiki();
      delete nodes[0]!.value;
      f.page.nodes = [...Array.from({ length: 64 }, (_, i) => ({ ...nodes[0], nodeId: String(i+200), childIds: [] })), ...nodes];
      const read = await f.executor.read(options);
      expect(f.page.privacy).toHaveLength(64);
      expect(read.nodes.some(n => n.name.includes('paragraph'))).toBe(false);
      expect((await f.executor.find({ text: 'paragraph' }, options)).nodes).toEqual([]);
    });
  });
  it.each([true, false])('does not publish rich editor contents as AX links or text (evidence=%s)', async actionEvidence => {
    const f = fixture(), options = { actionEvidence };
    f.page.sensitive = true;
    for (const value of [undefined, { value: 'PRIVATE' }]) {
      f.page.nodes = [
        { nodeId: '1', parentId: '0', childIds: ['2'], backendDOMNodeId: 1, role: { value: 'generic' },
          properties: [{ name: 'editable', value: { value: 'richtext' } }], value },
        { nodeId: '2', parentId: '1', childIds: ['3'], backendDOMNodeId: 2, role: { value: 'link' }, name: { value: 'PRIVATE' } },
        { nodeId: '3', parentId: '2', backendDOMNodeId: 3, role: { value: 'StaticText' }, name: { value: 'PRIVATE' } },
      ];
      expect(JSON.stringify(await f.executor.read(options))).not.toContain('PRIVATE');
      expect((await f.executor.find({ text: 'PRIVATE' }, options)).nodes).toEqual([]);
    }
  });
  it.each([true, false])('does not match a protected value echoed in an AX label (evidence=%s)', async actionEvidence => {
    const f = fixture(), options = { actionEvidence };
    f.page.sensitive = true;
    f.page.nodes = [{ nodeId: '1', parentId: '0', backendDOMNodeId: 1, role: { value: 'textbox' },
      name: { value: 'Input: PRIVATE' }, value: { value: 'PRIVATE' } }];
    expect(JSON.stringify(await f.executor.read(options))).not.toContain('PRIVATE');
    expect((await f.executor.find({ text: 'PRIVATE' }, options)).nodes).toEqual([]);
    expect((await f.executor.find({ role: 'textbox' }, options)).nodes[0]?.name).toBe('');
  });
  it.each([['😀'.repeat(513), 'small'], [false, Array(101).fill('')], [true, ['中'.repeat(512), 'a'.repeat(512), 'b']],
    [['a'.repeat(513)], ['x']]] as [BrowserActionReadback, BrowserActionReadback][])('omits both sides and differences for oversized values %#', (before, after) => {
    const progress = vi.fn(), collector = new ActionEvidence(progress);
    collector.compare(before, after, false, true);
    collector.record('observed');
    expect(collector.attach({})).toEqual({ evidence: { observed: true, redacted: true, verified: true } });
    expect(progress).toHaveBeenCalledWith({ observed: true, redacted: true, verified: true });
  });
  it('extracts strict AX state without inventing unavailable values', () => {
    const props = (values: Json) => Object.entries(values).map(([name, value]) => ({ name, value: { value } }));
    expect(controlState(props({ checked: 'mixed', disabled: true, editable: 'plaintext', selected: false, expanded: true, level: 64 })))
      .toEqual({ checked: 'mixed', disabled: true, editable: false, selected: false, expanded: true, level: 64 });
    expect(controlState(props({ checked: 'false', editable: 'richtext' }))).toEqual({ checked: false, editable: true });
    expect(controlState(props({ checked: 'on', expanded: 0, level: 65, editable: 'false' }))).toEqual({});
  });
  it.each(['password','one-time-code','otp_code','cc-number','cardNumber','验证码'])('redacts %s on a semantic shadow ancestor', marker => {
    const key = marker === 'cc-number' ? 'autocomplete' : 'aria-label';
    const window = {}, parent = { getAttribute: (attribute: string) => attribute === key ? marker : null };
    const node = { nodeType: 1, isConnected: true, ownerDocument: { defaultView: window }, tagName: 'INPUT', type: 'text',
      getAttribute: () => null, matches: () => false, closest: () => null, getRootNode: () => ({ host: parent }) };
    expect(runInNewContext(`(${CONTROL_PRIVACY}).call(node)`, { node, window })).toMatchObject({ safe: false });
  });
});
