import type { BrowserTabView } from "../../shared/browser";
import type { RelayErrorDetail } from "./relayTypes";
import { serviceDisplayUrl, type BrowserServiceTarget } from "./services";

export const AUTH_PATH = "/__cutex/auth";
const SECRET = /(?:^|[-_])(?:access[-_]?token|refresh[-_]?token|id[-_]?token|token|auth|authorization|password|passwd|secret|signature|sig|jwt|bearer|otp|credential|api[-_]?key|key|code|ticket|session|sessionid)(?:$|[-_])/i;

/** Electron's loadURL rejection (code ERR_*, errno) as relay detail; the URL is display-redacted. */
export function navigationFailure(error: unknown, stage: string, url: string): RelayErrorDetail {
  const value = error && typeof error === "object" ? error as { code?: unknown; errno?: unknown } : {};
  const display = browserDisplayUrl(url);
  return { stage, ...(display !== "about:blank" ? { url: display } : {}),
    ...(typeof value.code === "string" && Number.isSafeInteger(value.errno) ? { netError: { code: value.errno as number, name: value.code } } : {}) };
}
export function browserDisplayUrl(raw: string): string {
  if (raw === "about:blank") return raw;
  try {
    const url = new URL(raw);
    if (!["http:", "https:"].includes(url.protocol) || url.pathname === AUTH_PATH) return "about:blank";
    url.username = ""; url.password = ""; url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      const normalized = key.replace(/([a-z])([A-Z])/g, "$1_$2").replace(/[^a-z0-9]/gi, "_");
      if (SECRET.test(normalized)) url.searchParams.delete(key);
    }
    return url.href.length <= 2000 ? url.href : "about:blank";
  } catch { return "about:blank"; }
}
export function shortenedBrowserAddress(raw: string): BrowserTabView["address"] {
  if (raw === "about:blank") return undefined;
  if (browserDisplayUrl(raw) !== "about:blank") return undefined;
  try {
    const url = new URL(raw);
    if (!["http:", "https:"].includes(url.protocol) || url.pathname === AUTH_PATH) return undefined;
    // An oversized address is display-only. Its query and fragment stay in main.
    return { kind: "shortened", text: url.origin + url.pathname.slice(0, 120) + "…" };
  } catch { return undefined; }
}
export function browserTabTitle(raw: string): string {
  let title = "", characters = 0;
  for (const character of raw) {
    if (characters++ === 200) break;
    title += /^[\u0000-\u001f\u007f-\u009f]$/u.test(character) ? " "
      : /^[\ud800-\udfff]$/u.test(character) ? "\ufffd" : character;
  }
  return title;
}
export function displayService(target: BrowserServiceTarget): string {
  const display = browserDisplayUrl(`http://service.localhost${target.path}`);
  const safe = new URL(display === "about:blank" ? "http://service.localhost/" : display);
  return serviceDisplayUrl({ slug: target.slug, path: safe.pathname + safe.search });
}
