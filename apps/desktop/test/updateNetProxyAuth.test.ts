import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import type { AuthInfo } from "electron";
import { describe, expect, it, vi } from "vitest";
import { createUpdateNet, UPDATER_PARTITION, type UpdateProxyConfig } from "../src/main/updateNet";
import { ProxyAuthError } from "../src/main/updateTransport";

const electron = vi.hoisted(() => ({ fromPartition: vi.fn(), request: vi.fn() }));
vi.mock("electron", () => ({
  app: { whenReady: async () => {} },
  session: { fromPartition: electron.fromPartition },
  net: { request: electron.request },
}));

const updateUrl = "https://updates.example.invalid/manifest.json";
const auth = { username: "fixture-user", password: "fixture-secret" };
const manual: UpdateProxyConfig = {
  mode: "manual",
  rules: "http://proxy.example.invalid:3128",
  server: { scheme: "http", host: "proxy.example.invalid", port: 3128, auth },
};
const challenge: AuthInfo = { isProxy: true, host: "proxy.example.invalid", port: 3128, realm: "fixture", scheme: "basic" };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function fixture(initial: UpdateProxyConfig = manual, testProxy?: string) {
  let config = () => initial;
  const started = deferred<void>();
  const request = Object.assign(new EventEmitter(), { setHeader: vi.fn(), end: vi.fn(started.resolve), abort: vi.fn() });
  const session = {
    setProxy: vi.fn(async () => {}),
    resolveProxy: vi.fn(async () => "PROXY proxy.example.invalid:3128"),
    closeAllConnections: vi.fn(async () => {}),
    clearAuthCache: vi.fn(async () => {}),
  };
  electron.fromPartition.mockReturnValue(session);
  electron.request.mockReturnValue(request);
  const update = createUpdateNet({ contained: () => false, proxy: () => config(), testProxy });
  return {
    update,
    session,
    started: started.promise,
    transport: () => update.transport(updateUrl, { headers: {}, signal: new AbortController().signal }),
    change: (next: () => UpdateProxyConfig) => { config = next; },
    ask(info: Partial<AuthInfo> = {}) {
      const callback = vi.fn();
      request.emit("login", { ...challenge, ...info }, callback);
      return callback;
    },
    finish(statusCode: number) {
      request.emit("response", Object.assign(Readable.from([]), { statusCode, headers: {} }));
    },
    fail() {
      request.emit("error", new Error("synthetic transport detail"));
    },
  };
}

describe("updater proxy authentication", () => {
  it.each([
    { host: "PROXY.EXAMPLE.INVALID", route: "PROXY proxy.example.invalid:3128", reportedHost: "proxy.example.invalid" },
    { host: "[2001:db8::1]", route: "PROXY [2001:db8::1]:3128", reportedHost: "2001:0db8:0:0:0:0:0:1" },
  ])("answers the challenge from $host when the route and settings agree", async ({ host, route, reportedHost }) => {
    const f = fixture({ ...manual, rules: `http://${host}:3128`, server: { ...manual.server, host } });
    f.session.resolveProxy.mockResolvedValue(route);
    const result = f.transport();
    await f.started;

    expect(f.ask({ host: reportedHost })).toHaveBeenCalledExactlyOnceWith(auth.username, auth.password);
    f.finish(204);
    await expect(result).resolves.toMatchObject({ status: 204 });
  });

  it("answers a matching proxy only once per request", async () => {
    const f = fixture();
    const result = f.transport();
    const denied = expect(result).rejects.toBeInstanceOf(ProxyAuthError);
    await f.started;
    expect(f.ask()).toHaveBeenCalledExactlyOnceWith(auth.username, auth.password);
    expect(f.ask()).toHaveBeenCalledExactlyOnceWith();
    f.finish(407);
    await denied;
  });

  it.each([
    { label: "different host", info: { host: "different.example.invalid" } },
    { label: "different port", info: { port: 3129 } },
    { label: "missing host", info: { host: "" } },
    { label: "private detail in the host field", info: { host: auth.password } },
  ])("withholds the login when the challenge has a $label", async ({ info }) => {
    const f = fixture();
    const result = f.transport();
    const denied = expect(result).rejects.toThrow(/^the proxy requires authentication \(407\); updates cannot be checked through it yet$/);
    await f.started;
    expect(f.ask(info)).toHaveBeenCalledExactlyOnceWith();
    expect(f.ask()).toHaveBeenCalledExactlyOnceWith();
    f.fail();
    await denied;
  });

  it("withholds the proxy login from an origin challenge on the same host and port", async () => {
    const f = fixture();
    const result = f.transport();
    await f.started;
    expect(f.ask({ isProxy: false })).toHaveBeenCalledExactlyOnceWith();
    f.finish(204);
    await expect(result).resolves.toMatchObject({ status: 204 });
  });

  it.each(["DIRECT", "HTTPS proxy.example.invalid:3128", "PROXY different.example.invalid:3128", null])(
    "withholds the login when Chromium cannot confirm the configured route (%s)", async route => {
      const f = fixture();
      if (route === null) f.session.resolveProxy.mockRejectedValue(new Error("synthetic resolver exception"));
      else f.session.resolveProxy.mockResolvedValue(route);
      const result = f.transport();
      const denied = expect(result).rejects.toBeInstanceOf(ProxyAuthError);
      await f.started;
      expect(f.ask()).toHaveBeenCalledExactlyOnceWith();
      f.finish(407);
      await denied;
    },
  );

  it.each([
    () => ({ mode: "none" } as const),
    () => ({ ...manual, server: { ...manual.server, port: 3129 } }),
    () => ({ ...manual, server: { ...manual.server, scheme: "https" as const } }),
    () => ({ ...manual, server: { ...manual.server, auth: { ...auth, password: "fixture-replacement" } } }),
    () => ({ ...manual, server: { ...manual.server, auth: undefined } }),
    () => { throw new Error("synthetic keyring exception"); },
  ])("withholds the login when the in-flight request's configuration can no longer be confirmed", async next => {
    const f = fixture();
    const result = f.transport();
    const denied = expect(result).rejects.toBeInstanceOf(ProxyAuthError);
    await f.started;
    f.change(next);
    expect(f.ask()).toHaveBeenCalledExactlyOnceWith();
    f.finish(407);
    await denied;
  });

  it("keeps manual credentials out of the test proxy override", async () => {
    const f = fixture(manual, manual.rules);
    const result = f.transport();
    const denied = expect(result).rejects.toBeInstanceOf(ProxyAuthError);
    await f.started;
    expect(f.session.resolveProxy).not.toHaveBeenCalled();
    expect(f.ask()).toHaveBeenCalledExactlyOnceWith();
    f.finish(407);
    await denied;
  });

  it("attaches credentials to a resolved Node proxy only when its scheme and endpoint both match", async () => {
    const f = fixture();
    await expect(f.update.proxyFor(updateUrl)).resolves.toMatchObject({ auth });
    f.session.resolveProxy.mockResolvedValue("HTTPS proxy.example.invalid:3128");
    await expect(f.update.proxyFor(updateUrl)).resolves.toEqual({
      scheme: "https", host: "proxy.example.invalid", port: 3128,
    });
  });
});

/** Models Chromium sending a cached login without emitting another challenge. */
function cachedProxy() {
  const f = fixture();
  const received: Array<string | null> = [];
  let cached: string | null = null;
  const beforeClear = vi.fn(async () => {});
  f.session.clearAuthCache.mockImplementation(async () => {
    await beforeClear();
    cached = null;
  });
  electron.request.mockImplementation(() => {
    const request = new EventEmitter();
    const respond = (statusCode: number) => {
      request.emit("response", Object.assign(Readable.from([]), { statusCode, headers: {} }));
    };
    return Object.assign(request, {
      setHeader() {}, abort() {},
      end() {
        received.push(cached);
        if (cached) {
          respond(204);
        } else {
          request.emit("login", challenge, (_username?: string, password?: string) => {
            if (password) {
              received.push(password);
              cached = password;
            }
            respond(password ? 204 : 407);
          });
        }
      },
    });
  });
  return { ...f, beforeClear, received };
}

const withoutLogin: UpdateProxyConfig = { ...manual, server: { ...manual.server, auth: undefined } };
const replacementPassword = "fixture-replacement";
const newLogin: UpdateProxyConfig = { ...manual, server: { ...manual.server, auth: { ...auth, password: replacementPassword } } };

describe("resetting the shared update proxy", () => {
  it.each([
    { label: "removed", config: withoutLogin, password: null },
    { label: "changed", config: newLogin, password: replacementPassword },
  ])("waits for the cache reset before a download after the login was $label", async ({ config, password }) => {
    const f = cachedProxy();
    // An asset can authenticate through the partition before the updater has used it.
    const asset = () => f.update.transport(updateUrl, { headers: {}, signal: new AbortController().signal });
    await expect(asset()).resolves.toMatchObject({ status: 204 });
    expect(f.received).toEqual([null, auth.password]);

    const clearing = deferred<void>();
    const release = deferred<void>();
    f.beforeClear.mockImplementationOnce(() => {
      clearing.resolve();
      return release.promise;
    });
    f.change(() => config);
    const saved = f.update.reconfigure();
    const next = f.transport().catch((error: unknown) => error);
    await clearing.promise;
    expect(f.received).toEqual([null, auth.password]);
    expect(f.session.setProxy).toHaveBeenCalledTimes(2);
    expect(f.session.setProxy.mock.invocationCallOrder[1]!).toBeLessThan(f.session.closeAllConnections.mock.invocationCallOrder[0]!);
    expect(f.session.closeAllConnections).toHaveBeenCalledBefore(f.session.clearAuthCache);
    release.resolve();
    await saved;
    if (password) {
      expect(await next).toMatchObject({ status: 204 });
      expect(f.received).toEqual([null, auth.password, null, password]);
    } else {
      expect(await next).toBeInstanceOf(ProxyAuthError);
      expect(f.received).toEqual([null, auth.password, null]);
    }
  });

  it("updates the Electron partition even before a request, without initializing the updater", async () => {
    const f = fixture();
    await f.update.reconfigure();
    expect(electron.fromPartition).toHaveBeenLastCalledWith(UPDATER_PARTITION, { cache: false });
    expect(f.session.setProxy).toHaveBeenCalledOnce();
    expect(f.session.clearAuthCache).toHaveBeenCalledExactlyOnceWith();
  });

  it("keeps a request waiting if its route was already resolving when the login was revoked", async () => {
    const f = cachedProxy();
    await f.transport();
    const resolving = deferred<void>();
    const route = deferred<string>();
    f.session.resolveProxy.mockImplementationOnce(() => {
      resolving.resolve();
      return route.promise;
    });
    const next = f.transport().catch((error: unknown) => error);
    await resolving.promise;
    f.change(() => withoutLogin);
    const saved = f.update.reconfigure();
    route.resolve("PROXY proxy.example.invalid:3128");
    await saved;
    expect(await next).toBeInstanceOf(ProxyAuthError);
    expect(f.received).toEqual([null, auth.password, null]);
  });

  it("reports a cache reset error and blocks downloads until a later reset succeeds", async () => {
    const f = cachedProxy();
    await f.transport();
    f.change(() => withoutLogin);
    f.beforeClear.mockRejectedValueOnce(new Error(auth.password));
    const resetError = /^the update proxy could not be applied$/;
    await expect(f.update.reconfigure()).rejects.toThrow(resetError);
    await expect(f.transport()).rejects.toThrow(resetError);
    expect(f.received).toEqual([null, auth.password]);

    await f.update.reconfigure();
    await expect(f.transport()).rejects.toBeInstanceOf(ProxyAuthError);
    expect(f.received).toEqual([null, auth.password, null]);
  });
});
