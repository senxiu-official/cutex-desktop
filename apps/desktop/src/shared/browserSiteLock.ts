// 站点锁定浏览器 (owner 2026-12-05: 「帮我把 chatGPT web 也做成 shelf……只支持 chatgpt web 的页面，想去别的页面就跳新的浏览器」):
// an owner browser tab locked to one site's addresses. Main decides every top-level navigation of a locked tab with
// this list (install.ts); the renderer only asks for the lock and shows the page. ChatGPT is the one preset; the
// shape is generic so another site can be added as a constant (no owner-edited list in this version).
//
// A lock only narrows where a tab may go: a renderer asking for it never gains anything.

export const BROWSER_SITE_LOCKS = ["chatgpt"] as const;
export type BrowserSiteLock = (typeof BROWSER_SITE_LOCKS)[number];

export interface BrowserSitePreset {
  /** The tab's start page and the ＋ / 回到首页 address. */
  home: string;
  /** Host names allowed exactly (lower case, ASCII / punycode). */
  hosts: readonly string[];
  /** Host names whose sub-domains are allowed (the bare name only when it is also in `hosts`). */
  domains: readonly string[];
}

/** Sign-in pages a site's own login hands over to (Google, Microsoft, Apple accounts): allowed so login never sticks. */
const ACCOUNT_LOGIN_HOSTS = [
  "accounts.google.com",
  "login.microsoftonline.com",
  "login.live.com",
  "account.live.com",
  "appleid.apple.com",
  "idmsa.apple.com",
] as const;

export const BROWSER_SITE_PRESETS: Readonly<Record<BrowserSiteLock, BrowserSitePreset>> = {
  chatgpt: {
    home: "https://chatgpt.com/",
    hosts: ["chatgpt.com", "chat.openai.com", "openai.com", ...ACCOUNT_LOGIN_HOSTS],
    // platform / help / auth / API docs and the like.
    domains: ["chatgpt.com", "openai.com"],
  },
};

export function isBrowserSiteLock(value: unknown): value is BrowserSiteLock {
  return typeof value === "string" && (BROWSER_SITE_LOCKS as readonly string[]).includes(value);
}

/**
 * Whether a locked tab may show `raw` itself: https only, no credentials in the address, the default port, and a host
 * on the preset's list. `about:blank` (a new tab before its first load) stays. Anything unparsable is outside.
 * The URL parser lower-cases the host and turns an IDN into punycode, so `ChatGPT.com` matches and a look-alike
 * Unicode host never does; `chatgpt.com.evil.test` and `openai.com@evil.test` are other hosts.
 */
export function browserSiteAllows(lock: BrowserSiteLock, raw: string): boolean {
  if (raw === "about:blank") return true;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port !== "") return false;
  const host = url.hostname.replace(/\.$/, "");
  const preset = BROWSER_SITE_PRESETS[lock];
  return preset.hosts.includes(host) || preset.domains.some((domain) => host.endsWith(`.${domain}`));
}
