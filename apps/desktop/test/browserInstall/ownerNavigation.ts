import { electron, SessionMock, ownerReceipt, flush, fixture } from "./ownerFixture";
import { networkInterfaces } from "node:os";
import { expect, it, vi } from "vitest";
import type { BrowserTabView } from "../../src/shared/browser";
import { BrowserLanTargets } from "../../src/main/browser/lanTargets";

export function registerOwnerNavigation(): void {
  it("page redirects, iframe navigation and subresource egress cannot open external pages", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount();
    for (const kind of ["will-frame-navigate", "will-redirect"]) {
      const event = { url: "https://example.com/", preventDefault: vi.fn() };
      guest.emit(kind, event); expect(event.preventDefault).toHaveBeenCalledOnce();
    }
    expect(f.session.denied(guest.id, "https://example.com/script.js", "script")).toBe(true);
    await expect(f.ipc({ op: "navigate", tabKey: "side-one", url: "https://example.com/" })).rejects.toThrow("external_pages_off");
    expect(guest.loads).toEqual(["http://localhost:26180/"]);
  });
  it("0.1.3: the owner's own loopback dev server opens; the host's control ports never do", async () => {
    const f = fixture(); (f.daemon as any).getSettings = vi.fn(async () => ({ agentBusEffectivePort: 26160, agentBusPort: null }));
    await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount();
    expect(guest.loads).toEqual(["http://localhost:26180/"]);
    // The fixture's management endpoint is 127.0.0.1:26111; the bus port came from /v2/settings.
    for (const url of ["http://127.0.0.1:26111/v2/health", "http://localhost:26111/", "http://[::1]:26160/"])
      await expect(f.ipc({ op: "navigate", tabKey: "side-one", url })).rejects.toThrow("protected_endpoint");
    await expect(f.reserve("other", "http://localhost:26160/")).rejects.toThrow("protected_endpoint");
    await expect(f.ipc({ op: "navigate", tabKey: "side-one", url: "http://169.254.169.254/" })).rejects.toThrow("reserved_address");
    expect(guest.loads).toEqual(["http://localhost:26180/"]);
  });
  it("a verified owner click admits the exact private request, while scripts and fetch remain refused", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true }); const { guest } = await f.mount();
    const target = "http://localhost:26190/login";
    const blocked = { url: target, isMainFrame: true, preventDefault: vi.fn() };
    guest.emit("will-navigate", blocked); expect(blocked.preventDefault).toHaveBeenCalledOnce();
    guest.emit("before-mouse-event", {}, { type: "mouseUp" });
    const call = guest.executeJavaScriptInIsolatedWorld.mock.calls.find((call: any[]) => call[0] === 1012) as any;
    const prefix = JSON.parse(/prefix=("[^"]+")/.exec(call[1][0].code)![1]!);
    guest.emit("console-message", { frame: guest.mainFrame, message: prefix + JSON.stringify({ url: target, kind: "navigation" }) });
    const clicked = { url: target, isMainFrame: true, preventDefault: vi.fn() };
    guest.emit("will-frame-navigate", clicked); expect(clicked.preventDefault).not.toHaveBeenCalled();
    expect(f.session.denied(guest.id, target, "mainFrame", "http://localhost:26180")).toBe(false);
    expect(f.session.denied(guest.id, target, "xhr", "http://localhost:26180")).toBe(true);
  });
  it("a public-start 307 redirect cannot admit a new LAN target", async () => {
    vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true }); const { guest } = await f.mount("side-one", "https://example.test/go");
    const initial = vi.fn(); f.session.before!({ id: 71, webContentsId: guest.id, url: guest.url, resourceType: "mainFrame" }, initial);
    expect(initial).toHaveBeenCalledWith({ cancel: false });
    const url = "http://10.0.0.1/apply.cgi", event = { url, isMainFrame: true, statusCode: 307, preventDefault: vi.fn() };
    guest.emit("will-redirect", event); expect(event.preventDefault).toHaveBeenCalledOnce();
    const proxy = electron.startProxy.mock.calls[0]![0]; expect(proxy.lanAllowed("10.0.0.1", 80)).toBe(false);
    expect(f.events.at(-1)).toMatchObject({ blockedNavigation: { url, canOpen: true } });
    expect(guest.url).toBe("https://example.test/go");
  });
  it("a public-looking redirect resolving to LAN is refused BEFORE inserting its admission", async () => {
    vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
    const original = BrowserLanTargets.prototype.classify;
    const spy = vi.spyOn(BrowserLanTargets.prototype, "classify").mockImplementation(function(this: BrowserLanTargets, raw) {
      if (raw === "https://router.example/apply") return Promise.resolve({ key: "router.example:443", hostname: "router.example", port: 443, origin: "https://router.example" });
      return original.call(this, raw);
    });
    try {
      const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true }); const { guest } = await f.mount("side-one", "https://example.test/go");
      const first = vi.fn(); f.session.before!({ id: 81, webContentsId: guest.id, url: guest.url, resourceType: "mainFrame" }, first);
      const url = "https://router.example/apply";
      guest.emit("will-redirect", { url, isMainFrame: true, preventDefault: vi.fn() });
      const reply = vi.fn(); f.session.before!({ id: 81, webContentsId: guest.id, url, resourceType: "mainFrame" }, reply); await flush();
      expect(reply).toHaveBeenCalledWith({ cancel: true });
      expect(electron.startProxy.mock.calls[0]![0].lanAllowed("router.example", 443)).toBe(false);
      expect(f.events.at(-1)).toMatchObject({ blockedNavigation: { url, canOpen: true } });
    } finally { spy.mockRestore(); }
  });
  it("SSH page gestures stay refused as remote loopback; the explicit local retry names 本机 in its view", async () => {
    vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
    const f = fixture(new SessionMock(), false, "ssh"); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount("side-one", "https://example.test/start"), url = "http://localhost:26190/local";
    ownerReceipt(guest, url);
    const event = { url, isMainFrame: true, preventDefault: vi.fn() }; guest.emit("will-navigate", event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    const notice = f.events.at(-1)!.blockedNavigation!; expect(notice).toMatchObject({ url, desktopLoopback: true, canOpen: true });
    await expect(f.ipc({ op: "navigate", tabKey: "side-one", url })).rejects.toMatchObject({ code: "remote_loopback" });
    await f.ipc({ op: "openBlockedNavigation", tabKey: "side-one", id: notice.id }); expect(guest.url).toBe(url);
  });
  it("an admitted owner LAN page opens its own popup without a popup receipt or redirect authority", async () => {
    vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount("side-one", "http://100.64.0.27:8765/start");
    guest.emit("before-mouse-event", {}, { type: "mouseUp" }); guest.popup("http://100.64.0.27:8765/popup");
    const event = f.events.findLast(event => event.kind === "new-tab")!; expect(event).toBeDefined();
    const next = await f.mount(event.newTabKey!, event.newTabUrl!);
    expect(next.guest.url).toBe("http://100.64.0.27:8765/popup");
    expect(f.session.denied(next.guest.id, "http://100.64.0.27:8765/data", "xhr", "http://100.64.0.27:8765")).toBe(false);
    const redirect = { url: "http://100.64.0.28:8765/private", isMainFrame: true, preventDefault: vi.fn() };
    next.guest.emit("will-redirect", redirect); expect(redirect.preventDefault).toHaveBeenCalledOnce();
    expect(electron.startProxy.mock.calls[0]![0].lanAllowed("100.64.0.28", 8765)).toBe(false);
  });
  it("an admitted owner LAN page cannot lend its admission to a cross-origin popup", async () => {
    vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount("side-one", "http://100.64.0.27:8765/start");
    guest.emit("before-mouse-event", {}, { type: "mouseUp" }); guest.popup("http://100.64.0.27:8766/other-port");
    expect(f.events.some(event => event.kind === "new-tab")).toBe(false);
    expect(electron.startProxy.mock.calls[0]![0].lanAllowed("100.64.0.27", 8766)).toBe(false);
  });
  it("an active owner service page opens its own service route without a popup receipt", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount("side-one", "cutex:service/docs/");
    guest.emit("before-mouse-event", {}, { type: "mouseUp" }); guest.popup("http://docs.svc.localhost:26111/popup");
    const event = f.events.findLast(event => event.kind === "new-tab")!; expect(event).toBeDefined();
    const next = await f.mount(event.newTabKey!, event.newTabUrl!);
    expect(next.guest.loads.at(-1)).toContain("http://docs.svc.localhost:26111/__cutex/auth?");
    expect(f.events.filter(row => row.tabKey === event.newTabKey).some(row => row.blockedNavigation)).toBe(false);
  });
  it("an SSH owner popup inherits only loopback that was already explicitly admitted", async () => {
    vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
    const f = fixture(undefined, false, "ssh"); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount("side-one", "https://example.test/start");
    const url = "http://localhost:26190/start";
    guest.emit("will-navigate", { url, isMainFrame: true, preventDefault: vi.fn() });
    const notice = f.events.at(-1)!.blockedNavigation!;
    await f.ipc({ op: "openBlockedNavigation", tabKey: "side-one", id: notice.id });
    guest.emit("before-mouse-event", {}, { type: "mouseUp" }); guest.popup("http://localhost:26190/popup");
    const event = f.events.findLast(event => event.kind === "new-tab")!; expect(event).toBeDefined();
    const next = await f.mount(event.newTabKey!, event.newTabUrl!); expect(next.guest.url).toBe("http://localhost:26190/popup");
    guest.emit("before-mouse-event", {}, { type: "mouseUp" }); guest.popup("http://localhost:26191/other");
    expect(f.events.filter(event => event.kind === "new-tab")).toHaveLength(1);
  });
  it("recent unrelated input cannot open a private popup; its exact popup receipt can", async () => {
    vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true }); const { guest } = await f.mount("side-one", "https://example.test/start");
    const url = "http://100.64.0.27:8765/private";
    guest.emit("before-mouse-event", {}, { type: "mouseUp" }); guest.popup(url);
    expect(f.events.some(event => event.kind === "new-tab")).toBe(false);
    expect(electron.startProxy.mock.calls[0]![0].lanAllowed("100.64.0.27", 8765)).toBe(false);
    expect(f.events.at(-1)).toMatchObject({ blockedNavigation: { url, canOpen: true } });
    ownerReceipt(guest, url + "/different", "popup"); guest.popup(url);
    expect(f.events.some(event => event.kind === "new-tab")).toBe(false);
    ownerReceipt(guest, url, "popup"); guest.popup(url);
    const opened = f.events.findLast(event => event.kind === "new-tab")!; expect(opened).toBeDefined();
    const next = await f.mount(opened.newTabKey!, opened.newTabUrl!); expect(next.guest.url).toBe(url);
    expect(electron.startProxy.mock.calls[0]![0].lanAllowed("100.64.0.27", 8765)).toBe(true);
  });
  it("a public popup forwarded without a receipt gets no private redirect authority", async () => {
    vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true }); const { guest } = await f.mount("side-one", "https://example.test/start");
    guest.emit("before-mouse-event", {}, { type: "mouseUp" }); guest.popup("https://example.test/popup");
    const opened = f.events.findLast(event => event.kind === "new-tab")!; const next = await f.mount(opened.newTabKey!, opened.newTabUrl!);
    const first = vi.fn(); f.session.before!({ id: 91, webContentsId: next.guest.id, url: next.guest.url, resourceType: "mainFrame" }, first);
    expect(first).toHaveBeenCalledWith({ cancel: false });
    const event = { url: "http://10.0.0.1/apply.cgi", isMainFrame: true, preventDefault: vi.fn() };
    next.guest.emit("will-redirect", event); expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(electron.startProxy.mock.calls[0]![0].lanAllowed("10.0.0.1", 80)).toBe(false);
  });
  it("a protected-endpoint failure clears an older recoverable navigation notice", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true }); const { guest } = await f.mount();
    guest.emit("will-navigate", { url: "http://localhost:26190/", isMainFrame: true, preventDefault: vi.fn() });
    expect(f.events.at(-1)!.blockedNavigation).toBeTruthy();
    guest.emit("will-navigate", { url: "http://127.0.0.1:26111/v2/health", isMainFrame: true, preventDefault: vi.fn() });
    expect(f.events.at(-1)).toMatchObject({ error: "protected_endpoint", blockedNavigation: null });
  });
  it("still open redeems only the main-retained target once and preserves the original page on refusal", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true }); const { guest } = await f.mount();
    const previous = guest.url, url = "http://localhost:26190/login?token=fixture-secret";
    guest.emit("will-navigate", { url, isMainFrame: true, preventDefault: vi.fn() });
    const notice = f.events.at(-1)!.blockedNavigation!;
    expect(notice.canOpen).toBe(true); expect(notice.url).not.toContain("fixture-secret"); expect(guest.url).toBe(previous);
    await expect(f.ipc({ op: "openBlockedNavigation", tabKey: "side-one", id: notice.id, url: "http://localhost:26111/" })).rejects.toThrow();
    await expect(f.ipc({ op: "openBlockedNavigation", tabKey: "side-one", id: "wrong" })).rejects.toThrow();
    await f.ipc({ op: "openBlockedNavigation", tabKey: "side-one", id: notice.id });
    expect(guest.url).toBe(url); expect(f.events.at(-1)!.blockedNavigation).toBeNull();
    await expect(f.ipc({ op: "openBlockedNavigation", tabKey: "side-one", id: notice.id })).rejects.toThrow();
  });
  it("B5: an untrusted LAN / loopback certificate offers 仍然打开 pinned to that fingerprint; public names stay strict", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true }); const { guest } = await f.mount();
    const verify = f.session.setCertificateVerifyProc.mock.calls.at(-1)![0] as (request: unknown, callback: (value: number) => void) => void;
    const verdict = (hostname: string) => { let value: number | undefined; verify({ hostname, errorCode: -202, verificationResult: "net::ERR_CERT_AUTHORITY_INVALID" }, next => { value = next; }); return value; };
    expect(verdict("localhost")).toBe(-3); expect(verdict("example.test")).toBe(-2);
    const pinned = `sha256/${"Q".repeat(43)}=`, other = `sha256/${"R".repeat(43)}=`, url = "https://localhost:8443/admin?token=fixture-secret";
    const certificateError = (target: string, fingerprint: string, mainFrame = true) => {
      const event = { preventDefault: vi.fn() }, callback = vi.fn();
      guest.emit("certificate-error", event, target, "net::ERR_CERT_AUTHORITY_INVALID", { fingerprint }, callback, mainFrame);
      return { accepted: event.preventDefault.mock.calls.length > 0 && callback.mock.calls[0]?.[0] === true, callback };
    };
    expect(certificateError(url, pinned).accepted).toBe(false);
    const notice = f.events.at(-1)!.ownerNotices!.find(item => item.kind === "certificate")!;
    expect(notice).toMatchObject({ kind: "certificate", url: "https://localhost:8443/admin" });
    expect(notice.detail).toMatch(/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    // A public name never reaches the tab (and never gets a notice); a subframe gets no notice.
    const before = f.events.length;
    expect(certificateError("https://example.test/", pinned).accepted).toBe(false);
    expect(certificateError("https://127.0.0.1:9443/", pinned, false).accepted).toBe(false);
    expect(f.events.length).toBe(before);
    await expect(f.ipc({ op: "openOwnerNotice", tabKey: "side-one", id: "wrong" })).rejects.toThrow();
    await expect(f.ipc({ op: "openOwnerNotice", tabKey: "side-one", id: notice.id, url: "https://localhost:9/" })).rejects.toThrow();
    await f.ipc({ op: "openOwnerNotice", tabKey: "side-one", id: notice.id });
    expect(guest.url).toBe(url); expect(f.events.at(-1)!.ownerNotices).toBeNull();
    await expect(f.ipc({ op: "openOwnerNotice", tabKey: "side-one", id: notice.id })).rejects.toThrow();
    // Remembered for exactly this origin + certificate: a changed certificate asks again.
    expect(certificateError(url, pinned).accepted).toBe(true);
    expect(certificateError("https://localhost:8443/other", pinned, false).accepted).toBe(true);
    expect(certificateError("https://localhost:9443/", pinned).accepted).toBe(false);
    expect(certificateError(url, other).accepted).toBe(false);
    const again = f.events.at(-1)!.ownerNotices!;
    expect(again).toHaveLength(1); expect(again[0]).toMatchObject({ kind: "certificate", url: "https://localhost:8443/admin" });
    expect(again[0]!.detail).not.toBe(notice.detail); expect(again[0]!.id).not.toBe(notice.id);
  });
  it("a refused cross-origin iframe does not replace the owner's current page with a tab error", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true }); const { guest } = await f.mount();
    const before = f.events.length;
    const event = { url: "http://localhost:26190/private", isMainFrame: false, preventDefault: vi.fn() };
    guest.emit("will-frame-navigate", event); expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(f.events.length).toBe(before); expect(guest.url).toBe("http://localhost:26180/");
  });
  it("the installed proxy's actual control policy rejects local LAN interfaces at the daemon port", async () => {
    vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true }); await f.mount();
    const policy = electron.startProxy.mock.calls[0]![0].protectedAddress as (address: string, port: number) => boolean;
    const addresses = Object.values(networkInterfaces()).flatMap(items => items ?? []).filter(item => !item.internal);
    expect(addresses.length).toBeGreaterThan(0);
    for (const item of addresses) expect(policy(item.address, 26111)).toBe(true);
    expect(policy("127.0.0.1", 26111)).toBe(true);
    expect(policy("127.0.0.1", 26180)).toBe(false);
  });
  it("0.1.3: pages reach only the loopback origins main admitted for their own tab, same-origin", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const first = await f.mount();
    const second = await f.mount("side-two", "http://localhost:26190/");
    expect(f.session.denied(first.guest.id, "http://localhost:26180/app.js", "script")).toBe(false);
    expect(f.session.denied(first.guest.id, "ws://localhost:26180/hmr", "webSocket")).toBe(false);
    // Another tab's admitted origin, another port, a foreign initiator, a control port: refused.
    expect(f.session.denied(second.guest.id, "http://localhost:26180/app.js", "script")).toBe(true);
    expect(f.session.denied(first.guest.id, "http://localhost:26181/", "xhr", "http://localhost:26180")).toBe(true);
    expect(f.session.denied(first.guest.id, "http://localhost:26180/api", "xhr", "https://example.test")).toBe(true);
    expect(f.session.denied(first.guest.id, "http://127.0.0.1:26111/v2/sessions", "xhr", "http://127.0.0.1:26111")).toBe(true);
    // A page-initiated jump leaves the current document usable, with a main-bound retry target.
    const before = f.events.length;
    expect(f.session.denied(first.guest.id, "http://localhost:9222/json", "mainFrame", "http://localhost:26180")).toBe(true);
    expect(f.events.slice(before).at(-1)).toMatchObject({ blockedNavigation: { url: "http://localhost:9222/json", canOpen: true } });
    expect(f.events.slice(before).at(-1)?.error).toBeUndefined();
    // Closing the tab drops its admission; a remount re-admits through main's own navigation.
    await f.ipc({ op: "close", tabKey: "side-two" });
    const again = await f.mount("side-two", "http://localhost:26190/");
    expect(f.session.denied(again.guest.id, "http://localhost:26190/x.js", "script")).toBe(false);
  });
  it("0.1.3: a page navigation event to an unadmitted loopback port is refused with its reason", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount();
    const event = { url: "http://localhost:5555/", isMainFrame: true, preventDefault: vi.fn() };
    guest.emit("will-navigate", event); expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(f.events.at(-1)).toMatchObject({ blockedNavigation: { url: "http://localhost:5555/", canOpen: true } });
    const same = { url: "http://localhost:26180/next", isMainFrame: true, preventDefault: vi.fn() };
    guest.emit("will-navigate", same); expect(same.preventDefault).not.toHaveBeenCalled();
  });
  it("0.1.3: an owner-typed tailnet / LAN URL opens without a prompt (websites off), scoped to that tab and origin", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    expect((await f.ipc({ op: "externalPages" })).enabled).toBe(false);
    const { guest } = await f.mount();
    const other = await f.mount("side-two", "http://localhost:26190/");
    await f.ipc({ op: "navigate", tabKey: "side-one", url: "http://100.64.0.27:8765/" });
    expect(guest.loads.at(-1)).toBe("http://100.64.0.27:8765/");
    // N2 runs for this LAN authority alone (websites stay off) and the partition uses it.
    expect(electron.startProxy).toHaveBeenCalledOnce();
    const options = electron.startProxy.mock.calls[0]![0] as { lanAllowed(h: string, p: number): boolean; publicAllowed(): boolean };
    expect(options.lanAllowed("100.64.0.27", 8765)).toBe(true); expect(options.lanAllowed("100.64.0.27", 9000)).toBe(false);
    expect(options.publicAllowed()).toBe(false);
    expect(f.session.setProxy).toHaveBeenLastCalledWith(expect.objectContaining({ proxyRules: `http://127.0.0.1:${electron.proxies[0].port}` }));
    const own = "http://100.64.0.27:8765";
    expect(f.session.denied(guest.id, `${own}/api`, "xhr")).toBe(false);
    expect(f.session.denied(guest.id, `${own}/`, "mainFrame")).toBe(false);
    // Same partition, other tab / other origin / other LAN target: refused.
    expect(f.session.denied(other.guest.id, `${own}/api`, "xhr", "http://localhost:26190")).toBe(true);
    expect(f.session.denied(guest.id, `${own}/api`, "xhr", "https://example.test")).toBe(true);
    expect(f.session.denied(guest.id, "http://10.0.0.10/", "xhr", own)).toBe(true);
    expect(f.session.denied(guest.id, "http://10.0.0.10/", "mainFrame", own)).toBe(true);
    // Websites stay off for public targets even in this tab.
    await expect(f.ipc({ op: "navigate", tabKey: "side-one", url: "https://example.test/" })).rejects.toThrow("external_pages_off");
    await f.ipc({ op: "close", tabKey: "side-one" });
    expect(options.lanAllowed("100.64.0.27", 8765)).toBe(false);
  });
  it("0.1.3: an owner LAN URL opens a fresh tab too; reserved and control addresses never", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { guest } = await f.mount("lan", "http://10.0.0.11:8080/");
    expect(guest.loads).toEqual(["http://10.0.0.11:8080/"]);
    expect(f.session.denied(guest.id, "http://10.0.0.11:8080/app.js", "script")).toBe(false);
    await expect(f.reserve("meta", "http://169.254.169.254/")).rejects.toThrow("reserved_address");
  });
  it("emits host-tagged lifecycle views with opaque guest IDs, not numeric Electron IDs", async () => {
    const f = fixture(); await f.ipc({ op: "setEnabled", enabled: true });
    const { reserved, guest } = await f.mount();
    const tabs = await f.ipc({ op: "list" }) as BrowserTabView[];
    expect(tabs).toHaveLength(1); expect(tabs[0]!.guestId).toBe(reserved.guestId);
    expect(tabs[0]!.guestId).not.toBe(String(guest.id));
    expect(f.events.every(event => event.hostId === "local" && event.epoch === "epoch-a")).toBe(true);
    await f.ipc({ op: "close", tabKey: "side-one" });
    expect(f.events.at(-1)).toMatchObject({ status: "closed", guestId: reserved.guestId, epoch: "epoch-a" });
  });
}
