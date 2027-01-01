import { mocks, SessionMock, ContentsMock, deferred, flush, until, fixture, command, context, pendingOwnerGrant } from "./relayFixture";
import { describe, expect, it, vi } from "vitest";
import { syncBrowserHosts } from "../../src/main/browser/install";
import { nativeBrowserViewsEnabled } from "../../src/main/browser/nativeTab";

export function registerRelayServices(): void {
  describe("internal native browser engine", () => {
    const binding = { hostId: "local", epoch: "epoch-local" };
    const request = { binding, tabKey: "native-test", url: "http://localhost:26180/" };

    it("is Windows-only and preserves the default webview entry", async () => {
      expect(nativeBrowserViewsEnabled(false, "win32")).toBe(false);
      expect(nativeBrowserViewsEnabled(true, "win32")).toBe(true);
      expect(nativeBrowserViewsEnabled(true, "linux")).toBe(false);
      expect(nativeBrowserViewsEnabled(true, "darwin")).toBe(false);
      const f = fixture();
      await f.enable();
      await expect(f.native.openNativeTab(request)).rejects.toMatchObject({ code: "unsupported_operation" });
      expect((await f.mount()).guest.loads).toEqual([request.url]);
      expect(f.contentView.addChildView).not.toHaveBeenCalled();
    });

    it.runIf(process.platform === "win32")("keeps native tabs private, authenticates exact guests, and retires the old epoch", async () => {
      vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
      const f = fixture(["local"], true, {}, true);
      await f.enable();
      const opened = await f.native.openNativeTab(request);
      const view = f.contentView.addChildView.mock.calls[0]![0];
      expect(view.setVisible).toHaveBeenCalledWith(false);
      expect(view.webContents.id).toBe(opened.webContentsId);
      expect(view.webContents.session).toBe(mocks.sessions.get("persist:browser-local"));
      expect(await f.list()).toEqual([]);
      expect(f.events.filter(event => event.tabKey === request.tabKey)).toEqual([]);
      await expect(f.ipc({ op: "close", tabKey: request.tabKey })).rejects.toMatchObject({ code: "target_closed" });
      const challenge = (contents: ContentsMock) => {
        const callback = vi.fn();
        const info = { isProxy: true, host: "127.0.0.1", port: 26391, scheme: "basic", realm: "test-realm" };
        for (const fn of mocks.appListeners.get("login") ?? []) fn({ preventDefault() {} }, contents, {}, info, callback);
        return callback.mock.calls;
      };
      expect(challenge(view.webContents)).toEqual([["test-only", "not-a-real-credential"]]);
      expect(challenge(new ContentsMock(view.webContents.session))).toEqual([[]]);
      expect(challenge(f.owner)).toEqual([[]]);
      f.connections.get("local")!.routingEpoch = "epoch-next";
      expect(challenge(view.webContents)).toEqual([]);
      syncBrowserHosts();
      expect(f.contentView.removeChildView).toHaveBeenCalledExactlyOnceWith(view);
      expect(view.webContents.dead).toBe(true);
      const next = await f.native.openNativeTab({ ...request, binding: { ...binding, epoch: "epoch-next" } });
      expect(next.guestId).not.toBe(opened.guestId);
      f.native.closeNativeTab(opened.guestId);
      expect(f.contentView.addChildView.mock.lastCall![0].webContents.dead).toBe(false);
    });

    it.runIf(process.platform === "win32")("cancels deferred creation if the owning renderer crashes, and reclaims a crashed page", async () => {
      const f = fixture(["local"], true, {}, true);
      await f.enable();
      const gate = deferred<void>();
      const browserSession = mocks.sessions.get("persist:browser-local") as SessionMock;
      browserSession.setProxy.mockImplementationOnce(() => gate.promise);
      const pending = f.native.openNativeTab(request);
      const rejected = expect(pending).rejects.toMatchObject({ code: "lease_revoked" });
      await until(() => browserSession.setProxy.mock.calls.length > 0);
      f.owner.emit("render-process-gone", {}, { reason: "crashed" });
      gate.resolve();
      await rejected;
      expect(f.contentView.addChildView).not.toHaveBeenCalled();
      f.owner.emit("did-start-navigation", {}, "app://desktop", false, true);
      await f.enable();
      const opened = await f.native.openNativeTab(request);
      const first = f.contentView.addChildView.mock.lastCall![0];
      first.webContents.emit("render-process-gone", {}, { reason: "crashed" });
      expect(f.contentView.removeChildView).toHaveBeenCalledWith(first);
      expect(first.webContents.dead).toBe(true);
      const reclaimed = await f.native.openNativeTab(request);
      expect(reclaimed.guestId).toBe(opened.guestId);
      expect(reclaimed.webContentsId).not.toBe(opened.webContentsId);
      const second = f.contentView.addChildView.mock.lastCall![0];
      first.webContents.emit("destroyed");
      expect(second.webContents.dead).toBe(false);
      f.native.closeNativeTab(reclaimed.guestId);
      expect(second.webContents.dead).toBe(true);
    });
  });

  async function serviceModelFixture(kind: "local" | "ssh" | "dev-direct" = "local") {
    const f = fixture(["local"], true, { local: kind }), connection = f.connections.get("local")!, client = connection.daemon.activeClient();
    connection.daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", "services-proxy", "services-lifetime"] });
    const tickets = new Map<string, string>(); let sequence = 0;
    const respond = async (method: string, path: string, options?: unknown): Promise<unknown> => {
      const slug = path.split("/")[3]!;
      if (path.endsWith("/view-ticket")) {
        const body = (options as { body: { path: string; start: boolean } }).body;
        const authPath = `/__cutex/auth?ticket=dummy-${++sequence}`;
        tickets.set(`http://${slug}.svc.localhost:26111${authPath}`, `http://${slug}.svc.localhost:26111${body.path}`);
        return { hostLabel: `${slug}.svc.localhost`, authPath };
      }
      if (method === "POST" && path.endsWith("/lease")) return { leaseId: `svc-${slug}` };
      return {};
    };
    client.request.mockImplementation(respond);
    // Remote browser bootstrap must not use a direct desktop-loopback document.
    await f.enable(); const { guest, reserved } = await f.mount("owner-one", kind === "ssh" ? "about:blank" : "http://localhost:26180/");
    const commit = (url: string) => { guest.url = tickets.get(url) ?? url; guest.emit("did-navigate", {}, guest.url); };
    vi.spyOn(guest, "loadURL").mockImplementation(async url => { guest.loads.push(url); commit(url); });
    guest.debugger.sendCommand.mockImplementation(async (method, params: any) => { if (method === "Page.navigate") commit(params.url); return {}; });
    const pending = await pendingOwnerGrant(f);
    await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
    const run = (url: string, ctx = context()) => ({ ctx, result: f.peer().options.execute(command(f.peer(), { kind: "tab.navigate", url },
      { leaseId: pending.leaseId, target: { hostId: "local", deviceId: f.peer().options.deviceId, guestId: reserved.guestId } }), ctx.value) });
    return { ...f, connection, client, guest, reserved, pending, run, respond };
  }

  describe("model service navigation uses guarded main bootstrap", () => {
    it.each([true, false])("a navigation start fences the batch before commit when mainFrame=%s", async isMainFrame => {
      const f = await serviceModelFixture("local");
      const originalUrl = f.guest.url;
      const nextUrl = new URL("/next", originalUrl).href;
      let emitted = false;
      f.guest.debugger.sendCommand.mockImplementation(async method => {
        if (method === "Page.createIsolatedWorld") return { executionContextId: 1 };
        if (method === "Runtime.evaluate") return { result: { value: "complete" } };
        if (method !== "Page.getFrameTree") return {};
        if (!emitted) {
          emitted = true;
          f.guest.emit("did-start-navigation", { url: nextUrl, isSameDocument: false, isMainFrame });
        }
        return { frameTree: { frame: { id: "main", url: originalUrl } } };
      });
      const wait = { kind: "wait", condition: { kind: "load", state: "load" } } as const;
      const result = await f.peer().options.execute(command(f.peer(), { kind: "tab.actBatch", actions: [wait, wait, wait] },
        { leaseId: f.pending.leaseId, target: { hostId: "local", deviceId: f.peer().options.deviceId, guestId: f.reserved.guestId } }), context().value);
      expect(f.guest.url).toBe(originalUrl);
      expect(result, JSON.stringify(result)).toMatchObject(isMainFrame ? { stopReason: "navigation_started",
        steps: [{ status: "done" }, { status: "not_run" }, { status: "not_run" }] }
        : { steps: [{ status: "done" }, { status: "done" }, { status: "done" }] });
    });

    it.each(["local", "ssh", "dev-direct"] as const)("%s resolves a cutex:service wait URL to its live port without performing navigation", async kind => {
      const f = await serviceModelFixture(kind), alias="cutex:service/docs/encoded%252Fpart%3Fq%3Da%2526b";
      await f.run(alias).result;
      f.guest.debugger.sendCommand.mockClear(); f.client.request.mockClear();
      f.guest.debugger.sendCommand.mockImplementation(async method => method === "Page.getFrameTree"
        ? {frameTree:{frame:{id:"main",url:f.guest.url}}} : {});
      const result=await f.peer().options.execute(command(f.peer(), {kind:"tab.act",action:{kind:"wait",condition:{kind:"url",url:alias}}},
        {leaseId:f.pending.leaseId,target:{hostId:"local",deviceId:f.peer().options.deviceId,guestId:f.reserved.guestId}}),context().value);
      expect(result).toMatchObject({kind:"tab.act"});
      expect(f.guest.debugger.sendCommand.mock.calls.some(([method])=>method==="Page.getFrameTree")).toBe(true);
      expect(f.guest.debugger.sendCommand.mock.calls.some(([method])=>method==="Page.navigate" || method.startsWith("Input."))).toBe(false);
      expect(f.client.request).not.toHaveBeenCalled();
    });
    it.each(["http://docs.svc.localhost:26111/__cutex/auth", "http://docs.svc.localhost:26111/a/../%5f%5fcutex/auth",
      "cutex:service/docs/a/../%255f%255fcutex/auth", "cutex:service/docs/%252e%252e/__cutex/auth"])("agent open rejects normalized private service endpoint before allocating: %s", async url => {
      const f=fixture(); await f.enable(); const peer=f.peer();
      await expect(peer.options.execute(command(peer,{kind:"tabs.open",url}),context().value)).rejects.toMatchObject({code:"permission_denied"});
      expect(await f.list()).toEqual([]); expect(mocks.storageWrites).toEqual([]); expect(peer.grantLease).not.toHaveBeenCalled();
      expect(f.events.some(event=>event.kind==="agent-open")).toBe(false);
    });
    it.each(["local", "ssh", "dev-direct"] as const)("%s resolves cutex:service navigate through its current connection port without double decoding", async kind => {
      const f = await serviceModelFixture(kind);
      const result = await f.run("cutex:service/docs/encoded%252Fpart%3Fq%3Da%2526b").result;
      expect(result).toMatchObject({ kind: "tab.navigate", url: "http://docs.svc.localhost:26111/encoded%2Fpart?q=a%26b" });
      expect(f.client.request).toHaveBeenCalledWith("POST", "/v2/services/docs/view-ticket", { body: { path: "/encoded%2Fpart?q=a%26b", start: true, routing: "host" } });
      expect(JSON.stringify(result)).not.toMatch(/__cutex|ticket|dummy/);
    });
    it("an intermediate private auth navigation never becomes the public URL or service retry path", async () => {
      const f = await serviceModelFixture();
      f.guest.debugger.sendCommand.mockImplementation(async (method, params: any) => {
        if (method === "Page.navigate") { f.guest.url = params.url; f.guest.emit("did-navigate", {}, params.url); }
        return {};
      });
      const result = await f.run("http://docs.svc.localhost:26111/next?q=one").result;
      expect(f.guest.url).toContain("/__cutex/auth?ticket=dummy-");
      expect(result).toMatchObject({ url: "http://docs.svc.localhost:26111/next?q=one" });
      expect(JSON.stringify(await f.list())).not.toMatch(/__cutex|ticket|dummy-/);
      const publicUrl = "http://docs.svc.localhost:26111/next?q=one";
      f.guest.session.response(f.guest, publicUrl, 401, { "X-Cutex-Service-Auth": ["ticket-required"] }); await flush();
      expect(f.client.request).toHaveBeenCalledWith("POST", "/v2/services/docs/view-ticket", { body: { path: "/next?q=one", start: false, routing: "host" } });
    });
    it("starts a stopped/new service before navigating, keeps auth URL private, and transfers renewal on a new slug", async () => {
      const f = await serviceModelFixture();
      f.client.request.mockImplementation(async (method, path, options) => {
        if (path.endsWith("/view-ticket") && !(options as { body: { start: boolean } }).body.start) throw Error("stopped service requires explicit start");
        return f.respond(method, path, options);
      });
      const result = await f.run("http://docs.svc.localhost:26111/first").result;
      expect(result).toMatchObject({ kind: "tab.navigate", url: "http://docs.svc.localhost:26111/first" });
      expect(JSON.stringify(result)).not.toContain("ticket");
      expect(f.client.request).toHaveBeenCalledWith("POST", "/v2/services/docs/lease", { body: { holder: "desktop-browser" } });
      expect(f.client.request).toHaveBeenCalledWith("POST", "/v2/services/docs/view-ticket", { body: { path: "/first", start: true, routing: "host" } });
      const nav = f.guest.debugger.sendCommand.mock.calls.find(([method]) => method === "Page.navigate")!;
      expect(nav[1]).toEqual({ url: "http://docs.svc.localhost:26111/__cutex/auth?ticket=dummy-1" });
      expect(f.owner.executeJavaScriptInIsolatedWorld).toHaveBeenCalled();
      await f.run("http://reports.svc.localhost:26111/next").result;
      expect(f.client.request).toHaveBeenCalledWith("DELETE", "/v2/services/docs/lease/svc-docs");
      expect(f.client.request).toHaveBeenCalledWith("POST", "/v2/services/reports/lease", { body: { holder: "desktop-browser" } });
    });
    it("each explicit model navigation resets both bounded authentication retry counters", async () => {
      const f = await serviceModelFixture();
      for (const path of ["/first", "/second"]) {
        const url = `http://docs.svc.localhost:26111${path}`;
        await f.run(url).result;
        f.guest.session.response(f.guest, url, 401, { "X-Cutex-Service-Auth": ["ticket-required"] }); await flush();
        expect(f.client.request).toHaveBeenCalledWith("POST", "/v2/services/docs/view-ticket", { body: { path, start: false, routing: "host" } });
        const count = f.client.request.mock.calls.filter(([, route]) => route.endsWith("/view-ticket")).length;
        f.guest.session.response(f.guest, url, 401, { "X-Cutex-Service-Auth": ["ticket-required"] }); await flush();
        expect(f.client.request.mock.calls.filter(([, route]) => route.endsWith("/view-ticket"))).toHaveLength(count);
      }
      expect(f.client.request.mock.calls.filter(([, route]) => route.endsWith("/view-ticket"))).toHaveLength(4);
    });
    it("service renewal outlives the completed tool deadline without retaining tool authority", async () => {
      vi.useFakeTimers(); const f = await serviceModelFixture(); await f.run("http://docs.svc.localhost:26111/").result;
      await vi.advanceTimersByTimeAsync(60_001);
      expect(f.client.request).toHaveBeenCalledWith("POST", "/v2/services/docs/lease/svc-docs");
      expect(f.client.request).not.toHaveBeenCalledWith("DELETE", "/v2/services/docs/lease/svc-docs");
    });
    it.each(["cancel", "epoch"])("a late bootstrap after %s cannot dispatch a ticket or reacquire control", async mode => {
      const f = await serviceModelFixture(), reply = deferred<unknown>();
      f.client.request.mockImplementation(async (method, path, options) => path.endsWith("/view-ticket") ? reply.promise : f.respond(method, path, options));
      const run = f.run("http://docs.svc.localhost:26111/"); const rejected = expect(run.result).rejects.toBeDefined();
      await until(() => f.client.request.mock.calls.some(([, path]) => path.endsWith("/view-ticket")));
      if (mode === "cancel") run.ctx.controller.abort();
      else { f.connection.routingEpoch = "replacement-epoch"; syncBrowserHosts(); }
      reply.resolve({ hostLabel: "docs.svc.localhost", authPath: "/__cutex/auth?ticket=dummy-late" }); await rejected; await flush();
      expect(f.guest.debugger.sendCommand.mock.calls.some(([method]) => method === "Page.navigate")).toBe(false);
      expect(f.client.request).toHaveBeenCalledWith("DELETE", "/v2/services/docs/lease/svc-docs");
    });
    it("recovers host capabilities but requires a fresh owner grant before any service command", async () => {
      const f = await serviceModelFixture();
      f.connection.daemon.currentState.kind = "unreachable"; syncBrowserHosts(); await flush();
      f.connection.daemon.currentState.kind = "connected"; syncBrowserHosts(); await until(() => f.peer().online);
      await expect(f.run("http://docs.svc.localhost:26111/").result).rejects.toMatchObject({ code: "lease_revoked" });
      expect(f.client.request).not.toHaveBeenCalled();
      const pending = await pendingOwnerGrant(f);
      await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
      const peer = f.peer();
      await peer.options.execute(command(peer, { kind: "tab.navigate", url: "http://docs.svc.localhost:26111/recovered" },
        { leaseId: pending.leaseId, target: { hostId: "local", deviceId: peer.options.deviceId, guestId: f.reserved.guestId } }), context().value);
      expect(f.connection.daemon.capabilities.mock.calls.length).toBeGreaterThan(1);
      expect(f.client.request).toHaveBeenCalledWith("POST", "/v2/services/docs/view-ticket", { body: { path: "/recovered", start: true, routing: "host" } });
    });
  });
}
