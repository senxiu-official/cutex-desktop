import { describe, expect, it, vi } from 'vitest';
import { BrowserCdpExecutor, type CdpEvent } from '../src/index.js';
import { READ_CONTENT } from '../src/content.js';
import fixture from '../fixtures/cdp-shapes.json';

function setup() {
  let generation = 0, emit!: (event: CdpEvent) => void;
  const observe = vi.fn<() => unknown>(() => ({ scopeId: '1'.repeat(32), text: 'ok', embeddedFrames: false }));
  const authorize = vi.fn(), ensureVisible = vi.fn(), allowUrl = vi.fn(() => true);
  const send = vi.fn(async (method: string, params: Record<string, unknown> = {}): Promise<unknown> => {
    switch (method) {
      case 'Page.getFrameTree': return fixture.frameTree;
      case 'Page.createIsolatedWorld': return { executionContextId: 19 };
      case 'Accessibility.getFullAXTree': return fixture.ax;
      case 'DOM.resolveNode': return { object: { objectId: 'element' } };
      case 'Runtime.evaluate': return { result: { objectId: 'window' } };
      case 'Runtime.callFunctionOn': return { result: { value: params.functionDeclaration === READ_CONTENT ? observe() : true } };
      default: return {};
    }
  });
  const x = new BrowserCdpExecutor({ send, onEvent(cb) { emit = cb; return () => {}; }, onDetach: () => () => {} },
    { authorize, ensureVisible, allowUrl, nextPageGeneration: () => ++generation });
  return { x, send, observe, emit, authorize, ensureVisible, allowUrl };
}

describe('isolated main-document content observation', () => {
  it('passes literal arguments only, no cursor, no focus, no input and no default-world fallback', async () => {
    const f = setup(), heading = '");throw "not script"; //';
    await f.x.readContent({ format: 'text', heading, cursor: 'opaque' });
    expect(f.send).toHaveBeenCalledWith('Page.createIsolatedWorld', expect.objectContaining({ frameId: 'main', grantUniveralAccess: false }));
    expect(f.send).toHaveBeenCalledWith('Runtime.callFunctionOn', { functionDeclaration: READ_CONTENT, executionContextId: 19,
      arguments: [{ value: 'text' }, { value: 'main' }, { value: heading }], returnByValue: true });
    expect(f.send.mock.calls.map(([m]) => m)).toEqual(['Page.enable', 'DOM.enable', 'Runtime.enable', 'Page.getFrameTree',
      'Page.createIsolatedWorld', 'Runtime.callFunctionOn']);
    expect(f.ensureVisible).not.toHaveBeenCalled();
  });
  it('resolves only active main-frame refs and does not renew or discard them', async () => {
    const f = setup(), snapshot = await f.x.read(), within = snapshot.nodes.find(n => n.name === 'Submit')!.ref;
    const query = { format: 'code', within } as const;
    for (let i = 1; i <= 2; i++) expect((await f.x.readContent(query)).snapshotId).toBe(snapshot.snapshotId + i);
    expect(f.send).toHaveBeenCalledWith('DOM.resolveNode', { backendNodeId: 3, executionContextId: 19 });
    expect(f.send).toHaveBeenCalledWith('Runtime.callFunctionOn', expect.objectContaining({ objectId: 'element', functionDeclaration: READ_CONTENT }));
    await expect(f.x.readContent({ ...query, within: snapshot.nodes.find(n => n.name === 'OOP child')!.ref }))
      .rejects.toMatchObject({ code: 'unsupported_frame' });
    await f.x.read();
    await expect(f.x.readContent(query)).rejects.toMatchObject({ code: 'stale_ref' });
    expect(f.observe).toHaveBeenCalledTimes(2);
  });
  it('rejects a navigation racing the observation', async () => {
    const f = setup();
    f.observe.mockImplementation(() => {
      f.emit({ method: 'Page.frameStartedLoading', params: { frameId: 'main' } });
      return { scopeId: '1'.repeat(32), text: 'old', embeddedFrames: false };
    });
    await expect(f.x.readContent({ format: 'json' })).rejects.toMatchObject({ code: 'stale_ref' });
  });
  it('uses the actual text backend node, not the wider clickable parent', async () => {
    const f = setup();
    const send = f.send.getMockImplementation()!;
    f.send.mockImplementation(async (method, params) => method === 'Accessibility.getFullAXTree' ? { nodes: [
      { nodeId: '1', backendDOMNodeId: 13, role: { value: 'paragraph' }, childIds: ['2'] },
      { nodeId: '2', parentId: '1', backendDOMNodeId: 14, role: { value: 'StaticText' }, name: { value: 'Only this' } },
    ] } : send(method, params));
    const { nodes } = await f.x.find({ text: 'Only this' });
    await f.x.readContent({ format: 'text', within: nodes[0]!.ref });
    expect(f.send).toHaveBeenCalledWith('DOM.resolveNode', { backendNodeId: 14, executionContextId: 19 });
  });
  it('runs neither inspection nor fallback on a denied URL', async () => {
    const f = setup();
    f.allowUrl.mockReturnValue(false);
    await expect(f.x.readContent({ format: 'text' })).rejects.toMatchObject({ code: 'permission_denied' });
    expect(f.observe).not.toHaveBeenCalled();
  });
  it.each(['/__cutex/auth?ticket=fake', '/%5f%5fcutex/auth', '/?cutex_ticket=fake'])('rejects a private service hop %#', async path => {
    const f = setup(), send = f.send.getMockImplementation()!;
    f.send.mockImplementation(async (method, params) => method === 'Page.getFrameTree'
      ? { frameTree: { frame: { id: 'main', url: 'http://test.svc.localhost:4242' + path } } } : send(method, params));
    await expect(f.x.readContent({ format: 'text' })).rejects.toMatchObject({ code: 'permission_denied' });
    expect(f.observe).not.toHaveBeenCalled();
  });
  it.each([
    [{ error: 'ambiguous_heading' }, 'invalid_request'], [{ error: 'no_heading' }, 'invalid_request'],
    [{ error: 'ambiguous_main' }, 'invalid_request'], [{ error: 'too_large' }, 'message_too_large'],
    [{ error: 'unsupported_frame' }, 'unsupported_frame'], [{ text: 'unknown' }, 'transport_error'],
    [{ text: 'x', scopeId: 'a'.repeat(32), embeddedFrames: false, url: 'private' }, 'transport_error'],
  ] as const)('validates isolated answers %#', async (result, code) => {
    const f = setup();
    f.observe.mockReturnValue(result);
    await expect(f.x.readContent({ format: 'json' })).rejects.toMatchObject({ code });
    if (code === 'invalid_request')
      await expect(f.x.readContent({ format: 'json', cursor: 'abc' })).rejects.toMatchObject({ code: 'stale_ref' });
  });
});
