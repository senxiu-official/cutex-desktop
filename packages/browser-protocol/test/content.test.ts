import { describe, expect, it } from 'vitest';
import { hasSideEffects, parseBrowserOperation, parseBrowserOperationResult, ProtocolError } from '../src';

const snapshot = { kind: 'tab.snapshot', pageGeneration: 1, snapshotId: 2, url: 'about:blank', nodes: [], truncated: false };
const content = { format: 'text', text: 'hello', offset: 0 };
describe('browser-content-read-v1', () => {
  it.each(['text', 'code', 'json', 'table'])('accepts %s as a bounded read only', format => {
    for (const options of [{}, { within: 'x.y', maxChars: 256 }, { scope: 'main', heading: '😀'.repeat(256) },
      { scope: 'document', maxChars: 8192, cursor: '._:-azAZ09'.padEnd(128, '0') }]) {
      const value = { kind: snapshot.kind, content: { format, ...options } };
      expect(hasSideEffects(parseBrowserOperation(value))).toBe(false);
    }
    const value = { ...snapshot, truncated: true, content: { format, offset: 1, text: '😀'.repeat(8192), nextCursor: ':.' } };
    expect(parseBrowserOperationResult(value)).toEqual(value);
    expect(parseBrowserOperationResult({ ...snapshot, content: { format, offset: 0, text: '' } })).toBeDefined();
  });
  it.each([
    {}, null, [], { format: 'html' }, { format: 'text', within: 'ref', scope: 'main' },
    ...[{ within: '' }, { within: '#main' }, { within: 'a'.repeat(257) }, { scope: 'frame' }, { heading: '' },
      { heading: '😀'.repeat(257) }, { cursor: '' }, { cursor: '字' }, { cursor: 'aaa\n' }, { cursor: '0'.repeat(129) },
      { maxChars: 255 }, { maxChars: 8193 }, { maxChars: 400.5 }, { maxChars: '512' }, { code: 'document' },
      { xpath: '*' }, { frame: 'main' }, { offset: 256 }].map(extra => ({ format: 'text', ...extra })),
  ])('rejects invalid query %#', query => {
    expect(() => parseBrowserOperation({ kind: 'tab.snapshot', content: query })).toThrow(ProtocolError);
  });
  it.each([
    { nodes: [{ ref: 'f', name: '', role: 'link' }] }, { truncated: true }, { kind: 'tab.find' },
    { truncated: true, content: { ...content, text: '', nextCursor: 'x' } },
    { truncated: true, content: { ...content, nextCursor: 'é' } },
    ...[{ nextCursor: 'x' }, { offset: -1 }, { offset: 1.5 }, { offset: Number.MAX_SAFE_INTEGER + 1 },
      { text: '😀'.repeat(8193) }, { text: null }, { format: 'html' }, { cursor: 'x' }, { hidden: true }]
      .map(extra => ({ content: { ...content, ...extra } })),
  ])('rejects invalid response %#', extra => {
    expect(() => parseBrowserOperationResult({ ...snapshot, content, ...extra })).toThrow(ProtocolError);
  });
  it('keeps the legacy read and batch observation separate', () => {
    expect(parseBrowserOperation({ kind: 'tab.snapshot' })).toEqual({ kind: 'tab.snapshot' });
    expect(parseBrowserOperationResult(snapshot)).toEqual(snapshot);
    const batch = { kind: 'tab.actBatch', steps: [{ status: 'done' }], snapshot };
    expect(parseBrowserOperationResult(batch)).toEqual(batch);
    expect(() => parseBrowserOperationResult({ ...batch, snapshot: { ...snapshot, content } })).toThrow(ProtocolError);
  });
});
