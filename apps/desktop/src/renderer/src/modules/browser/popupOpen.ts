// A web page's popup (target=_blank / window.open in a tab's guest; main minted the new tab, event `new-tab`):
// the new tab opens in the Shelf that holds the opener tab (docs/design/017-open-in-own-shelf.md) — the other
// workspace's too, the focus stays. The press that made it happened inside the guest, so no press reached the
// window to give that workspace the focus first (lib/shelfSource focusPeer). Opener gone: the focused Shelf.
// Also main's other events about a tab that can sit in either workspace's Shelf: `pressed` (the owner pressed in
// its page: a press in its pane, lib/shelfSource pressInstance) and `reveal` (bring it forward where it is).
// Multi-window P5: a tab can be drawn in a desk window; each of these events acts in the window that holds the
// tab (inBrowserTabWindow), so a popup opens next to its opener there, not in the window the owner works in.
import type { BrowserEvent } from "../../../../shared/browser";
import type { SideInstanceInfo, SideOpen, SideOpenResult, SideRevealResult, SideRevealTarget } from "../slots";
import type { Json } from "../types";
import { findInstanceAnywhere, instanceOwner, useSide, withLiveShelf } from "../../lib/sideLayoutStore";
import { currentWindow, inWindow } from "../../lib/windowScope";
import { pressInstance } from "../../lib/shelfSource";
import { opensElsewhere, sideOpenFrom } from "../../lib/shelfTarget";
import { BROWSER_TAB, SERVICE_TAB, SITE_TAB, browserNavigationUrl, isBrowserKind, isBrowserTabKey } from "./browserState";

/** newTabOwner: main minted the new tab in the owner pool (仍然打开 on a private navigation an agent-pool tab could not
 * make): it opens as the owner's tab; the opener's agent pool stays out of it. */
type PopupEvent = Pick<BrowserEvent, "hostId" | "tabKey" | "pool" | "newTabUrl" | "newTabKey" | "newTabOwner" | "newTabSite" | "newTabOutside">;

/** The side instance of host `hostId`'s browser tab `tabKey`, in any live Shelf. `bound`: host- / agent-bound only. */
export function browserTabInstance(hostId: string, tabKey: string, bound = false): string | null {
  return findInstanceAnywhere((inst) => {
    const st = inst.state;
    return isBrowserKind(inst.kind) && inst.binding.hostId === hostId && !!st && typeof st === "object" && !Array.isArray(st) && st.tabKey === tabKey
      && (!bound || inst.binding.kind === "host" || inst.binding.kind === "agent");
  });
}

/**
 * Runs `fn` in the app window (the main one or a desk, lib/windowScope) whose Shelves hold host `hostId`'s tab
 * `tabKey` — the current window first; held nowhere (or no key): in the current window.
 */
export function inBrowserTabWindow<T>(hostId: string, tabKey: string | undefined, fn: () => T): T {
  if (tabKey) {
    const here = currentWindow();
    for (const key of [here, ...useSide.windows().filter((k) => k !== here)]) {
      if (inWindow(key, () => browserTabInstance(hostId, tabKey))) return inWindow(key, fn);
    }
  }
  return fn();
}

/** main's `pressed`: the owner pressed in the tab's page — a press in its pane (its workspace takes the focus). */
export function pressBrowserTab(event: Pick<BrowserEvent, "hostId" | "tabKey">): void {
  const id = event.tabKey ? browserTabInstance(event.hostId, event.tabKey) : null;
  if (id) pressInstance(id);
}

/**
 * main's `reveal` (an agent acts on a tab that is not in view): this existing host- / agent-bound instance comes
 * forward where it is. In the focused Shelf through the module's own services (`side`, as before); else in the other
 * workspace's live Shelf, with the focus left where it is (design 017; that Shelf unfolds: the agent needs the page
 * on screen). Never opens a replacement. Null: no such instance.
 */
export function revealBrowserTab(event: Pick<BrowserEvent, "hostId" | "tabKey">, side: { list(kind: string): readonly SideInstanceInfo<Json>[]; reveal(target: SideRevealTarget): SideRevealResult }): SideRevealResult | null {
  // list() is the focused Shelf (the current scope).
  const here = [...side.list(BROWSER_TAB), ...side.list(SERVICE_TAB), ...side.list(SITE_TAB)].find((instance) => instance.state && typeof instance.state === "object" && !Array.isArray(instance.state) && instance.state.tabKey === event.tabKey
    && (instance.binding.kind === "host" || instance.binding.kind === "agent") && instance.binding.hostId === event.hostId);
  if (here) return side.reveal({ instanceId: here.id });
  const id = event.tabKey ? browserTabInstance(event.hostId, event.tabKey, true) : null;
  const owner = id ? instanceOwner(id) : null;
  return id && owner ? withLiveShelf(owner, () => side.reveal({ instanceId: id })) : null;
}

/**
 * Opens a popup's new tab (null: not an http(s) / cutex:service URL / a service page, an agent-pool or owner-minted tab without its minted key). `open`: the
 * module's services.side.open, used when the opener is in the focused Shelf (or gone).
 */
export function openPopupTab(event: PopupEvent, open: SideOpen): SideOpenResult | null {
  const url = browserNavigationUrl(event.newTabUrl);
  const owner = event.newTabOwner === true;
  // A page of a service on this host: main names it by its cutex:service/ address (and always mints its key).
  const service = !!url && url.startsWith("cutex:service/");
  if (!url || !(service || /^https?:/.test(url)) || ((owner || service || event.pool === "agent") && !isBrowserTabKey(event.newTabKey))) return null;
  // Main minted the new tab's key in the opener's pool — or, with newTabOwner, in the owner's pool whatever the
  // opener's — and holds the exact URL / form body for it.
  const params: Record<string, string | boolean> = owner ? { url, tabKey: event.newTabKey!, ownerTab: true } : event.pool === "agent" ? { url, tabKey: event.newTabKey!, agentOpened: true }
    : isBrowserTabKey(event.newTabKey) ? { url, tabKey: event.newTabKey, ownerTab: true } : { url };
  const opener = event.tabKey ? browserTabInstance(event.hostId, event.tabKey) : null;
  const source = opener ? { instanceId: opener } : null;
  const opts = { binding: { kind: "host" as const, hostId: event.hostId }, focus: false };
  // 站点锁定浏览器 (main decides, install.ts): an on-site new window of a locked tab is a new tab of that site's page,
  // beside its opener; an off-site one a tab of the ordinary browser (its own page 「我的浏览器」), never beside it.
  if (event.newTabSite) {
    // Main always mints the locked tab's key; without one there is no tab (never an unlocked stand-in).
    if (!isBrowserTabKey(event.newTabKey)) return null;
    const siteParams = { url, tabKey: event.newTabKey, ownerTab: true, site: event.newTabSite };
    return source ? sideOpenFrom(source, SITE_TAB, siteParams, opts) : open(SITE_TAB, siteParams, opts);
  }
  if (event.newTabOutside) return open(BROWSER_TAB, params, { ...opts, focus: true });
  // That service's tab on its opener's page, never a web tab on the 浏览器 page (owner report 2026-11-18).
  if (service) return source ? sideOpenFrom(source, SERVICE_TAB, params, opts) : open(SERVICE_TAB, params, opts);
  // An owner tab's popup goes beside its opener (design 017: the opener's page) — also when the owner keeps a second page of
  // browser tabs besides 「我的浏览器」 (owner 2026-12-05, as for ChatGPT). Agent-pool popups keep the module's open.
  return opensElsewhere(source) || (source && params.ownerTab === true) ? sideOpenFrom(source, BROWSER_TAB, params, opts) : open(BROWSER_TAB, params, opts);
}
