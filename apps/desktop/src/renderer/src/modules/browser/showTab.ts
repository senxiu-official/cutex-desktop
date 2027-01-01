// 「显示这个标签」 (owner 2026-12-02, short-term fix for an agent that can read an owner-identity tab but not type or
// click in it): main refuses a write on an owner-pool page that is not on screen / does not hold the app's keyboard
// focus, and asks the owner to show it (an owner notice of kind "show"). The button in that notice, in the message
// record and in the Maid row all come here: bring the tab's card forward where it is (runtime's revealer, design 017)
// and let the tab's body redeem the notice and put the focus in the page. The click is the owner's gesture; nothing
// here grants or resumes anything.

type Revealer = (hostId: string, tabKey: string) => boolean;
type Listener = (hostId: string, tabKey: string) => boolean;

let revealer: Revealer | null = null;
const listeners = new Set<Listener>();
/** A request whose body was not mounted yet (a held card that mounts on reveal): taken by the body when it mounts. */
const pending = new Map<string, number>();
const PENDING_MS = 5000;
const key = (hostId: string, tabKey: string) => JSON.stringify([hostId, tabKey]);

/** runtime.ts: reveals the tab's existing instance (never opens a replacement). Returns the unregister. */
export function setBrowserTabRevealer(fn: Revealer): () => void {
  revealer = fn;
  return () => { if (revealer === fn) revealer = null; };
}

/** BrowserBody: handles a show request for its own tab (returns true when it is that tab's body). */
export function onBrowserTabShow(fn: Listener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** BrowserBody on mount: a show request for this tab made just before (the reveal mounted it). */
export function takePendingBrowserTabShow(hostId: string, tabKey: string, now = Date.now()): boolean {
  const at = pending.get(key(hostId, tabKey));
  pending.delete(key(hostId, tabKey));
  return at !== undefined && now - at <= PENDING_MS;
}

/** The owner's click on 「显示这个标签」. False: the tab is not open anywhere (closed meanwhile). */
export function showBrowserTab(hostId: string, tabKey: string, now = Date.now()): boolean {
  let shown = false;
  try { shown = revealer?.(hostId, tabKey) === true; } catch { shown = false; }
  if (!shown) return false;
  let handled = false;
  for (const listener of [...listeners]) { try { handled = listener(hostId, tabKey) || handled; } catch { /* next */ } }
  if (!handled) pending.set(key(hostId, tabKey), now);
  return true;
}

export function resetBrowserTabShowForTests(): void { revealer = null; listeners.clear(); pending.clear(); navListeners.clear(); navPending.clear(); serviceReopenListeners.clear(); }

const serviceReopenListeners = new Set<Listener>();

export function onBrowserServiceReopen(listener: Listener): () => void {
  serviceReopenListeners.add(listener);
  return () => { serviceReopenListeners.delete(listener); };
}

/** A hidden card without a mounted listener opens its saved address when the Shelf reveals it. */
export function reopenBrowserService(hostId: string, tabKey: string): void {
  for (const listener of serviceReopenListeners) if (listener(hostId, tabKey)) return;
}

// A service opened again with a path (owner 2026-12-09, lib/serviceTabReuse): its existing tab goes there. The tab's body
// navigates like the owner's own address entry; a body not mounted yet takes the address when it mounts.
type NavListener = (hostId: string, tabKey: string, url: string) => boolean;
const navListeners = new Set<NavListener>();
const navPending = new Map<string, { url: string; at: number }>();

/** BrowserBody: handles a navigation request for its own tab (returns true when it is that tab's body). */
export function onBrowserTabNavigate(fn: NavListener): () => void {
  navListeners.add(fn);
  return () => { navListeners.delete(fn); };
}

/** BrowserBody on mount: an address asked for this tab just before (its card mounted on reveal). */
export function takePendingBrowserTabNavigate(hostId: string, tabKey: string, now = Date.now()): string | null {
  const entry = navPending.get(key(hostId, tabKey));
  navPending.delete(key(hostId, tabKey));
  return entry && now - entry.at <= PENDING_MS ? entry.url : null;
}

/** Sends tab `tabKey` of `hostId` to `url` (lib/services' reuse of a service tab for a deep link). */
export function navigateBrowserTab(hostId: string, tabKey: string, url: string, now = Date.now()): boolean {
  let handled = false;
  for (const listener of [...navListeners]) { try { handled = listener(hostId, tabKey, url) || handled; } catch { /* next */ } }
  if (!handled) navPending.set(key(hostId, tabKey), { url, at: now });
  return true;
}
