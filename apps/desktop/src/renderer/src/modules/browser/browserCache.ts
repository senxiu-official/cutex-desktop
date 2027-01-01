import { AGENT_IDENTITY_KEY, DEFAULT_BROWSER_IDENTITY_ID, isBrowserIdentityId, isListedIdentityId, LEGACY_AGENT_IDENTITY_ID, ONCE_IDENTITY_KEY } from "../../../../shared/browserIdentity";
import { browserCursorView } from "../../../../shared/browserCursor";
// Passive, host-scoped metadata only. Reading a tab never opens a guest or starts a poll.
import { BROWSER_ZOOM_BOUNDS, type BrowserTabIdentityView, type BrowserTabView } from "../../../../shared/browser";

/** r308: the tab's identity for its label — owner (a listed identity), own (an ag- key) or once (no id); a bounded name. */
function tabIdentityView(v: BrowserTabView["identity"]): BrowserTabIdentityView | undefined {
  if (!v || typeof v.name !== "string") return undefined;
  const name = browserTitle(v.name).slice(0, 80);
  if (v.kind === "owner" && isListedIdentityId(v.id)) return Object.freeze({ kind: "owner", id: v.id, name });
  if (v.kind === "own" && typeof v.id === "string" && AGENT_IDENTITY_KEY.test(v.id)) return Object.freeze({ kind: "own", id: v.id, name });
  if (v.kind === "once") return Object.freeze({ kind: "once", name });
  return undefined;
}
/** An agent-class identity key: legacy-agent, ag- or once- (absent: legacy-agent). */
const agentIdentityKey = (v: unknown): string | undefined =>
  typeof v === "string" && (v === LEGACY_AGENT_IDENTITY_ID || AGENT_IDENTITY_KEY.test(v) || ONCE_IDENTITY_KEY.test(v)) ? v : undefined;
import { browserError, browserTitle, MAX_BROWSER_INPUT, safeBrowserFavicon, safeBrowserUrl } from "./browserState";
import { browserLoginOrigin } from "./loginHint";
import { nextBlockedNavigation } from "./blockedNavigation";
import { nextOwnerNotices } from "./ownerNotices";

export function browserCacheKey(hostId: string, tabKey: string): string {
  return JSON.stringify([hostId, tabKey]);
}

export function createBrowserCache() {
  const views = new Map<string, Readonly<BrowserTabView>>();
  const listeners = new Set<() => void>();
  const notify = () => { for (const listener of listeners) listener(); };
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    get(hostId: string, tabKey: string) { return views.get(browserCacheKey(hostId, tabKey)); },
    all(): Iterable<Readonly<BrowserTabView>> { return views.values(); },
    update(view: BrowserTabView): boolean {
      const key = browserCacheKey(view.hostId, view.tabKey);
      const previous = views.get(key);
      if (previous?.guestId === view.guestId && previous.pageGeneration > view.pageGeneration) return false;
      views.set(key, Object.freeze({
        hostId: view.hostId, tabKey: view.tabKey, guestId: view.guestId,
        pageGeneration: view.pageGeneration, status: view.status,
        loading: view.loading, canGoBack: view.canGoBack, canGoForward: view.canGoForward,
        url: safeBrowserUrl(view.url, MAX_BROWSER_INPUT) ?? "about:blank", title: browserTitle(view.title),
        address: view.address?.kind === "blank" && view.url === "about:blank" ? { kind: "blank" } as const
          : view.address?.kind === "shortened" && /^https?:\/\/[^\s?#]+…$/u.test(view.address.text) && view.address.text.length <= 512
            ? Object.freeze({ kind: "shortened" as const, text: view.address.text }) : undefined,
        favicon: safeBrowserFavicon(view.favicon), error: view.error ? browserError(view.error) : undefined,
        zoom: typeof view.zoom === "number" && Number.isFinite(view.zoom) && view.zoom >= BROWSER_ZOOM_BOUNDS.min && view.zoom <= BROWSER_ZOOM_BOUNDS.max && view.zoom !== 1 ? view.zoom : undefined,
        pool: view.pool === "agent" ? "agent" : "owner",
        // 浏览器身份 of an owner tab (absent: the default identity; never for the agent pool).
        browserIdentityId: view.pool !== "agent" && isBrowserIdentityId(view.browserIdentityId) && view.browserIdentityId !== DEFAULT_BROWSER_IDENTITY_ID ? view.browserIdentityId : undefined,
        agentIdentity: agentIdentityKey(view.agentIdentity),
        identity: tabIdentityView(view.identity),
        desktopLoopback: view.desktopLoopback === true ? true : undefined,
        lease: view.lease ? Object.freeze({ ...view.lease }) : undefined,
        confirmedOpen: view.confirmedOpen,
        sitePermission: view.sitePermission && ["waiting", "held", "hidden", "timeout"].includes(view.sitePermission.state) && typeof view.sitePermission.origin === "string"
          ? Object.freeze({ state: view.sitePermission.state, origin: browserTitle(view.sitePermission.origin), permissions: view.sitePermission.permissions.slice(0, 4) })
          : undefined,
        cursor: browserCursorView(view.cursor),
        control: view.control ? Object.freeze({ grantee: view.control.grantee, state: view.control.state, operating: view.control.operating }) : undefined,
        carrier: view.carrier === "background" ? "background" : undefined,
        nativeThumbnail: view.nativeThumbnail === true ? true : undefined,
        nativeReturning: view.nativeReturning === true ? true : undefined,
        handover: view.handover === true ? true : undefined,
        // 演讲者视图 (owner tabs only).
        presenter: view.pool !== "agent" && (view.presenter === "available" || view.presenter === "active" || view.presenter === "returning" || view.presenter === "page") ? view.presenter : undefined,
        presenterDisplayLost: view.pool !== "agent" && view.presenter === "page" && view.presenterDisplayLost === true ? true : undefined,
        presenterWindow: view.pool !== "agent" && view.presenter === "page" && view.presenterWindow === true ? true : undefined,
        media: view.media && (view.media.playing || view.media.audible || view.media.muted)
          ? Object.freeze({ playing: view.media.playing === true, audible: view.media.audible === true, muted: view.media.muted === true }) : undefined,
        loginOrigin: view.pool === "agent" ? browserLoginOrigin(view.url, view.loginOrigin) : null,
        blockedNavigation: nextBlockedNavigation(previous, view),
        ownerNotices: nextOwnerNotices(previous, view),
      }));
      notify();
      return true;
    },
    remove(hostId: string, tabKey: string) { if (views.delete(browserCacheKey(hostId, tabKey))) notify(); },
    removeHost(hostId: string) {
      let changed = false;
      for (const [key, view] of views) if (view.hostId === hostId) { views.delete(key); changed = true; }
      if (changed) notify();
    },
    clear() { if (views.size) { views.clear(); notify(); } },
  };
}

export const browserCache = createBrowserCache();
// Dev preview only (dropped from production bundles): mock.ts (`?browserChrome`) supplies a page state for a card.
if (import.meta.env.DEV && typeof window !== "undefined")
  window.addEventListener("cutex-preview-browser-view", (event) => { browserCache.update((event as CustomEvent<BrowserTabView>).detail); });
