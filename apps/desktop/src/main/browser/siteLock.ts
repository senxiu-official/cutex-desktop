// 站点锁定浏览器 in main (shared/browserSiteLock; owner 2026-12-05, ChatGPT): what a locked owner tab does with an
// address. Pure: install.ts applies it in the guest's top-level navigation guard (will-navigate / will-redirect),
// its popups, its typed / app navigations and its first load.
import { browserSiteAllows, BROWSER_SITE_PRESETS, type BrowserSiteLock } from "../../shared/browserSiteLock";

/**
 * A top-level navigation of a locked tab:
 * - "allow": on the site — it goes on in this tab;
 * - "outside": off the site with the owner's own click / typing behind it — this tab stays and the address opens in a
 *   new tab of the ordinary browser (the owner's default identity);
 * - "notice": off the site with no owner gesture (the page's own script, a redirect) — this tab stays and the
 *   address waits in the tab's notice for the owner's 「打开」 (the popup notice), never a tab by itself.
 */
export function siteLockNavigation(lock: BrowserSiteLock, url: string, ownerGesture: boolean): "allow" | "outside" | "notice" {
  if (browserSiteAllows(lock, url)) return "allow";
  return ownerGesture ? "outside" : "notice";
}

/** A locked tab's popup / new tab: on the site — a new tab of the same locked browser; off it — the ordinary browser. */
export function siteLockPopup(lock: BrowserSiteLock, url: string): "site" | "outside" {
  return browserSiteAllows(lock, url) ? "site" : "outside";
}

/** The address a locked tab first loads: its own when on the site, else the site's home (never an off-site page). */
export function siteLockStart(lock: BrowserSiteLock, url: string): string {
  return url !== "about:blank" && browserSiteAllows(lock, url) ? url : BROWSER_SITE_PRESETS[lock].home;
}
