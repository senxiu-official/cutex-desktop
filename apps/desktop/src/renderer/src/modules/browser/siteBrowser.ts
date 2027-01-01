// 站点锁定浏览器 (owner 2026-12-05: 「帮我把 chatGPT web 也做成 shelf……就是一个特殊的浏览器」): a Shelf page of its own
// (「ChatGPT」, its own Rail icon) whose tabs are ordinary owner browser tabs in the default identity 「个人」, locked by main
// to the site's addresses (shared/browserSiteLock). An address off the site opens in a tab of the ordinary browser; a
// new window on the site is a new tab here. Same guest, partition, identity and main-side admission as any owner tab;
// the lock is main's (install.ts). No agent hand-over or claim of these tabs in this version.
import type { Json } from "../types";
import { browserSiteAllows, BROWSER_SITE_PRESETS, isBrowserSiteLock, type BrowserSiteLock } from "../../../../shared/browserSiteLock";
import type { SitePage } from "../../lib/sitePages";
import { initBrowser, parseBrowserParams, restoreBrowser, SITE_TAB, type BrowserParams, type BrowserState } from "./browserState";

export { SITE_TAB };

/** The slim chrome's site: on it while main's list allows the address. */
export function sitePageOf(lock: BrowserSiteLock): SitePage {
  const home = BROWSER_SITE_PRESETS[lock].home;
  return { origin: new URL(home).origin, home, allows: (url) => browserSiteAllows(lock, url) };
}

const lockOf = (raw: unknown): BrowserSiteLock => (isBrowserSiteLock(raw) ? raw : "chatgpt");

/** Open params: an address (an off-site one starts at the site's home — main does the same), owner tabs only. */
export function parseSiteParams(raw: Json): BrowserParams | null {
  const value = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const site = lockOf(value.site);
  const url = typeof value.url === "string" && browserSiteAllows(site, value.url) && value.url !== "about:blank" ? value.url : BROWSER_SITE_PRESETS[site].home;
  const params = parseBrowserParams({ ...value, url, site });
  if (!params || params.pendingOpen || params.agentOpened) return null;
  return { ...params, site };
}

export function initSite(params: BrowserParams, previous: BrowserState | null): BrowserState {
  const state = initBrowser(params, previous);
  // The default identity, always (main mounts it with the lock and 「个人」): no 新身份 request.
  delete state.newIdentity;
  return { ...state, site: params.site ?? previous?.site ?? "chatgpt" };
}

export function restoreSite(raw: Json, version: number): BrowserState | null {
  const state = restoreBrowser(raw, version);
  if (!state || state.agentOpened) return null;
  const site = lockOf(raw && typeof raw === "object" && !Array.isArray(raw) ? raw.site : undefined);
  return { ...state, url: browserSiteAllows(site, state.url) ? state.url : BROWSER_SITE_PRESETS[site].home, site };
}
