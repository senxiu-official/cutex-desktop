import { describe, expect, it } from 'vitest';
import { BROWSER_EDIT_KEYS, endsBrowserActionBatch, hasSideEffects, isBrowserEditAction,
  parseBrowserAction, parseBrowserOperation, parseBrowserOperationResult, ProtocolError } from '../src';

describe('browser-edit-actions-v1', () => {
  const dbl = { kind: 'dblclick', ref: 'r' } as const;
  const press = (key: string) => ({ kind: 'press', key, ref: 'r' } as const);
  it('adds one closed ref shape and keeps the two existing receipt shapes', () => {
    for (const op of [{ kind: 'tab.act', action: dbl }, { kind: 'tab.actBatch', actions: [press('End'), dbl] }]) {
      expect(parseBrowserOperation(op)).toEqual(op);
      expect(hasSideEffects(parseBrowserOperation(op))).toBe(true);
    }
    expect(endsBrowserActionBatch(dbl)).toBe(true);
    expect(isBrowserEditAction(dbl)).toBe(true);
    for (const result of [
      { kind: 'tab.act', pageGeneration: 1, navigation: 'committed', newTab: true },
      { kind: 'tab.actBatch', steps: [{ status: 'failed', code: 'outcome_unknown', kind: 'dblclick', ref: 'r' }] },
    ]) expect(parseBrowserOperationResult(result)).toEqual(result);
  });
  it.each([{}, { ref: '' }, { ref: 'a'.repeat(257) }, { ref: 'a', clickCount: 2 }, { ref: 'a', x: 0 },
    { ref: 'a', dialog: {} }, { ref: 'a', key: 'Space' }, { ref: 'a', editActions: true }, { ref: 'a', script: '' }])
    ('rejects malformed or extended dblclick %j', fields => {
      const action = { kind: 'dblclick', ...fields };
      expect(() => parseBrowserAction(action)).toThrow(ProtocolError);
      expect(() => parseBrowserOperation({ kind: 'tab.actBatch', actions: [press('End'), action] })).toThrow(ProtocolError);
    });
  it.each([{ kind: 'tab.act', pageGeneration: 1, dblclick: true }, { kind: 'tab.act', pageGeneration: 1, navigation: 'maybe' },
    { kind: 'tab.actBatch', steps: [{ status: 'done', clickCount: 2 }] },
    { kind: 'tab.actBatch', steps: [{ status: 'failed', code: 'unknown', kind: 'dblclick', key: 'a' }] }])
    ('rejects extra receipt fields or malformed values %j', result => expect(() => parseBrowserOperationResult(result)).toThrow(ProtocolError));
  it('keeps commit order and exact negotiation separate from legacy spellings', () => {
    for (const key of [...BROWSER_EDIT_KEYS, ...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz']) {
      expect(isBrowserEditAction(press(key))).toBe(true);
      expect(endsBrowserActionBatch(press(key))).toBe(key === 'Space');
    }
    for (const key of ['enter', 'Ctrl+Enter', 'Shift+Enter', 'Control+A', 'Cmd+A', 'Meta+a', 'Ctrl+a', 'SS', 'space', 'Å', 'ｂ', '0'])
      expect(isBrowserEditAction(press(key))).toBe(false);
    expect(endsBrowserActionBatch(press('Command+Return'))).toBe(true);
    expect(endsBrowserActionBatch(press('Shift+Enter'))).toBe(false);
  });
});
