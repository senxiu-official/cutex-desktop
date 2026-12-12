// The browser module's side of a site's own Shelf page (lib/sitePages; WhatsApp, owner 2026-12-04): its tab body in site
// mode, the tab's live view from main (browserCache) and closing the tab. Same guest, partition and main-side policy as
// any owner tab; nothing new reaches main.
import { createElement } from "react";
import { registerSitePageProvider, siteTabClaimed, type SitePageProvider } from "../../lib/sitePages";
import type { SideBodyProps } from "../slots";
import { lazyPage } from "../../lib/lazyPage";
import { browserCache } from "./browserCache";
import type { BrowserState } from "./browserState";
import { closeBrowser } from "./runtime";
import { SiteHeadControls } from "./SiteHeadControls";

const BrowserBody = lazyPage(() => import("./BrowserBody").then((m) => m.BrowserBody));

const provider: SitePageProvider = {
  Body: (props) => createElement(BrowserBody, props as unknown as SideBodyProps<BrowserState> & { site: typeof props.site }),
  Controls: (props) => createElement(SiteHeadControls, props),
  subscribe: (listener) => browserCache.subscribe(listener),
  view: (hostId, tabKey) => browserCache.get(hostId, tabKey) ?? null,
  close: (hostId, tabKey) => closeBrowser(hostId, tabKey),
};

export function startSitePages(signal: AbortSignal): void {
  const off = registerSitePageProvider(provider);
  signal.addEventListener("abort", off, { once: true });
}

/** A site page holds this tab (lib/sitePages claimSiteTab). */
export function claimedSiteTab(hostId: string | null | undefined, tabKey: string): boolean {
  return !!hostId && siteTabClaimed(hostId, tabKey);
}

