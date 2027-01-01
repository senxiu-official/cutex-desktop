// A site's own Shelf page (WhatsApp, owner 2026-12-04: 「希望 whatsapp 这种可以获得独立 shelf」): a module's side
// component that shows ONE owner browser tab of one site with slim chrome, instead of a tab on 「我的浏览器」. The page is
// the module's; the tab is the browser module's (same guest, partition, identity and main-side admission). Modules may
// not import each other, so the browser module registers here what such a page needs: its tab body (in site mode),
// the tab's live view (title, address) and closing the tab. A claimed tab key is one a site page holds: closing a stray
// browser card of the same key leaves the tab to the page.
import { createElement, useSyncExternalStore, type ComponentType } from "react";
import { create } from "zustand";
import type { SideBodyProps } from "../modules/slots";

/** The site a page is for: its origin (the page stays there) and its home address. */
export interface SitePage {
  origin: string;
  home: string;
  /** On the site beyond its one origin (a 站点锁定 site's list, shared/browserSiteLock); absent = `origin` only. */
  allows?(url: string): boolean;
}
/** A site page's persisted state: the browser tab's (url, title, its owner tab key; "" until main reserved one). */
export interface SitePageState {
  url: string;
  title: string;
  tabKey: string;
  [key: string]: string | boolean | undefined;
}
export interface SitePageView {
  url: string;
  title: string;
}
export interface SitePageProvider {
  /** The browser tab's body with slim, site-only chrome. */
  Body: ComponentType<SideBodyProps<SitePageState> & { site: SitePage }>;
  /** The page's back / reload for its pane header (one header row, owner 2026-12-05), by the pane instance's id. */
  Controls: ComponentType<{ instanceId: string }>;
  subscribe(listener: () => void): () => void;
  view(hostId: string, tabKey: string): SitePageView | null;
  close(hostId: string, tabKey: string): Promise<unknown>;
}

const useProvider = create<{ provider: SitePageProvider | null }>(() => ({ provider: null }));

/** The browser module, while it runs. */
export function registerSitePageProvider(provider: SitePageProvider): () => void {
  useProvider.setState({ provider });
  return () => {
    if (useProvider.getState().provider === provider) useProvider.setState({ provider: null });
  };
}

const claims = new Map<string, number>();
const claimKey = (hostId: string, tabKey: string) => JSON.stringify([hostId, tabKey]);
/** A site page holds this owner tab (until the returned call). */
export function claimSiteTab(hostId: string, tabKey: string): () => void {
  const key = claimKey(hostId, tabKey);
  claims.set(key, (claims.get(key) ?? 0) + 1);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    const n = (claims.get(key) ?? 1) - 1;
    if (n > 0) claims.set(key, n);
    else claims.delete(key);
  };
}
export function siteTabClaimed(hostId: string, tabKey: string): boolean {
  return claims.has(claimKey(hostId, tabKey));
}

const noop = () => () => {};
/** The tab's live view (null: no browser module, or main has not reported the tab). */
export function useSitePageView(hostId: string | null, tabKey: string): SitePageView | null {
  const provider = useProvider((s) => s.provider);
  return useSyncExternalStore(provider?.subscribe ?? noop, () => (provider && hostId && tabKey ? provider.view(hostId, tabKey) : null));
}

export function closeSitePageTab(hostId: string, tabKey: string): Promise<unknown> {
  return useProvider.getState().provider?.close(hostId, tabKey) ?? Promise.resolve(false);
}

/** The page's body: the browser tab in site mode (nothing while the browser module is off). */
export function SitePageBody(props: SideBodyProps<SitePageState> & { site: SitePage }) {
  const provider = useProvider((s) => s.provider);
  return provider ? createElement(provider.Body, props) : null;
}

/** The page's back / reload in its pane header (the page's `Actions` / `HeadLead`; nothing while the browser module is off). */
export function SitePageControls({ instanceId }: { instanceId: string }) {
  const provider = useProvider((s) => s.provider);
  return provider ? createElement(provider.Controls, { instanceId }) : null;
}

/** `(3) WhatsApp` → 3: the unread count a web app puts in its title (0: none). */
export function titleCount(title: string | undefined): number {
  const m = /^\((\d{1,4})\)\s/.exec(title ?? "");
  return m ? Number(m[1]) : 0;
}
