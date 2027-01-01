// One tab per service (owner 2026-12-09, 「很不错！」): opening a service that already has a tab in this window shows that
// tab instead of a new one. Rules (docs/areas/services-shelf.md):
//   · only tabs this window shows: the current conversation's private zone first, then this window's 公共区; found there,
//     it is shown where it is (never moved to the other zone). A tab only in another agent's private zone is not in this
//     window's layout: a new tab opens as before, without a notice. Another window's tabs are its own layout.
//   · never a tab an agent opened, or one an agent holds now (its browser lease), or a tab still being opened;
//   · the same host and service only: two hosts' services of one name are two services;
//   · a plain open (no path, or "/") leaves the page where it is; a deep link (a path) goes there in that tab;
//   · forced new: middle click, Ctrl / Cmd + click, 「在新标签页打开」; per service 打开方式 「每次新开」 (prefs serviceOpenNew).
// The browser module supplies what only it knows (who holds a tab, navigating its body) through setServiceTabHooks.
import { hostKey } from "./hostKeys";
import { getUiPrefs, setUiPref } from "./prefs";
import { locate, type SideLayout } from "./sideLayout";
import { SERVICE_COMPONENT } from "./sideKinds";

export interface ServiceTabHooks {
  /** An agent holds this tab now (main's view has its lease). */
  heldByAgent(hostId: string, tabKey: string): boolean;
  /** Sends the tab to `url` (a cutex:service/ address); false when the tab cannot take it. */
  navigate(hostId: string, tabKey: string, url: string): boolean;
  /** Reopen a failed service page in place; a healthy mounted page stays as it is. */
  reopen?(hostId: string, tabKey: string): void;
}

let hooks: ServiceTabHooks | null = null;

/** The browser module's runtime registers its hooks; returns the unregister. */
export function setServiceTabHooks(next: ServiceTabHooks): () => void {
  hooks = next;
  return () => {
    if (hooks === next) hooks = null;
  };
}

export const serviceTabHooks = (): ServiceTabHooks | null => hooks;

/** The slug of a cutex:service/<slug>[/path] address, else null. */
export function serviceSlugOfUrl(url: unknown): string | null {
  if (typeof url !== "string" || !url.startsWith("cutex:service/")) return null;
  const rest = url.slice("cutex:service/".length);
  const slug = rest.split(/[/?#]/, 1)[0] ?? "";
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug) ? slug : null;
}

/** A path that names a place inside the service (a deep link), not just the service. */
export const isDeepPath = (path: string | null | undefined): boolean => !!path && path !== "/" && path.replace(/^\/+/, "") !== "";

/** The service's address with `path`. */
export const serviceTabUrl = (slug: string, path: string): string => `cutex:service/${slug}${path.startsWith("/") ? path : `/${path}`}`;

type TabState = { url?: unknown; tabKey?: unknown; agentOpened?: unknown; pendingOpen?: unknown };

/**
 * The tab to reuse for service `slug` of host `hostId` in this window's layout, or null. `visible`: the side view's
 * rule (lib/sideLayout instanceVisible); `held`: an agent holds the tab now.
 */
export function findServiceTab(layout: SideLayout, slug: string, hostId: string, visible: (id: string) => boolean, held: (hostId: string, tabKey: string) => boolean): string | null {
  let best: { id: string; shared: boolean; at: number } | null = null;
  for (const [id, inst] of Object.entries(layout.instances)) {
    if (inst.kind !== SERVICE_COMPONENT || inst.binding.kind !== "host" || inst.binding.hostId !== hostId) continue;
    const state = (inst.state ?? {}) as TabState;
    if (serviceSlugOfUrl(state.url) !== slug || state.agentOpened || state.pendingOpen) continue;
    if (typeof state.tabKey === "string" && held(hostId, state.tabKey)) continue;
    const at = locate(layout, id);
    if (!at || !visible(id)) continue;
    const shared = !!at.page.shared;
    const time = inst.lastActiveAt ?? 0;
    // The private zone first, then the 公共区; within a zone the tab used last.
    if (!best || (best.shared && !shared) || (best.shared === shared && time > best.at)) best = { id, shared, at: time };
  }
  return best?.id ?? null;
}

/** 打开方式 of one service: "reuse" (default) or "new" (every open a new tab). */
export type ServiceOpenMode = "reuse" | "new";

export function serviceOpenMode(hostId: string, slug: string): ServiceOpenMode {
  return getUiPrefs().serviceOpenNew.includes(hostKey(hostId, slug)) ? "new" : "reuse";
}

export function setServiceOpenMode(hostId: string, slug: string, mode: ServiceOpenMode): void {
  const key = hostKey(hostId, slug);
  const rest = getUiPrefs().serviceOpenNew.filter((k) => k !== key);
  setUiPref("serviceOpenNew", mode === "new" ? [...rest, key] : rest);
}

/** A click that asks for a new tab: middle click, or Ctrl (Cmd on macOS) + click. */
export function forcesNewTab(event: { button?: number; ctrlKey?: boolean; metaKey?: boolean }, mac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform)): boolean {
  if (event.button === 1) return true;
  return mac ? !!event.metaKey : !!event.ctrlKey;
}
