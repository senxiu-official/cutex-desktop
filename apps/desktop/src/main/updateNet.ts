// The updater's network access through Chromium (main process only): its own in-memory session
// `cutex-updater` (no persisted cookies or cache) with the OS proxy settings (`setProxy({ mode: "system" })`
// — Windows / macOS system proxy incl. PAC / WPAD, Linux desktop settings and *_PROXY env, as Chrome
// resolves them), and `resolveProxy` for the programs the source updater runs (git fetch over http(s),
// pnpm / corepack / Electron downloads during the build).
//
// Containment: the agent-page / plugin lockdown (pluginNetwork.ts) proxies only the default session —
// this session is not touched by it, nor by the in-app browser's egress (its own partitions) — but its
// DNS setting (`app.configureHostResolver`, secure DNS to a dead endpoint) is process wide and cannot be
// scoped to one session. Once it is engaged in a run (`contained()`), Chromium cannot resolve names any
// more, so the transfer moves to Node (OS resolver) through the proxy Chromium resolved for that URL;
// the lockdown itself stays exactly as it is.
//
// Settings → 网络代理 picks the mode (system / none / manual, `UpdateProxyConfig` below); it applies to this
// session only — never to desktop → cutex calls (Node fetch, loopback / SSH tunnel, always direct).
//
// Test builds only (`--update-test-hooks` packages, binarySource): TETHYS_UNE_DESKTOP_UPDATE_TEST_PROXY
// (legacy CUTEX_DESKTOP_UPDATE_TEST_PROXY) =
// http://127.0.0.1:<port> replaces the system proxy with that fixed proxy, loopback not bypassed.
import { app, net, session, type AuthInfo, type ClientRequestConstructorOptions, type ProxyConfig, type Session } from "electron";
import { isIP } from "node:net";
import type { Readable } from "node:stream";
import { nodeTransport, parseResolvedProxy, ProxyAuthError, type ProxyServer, type Transport, type TransportResponse } from "./updateTransport";

export const UPDATER_PARTITION = "cutex-updater";

export interface UpdateNet {
  transport: Transport;
  /** The proxy Chromium would use for `url` (null = DIRECT / unknown). */
  proxyFor(url: string): Promise<ProxyServer | null>;
  /** Re-apply the update proxy setting (Settings → 网络代理 changed). */
  reconfigure(): Promise<void>;
}

/**
 * This desktop's update proxy (desktop-prefs.json `updateProxy`, main/shell.ts `updateProxyConfig`):
 * the OS settings (default), direct, or one manual proxy (Chromium `proxyRules`, plus the Basic
 * credentials answered once to its `login` challenge). Loopback stays direct in every mode.
 */
export type UpdateProxyConfig = { mode: "system" } | { mode: "none" } | { mode: "manual"; rules: string; server: ProxyServer };

export function chromiumProxyConfig(config: UpdateProxyConfig): ProxyConfig {
  if (config.mode === "none") return { mode: "direct" };
  if (config.mode === "manual") return { mode: "fixed_servers", proxyRules: config.rules };
  return { mode: "system" };
}

function proxyHost(host: string): string | null {
  if (typeof host !== "string") return null;
  const bracketed = host.startsWith("[") && host.endsWith("]");
  const address = bracketed ? host.slice(1, -1) : host;
  if (/^[a-f\d:.]+$/i.test(address) && isIP(address) === 6) {
    return new URL(`http://[${address}]`).hostname;
  }
  return !bracketed && /^[a-z\d.-]+$/i.test(address) ? address.toLowerCase() : null;
}

function sameProxyEndpoint(expected: ProxyServer, observed: Pick<ProxyServer, "host" | "port">): boolean {
  const host = proxyHost(expected.host);
  return host !== null && host === proxyHost(observed.host)
    && Number.isInteger(expected.port) && expected.port > 0 && expected.port < 65536 && observed.port === expected.port;
}

function sameProxy(expected: ProxyServer, observed: ProxyServer): boolean {
  return expected.scheme === observed.scheme && sameProxyEndpoint(expected, observed);
}

async function resolvedProxy(s: Session, url: string): Promise<ProxyServer | null> {
  try { return parseResolvedProxy(await s.resolveProxy(url)); }
  catch { return null; }
}

/** Only the Node transfers use this login; the git / pnpm proxy URLs omit it. */
function proxyForNode(route: ProxyServer | null, manual: ProxyServer | null): ProxyServer | null {
  return route && manual?.auth && sameProxy(manual, route) ? { ...route, auth: manual.auth } : route;
}

export function createUpdateNet(opts: { contained: () => boolean; testProxy?: string | null; proxy?: () => UpdateProxyConfig }): UpdateNet {
  let ready: Promise<Session> | null = null;
  const config = (): UpdateProxyConfig => opts.proxy?.() ?? { mode: "system" };
  const openSession = async () => {
    await app.whenReady();
    // The binary updater's loopback test proxy has its own routing and authentication state.
    return session.fromPartition(opts.testProxy ? `${UPDATER_PARTITION}-test` : UPDATER_PARTITION, { cache: false });
  };
  const apply = async (s: Session) => {
    if (opts.testProxy) await s.setProxy({ mode: "fixed_servers", proxyRules: opts.testProxy, proxyBypassRules: "<-loopback>" });
    else await s.setProxy(chromiumProxyConfig(config()));
  };
  const ses = (): Promise<Session> => {
    if (ready) return ready;
    const initial = openSession().then(async s => {
      await apply(s);
      return s;
    });
    ready = initial;
    void initial.catch(() => { if (ready === initial) ready = null; });
    return initial;
  };
  const manualServer = (): ProxyServer | null => {
    if (opts.testProxy) return null;
    try {
      const c = config();
      return c.mode === "manual" ? c.server : null;
    } catch {
      return null;
    }
  };
  const proxyFor = async (url: string): Promise<ProxyServer | null> => {
    for (;;) {
      const setting = ses();
      const s = await setting;
      if (setting !== ready) continue;
      const route = await resolvedProxy(s, url);
      if (setting === ready) return proxyForNode(route, manualServer());
    }
  };
  const transport: Transport = async (url, init) => {
    for (;;) {
      const setting = ses();
      const s = await setting;
      if (setting !== ready) continue;
      const contained = opts.contained();
      const server = manualServer();
      const manual = server?.auth ? { ...server, auth: { ...server.auth } } : null;
      const route = !init.signal.aborted && (manual || contained) ? await resolvedProxy(s, url) : null;
      if (setting !== ready || contained !== opts.contained()) continue;
      if (contained) return nodeTransport(proxyForNode(route, manualServer()))(url, init);
      return chromiumRequest(s, url, init, info => {
        if (setting !== ready || !manual || !route || !sameProxy(manual, route) || !sameProxyEndpoint(manual, info)) return null;
        // Settings or the keyring can change while the Chromium request is in flight.
        const current = manualServer();
        return current?.auth && sameProxy(manual, current)
          && current.auth.username === manual.auth.username && current.auth.password === manual.auth.password ? current.auth : null;
      });
    }
  };
  const reconfigure = () => {
    const previous = ready;
    const changed = (async () => {
      await previous?.catch(() => {});
      try {
        const s = await openSession();
        await apply(s);
        try { await s.closeAllConnections(); }
        finally { await s.clearAuthCache(); }
        return s;
      } catch {
        throw new Error("the update proxy could not be applied");
      }
    })();
    // Publish the change before yielding. A failed reset also blocks transfers until one succeeds.
    ready = changed;
    return changed.then(() => {});
  };
  return { transport, proxyFor, reconfigure };
}

/** One GET through Chromium on `ses`: manual redirects, with no cookies or origin credentials. */
function chromiumRequest(ses: Session, url: string, init: { headers: Record<string, string>; signal: AbortSignal }, proxyCredentials: (info: AuthInfo) => NonNullable<ProxyServer["auth"]> | null): Promise<TransportResponse> {
  return new Promise((resolve, reject) => {
    const options: ClientRequestConstructorOptions = { url, method: "GET", session: ses, redirect: "manual", credentials: "omit", useSessionCookies: false, cache: "no-store" };
    const req = net.request(options);
    for (const [k, v] of Object.entries(init.headers)) req.setHeader(k, v);
    let settled = false;
    let proxyAuthDenied = false;
    let answered = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };
    const abort = () => {
      try {
        req.abort();
      } catch {
        // already finished
      }
    };
    // No prompt in v1: the manual proxy's Basic credentials are answered once; otherwise (or when
    // they are refused) an authenticating proxy fails the request (cancelled auth → 407 / error).
    req.on("login", (info, callback) => {
      const auth = info.isProxy === true && !settled && !answered && !proxyAuthDenied ? proxyCredentials(info) : null;
      if (auth) {
        answered = true;
        return callback(auth.username, auth.password);
      }
      if (info.isProxy === true) proxyAuthDenied = true;
      callback();
    });
    req.on("redirect", (status, _method, redirectUrl, headers) => {
      done(() => {
        abort();
        if (proxyAuthDenied) return reject(new ProxyAuthError("407"));
        resolve({
          status,
          header: (name) => (name.toLowerCase() === "location" ? redirectUrl : first(headers[name.toLowerCase()])),
          body: (async function* () {})(),
          cancel: () => {},
        });
      });
    });
    req.on("response", (res) => {
      if (res.statusCode === 407 || proxyAuthDenied) {
        return done(() => {
          abort();
          reject(new ProxyAuthError("407"));
        });
      }
      // An abort mid-body ends the stream with an error instead of leaving the reader waiting.
      // (Electron's IncomingMessage is a Readable at runtime; its typings omit destroy.)
      const stream = res as unknown as Readable;
      res.on("aborted", () => stream.destroy(new Error("request aborted")));
      done(() => resolve({ status: res.statusCode, header: (name) => first(res.headers[name.toLowerCase()]), body: stream, cancel: abort }));
    });
    req.on("error", (error) => done(() => reject(proxyAuthDenied ? new ProxyAuthError("407") : error)));
    if (init.signal.aborted) {
      abort();
      return done(() => reject(init.signal.reason ?? new Error("aborted")));
    }
    init.signal.addEventListener(
      "abort",
      () => {
        abort();
        done(() => reject(init.signal.reason ?? new Error("aborted")));
      },
      { once: true },
    );
    req.end();
  });
}

function first(v: string | string[] | undefined): string | null {
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
}
