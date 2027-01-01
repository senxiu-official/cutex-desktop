import { describe, it, expect } from 'vitest';
import { runInNewContext } from 'node:vm';
import { INSPECT } from '../src/page-functions.js';

type Json = Record<string, any>;
// A ticket number picker (2026-12-07, PA dr-7f73a5): the focusable <input type=number> is laid
// transparently (opacity 0) over the shown value; the −/+ are aria-hidden divs. Keys reach the
// input once focused, so a keyboard action may target it. Runs the real INSPECT source.
function inspect(action: string, change: { opacity?: string; tabIndex?: number; ariaHidden?: boolean; inert?: boolean;
  disabled?: boolean; size?: number; visibility?: string; covered?: boolean; type?: string } = {}) {
  const size = change.size ?? 34;
  const node: Json = {
    isConnected: true, nodeType: 1, tagName: 'INPUT', type: change.type ?? 'number', readOnly: false, tabIndex: change.tabIndex ?? 0,
    matches: (selector: string) => selector === ':disabled' && !!change.disabled,
    closest: (selector: string) => (selector === '[inert]' && change.inert) || (selector === '[aria-hidden="true"]' && change.ariaHidden) ? {} : null,
    getAttribute: () => null,
    getClientRects: () => (size > 0 ? [1] : []),
    getBoundingClientRect: () => ({ left: 100, top: 100, right: 100 + size, bottom: 100 + size, width: size, height: size }),
    contains: (other: unknown) => other === node,
  };
  const win: Json = { innerWidth: 1280, innerHeight: 720,
    getComputedStyle: () => ({ visibility: change.visibility ?? 'visible', display: 'block', opacity: change.opacity ?? '0' }) };
  node.ownerDocument = { defaultView: win, elementFromPoint: () => (change.covered ? { tagName: 'DIV' } : node) };
  node.getRootNode = () => node.ownerDocument;
  win.window = win;
  return runInNewContext(`(${INSPECT}).call(node, action)`, { node, action, ...win });
}

describe('INSPECT on a transparent focusable control (number picker)', () => {
  it('lets a keyboard press or fill reach it', () => {
    for (const action of ['press', 'fill']) {
      const result = inspect(action, { type: action === 'fill' ? 'text' : 'number' });
      expect(result.error, action).toBeUndefined();
      expect(result).toMatchObject({ x: 117, y: 117 });
    }
  });
  it('still refuses a click on it: the owner cannot see what it would hit', () => {
    expect(inspect('click')).toEqual({ error: 'not_actionable', reason: 'disabled_or_hidden' });
  });
  it('still refuses aria-hidden, inert, disabled, unfocusable, zero-size, invisible or covered controls', () => {
    const refused = { error: 'not_actionable', reason: 'disabled_or_hidden' };
    expect(inspect('press', { ariaHidden: true })).toEqual(refused);
    expect(inspect('press', { inert: true })).toEqual(refused);
    expect(inspect('press', { disabled: true })).toEqual(refused);
    expect(inspect('press', { tabIndex: -1 })).toEqual(refused);
    expect(inspect('press', { size: 0 })).toEqual(refused);
    expect(inspect('press', { visibility: 'hidden' })).toEqual(refused);
    expect(inspect('press', { covered: true })).toEqual({ error: 'not_actionable', reason: 'covered' });
  });
  it('keeps an opaque control unchanged for every action', () => {
    for (const action of ['press', 'fill', 'click']) expect(inspect(action, { opacity: '1', tabIndex: -1, type: action === 'fill' ? 'text' : 'number' }).error, action).toBeUndefined();
  });
});
