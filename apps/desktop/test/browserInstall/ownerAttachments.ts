import { electron, SessionMock, ContentsMock, deferred, flush, until, nextOwnerContentsId, fixture } from "./ownerFixture";
import { expect, it, vi } from "vitest";
import type { BrowserTabView } from "../../src/shared/browser";
import { syncBrowserHosts } from "../../src/main/browser/install";

export function registerOwnerAttachments(): void {
  it("requires both one-use will-attach admission and trusted receipt; raw id alone grants nothing", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const reserved = await f.reserve(), guest = f.didAttach();
    expect(f.session.denied(guest.id)).toBe(true);
    await expect(f.receipt(reserved, guest)).rejects.toMatchObject({ code: "invalid_request" });
    const admitted = f.willAttach(reserved);
    expect(admitted.denied).toBe(false); expect(admitted.params.src).toBe("about:blank");
    expect(admitted.preferences).toMatchObject({ nodeIntegration: false, contextIsolation: true, sandbox: true });
    await expect(f.ipc({ op: "open", tabKey: reserved.tabKey, url: "http://localhost:26180/",
      receipt: { src: "about:blank", webContentsId: guest.id } })).rejects.toMatchObject({ code: "invalid_request" });
    await expect(f.ipc({ op: "open", tabKey: reserved.tabKey, url: "http://localhost:26180/",
      receipt: { src: reserved.src, webContentsId: guest.id } }, { frame: {} })).rejects.toThrow("untrusted_sender");
    expect(f.session.denied(guest.id)).toBe(true);
    await f.receipt(reserved, guest); await flush();
    expect(f.session.denied(guest.id)).toBe(false);
    await expect(f.receipt(reserved, guest)).rejects.toMatchObject({ code: "invalid_request" });
    expect(f.willAttach(reserved).denied).toBe(true);
  });
  it("binds concurrent same-partition mounts by receipt rather than did-attach arrival order", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const a = await f.reserve("a", "http://localhost:26180/a"), b = await f.reserve("b", "http://localhost:26180/b");
    expect(f.willAttach(a).denied).toBe(false); expect(f.willAttach(b).denied).toBe(false);
    const gb = f.didAttach(), ga = f.didAttach();
    await f.receipt(a, ga, "http://localhost:26180/a"); await f.receipt(b, gb, "http://localhost:26180/b"); await flush();
    expect(ga.loads).toEqual(["http://localhost:26180/a"]); expect(gb.loads).toEqual(["http://localhost:26180/b"]);
  });
  it("denies client certificates before the first admitted network load and retains the guard on close", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const reserved = await f.reserve(), admission = f.willAttach(reserved);
    expect(admission.params.src).toBe("about:blank");
    const guest = f.didAttach();
    expect(f.session.denied(guest.id, "https://localhost:26180/", "mainFrame")).toBe(true);
    const originalLoad = guest.loadURL.bind(guest);
    vi.spyOn(guest, "loadURL").mockImplementation(async url => {
      expect(guest.listenerCount("select-client-certificate")).toBe(1);
      const event = { preventDefault: vi.fn() }, callback = vi.fn();
      guest.emit("select-client-certificate", event, "https://localhost:26180/", [{ subjectName: "Private owner identity" }], callback);
      expect(event.preventDefault).toHaveBeenCalledOnce();
      expect(callback.mock.calls).toEqual([[]]); // Never hand any OS certificate to the server.
      return originalLoad(url);
    });
    await f.receipt(reserved, guest); await flush();
    expect(guest.loads).toEqual(["http://localhost:26180/"]);
    await f.ipc({ op: "close", tabKey: "side-one" });
    expect(guest.listenerCount("select-client-certificate")).toBe(1);
    expect(JSON.stringify(f.events)).not.toContain("Private owner identity");
  });
  it("destroys the guest if certificate hardening fails, before any permitted network navigation", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const reserved = await f.reserve(); expect(f.willAttach(reserved).denied).toBe(false);
    const guest = f.didAttach(), originalOn = guest.on.bind(guest);
    vi.spyOn(guest, "on").mockImplementation((event, listener) => {
      if (event === "select-client-certificate") throw new Error("registration failed");
      return originalOn(event, listener);
    });
    await expect(f.receipt(reserved, guest)).rejects.toMatchObject({ code: "invalid_request" });
    expect(guest.dead).toBe(true); expect(guest.loads).toEqual([]);
    expect(f.session.denied(guest.id)).toBe(true);
    await expect(f.ipc({ op: "navigate", tabKey: "side-one", url: "http://localhost:26180/" })).rejects.toThrow("target_closed");
  });
  it.each(["missing-creation", "throwing-setter"])("closes a guest with %s instead of attaching without its early popup guard", async failure => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const reserved = await f.reserve(); expect(f.willAttach(reserved).denied).toBe(false);
    const guest = new ContentsMock(nextOwnerContentsId(), f.session);
    if (failure === "throwing-setter") guest.setWindowOpenHandler.mockImplementation(() => { throw new Error("guard unavailable"); });
    f.didAttach(guest, failure !== "missing-creation");
    expect(guest.dead).toBe(true); expect(guest.loads).toEqual([]);
    expect(f.session.denied(guest.id)).toBe(true);
    await expect(f.receipt(reserved, guest)).rejects.toMatchObject({ code: "invalid_request" });
    expect(electron.nativeWindows).not.toHaveBeenCalled();
  });
  it("installs popup denial before did-attach and forwards at most one eligible owner-input link with no native window", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const reserved = await f.reserve(); const admission = f.willAttach(reserved);
    expect(admission.denied).toBe(false);
    expect(admission.params).toMatchObject({ allowpopups: true }); expect(admission.preferences).toMatchObject({ disablePopups: false });
    const guest = new ContentsMock(nextOwnerContentsId(), f.session); guest.hostWebContents = f.owner;
    for (const listener of electron.appListeners.get("web-contents-created") ?? []) listener({}, guest);
    expect(guest.setWindowOpenHandler).toHaveBeenCalledOnce();
    expect(guest.popup("http://localhost:26180/before-admission")).toEqual({ action: "deny" });
    expect(f.events.filter(event => event.kind === "new-tab")).toHaveLength(0);
    f.didAttach(guest, false); await f.receipt(reserved, guest); await flush();
    expect(guest.setWindowOpenHandler).toHaveBeenCalledOnce(); // Receipt/hardening cannot replace the early handler.
    expect(guest.popup("http://localhost:26180/no-input?token=secret", { userGesture: true })).toEqual({ action: "deny" });
    expect(f.events.filter(event => event.kind === "new-tab")).toHaveLength(0);
    const diagnostic = f.events.findLast(event => event.kind === "diagnostic");
    expect(diagnostic).toMatchObject({ kind: "diagnostic", popupDiscardReason: "no_owner_input" });
    expect(JSON.stringify(diagnostic)).not.toContain("secret");
    // The owner hears about a page's own popup once (Chromium-style popup blocking).
    expect(f.events.at(-1)).toMatchObject({ kind: "blocked", blocked: "popup" });
    // B10: main keeps that popup for the owner's 「打开」 in the tab (display URL only, redeemed by id once).
    const kept = f.events.at(-1)!.ownerNotices!.find(item => item.kind === "popup")!;
    expect(kept.url).toBe("http://localhost:26180/no-input"); expect(JSON.stringify(f.events.at(-1))).not.toContain("secret");
    await f.ipc({ op: "openOwnerNotice", tabKey: "side-one", id: kept.id });
    expect(f.events.filter(event => event.kind === "new-tab")).toEqual([expect.objectContaining({ newTabUrl: "http://localhost:26180/no-input" })]);
    await expect(f.ipc({ op: "openOwnerNotice", tabKey: "side-one", id: kept.id })).rejects.toThrow();
    f.events.length = 0;
    guest.emit("before-mouse-event", {}, { type: "mouseDown" });
    expect(guest.popup("http://localhost:26180/owner-link")).toEqual({ action: "deny" });
    expect(guest.popup("http://localhost:26180/second-link")).toEqual({ action: "deny" });
    expect(f.events.filter(event => event.kind === "new-tab")).toEqual([expect.objectContaining({ hostId: "local", newTabUrl: "http://localhost:26180/owner-link" })]);
    guest.emit("before-input-event", {}, { type: "keyDown" });
    expect(guest.popup("http://localhost:26180/rate-limited")).toEqual({ action: "deny" });
    expect(f.events.at(-1)).toMatchObject({ kind: "diagnostic", popupDiscardReason: "rate_limited" });
    expect(f.events.filter(event => event.kind === "new-tab")).toHaveLength(1);
    await f.ipc({ op: "setEnabled", enabled: false });
    expect(guest.popup("http://localhost:26180/after-disable")).toEqual({ action: "deny" });
    expect(f.events.filter(event => event.kind === "new-tab")).toHaveLength(1);
    expect(electron.nativeWindows).not.toHaveBeenCalled();
  });
  it("rejects receipts for unobserved guest, wrong embedder, wrong session, or changed target", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const reserved = await f.reserve(); f.willAttach(reserved);
    const unknown = new ContentsMock(nextOwnerContentsId(), f.session);
    await expect(f.receipt(reserved, unknown)).rejects.toMatchObject({ code: "invalid_request" });
    const otherSession = f.didAttach(new ContentsMock(nextOwnerContentsId(), new SessionMock()));
    await expect(f.receipt(reserved, otherSession)).rejects.toMatchObject({ code: "invalid_request" });
    const wrongEmbedder = f.didAttach(); wrongEmbedder.hostWebContents = unknown;
    await expect(f.receipt(reserved, wrongEmbedder)).rejects.toMatchObject({ code: "invalid_request" });
    const guest = f.didAttach();
    await expect(f.receipt(reserved, guest, "http://localhost:26180/other")).rejects.toMatchObject({ code: "invalid_request" });
    expect(guest.loads).toHaveLength(0); expect(f.session.denied(guest.id)).toBe(true);
  });
  it("module disable synchronously clears mounted, unbound and reserved guests and denies old tickets", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount();
    const reserved = await f.reserve("pending"), admitted = await f.reserve("unbound");
    f.willAttach(admitted); const unbound = f.didAttach();
    await f.ipc({ op: "setEnabled", enabled: false });
    expect(guest.dead).toBe(true); expect(unbound.dead).toBe(true);
    expect(f.session.denied(guest.id)).toBe(true);
    await expect(f.ipc({ op: "list" })).rejects.toThrow("module_disabled");
    await expect(f.ipc({ op: "stop", tabKey: "side-one" })).rejects.toThrow("module_disabled");
    await expect(f.ipc({ op: "close", tabKey: "side-one" })).rejects.toThrow("module_disabled");
    expect(f.willAttach(reserved).denied).toBe(true);
    await expect(f.reserve()).rejects.toThrow("module_disabled");
    await f.ipc({ op: "setEnabled", enabled: true });
    expect(await f.ipc({ op: "list" })).toEqual([]);
    expect(f.willAttach(reserved).denied).toBe(true);
    await expect(f.receipt(admitted, unbound)).rejects.toMatchObject({ code: "invalid_request" });
  });
  it("closes a late did-attach completion immediately if the module was disabled after will-attach", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const reserved = await f.reserve(); expect(f.willAttach(reserved).denied).toBe(false);
    await f.ipc({ op: "setEnabled", enabled: false });
    const guest = f.didAttach();
    expect(guest.dead).toBe(true); // Not a 15-second orphan waiting for the unbound sweeper.
    expect(f.session.denied(guest.id)).toBe(true);
  });
  // An in-place (same-document) main-frame navigation no longer disables: the same document keeps running and nothing
  // would enable the module again (owner 2026-12-12, see the in-page navigation test above).
  it.each(["reload", "crash"])("%s disables and clears old admission/guests until explicitly enabled again", async reason => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount();
    const pending = await f.reserve("pending"); expect(f.willAttach(pending).denied).toBe(false);
    const unbound = f.didAttach();
    if (reason === "crash") f.owner.emit("render-process-gone", {}, { reason: "crashed" });
    else f.owner.emit("did-start-navigation", { url: "file:///app/index.html", isMainFrame: true, isSameDocument: false }, "file:///app/index.html", false, true);
    expect(guest.dead).toBe(true); expect(unbound.dead).toBe(true);
    expect(f.session.denied(guest.id)).toBe(true);
    await expect(f.ipc({ op: "list" })).rejects.toThrow("module_disabled");
    await f.ipc({ op: "setEnabled", enabled: true });
    await expect(f.receipt(pending, unbound)).rejects.toMatchObject({ code: "invalid_request" });
    expect(f.willAttach(pending).denied).toBe(true);
    expect(await f.ipc({ op: "list" })).toEqual([]);
  });
  it("non-main-frame navigation cannot disable the owner module or invalidate its mounted guest", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount();
    f.owner.emit("did-start-navigation", { url: "cutex-plugin://sandbox/document", isMainFrame: false, isSameDocument: false },
      "cutex-plugin://sandbox/document", false, false);
    expect(guest.dead).toBe(false); expect(f.session.denied(guest.id)).toBe(false);
    expect(await f.ipc({ op: "list" })).toHaveLength(1);
  });
  it("rejects same-generation epoch replacement on the very next network event, before polling", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount();
    expect(f.session.denied(guest.id)).toBe(false);
    f.conns.set("local", { routingEpoch: "epoch-b", daemon: { ...f.daemon, generation: 1 } });
    expect(f.session.denied(guest.id)).toBe(true); // No timer advance and no IPC call between replacement/request.
    await expect(f.ipc({ op: "navigate", tabKey: "side-one", url: "http://localhost:26180/next" }, { epoch: "epoch-a" })).rejects.toThrow();
    await f.ipc({ op: "close", tabKey: "side-one" }, { epoch: "epoch-a" });
    expect(guest.dead).toBe(true);
  });
  it("rejects a replacement daemon object even when its epoch and numeric generation are unchanged", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { reserved, guest } = await f.mount();
    expect(f.session.denied(guest.id)).toBe(false);
    f.conns.set("local", { routingEpoch: "epoch-a", daemon: { ...f.daemon } });
    expect(f.session.denied(guest.id)).toBe(true); // Exact daemon identity is checked without waiting for the sweep.
    expect(await f.ipc({ op: "list" })).toEqual([]);
    expect(guest.dead).toBe(true);
    await expect(f.receipt(reserved, guest)).rejects.toMatchObject({ code: "invalid_request" });
    const replacement = await f.mount();
    expect(replacement.reserved.guestId).not.toBe(reserved.guestId);
    expect(f.session.denied(replacement.guest.id)).toBe(false);
    expect(f.session.denied(guest.id)).toBe(true);
  });
  it.each(["removed", "epoch", "daemon-identity"] as const)("main host sync immediately retires guests and tickets when the host is %s", async reason => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { reserved, guest } = await f.mount();
    const pending = await f.reserve("waiting");
    const original = f.conns.get("local")!;
    const eventCount = f.events.length;
    if (reason === "removed") f.conns.delete("local");
    else if (reason === "epoch") f.conns.set("local", { ...original, routingEpoch: "epoch-b" });
    else f.conns.set("local", { ...original, daemon: { ...original.daemon } });
    syncBrowserHosts();
    // No await, timer advance, request or IPC between the state change/hook and these assertions.
    expect(guest.dead).toBe(true);
    expect(guest.debugger.detach).toHaveBeenCalledOnce();
    const retired = f.events.slice(eventCount).filter(event => event.status === "closed").map(event => event.guestId);
    expect(retired).toEqual(expect.arrayContaining([reserved.guestId, pending.guestId]));
    // Restore an otherwise valid host before attempting reuse, so rejection is not just offline admission.
    f.daemon.currentState = { kind: "connected" }; f.conns.set("local", original);
    const fresh = await f.reserve("waiting");
    expect(fresh.guestId).not.toBe(pending.guestId);
    expect(f.willAttach(pending).denied).toBe(true);
    await expect(f.receipt(reserved, guest)).rejects.toMatchObject({ code: "invalid_request" });
    expect(f.willAttach(fresh).denied).toBe(false);
  });
  it("main host sync safely handles missing windows and follows only the replacement window", async () => {
    expect(() => syncBrowserHosts()).not.toThrow();
    const first = fixture(); await first.ipc({ op: "setEnabled", enabled: true });
    const old = await first.mount();
    const second = fixture(first.session); // Installing a replacement disposes the first controller.
    expect(old.guest.dead).toBe(true);
    await expect(second.reserve()).rejects.toThrow("module_disabled");
    await second.ipc({ op: "setEnabled", enabled: true });
    const current = await second.mount();
    first.conns.clear(); syncBrowserHosts();
    expect(current.guest.dead).toBe(false); // The hook must no longer read the previous HostManager.
    first.owner.close(); // Late disposal of the old window must not clear the new hook.
    second.daemon.generation++; syncBrowserHosts();
    expect(current.guest.dead).toBe(false);
    second.owner.close();
    expect(() => syncBrowserHosts()).not.toThrow();
  });
  it.each(["connecting", "unreachable"])("keeps owner guests and mount tickets across same-identity %s, denying only daemon-backed service traffic", async kind => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { reserved, guest } = await f.mount();
    const service = await f.mount("service", "cutex:service/docs/");
    const pending = await f.reserve("waiting");
    const eventCount = f.events.length, daemonCalls = f.request.mock.calls.length;
    f.daemon.currentState = { kind }; syncBrowserHosts();
    expect(guest.dead).toBe(false); expect(service.guest.dead).toBe(false);
    expect(guest.debugger.detach).not.toHaveBeenCalled();
    expect(f.events.slice(eventCount).some(event => event.status === "closed")).toBe(false);
    expect(f.session.denied(guest.id, "http://localhost:26180/next.js", "script")).toBe(false);
    expect(f.session.denied(service.guest.id, "http://docs.svc.localhost:26111/events", "xhr")).toBe(true);
    await expect(f.ipc({ op: "navigate", tabKey: "side-one", url: "cutex:service/docs/" })).rejects.toThrow("service_unavailable");
    await expect(f.ipc({ op: "reload", tabKey: "service" })).rejects.toThrow("service_unavailable");
    expect(f.request).toHaveBeenCalledTimes(daemonCalls);
    expect(f.willAttach(pending).denied).toBe(false);
    const waiting = f.didAttach(); await f.receipt(pending, waiting); await flush();
    expect(waiting.dead).toBe(false); expect(waiting.loads).toEqual(["http://localhost:26180/"]);
    const beforeCaps = f.daemon.capabilities.mock.calls.length;
    const offlineNew = await f.mount("new-local-tab");
    expect(offlineNew.guest.dead).toBe(false); expect(f.daemon.capabilities).toHaveBeenCalledTimes(beforeCaps);
    await f.ipc({ op: "navigate", tabKey: "side-one", url: "http://localhost:26180/next#kept" });
    expect(guest.getURL()).toBe("http://localhost:26180/next#kept");
    f.daemon.currentState = { kind: "connected" }; syncBrowserHosts();
    // N1: service traffic remains denied until the post-recovery capability read completes.
    expect(f.session.denied(service.guest.id, "http://docs.svc.localhost:26111/events", "xhr")).toBe(true);
    await flush();
    expect(f.session.denied(service.guest.id, "http://docs.svc.localhost:26111/events", "xhr")).toBe(false);
    const rows = await f.ipc({ op: "list" }) as BrowserTabView[];
    expect(rows.find(row => row.tabKey === "side-one")?.guestId).toBe(reserved.guestId);
    expect(guest.dead).toBe(false); expect(service.guest.dead).toBe(false);
  });
  it.each([{}, { serviceReopen: true }])("recovers a service whose first ticket failed, using reload %j", async options => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const respond = f.request.getMockImplementation()!;
    let stopped = true;
    f.request.mockImplementation(async (method, path, opts) => {
      if (stopped && path.endsWith("view-ticket")) throw Object.assign(new Error("simulated start failure"), { code: "service_start_failed" });
      return respond(method, path, opts);
    });
    const url = "cutex:service/docs/board%3Fpage%3D3";
    const { guest, reserved } = await f.mount("service", url);
    guest.url = "about:blank";
    guest.emit("did-navigate", {}, guest.url);
    expect((await f.ipc({ op: "list" }))[0]).toMatchObject({
      guestId: reserved.guestId, url, error: "service_start_failed",
    });

    stopped = false;
    f.request.mockClear();
    await f.ipc({ op: "reload", tabKey: "service", ...options });
    expect(f.request).toHaveBeenCalledWith("POST", "/v2/services/docs/view-ticket", {
      body: { path: "/board?page=3", start: true, routing: "host" },
    });
    guest.url = "http://docs.svc.localhost:26111/board?page=3";
    guest.emit("did-navigate", {}, guest.url);
    expect((await f.ipc({ op: "list" }))[0]).toMatchObject({ guestId: reserved.guestId, url });
    expect((await f.ipc({ op: "list" }))[0].error).toBeUndefined();

    f.request.mockClear();
    await f.ipc({ op: "reload", tabKey: "service", serviceReopen: true });
    expect(f.request).not.toHaveBeenCalled();

    await f.ipc({ op: "navigate", tabKey: "service", url: "about:blank" });
    expect((await f.ipc({ op: "list" }))[0].url).toBe("about:blank");
  });

  it("keeps the service address across a transport failure and gets a ticket at the new port", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const url = "cutex:service/docs/board%3Fpage%3D3";
    const { guest, reserved } = await f.mount("service", url);
    guest.url = "http://docs.svc.localhost:26111/board?page=3";
    guest.emit("did-navigate", {}, guest.url);
    guest.emit("did-fail-load", {}, -102, "ERR_CONNECTION_REFUSED", guest.url, false);
    guest.emit("did-fail-load", {}, -3, "ERR_ABORTED", guest.url, true);
    expect((await f.ipc({ op: "list" }))[0].error).toBeUndefined();
    guest.emit("did-fail-load", {}, -102, "ERR_CONNECTION_REFUSED", guest.url, true);
    expect((await f.ipc({ op: "list" }))[0]).toMatchObject({ url, error: "navigation_failed" });

    f.client.endpoint.baseUrl = "http://127.0.0.1:26112";
    guest.emit("did-navigate", {}, guest.url);
    const loads = guest.loads.length;
    await f.ipc({ op: "reload", tabKey: "service", serviceReopen: true });
    expect(guest.loads.slice(loads)).toEqual(["http://docs.svc.localhost:26112/__cutex/auth?ticket=fixture-one-use&next=%2F"]);
    expect((await f.ipc({ op: "list" }))[0]).toMatchObject({ guestId: reserved.guestId, url });
  });

  it("a service ticket completing during transient unreachability cannot navigate or close its owner guest", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount();
    const ticket = deferred<unknown>();
    f.request.mockImplementation(async (_method, path) => path.endsWith("view-ticket") ? ticket.promise : { leaseId: "lease-docs" });
    const navigation = f.ipc({ op: "navigate", tabKey: "side-one", url: "cutex:service/docs/" });
    const rejected = expect(navigation).rejects.toThrow("service_unavailable");
    await until(() => f.request.mock.calls.some(([, path]) => path.endsWith("view-ticket")));
    f.daemon.currentState = { kind: "unreachable" }; syncBrowserHosts();
    ticket.resolve({ hostLabel: "docs.svc.localhost", authPath: "/__cutex/auth?ticket=fixture-late&next=%2F" });
    await rejected; await flush();
    expect(guest.dead).toBe(false); expect(guest.loads).toEqual(["http://localhost:26180/"]);
    expect(f.request).toHaveBeenCalledWith("DELETE", "/v2/services/docs/lease/lease-docs");
  });
  it("learns service capabilities after an offline-first tab recovers without requiring another open", async () => {
    const f = fixture(); f.daemon.currentState = { kind: "connecting" };
    await f.ipc({ op: "setEnabled", enabled: true });
    const { reserved, guest } = await f.mount();
    expect(f.daemon.capabilities).not.toHaveBeenCalled();
    f.daemon.currentState = { kind: "connected" }; syncBrowserHosts();
    await f.ipc({ op: "navigate", tabKey: "side-one", url: "cutex:service/docs/next" });
    expect(f.daemon.capabilities).toHaveBeenCalledOnce();
    expect(f.request).toHaveBeenCalledWith("POST", "/v2/services/docs/view-ticket", { body: { path: "/next", start: true, routing: "host" } });
    expect((await f.ipc({ op: "list" }))[0].guestId).toBe(reserved.guestId);
    expect(guest.dead).toBe(false);
  });
  it.each(["stop", "navigate", "disable"])("late recovery capabilities cannot revive a service intent after %s", async action => {
    const f = fixture(); f.daemon.currentState = { kind: "unreachable" };
    await f.ipc({ op: "setEnabled", enabled: true }); const { guest } = await f.mount();
    const capabilities = deferred<{ featureList: string[] }>();
    f.daemon.capabilities.mockImplementationOnce(() => capabilities.promise);
    f.daemon.currentState = { kind: "connected" };
    const navigating = f.ipc({ op: "navigate", tabKey: "side-one", url: "cutex:service/docs/next" });
    const rejected = expect(navigating).rejects.toThrow("target_closed");
    await until(() => f.daemon.capabilities.mock.calls.length === 1);
    if (action === "stop") await f.ipc({ op: "stop", tabKey: "side-one" });
    else if (action === "navigate") await f.ipc({ op: "navigate", tabKey: "side-one", url: "http://localhost:26180/new" });
    else await f.ipc({ op: "setEnabled", enabled: false });
    capabilities.resolve({ featureList: ["services-proxy", "services-lifetime"] });
    await rejected;
    expect(f.request).not.toHaveBeenCalled();
    expect(guest.loads).toEqual(action === "navigate" ? ["http://localhost:26180/", "http://localhost:26180/new"] : ["http://localhost:26180/"]);
  });
  it("reload checks and reloads the live document without reconstructing its query or fragment from display state", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const raw = "http://localhost:26180/form?zipcode=2000&author=owner&accessToken=private#section";
    const { guest } = await f.mount("side-one", raw);
    expect((await f.ipc({ op: "list" }))[0].url).toBe("http://localhost:26180/form?zipcode=2000&author=owner");
    await f.ipc({ op: "reload", tabKey: "side-one" });
    expect(guest.reload).toHaveBeenCalledOnce(); expect(guest.getURL()).toBe(raw);
    expect(guest.loads).toEqual([raw]);
    expect(JSON.stringify(f.events)).not.toContain("private");
    for (const [blocked, code] of [["https://example.com/", "external_pages_off"], ["file:///private/test.html", "invalid_request"], ["javascript:alert(1)", "invalid_request"]]) {
      guest.url = blocked!;
      await expect(f.ipc({ op: "reload", tabKey: "side-one" })).rejects.toThrow(code);
    }
    expect(guest.reload).toHaveBeenCalledOnce();
  });
  it("service reload keeps the main-only exact path while reacquiring its ticket, never replaying auth URLs", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount("service", "cutex:service/docs/");
    guest.url = "http://docs.svc.localhost:26111/next?token=private&author=owner";
    guest.emit("did-navigate", {}, guest.url);
    await f.ipc({ op: "reload", tabKey: "service" });
    expect(f.request).toHaveBeenLastCalledWith("POST", "/v2/services/docs/view-ticket", { body: { path: "/next?token=private&author=owner", start: true, routing: "host" } });
    expect(guest.reload).not.toHaveBeenCalled(); expect(JSON.stringify(f.events)).not.toContain("private");
  });
  it.each(["capabilities", "setProxy"] as const)("an open pending %s cannot mint a ticket after disable and re-enable", async stage => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const pendingCapabilities = deferred<{ featureList: string[] }>(), pendingProxy = deferred<void>();
    if (stage === "capabilities") f.daemon.capabilities.mockImplementationOnce(() => pendingCapabilities.promise);
    else f.session.setProxy.mockImplementationOnce(() => pendingProxy.promise);
    const opening = f.reserve();
    const rejected = expect(opening).rejects.toThrow();
    await until(() => stage === "capabilities" ? f.daemon.capabilities.mock.calls.length === 1 : f.session.setProxy.mock.calls.length === 1);
    await f.ipc({ op: "setEnabled", enabled: false });
    await f.ipc({ op: "setEnabled", enabled: true });
    pendingCapabilities.resolve({ featureList: ["services-proxy", "services-lifetime"] });
    pendingProxy.resolve();
    await rejected; await flush();
    expect(await f.ipc({ op: "list" })).toEqual([]);
    expect(f.events.some(event => event.status === "pending")).toBe(false);
    const { guest } = await f.mount();
    expect(f.session.denied(guest.id)).toBe(false);
    expect(guest.loads).toEqual(["http://localhost:26180/"]);
  });
  it("Stop cancels service ticket completion instead of starting a later navigation", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount();
    const ticket = deferred<unknown>();
    f.request.mockImplementation(async (_method, path) => path.endsWith("view-ticket") ? ticket.promise : { leaseId: "lease-docs" });
    const navigation = f.ipc({ op: "navigate", tabKey: "side-one", url: "cutex:service/docs/" });
    const rejected = expect(navigation).rejects.toThrow();
    await until(() => f.request.mock.calls.some(([, path]) => path.endsWith("view-ticket")));
    await f.ipc({ op: "stop", tabKey: "side-one" });
    ticket.resolve({ hostLabel: "docs.svc.localhost", authPath: "/__cutex/auth?ticket=fixture-late&next=%2F" });
    await rejected; await flush();
    expect(guest.stop).toHaveBeenCalledOnce();
    expect(guest.loads).toEqual(["http://localhost:26180/"]);
    expect(f.request).toHaveBeenCalledWith("DELETE", "/v2/services/docs/lease/lease-docs");
  });
  it("reauthenticates the currently displayed service path, not its original path", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount("service", "cutex:service/docs/");
    guest.url = "http://docs.svc.localhost:26111/next?q=1"; guest.emit("did-navigate", {}, guest.url);
    f.session.response(guest, guest.url, 401, { "X-Cutex-Service-Auth": ["ticket-required"] });
    await flush();
    expect(f.request).toHaveBeenLastCalledWith("POST", "/v2/services/docs/view-ticket", { body: { path: "/next?q=1", start: false, routing: "host" } });
  });
  it("loading/title events from the old URL do not release a newly acquired service lease", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount();
    const ticket = deferred<unknown>();
    f.request.mockImplementation(async (_method, path) => path.endsWith("view-ticket") ? ticket.promise : { leaseId: "lease-docs" });
    const navigation = f.ipc({ op: "navigate", tabKey: "side-one", url: "cutex:service/docs/next" });
    await until(() => f.request.mock.calls.some(([, path]) => path.endsWith("view-ticket")));
    expect(guest.getURL()).toBe("http://localhost:26180/"); // New navigation has not committed yet.
    guest.emit("did-start-loading"); guest.emit("page-title-updated", {}, "Old document title"); guest.emit("did-stop-loading");
    expect(f.request.mock.calls.some(([method]) => method === "DELETE")).toBe(false);
    expect((await f.ipc({ op: "list" }))[0]).toMatchObject({ url: "cutex:service/docs/next" });
    ticket.resolve({ hostLabel: "docs.svc.localhost", authPath: "/__cutex/auth?ticket=fixture-loading&next=%2Fnext" });
    await navigation; await flush();
    expect(f.request.mock.calls.some(([method]) => method === "DELETE")).toBe(false);
    expect(guest.loads.at(-1)).toContain("http://docs.svc.localhost:26111/__cutex/auth?");
    await f.ipc({ op: "close", tabKey: "side-one" });
    expect(f.request).toHaveBeenCalledWith("DELETE", "/v2/services/docs/lease/lease-docs");
  });
  it("a local document's direct service link acquires a lease even without a 401 challenge", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount();
    expect(f.request).not.toHaveBeenCalled();
    guest.url = "http://docs.svc.localhost:26111/linked?q=1";
    guest.emit("did-navigate", {}, guest.url); // Existing cookie succeeds; no onHeadersReceived 401.
    await flush();
    expect(f.request).toHaveBeenCalledWith("POST", "/v2/services/docs/lease", { body: { holder: "desktop-browser" } });
    expect(f.request).toHaveBeenCalledWith("POST", "/v2/services/docs/view-ticket", { body: { path: "/linked?q=1", start: false, routing: "host" } });
    expect((await f.ipc({ op: "list" }))[0]).toMatchObject({ url: "cutex:service/docs/linked%3Fq%3D1" });
    expect(f.request.mock.calls.some(([method]) => method === "DELETE")).toBe(false);
    await f.ipc({ op: "close", tabKey: "side-one" });
    expect(f.request).toHaveBeenCalledWith("DELETE", "/v2/services/docs/lease/lease-docs");
  });
  it("switching service slug releases original lease and acquires/tickets the new service", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount("service", "cutex:service/docs/");
    guest.url = "http://report.svc.localhost:26111/next"; guest.emit("did-navigate", {}, guest.url);
    await flush();
    expect(f.request).toHaveBeenCalledWith("DELETE", "/v2/services/docs/lease/lease-docs");
    expect(f.request).toHaveBeenCalledWith("POST", "/v2/services/report/lease", { body: { holder: "desktop-browser" } });
    expect(f.request).toHaveBeenCalledWith("POST", "/v2/services/report/view-ticket", { body: { path: "/next", start: false, routing: "host" } });
    expect(guest.loads.at(-1)).toContain("http://report.svc.localhost:26111/__cutex/auth?");
  });
  it("a service page's fetch 401 ticket-required re-tickets the top-level page once per minute", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
      const { guest } = await f.mount("service", "cutex:service/docs/");
      guest.url = "http://docs.svc.localhost:26111/board?x=1"; guest.emit("did-navigate", {}, guest.url);
      await flush();
      const tickets = () => f.request.mock.calls.filter(([, path]) => path === "/v2/services/docs/view-ticket").length;
      const before = tickets(), loads = guest.loads.length;
      const challenge = { "X-Cutex-Service-Auth": ["ticket-required"] };
      f.session.response(guest, "http://docs.svc.localhost:26111/api/items", 401, challenge, "xhr");
      f.session.response(guest, "http://docs.svc.localhost:26111/api/more", 401, challenge, "xhr");
      await flush();
      expect(tickets()).toBe(before + 1);
      expect(f.request).toHaveBeenLastCalledWith("POST", "/v2/services/docs/view-ticket", { body: { path: "/board?x=1", start: false, routing: "host" } });
      expect(guest.loads.length).toBe(loads + 1);
      expect(guest.loads.at(-1)).toContain("http://docs.svc.localhost:26111/__cutex/auth?");
      // Still failing within the minute: no further automatic attempt (no loop).
      vi.setSystemTime(Date.now() + 30_000);
      f.session.response(guest, "http://docs.svc.localhost:26111/api/items", 401, challenge, "fetch");
      await flush();
      expect(tickets()).toBe(before + 1);
      vi.setSystemTime(Date.now() + 31_000);
      f.session.response(guest, "http://docs.svc.localhost:26111/api/items", 401, challenge, "fetch");
      await flush();
      expect(tickets()).toBe(before + 2);
    } finally { vi.useRealTimers(); }
  });
  it("ignores a subresource 401 of another service or a non-service page", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount("service", "cutex:service/docs/");
    const calls = f.request.mock.calls.length, loads = guest.loads.length;
    f.session.response(guest, "http://report.svc.localhost:26111/api", 401, { "X-Cutex-Service-Auth": ["ticket-required"] }, "xhr");
    f.session.response(guest, "http://localhost:26180/api", 401, { "X-Cutex-Service-Auth": ["ticket-required"] }, "xhr");
    // A subresource's service error header never fails the tab (e.g. a missing static file).
    f.session.response(guest, "http://docs.svc.localhost:26111/favicon.ico", 404, { "X-Cutex-Service-Error": ["static_not_found"] }, "image");
    await flush();
    expect(f.request).toHaveBeenCalledTimes(calls); expect(guest.loads).toHaveLength(loads);
    expect((await f.ipc({ op: "list" }))[0]?.error).toBeUndefined();
  });
  it("does not turn an unrelated local page's spoofed service header into a ticket exchange", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount("service", "cutex:service/docs/");
    const calls = f.request.mock.calls.length, loads = guest.loads.length;
    f.session.response(guest, "http://localhost:26180/unrelated", 401, { "X-Cutex-Service-Auth": ["ticket-required"] });
    await flush();
    expect(f.request).toHaveBeenCalledTimes(calls); expect(guest.loads).toHaveLength(loads);
  });
  it("pending proxy setup from disposed window cannot activate or own replacement window session", async () => {
    const shared = new SessionMock(), pending = deferred<void>();
    shared.setProxy.mockImplementationOnce(() => pending.promise);
    const first = fixture(shared); await first.ipc({ op: "setEnabled", enabled: true });
    const opening = first.reserve(); const rejected = expect(opening).rejects.toThrow();
    await until(() => shared.setProxy.mock.calls.length === 1);
    first.owner.close();
    const second = fixture(shared); await second.ipc({ op: "setEnabled", enabled: true });
    const replacing = second.mount();
    // Session proxy changes are serialized across old/new window controllers.
    // The replacement cannot be ready while the old setProxy call is unresolved.
    pending.resolve(); await rejected;
    const { guest } = await replacing; await flush();
    expect(shared.denied(guest.id)).toBe(false);
    expect(shared.setProxy).toHaveBeenCalledTimes(2);
    expect(guest.loads).toEqual(["http://localhost:26180/"]);
  });
}
