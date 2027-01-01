import { describe, expect, it } from 'vitest';
import { hasSideEffects, parseBrowserFindQuery, parseBrowserMessage, parseBrowserOperation, parseBrowserOperationResult,
  type BrowserLocatorQuery, type BrowserLocatorStep } from '../src';

const role = { by: 'role', value: 'button', name: 'Save', exact: true } as const;
const query: BrowserLocatorQuery = { locator: [role] };
const operation = (query: unknown) => ({ kind: 'tab.find', query });
const match = { count: 1, matched: true, elapsedMs: 8, visible: true, enabled: false };
const result = { kind: 'tab.find', snapshotId: 1, pageGeneration: 2, url: 'about:blank', truncated: false,
  nodes: [{ ref: 'r', role: 'button', name: 'Save' }], match };
const message = (result: unknown) => ({ type: 'result', protocolVersion: 1, hostId: 'host', deviceId: 'd', requestId: 'r',
  providerId: 'inApp', connectionGeneration: 1, status: 'succeeded', result });
const invalid = (query: unknown) => {
  expect(() => parseBrowserFindQuery(query)).toThrow();
  expect(() => parseBrowserOperation(operation(query))).toThrow();
};

describe('negotiable locator wire branch', () => {
  it.each(['attached', 'detached', 'visible', 'hidden', 'enabled', 'actionable'])('accepts %s, preserving read accounting', state => {
    const input = operation({ locator: Array(8).fill(role), state, timeoutMs: 8000, strict: false });
    expect(parseBrowserOperation(input)).toEqual(input);
    expect(hasSideEffects(parseBrowserOperation(input))).toBe(false);
  });
  it('uses code points and accepts both ordinal limits, inclusive', () => {
    const text = '🌏'.repeat(1024);
    for (const nth of [-1, 0, 9999]) {
      const locator: BrowserLocatorStep[] = [{ ...role, value: '🌏'.repeat(256), name: text, nth, hasText: text },
        { by: 'text', value: text, nth }, { by: 'label', value: text }, { by: 'placeholder', value: text }];
      expect(parseBrowserFindQuery({ locator, timeoutMs: 1 })).toEqual({ locator, timeoutMs: 1 });
    }
  });
  it.each([
    { locator: [] }, { locator: Array(9).fill(role) }, { locator: Array(2) }, { locator: role }, { locator: [null] },
    { ...query, role: 'button' }, { ...query, text: 'Save' }, { ...query, exact: true }, { ...query, limit: 1 },
    { ...query, strict: 0 }, { ...query, state: 'click' }, { ...query, frameId: 'child' },
    ...[0, 8001, NaN, Infinity, 1.5, '1'].map(timeoutMs => ({ ...query, timeoutMs })),
    ...[-2, 10000, .2, Infinity, 'last'].map(nth => ({ locator: [{ ...role, nth }] })),
    ...['css', 'text', 'placeholder', 'label', 'xpath'].map(by => ({ locator: [{ ...role, by }] })),
    ...[{ by: 'script' }, { value: '' }, { name: '' }, { hasText: '' }, { exact: 'true' }, { script: 'x' },
      { name: '🌏'.repeat(1025) }, { hasText: 'a'.repeat(1025) }, { value: '🌏'.repeat(257) },
      { by: 'label', value: 'a'.repeat(1025), name: undefined }].map(step => ({ locator: [{ ...role, ...step }] })),
  ])('rejects invalid query %#', invalid);
  it('never invokes accessors or opens a locator tunnel via a wait / batch', () => {
    let touched = false;
    invalid({ locator: [{ ...role, get name() { touched = true; return 'safe'; } }] });
    expect(touched).toBe(false);
    const action = { kind: 'wait', condition: { kind: 'element', query } };
    for (const input of [{ kind: 'tab.act', action }, { kind: 'tab.actBatch', actions: [action] },
      { kind: 'tab.act', action: { kind: 'click', ref: 'r', query } }]) expect(() => parseBrowserOperation(input)).toThrow();
  });
  it.each(['button', 'button#save.primary', 'div.row .value', '[disabled]', '[data-testid="任务 行"]',
    'section#my-id [name=task][type=text]', 'a '.repeat(7) + 'b', '.a'.repeat(8), "label[for='input']"])('accepts %s', value => {
    expect(parseBrowserFindQuery({ locator: [{ by: 'css', value }] })).toBeDefined();
  });
  it.each(['*', ' ', '#', '.1', 'a,button', 'a>button', 'div:has(input)', 'input:checked', ':visited',
    'a + b', 'a~b', 'a/*x*/b', '#a\\b', 'a\n', '[src]', '[href]', '[value="secret"]', '[data-token]',
    '[name^=a]', 'div[@id]', 'button[title="x"]{}', '.a'.repeat(9), 'a '.repeat(8) + 'b', 'a'.repeat(1025),
    '[name="abc" i]', 'a:nth-child(1)', 'a:focus', 'a[title="x\\"]'])('rejects selector %#', value => {
    invalid({ locator: [{ by: 'css', value }] });
  });
  it('round trips match metadata only on find and preserves legacy shapes', () => {
    const { match: _, ...legacy } = result;
    expect(parseBrowserOperationResult(legacy)).toEqual(legacy);
    expect(() => parseBrowserOperationResult({ ...result, kind: 'tab.snapshot' })).toThrow();
    for (const m of [match, { ...match, text: '🌏'.repeat(4096) },
      { ...match, matched: false, reason: 'covered', blocker: { role: 'x'.repeat(256), name: '🌏'.repeat(128) } },
      { count: 1, matched: false, elapsedMs: 0 }]) {
      const data = message({ ...result, match: m });
      expect(parseBrowserMessage(data)).toEqual(data);
    }
  });
  it.each([{ unknown: 1 }, { count: -1 }, { count: 0 }, { elapsedMs: .5 }, { count: Number.MAX_SAFE_INTEGER + 1 },
    { elapsedMs: -1 }, { matched: 'yes' }, { visible: 0 }, { enabled: null }, { text: '🌏'.repeat(4097) },
    { text: 'x', visible: false }, { reason: 'hidden' }, { matched: false, reason: 'click' },
    ...[{ role: '', name: '' }, { role: 'x'.repeat(257), name: '' }, { role: 'button', name: '🌏'.repeat(129) },
      { role: 'button', name: '', value: 'private' }].map(blocker => ({ matched: false, reason: 'covered', blocker })),
  ])('rejects malformed response %# at both boundaries', bad => {
    const data = { ...result, match: { ...match, ...bad } };
    expect(() => parseBrowserOperationResult(data)).toThrow();
    expect(() => parseBrowserMessage(message(data))).toThrow();
  });
  it('caps candidates even when the count is larger', () => {
    const data = { ...result, match: { count: 290, matched: false, reason: 'limit', elapsedMs: 12 }, truncated: true };
    expect(parseBrowserOperationResult({ ...data, nodes: Array(100).fill(result.nodes[0]) })).toBeDefined();
    expect(() => parseBrowserOperationResult({ ...data, nodes: Array(101).fill(result.nodes[0]) })).toThrow();
  });
  it('distinguishes a bounded node name from missing locator candidates on the wire', () => {
    const data = { ...result, nodes: [{ ...result.nodes[0]!, name: '文'.repeat(4096), truncated: true }] };
    expect(parseBrowserOperationResult(data)).toEqual(data);
    expect(parseBrowserMessage(message(data))).toEqual(message(data));
    expect(() => parseBrowserOperationResult({ ...data, truncated: true })).toThrow();
    expect(() => parseBrowserOperationResult({ ...data, nodes: [] })).toThrow();
  });
  it.each([
    { nodes: [], truncated: false }, { nodes: [], truncated: true },
    { nodes: result.nodes, truncated: true },
  ])('requires an explicit failed limit for partial results %#', partial => {
    const data = { ...result, ...partial };
    for (const invalidMatch of [match, { ...match, matched: false }, { ...match, matched: false, reason: 'disabled' }]) {
      expect(() => parseBrowserOperationResult({ ...data, match: invalidMatch })).toThrow();
      expect(() => parseBrowserMessage(message({ ...data, match: invalidMatch }))).toThrow();
    }
    expect(parseBrowserOperationResult({ ...data, match: { ...match, matched: false, reason: 'limit' } })).toBeDefined();
  });
  it.each([{ count: 2 }, { visible: false }, { visible: undefined }])('rejects text without a unique visible target %#', extra => {
    const data = { ...result, match: { ...match, ...extra, matched: false, reason: 'limit', text: 'x' } };
    expect(() => parseBrowserOperationResult(JSON.parse(JSON.stringify(data)))).toThrow();
  });
});
