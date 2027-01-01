import type { BROWSER_EDIT_KEYS } from '@cutex-desktop/browser-protocol';
import type { ExecutorKey } from './index.js';

// Chromium DOM key, physical code, virtual key and modifier bits. A bare
// letter goes through insertText instead, so it cannot invoke a page hotkey.
const EDIT_KEYS: Record<typeof BROWSER_EDIT_KEYS[number], ExecutorKey> = {
  Home: { key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 },
  End: { key: 'End', code: 'End', windowsVirtualKeyCode: 35 },
  Delete: { key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 },
  PageUp: { key: 'PageUp', code: 'PageUp', windowsVirtualKeyCode: 33 },
  PageDown: { key: 'PageDown', code: 'PageDown', windowsVirtualKeyCode: 34 },
  Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
  'Ctrl+A': { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 },
  'Meta+A': { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 4 },
};

export function editKeySpec(key: string): ExecutorKey | undefined {
  return Object.hasOwn(EDIT_KEYS, key) ? EDIT_KEYS[key as keyof typeof EDIT_KEYS] : undefined;
}

// Electron can still produce a click on the common ancestor (including the
// document root) when an interrupted press is released outside the viewport.
// Suppress only that cleanup click. A real mouseup still clears pressed state.
export const RELEASE_OUTSIDE = -16384;

// The first trusted click has to land on the same live leaf that will
// receive the second. Keep that object inside the isolated main-frame world.
export const ARM_DOUBLE_CLICK = `function(x, y) {
  const node = this, root = node.getRootNode();
  const win = node.ownerDocument.defaultView;
  const cancelClick = event => {
    // CDP and the DOM can use different units under zoom. Both axes of
    // our release stay far beyond the top left even at maximum zoom.
    if (event.isTrusted && event.button === 0 && event.buttons === 0 &&
        event.clientX < -1024 && event.clientY < -1024 && Math.abs(event.clientX - event.clientY) <= 1) {
      event.preventDefault();
      event.stopImmediatePropagation();
      // Keep the guard for a dblclick in the same event turn.
      win.setTimeout(cleanup, 0);
    }
  };
  let first, count = 0;
  const listener = event => {
    if (!event.isTrusted || event.button !== 0 || !(event.target === node || node.contains(event.target))) return;
    if (count === 0 && event.type === 'click' && event.detail === 1) {
      first = event.target;
      count = 1;
    } else if (event.target === first && event.detail === 2 &&
      (count === 1 && event.type === 'click' || count === 2 && event.type === 'dblclick')) count++;
    else count = -1;
  };
  win.addEventListener('click', cancelClick, true);
  win.addEventListener('dblclick', cancelClick, true);
  root.addEventListener('click', listener, true);
  root.addEventListener('dblclick', listener, true);
  // The debugger can detach before the normal remote cleanup runs.
  const cleanup = releasingOutside => {
    root.removeEventListener('click', listener, true);
    root.removeEventListener('dblclick', listener, true);
    // Runtime cleanup can overtake the queued mouseReleased. In that case
    // keep the guard through its click or until the bounded detach timer.
    if (releasingOutside) return;
    win.clearTimeout(timer);
    win.removeEventListener('click', cancelClick, true);
    win.removeEventListener('dblclick', cancelClick, true);
  };
  const timer = win.setTimeout(cleanup, 30000);
  return {
    read: () => ({
      first: count === 1 && node.isConnected && first.isConnected && root.elementFromPoint(x, y) === first
        && !first.closest(':disabled,[inert],[aria-disabled="true"]'),
      seen: count === 3,
    }),
    cleanup,
  };
}`;
