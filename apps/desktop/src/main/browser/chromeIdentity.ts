// Browser partitions present as plain desktop Chrome of the bundled Chromium (owner P1 2026-12-03: web.whatsapp.com
// answered 「请更新 Chrome」 to Electron's user agent). Only the browser partitions' sessions get this (main sets it in
// network.ts installBrowserSessionPolicy); the renderer, opaque frames and the default session keep Electron's own.
// - User-Agent (requests and navigator.userAgent): Chrome's reduced form for this OS and major version, without the
//   app's name or "Electron/…".
// - Sec-CH-UA / Sec-CH-UA-Full-Version-List: on requests, the brands Chromium sends (its GREASE brand and Chromium)
//   plus Google Chrome at Chromium's version (Electron sends no Google Chrome brand); same GREASE as the page sees. navigator.userAgentData in page script still reports
//   Electron's brand list (Chromium + GREASE, no Electron marker): changing it needs a debugger session per guest,
//   which the agents' tools own.

export interface ChromeBrand {
  brand: string;
  version: string;
}

const GREASE_BRAND = "Not_A Brand";
const GREASE_MAJOR = "99";

/** The bundled Chromium's version (e.g. "142.0.7444.59"), or a safe default outside Electron (tests). */
export function bundledChromeVersion(versions: NodeJS.ProcessVersions = process.versions): string {
  const v = (versions as Record<string, string | undefined>).chrome;
  return typeof v === "string" && /^\d+(\.\d+){3}$/.test(v) ? v : "142.0.0.0";
}

const majorOf = (version: string) => version.split(".")[0]!;

/** What desktop Chrome puts in its OS token (Chrome freezes these in the reduced user agent). */
export function osToken(platform: NodeJS.Platform = process.platform): string {
  if (platform === "darwin") return "Macintosh; Intel Mac OS X 10_15_7";
  if (platform === "win32") return "Windows NT 10.0; Win64; x64";
  return "X11; Linux x86_64";
}

/** Desktop Chrome's reduced user agent: the major version, minor parts zero. */
export function chromeUserAgent(version = bundledChromeVersion(), platform: NodeJS.Platform = process.platform): string {
  return `Mozilla/5.0 (${osToken(platform)}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${majorOf(version)}.0.0.0 Safari/537.36`;
}

/** The brand list Chrome sends: Google Chrome, Chromium and a GREASE brand (`full`: full versions). */
export function chromeBrands(version = bundledChromeVersion(), full = false): ChromeBrand[] {
  const v = full ? version : majorOf(version);
  return [
    { brand: "Google Chrome", version: v },
    { brand: "Chromium", version: v },
    { brand: GREASE_BRAND, version: full ? `${GREASE_MAJOR}.0.0.0` : GREASE_MAJOR },
  ];
}

/** A structured-header brand list (`"Google Chrome";v="142", …`). */
export function brandHeader(brands: readonly ChromeBrand[]): string {
  return brands.map((b) => `"${b.brand}";v="${b.version}"`).join(", ");
}

/** A sent brand list with Google Chrome added at Chromium's version (unchanged when it has one or no Chromium). */
export function withGoogleChrome(header: string): string {
  if (/"Google Chrome"/.test(header)) return header;
  const chromium = /"Chromium";v="([^"]+)"/.exec(header);
  return chromium ? `${header}, "Google Chrome";v="${chromium[1]}"` : header;
}

/**
 * A request's headers as plain Chrome would send them: the User-Agent replaced when it carries anything else, and the
 * brand hints rewritten only where the request already has them (Chromium decides which hints a site gets).
 * Returns null when nothing changes.
 */
export function chromeRequestHeaders(headers: Record<string, string>, version = bundledChromeVersion(), platform: NodeJS.Platform = process.platform): Record<string, string> | null {
  let changed = false;
  const out: Record<string, string> = { ...headers };
  const ua = chromeUserAgent(version, platform);
  for (const key of Object.keys(out)) {
    const lower = key.toLowerCase();
    let next: string | undefined;
    if (lower === "user-agent") next = ua;
    else if (lower === "sec-ch-ua" || lower === "sec-ch-ua-full-version-list") next = withGoogleChrome(out[key]!);
    else if (lower === "sec-ch-ua-full-version") next = `"${version}"`;
    if (next !== undefined && out[key] !== next) {
      out[key] = next;
      changed = true;
    }
  }
  return changed ? out : null;
}

/** The session part: the user agent (navigator.userAgent and the default request header). */
export interface UserAgentSession {
  setUserAgent(userAgent: string, acceptLanguages?: string): void;
}

export function applyChromeUserAgent(session: UserAgentSession, version = bundledChromeVersion(), platform: NodeJS.Platform = process.platform): string {
  const ua = chromeUserAgent(version, platform);
  session.setUserAgent(ua);
  return ua;
}
