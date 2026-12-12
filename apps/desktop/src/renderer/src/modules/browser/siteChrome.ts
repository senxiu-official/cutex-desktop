// A site page's controls in its pane header (owner 2026-12-05: one header row for ChatGPT / WhatsApp): the tab body
// (BrowserBody in site mode) publishes here what back / reload need — whether there is history, whether the tab can act
// now, whether it loads — and the calls themselves; the header's controls (./SiteHeadControls, on the pane's HeadLead or
// Actions) read it by instance id. Nothing reaches main from here: the calls are the body's own.
import { create } from "zustand";

export interface SiteChrome {
  canGoBack: boolean;
  /** No host / not attached yet / an operation running: the buttons are off. */
  disabled: boolean;
  loading: boolean;
  /** Back is offered at all (a 站点锁定 site, or a page that left the site): WhatsApp's own page has none. */
  offerBack: boolean;
  back(): void;
  reload(): void;
}

export const useSiteChrome = create<Record<string, SiteChrome>>(() => ({}));

/** The body's current controls for pane instance `id` (null: gone). */
export function publishSiteChrome(id: string, chrome: SiteChrome | null): void {
  useSiteChrome.setState((all) => {
    if (!chrome) {
      if (!(id in all)) return all;
      const { [id]: _gone, ...rest } = all;
      return rest;
    }
    const was = all[id];
    if (was && was.canGoBack === chrome.canGoBack && was.disabled === chrome.disabled && was.loading === chrome.loading && was.offerBack === chrome.offerBack && was.back === chrome.back && was.reload === chrome.reload) return all;
    return { ...all, [id]: chrome };
  }, true); // replace, not merge: a gone instance's entry must go
}
