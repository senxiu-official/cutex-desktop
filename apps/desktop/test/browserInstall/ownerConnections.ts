import { electron, SessionMock, ContentsMock, deferred, flush, until, nextOwnerContentsId, fixture } from "./ownerFixture";
import { expect, it, vi } from "vitest";
import type { BrowserRequest, BrowserTabMount } from "../../src/shared/browser";
import { DEFAULT_BROWSER_CONTROL_SETTINGS } from "../../src/shared/browser";
import { syncBrowserHosts } from "../../src/main/browser/install";

export function registerOwnerConnections(): void {
  it("an in-page navigation of the app document (#anchor, hash change) keeps the module on; a reload still ends it (owner 2026-12-12)", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount("service", "cutex:service/docs/");
    f.owner.emit("did-start-navigation", {}, "app://index#probe", true, true);
    expect(guest.dead).toBe(false);
    await expect(f.ipc({ op: "resetOrigins" })).resolves.toBeUndefined();
    await expect(f.ipc({ op: "navigate", tabKey: "service", url: "cutex:service/docs/next" })).resolves.toBeUndefined();
    await expect(f.reserve("side-two", "http://localhost:26180/")).resolves.toMatchObject({ tabKey: "side-two" });
    // A sub-frame's navigation never touched it either.
    f.owner.emit("did-start-navigation", {}, "about:blank", false, false);
    await expect(f.ipc({ op: "resetOrigins" })).resolves.toBeUndefined();
    // A real reload: the module's run ends until the renderer enables it again.
    f.owner.emit("did-start-navigation", {}, "app://index", false, true);
    await expect(f.ipc({ op: "resetOrigins" })).rejects.toThrow("module_disabled");
    expect(guest.dead).toBe(true);
  });
  it("N2 loads only for explicit development sessions and supplies credentials only to exact admitted guests", async () => {
    vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount("side-one", "https://example.test/page");
    expect(electron.startProxy).toHaveBeenCalledOnce(); expect(f.session.closeAllConnections).toHaveBeenCalledOnce();
    const proxy = electron.proxies[0], info = { isProxy: true, host: "127.0.0.1", port: proxy.port, scheme: "basic", realm: proxy.credentials.realm };
    const challenge = (contents: any, change = {}) => {
      const event = { preventDefault: vi.fn() }, callback = vi.fn();
      for (const listener of electron.appListeners.get("login") ?? []) listener(event, contents, {}, { ...info, ...change }, callback);
      return { event, callback };
    };
    expect(challenge(guest).callback.mock.calls).toEqual([[proxy.credentials.username, proxy.credentials.password]]);
    for (const contents of [null, f.owner, new ContentsMock(nextOwnerContentsId(), f.session), { ...guest, id: guest.id }])
      expect(challenge(contents).callback.mock.calls).toEqual([[]]);
    for (const change of [{ realm: "other" }, { host: "localhost" }, { port: 26070 }, { scheme: "digest" }])
      expect(challenge(guest, change).callback.mock.calls).toEqual([[]]);
    expect(challenge(guest, { isProxy: false }).callback).not.toHaveBeenCalled();
    expect(f.session.denied(guest.id, "https://example.test/resource", "script")).toBe(false);
    expect(f.session.denied(-1, "https://example.test/resource", "script")).toBe(true);
    await f.ipc({ op: "close", tabKey: "side-one" });
    expect(proxy.close).toHaveBeenCalledOnce(); expect(f.session.denied(guest.id, "https://example.test/resource")).toBe(true);
    expect(challenge(guest).callback).not.toHaveBeenCalled(); // Old challenge no longer belongs to any live run/guest.
    await flush(); expect(f.session.setProxy).toHaveBeenLastCalledWith(expect.objectContaining({ proxyRules: "socks5://127.0.0.1:9" }));
  });
  it.each([["disable", false], ["reload", false], ["host-change", false], ["quit", false], ["disable", true], ["reload", true], ["host-change", true], ["quit", true]])("N2 %s revokes main credentials and closes live tunnels (packaged=%s)", async (cause, packaged) => {
    if (packaged) electron.packaged = true; else vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true }); await f.mount("side-one", "https://example.test/page");
    const proxy = electron.proxies[0];
    if (cause === "disable") await f.ipc({ op: "setEnabled", enabled: false });
    if (cause === "reload") f.owner.emit("did-start-navigation", {}, "app://index", false, true);
    if (cause === "host-change") { f.conns.get("local")!.routingEpoch = "epoch-b"; syncBrowserHosts(); }
    if (cause === "quit") for (const listener of electron.appListeners.get("before-quit") ?? []) listener();
    expect(proxy.close).toHaveBeenCalledOnce();
  });
  it("packaged: the owner switch (default on) starts N2 for the browser partition only; the env override is ignored", async () => {
    vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "off"); electron.packaged = true; electron.requested.length = 0;
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    expect(await f.ipc({ op: "externalPages" })).toEqual({ enabled: true, stored: true });
    const { guest } = await f.mount("side-one", "https://example.test/page");
    expect(electron.startProxy).toHaveBeenCalledOnce(); const proxy = electron.proxies[0];
    expect(f.session.setProxy).toHaveBeenLastCalledWith(expect.objectContaining({ proxyRules: `http://127.0.0.1:${proxy.port}` }));
    // Only main-derived browser partitions are ever opened (session.fromPartition throws for any other).
    expect(new Set(electron.requested)).toEqual(new Set(["persist:browser-local"]));
    expect(guest.loads).toEqual(["https://example.test/page"]);
    expect(f.session.denied(guest.id, "https://example.test/resource", "script")).toBe(false);
    // Unregistered contents in the same partition (workers, popups, stale ids) stay denied.
    expect(f.session.denied(-1, "https://example.test/resource", "script")).toBe(true);
    expect(f.session.denied(guest.id + 1000, "https://example.test/resource", "script")).toBe(true);
    const info = { isProxy: true, host: "127.0.0.1", port: proxy.port, scheme: "basic", realm: proxy.credentials.realm };
    const challenge = (contents: any) => {
      const event = { preventDefault: vi.fn() }, callback = vi.fn();
      for (const listener of electron.appListeners.get("login") ?? []) listener(event, contents, {}, info, callback);
      return callback.mock.calls;
    };
    expect(challenge(guest)).toEqual([[proxy.credentials.username, proxy.credentials.password]]);
    // The app renderer, an unregistered webContents and a null (service-worker / system) request get nothing.
    expect(challenge(f.owner)).toEqual([[]]);
    expect(challenge(new ContentsMock(nextOwnerContentsId(), new SessionMock()))).toEqual([[]]);
    expect(challenge(null)).toEqual([[]]);
    // X3: last tab closes the listener and restores the session black hole.
    await f.ipc({ op: "close", tabKey: "side-one" }); expect(proxy.close).toHaveBeenCalledOnce();
    await flush(); expect(f.session.setProxy).toHaveBeenLastCalledWith(expect.objectContaining({ proxyRules: "socks5://127.0.0.1:9" }));
  });
  it("packaged: switched off, external pages are refused and the proxy is never imported; on again re-arms open tabs", async () => {
    vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2"); electron.packaged = true;
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    expect(await f.ipc({ op: "externalPages", enabled: false })).toEqual({ enabled: false, stored: false });
    const { guest } = await f.mount();
    await expect(f.reserve("external", "https://example.test/")).rejects.toThrow("external_pages_off");
    await expect(f.ipc({ op: "navigate", tabKey: "side-one", url: "https://example.test/" })).rejects.toThrow("external_pages_off");
    expect(f.session.denied(guest.id, "https://example.test/resource", "script")).toBe(true);
    expect(electron.startProxy).not.toHaveBeenCalled(); expect(f.session.closeAllConnections).not.toHaveBeenCalled();
    expect(await f.ipc({ op: "externalPages", enabled: true })).toEqual({ enabled: true, stored: true });
    await until(() => f.session.closeAllConnections.mock.calls.length === 1); await flush();
    expect(electron.startProxy).toHaveBeenCalledOnce();
    // In-page requests of the already-open tab are admitted without a new address-bar navigation.
    expect(f.session.denied(guest.id, "https://example.test/resource", "script")).toBe(false);
    await f.ipc({ op: "navigate", tabKey: "side-one", url: "https://example.test/next" });
    expect(guest.loads.at(-1)).toBe("https://example.test/next");
  });
  it("packaged: switching off while a tab is open closes the listener and denies at once", async () => {
    electron.packaged = true;
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount("side-one", "https://example.test/page"); const proxy = electron.proxies[0];
    await f.ipc({ op: "externalPages", enabled: false });
    expect(proxy.close).toHaveBeenCalledOnce();
    expect(f.session.denied(guest.id, "https://example.test/resource", "script")).toBe(true);
    // Loopback is reachable only once main itself navigated this tab there (owner address bar).
    expect(f.session.denied(guest.id, "http://localhost:26180/", "mainFrame")).toBe(true);
    await f.ipc({ op: "navigate", tabKey: "side-one", url: "http://localhost:26180/" });
    expect(f.session.denied(guest.id, "http://localhost:26180/", "mainFrame")).toBe(false);
    await flush(); expect(f.session.setProxy).toHaveBeenLastCalledWith(expect.objectContaining({ proxyRules: "socks5://127.0.0.1:9" }));
    const info = { isProxy: true, host: "127.0.0.1", port: proxy.port, scheme: "basic", realm: proxy.credentials.realm }, callback = vi.fn();
    for (const listener of electron.appListeners.get("login") ?? []) listener({ preventDefault() {} }, guest, {}, info, callback);
    expect(callback.mock.calls).toEqual([[]]);
  });
  it("the switch is app-frame-only and exact; it works while the module is off", async () => {
    const f = fixture();
    await expect(f.ipc({ op: "externalPages", enabled: false }, { frame: {} })).rejects.toThrow("untrusted_sender");
    for (const raw of [{ op: "externalPages", enabled: "no" }, { op: "externalPages", enabled: false, hostId: "x" }])
      await expect(f.ipc(raw)).rejects.toThrow("invalid_browser_request");
    // Development override reported, never stored.
    expect(await f.ipc({ op: "externalPages" })).toEqual({ enabled: false, stored: true, forced: "off" });
    expect(await f.ipc({ op: "externalPages", enabled: false })).toEqual({ enabled: false, stored: false, forced: "off" });
  });
  it("SSH desktop loopback needs owner confirmation or the per-host switch; protected ports never open", async () => {
    const f = fixture(), sshSession = new SessionMock();
    f.conns.set("ssh-one", { routingEpoch: "epoch-ssh", daemon: { ...f.daemon } });
    electron.sessions.set("persist:browser-ssh-one", sshSession);
    await f.ipc({ op: "setEnabled", enabled: true });
    const binding = { hostId: "ssh-one", epoch: "epoch-ssh" }, url = "http://127.0.0.1:59273/";
    expect(await f.ipc({ op: "desktopLoopback" }, binding)).toEqual({ enabled: false });
    await expect(f.ipc({ op: "desktopLoopbackChallenge", tabKey: "ssh-tab", url }, binding)).rejects.toThrow("remote_loopback");
    await expect(f.ipc({ op: "open", tabKey: "ssh-tab", url }, binding)).rejects.toThrow("remote_loopback");
    const { nonce } = await f.ipc({ op: "desktopLoopbackChallenge", tabKey: "ssh-tab", url }, binding);
    await expect(f.ipc({ op: "open", tabKey: "control", url: "http://127.0.0.1:26111/", desktopLoopback: nonce }, binding)).rejects.toThrow("protected_endpoint");
    const reserved = await f.ipc({ op: "open", tabKey: "ssh-tab", url, desktopLoopback: nonce }, binding) as BrowserTabMount;
    expect(f.willAttach(reserved).denied).toBe(false);
    const guest = f.didAttach(new ContentsMock(nextOwnerContentsId(), sshSession));
    await f.ipc({ op: "open", tabKey: "ssh-tab", url, receipt: { src: reserved.src, webContentsId: guest.id } }, binding);
    await flush();
    expect(guest.loads).toEqual([url]);
    expect(f.events.at(-1)).toMatchObject({ hostId: "ssh-one", tabKey: "ssh-tab", desktopLoopback: true });
    expect(sshSession.denied(guest.id, url, "xhr", "https://evil.example")).toBe(true);
    expect(sshSession.denied(guest.id, url, "xhr", "http://127.0.0.1:59273")).toBe(false);
    await expect(f.ipc({ op: "open", tabKey: "replay", url, desktopLoopback: nonce }, binding)).rejects.toThrow("remote_loopback");
    await expect(f.ipc({ op: "open", tabKey: "remembered", url }, binding)).rejects.toThrow("remote_loopback");
    expect(await f.ipc({ op: "desktopLoopback", enabled: true }, binding)).toEqual({ enabled: true });
    await expect(f.ipc({ op: "open", tabKey: "remembered", url }, binding)).resolves.toMatchObject({ tabKey: "remembered" });
    expect(await f.ipc({ op: "desktopLoopback", enabled: false }, binding)).toEqual({ enabled: false });
    await expect(f.ipc({ op: "navigate", tabKey: "ssh-tab", url: "http://localhost:59273/next" }, binding)).rejects.toThrow("remote_loopback");
    const nextUrl = "http://localhost:59273/next";
    const nextNonce = (await f.ipc({ op: "desktopLoopbackChallenge", tabKey: "ssh-tab", url: nextUrl }, binding)).nonce;
    await f.ipc({ op: "navigate", tabKey: "ssh-tab", url: nextUrl, desktopLoopback: nextNonce }, binding);
    expect(guest.loads.at(-1)).toBe("http://localhost:59273/next");
    await f.ipc({ op: "reload", tabKey: "ssh-tab" }, binding);
    expect(guest.reload).toHaveBeenCalledOnce();
    guest.navigationHistory.getAllEntries = () => [{ url }, { url: nextUrl }] as any;
    guest.navigationHistory.getActiveIndex = () => 1;
    await f.ipc({ op: "back", tabKey: "ssh-tab" }, binding);
    expect(guest.navigationHistory.goToOffset).toHaveBeenCalledWith(-1);
  });
  it.each(["close", "disable"])("late base policy after %s cannot start an orphan N2 listener", async cause => {
    vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2"); const session = new SessionMock(), pending = deferred<void>();
    session.setProxy.mockImplementationOnce(() => pending.promise);
    const f = fixture(session); await f.ipc({ op: "setEnabled", enabled: true });
    const opening = f.reserve(), rejected = expect(opening).rejects.toMatchObject({ code: "lease_revoked" });
    await until(() => session.setProxy.mock.calls.length === 1);
    await f.ipc(cause === "close" ? { op: "close", tabKey: "side-one" } : { op: "setEnabled", enabled: false });
    pending.resolve(); await rejected;
    expect(electron.startProxy).not.toHaveBeenCalled(); expect(session.closeAllConnections).not.toHaveBeenCalled();
  });
  it("host A removal flushes only A browser partition while host B retains its N2 connection", async () => {
    vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2"); const f = fixture();
    f.conns.set("dev-b", { routingEpoch: "epoch-b", daemon: { ...f.daemon } });
    const other = new SessionMock(); electron.sessions.set("persist:browser-dev-b", other);
    await f.ipc({ op: "setEnabled", enabled: true }); const first = await f.mount();
    const binding = { hostId: "dev-b", epoch: "epoch-b" }, url = "https://example.test/other";
    const reserved = await f.ipc({ op: "open", tabKey: "side-two", url }, binding) as BrowserTabMount;
    expect(f.willAttach(reserved).denied).toBe(false);
    const guest = f.didAttach(new ContentsMock(nextOwnerContentsId(), other));
    await f.ipc({ op: "open", tabKey: "side-two", url, receipt: { src: reserved.src, webContentsId: guest.id } }, binding); await flush();
    expect(other.denied(guest.id, url)).toBe(false); const proxy = electron.proxies[0];
    f.conns.delete("local"); syncBrowserHosts(); await flush();
    expect(first.guest.dead).toBe(true); expect(guest.dead).toBe(false); expect(proxy.close).not.toHaveBeenCalled();
    expect(f.session.closeAllConnections).toHaveBeenCalledTimes(2); expect(other.closeAllConnections).toHaveBeenCalledOnce();
    expect(f.session.setProxy).toHaveBeenLastCalledWith(expect.objectContaining({ proxyRules: "socks5://127.0.0.1:9" }));
    expect(other.denied(guest.id, url)).toBe(false);
    await f.ipc({ op: "close", tabKey: "side-two" }, binding); expect(proxy.close).toHaveBeenCalledOnce();
  });
  it.each([false, true])("removed dev grant remains unreachable packaged=%s", async packaged => {
    electron.packaged = packaged;
    // No native image decoder or development grant surface exists in this fixture.
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true }); const { guest } = await f.mount();
    await expect(f.ipc({ op: "grant", tabKey: "side-one", target: "development-mcp",
      settings: DEFAULT_BROWSER_CONTROL_SETTINGS })).rejects.toThrow("invalid_browser_request");
    expect(guest.debugger.attach).not.toHaveBeenCalled();
    expect((await f.ipc({ op: "list" }))[0].control).toBeUndefined();
    expect(f.events.some(event => event.control)).toBe(false);
  });
  it.each(["connecting", "unreachable"])("N1 rechecks changed daemon capabilities after same-identity %s without closing the owner page", async kind => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount();
    expect(f.daemon.capabilities).toHaveBeenCalledOnce();
    f.daemon.currentState = { kind }; syncBrowserHosts();
    f.daemon.capabilities.mockResolvedValue({ featureList: [] });
    f.daemon.currentState = { kind: "connected" }; syncBrowserHosts();
    await expect(f.ipc({ op: "navigate", tabKey: "side-one", url: "cutex:service/report/" })).rejects.toThrow("service_proxy_required");
    expect(f.daemon.capabilities).toHaveBeenCalledTimes(2); expect(guest.dead).toBe(false);
    expect(f.request).not.toHaveBeenCalled();
  });
  it("N1 rejects a stale pre-disconnect capability reply even after the same daemon reconnects", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true }); await f.mount();
    const old = deferred<{ featureList: string[] }>();
    f.daemon.capabilities.mockImplementationOnce(() => old.promise);
    // I3 shares capability discovery between owner tabs and the per-host relay. Trigger a
    // real cache-invalidating disconnect rather than depending on an extra tab re-fetch.
    f.daemon.currentState = { kind: "unreachable" }; syncBrowserHosts();
    f.daemon.currentState = { kind: "connected" }; syncBrowserHosts();
    const pending = f.reserve("pending", "cutex:service/docs/"); await until(() => f.daemon.capabilities.mock.calls.length === 2);
    f.daemon.currentState = { kind: "unreachable" }; syncBrowserHosts();
    f.daemon.capabilities.mockResolvedValue({ featureList: [] });
    f.daemon.currentState = { kind: "connected" }; syncBrowserHosts();
    old.resolve({ featureList: ["services-proxy"] }); await expect(pending).rejects.toThrow("service_proxy_required");
    await expect(f.ipc({ op: "navigate", tabKey: "side-one", url: "cutex:service/report/" })).rejects.toThrow("service_proxy_required");
    expect(f.daemon.capabilities).toHaveBeenCalledTimes(3); expect(f.request).not.toHaveBeenCalled();
  });
  it("N1 bounds automatic capability recovery failures instead of retrying on every host sync", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true }); const { guest } = await f.mount("service", "cutex:service/docs/");
    const before = f.daemon.capabilities.mock.calls.length;
    f.daemon.currentState = { kind: "unreachable" }; syncBrowserHosts();
    f.daemon.capabilities.mockRejectedValue(new Error("offline"));
    f.daemon.currentState = { kind: "connected" }; syncBrowserHosts(); await flush();
    for (let i = 0; i < 10; i++) { syncBrowserHosts(); await flush(); }
    expect(f.daemon.capabilities).toHaveBeenCalledTimes(before + 1); expect(guest.dead).toBe(false);
    expect(f.session.denied(guest.id, "http://docs.svc.localhost:26111/events", "xhr")).toBe(true);
  });
  it.each([false, true])("starts disabled and rejects other frames/guests even with permissive generic app predicate = %s", async permissiveAppSender => {
    const f = fixture(undefined, permissiveAppSender);
    await expect(f.reserve()).rejects.toThrow("module_disabled");
    const guest = new ContentsMock(999, f.session);
    for (const source of [{ frame: { url: "file:///same-app-iframe.html" } }, { frame: { url: "cutex-plugin://sandbox/document" } },
      { sender: guest, frame: guest.mainFrame }, { frame: undefined }, { frame: null }])
      await expect(f.ipc({ op: "setEnabled", enabled: true }, source)).rejects.toThrow("untrusted_sender");
    await expect(f.reserve()).rejects.toThrow("module_disabled");
    await f.ipc({ op: "setEnabled", enabled: true });
    const mounted = await f.mount();
    expect(mounted.guest.loads).toEqual(["http://localhost:26180/"]);
    await expect(f.ipc({ op: "setEnabled", enabled: false }, { frame: {} })).rejects.toThrow("untrusted_sender");
    expect(f.session.denied(mounted.guest.id)).toBe(false);
  });
  it("every owner operation is disabled before host admission, including list/close/stop", async () => {
    const f = fixture();
    f.conns.clear(); // No valid host: the module gate must win over host admission.
    const requests: BrowserRequest[] = [{ op: "list" }, { op: "open", tabKey: "side", url: "about:blank" },
      { op: "navigate", tabKey: "side", url: "about:blank" }, { op: "back", tabKey: "side" },
      { op: "forward", tabKey: "side" }, { op: "reload", tabKey: "side" },
      { op: "close", tabKey: "side" }, { op: "stop", tabKey: "side" }];
    for (const request of requests) await expect(f.ipc(request, { epoch: "old" })).rejects.toThrow("module_disabled");
  });
}
