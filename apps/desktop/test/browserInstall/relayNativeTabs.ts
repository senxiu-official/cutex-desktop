import { mocks, SessionMock, ContentsMock, until, fixture, command, context, pendingOwnerGrant } from "./relayFixture";
import { describe, expect, it, vi, type Mock } from "vitest";
import type { BrowserMountIdentity, BrowserTabMount } from "../../src/shared/browser";
import { DEFAULT_BROWSER_CONTROL_SETTINGS } from "../../src/shared/browser";
import { BROWSER_IDENTITY_CHANNEL } from "../../src/shared/browserIdentity";
import { WHATSAPP_WORLD } from "../../src/main/browser/whatsAppUnread";

export function registerRelayNativeTabs(): void {
  describe("relay refusals say what happened (owner 2026-12-12)", () => {
    it("a withdrawn command is cancelled, not browser_disabled; a module that is off still says so", async () => {
      const f = fixture(); await f.enable();
      const peer = f.peer(), withdrawn = context(); withdrawn.controller.abort();
      await expect(peer.options.execute(command(peer, { kind: "tabs.open", url: "http://localhost:26180/" }), withdrawn.value)).rejects.toMatchObject({ code: "cancelled" });
      await f.ipc({ op: "setEnabled", enabled: false });
      await expect(peer.options.execute(command(peer, { kind: "tabs.open", url: "http://localhost:26180/" }), context().value)).rejects.toMatchObject({ code: "browser_disabled" });
    });
  });

  describe("native tab cards (route C phase 2)", () => {
    const rect = { x: 10, y: 20, width: 400, height: 300 };
    it.runIf(process.platform === "win32")("finishes closing a native card after its view already unmounted", async () => {
      const f = fixture(["local"], true, {}, true); await f.enable();
      const tabKey = "closing-card", url = "http://localhost:26180/";
      const mount = await f.ipc({ op: "open", tabKey, url }) as BrowserTabMount;
      expect(mount.engine).toBe("native");
      const guest = f.contentView.addChildView.mock.calls[0]![0].webContents;
      await until(() => guest.loads.length === 1);
      await f.ipc({ op: "close", tabKey, unmount: true });
      expect(guest.dead).toBe(true);
      await expect(f.ipc({ op: "close", tabKey })).resolves.toBeUndefined();
      await expect(f.ipc({ op: "close", tabKey })).resolves.toBeUndefined();
      expect((await f.ipc({ op: "open", tabKey, url }) as BrowserTabMount).guestId).not.toBe(mount.guestId);
    });
    it("「原生网页标签」 is off by default; new tabs keep the webview path until it is turned on", async () => {
      const f = fixture(); await f.enable();
      await expect(f.ipc({ op: "nativeTabs" })).resolves.toEqual({ enabled: false, held: false, features: {}, supported: process.platform === "win32" });
      await expect(f.ipc({ op: "nativeTabs", held: true })).resolves.toMatchObject({ enabled: false, held: false });
      const mount = await f.ipc({ op: "open", tabKey: "plain", url: "http://localhost:26180/" }) as BrowserTabMount;
      expect(mount.engine).toBeUndefined(); expect(mount.src).not.toBe("");
      await expect(f.ipc({ op: "nativeTabs", enabled: true })).resolves.toEqual({ enabled: true, held: false, features: {}, supported: process.platform === "win32" });
      const next = await f.ipc({ op: "open", tabKey: "next", url: "http://localhost:26180/" }) as BrowserTabMount;
      expect(next.engine).toBe(process.platform === "win32" ? "native" : undefined);
      await expect(f.ipc({ op: "nativeTabs", enabled: "yes" })).rejects.toThrow();
      await expect(f.ipc({ op: "nativeTabs", held: "yes" })).rejects.toThrow();
      await expect(f.ipc({ op: "nativeTabs", held: true })).resolves.toMatchObject({ enabled: true, held: true });
      await expect(f.ipc({ op: "nativeTabs", enabled: false })).resolves.toMatchObject({ enabled: false, held: false });
      await expect(f.ipc({ op: "nativeTabs", enabled: true })).resolves.toMatchObject({ enabled: true, held: false });
      await expect(f.ipc({ op: "nativeTabs", features: { deskMoves: true } })).resolves.toMatchObject({ features: { deskMoves: true } });
      await expect(f.ipc({ op: "nativeTabs", features: { services: true } })).resolves.toMatchObject({ features: { deskMoves: true, services: true } });
      await expect(f.ipc({ op: "nativeTabs", features: { thumbnails: "yes" } })).rejects.toThrow();
      await expect(f.ipc({ op: "nativeTabs", features: { arbitrary: true } })).rejects.toThrow();
    });
    it.runIf(process.platform === "win32")("a new owner tab opens in main's view; the card presents it, reports its area, and app overlays hide it first", async () => {
      const f = fixture(["local"], true, {}, true); await f.enable();
      const mount = await f.ipc({ op: "open", tabKey: "card-one", url: "http://localhost:26180/" }) as BrowserTabMount;
      expect(mount).toMatchObject({ engine: "native", src: "", pool: "owner" });
      const view = f.contentView.addChildView.mock.calls[0]![0];
      await until(() => view.webContents.loads.length === 1);
      expect(view.setBounds).not.toHaveBeenCalled();
      expect(view.webContents.loads).toEqual(["http://localhost:26180/"]);
      expect((await f.list()).map(tab => tab.tabKey)).toContain("card-one");
      // The card re-mounting (switching back) gets the same page, no new view or load.
      await expect(f.ipc({ op: "open", tabKey: "card-one", url: "http://localhost:26180/" })).resolves.toMatchObject({ engine: "native", guestId: mount.guestId });
      expect(f.contentView.addChildView).toHaveBeenCalledOnce();
      const presented = await f.nativeIpc({ op: "present", hostId: "local", tabKey: "card-one", desk: null });
      expect(presented).toEqual({ generation: expect.any(Number) });
      const g = presented.generation;
      f.owner.zoom = 1.25;
      await expect(f.nativeIpc({ op: "report", hostId: "local", tabKey: "card-one", generation: g, seq: 1, rect, clip: rect })).resolves.toBe("shown");
      // CSS × app zoom = DIP (13, 25, 500 × 375), then each edge inward to a whole pixel of this display (scale 1.5: even DIP).
      expect(view.setBounds).toHaveBeenLastCalledWith({ x: 14, y: 26, width: 498, height: 374 });
      expect(view.children[0]!.setBounds).toHaveBeenLastCalledWith({ x: -1, y: -1, width: 500, height: 375 });
      expect(view.setVisible).toHaveBeenLastCalledWith(true);
      // Prepare a high-DPI backing frame separately; an app overlay must not wait for it.
      view.setVisible.mockClear();
      const resize = vi.fn(() => ({ toJPEG: () => Buffer.from([1, 2, 3]) }));
      const capturePage = vi.fn(async () => {
        expect(view.setVisible).not.toHaveBeenCalled();
        return { getSize: () => ({ width: 3840, height: 2400 }), resize };
      });
      Object.assign(view.webContents, { capturePage });
      const prepared = await f.nativeIpc({ op: "overlay-frame", desk: null, hostId: "local", tabKey: "card-one" });
      expect(prepared).toEqual({ hostId: "local", tabKey: "card-one", guestId: mount.guestId, pageGeneration: expect.any(Number), image: "data:image/jpeg;base64,AQID" });
      expect(resize).toHaveBeenCalledExactlyOnceWith({ width: 3072, quality: "good" });
      view.webContents.isFocused.mockReturnValue(true);
      f.window.isFocused.mockReturnValue(true);
      const opening = f.nativeIpc({ op: "occlusion", desk: null, reason: "menu:1", open: true, rects: [rect] });
      const nested = f.nativeIpc({ op: "occlusion", desk: null, reason: "menu:2", open: true, rects: [rect] });
      await Promise.resolve();
      expect(view.setVisible).toHaveBeenLastCalledWith(false);
      await expect(opening).resolves.toBe(true);
      await expect(nested).resolves.toBe(true);
      expect(capturePage).toHaveBeenCalledExactlyOnceWith(undefined, { stayHidden: true });
      // Hidden for the overlay, the page still gives its last picture (2026-12-28: a covered card was a blank
      // placeholder when the overlay was open before the first capture).
      capturePage.mockImplementation(async () => ({ getSize: () => ({ width: 3840, height: 2400 }), resize }));
      const later = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1_000);
      try {
        await expect(f.nativeIpc({ op: "overlay-frame", desk: null, hostId: "local", tabKey: "card-one" })).resolves.toMatchObject({ guestId: mount.guestId, image: "data:image/jpeg;base64,AQID" });
        expect(capturePage).toHaveBeenCalledTimes(2);
      } finally { later.mockRestore(); }
      await f.nativeIpc({ op: "occlusion", desk: null, reason: "menu:1", open: false });
      expect(view.setVisible).toHaveBeenLastCalledWith(false);
      expect(view.webContents.focus).not.toHaveBeenCalled();
      await f.nativeIpc({ op: "occlusion", desk: null, reason: "menu:2", open: false, restore: true });
      expect(view.setVisible).toHaveBeenLastCalledWith(true);
      expect(view.webContents.focus).toHaveBeenCalledOnce();
      // Stale generation / repeated sequence: refused, nothing moves.
      view.setBounds.mockClear();
      await expect(f.nativeIpc({ op: "report", hostId: "local", tabKey: "card-one", generation: g + 99, seq: 2, rect, clip: rect })).resolves.toBe("refused");
      await expect(f.nativeIpc({ op: "report", hostId: "local", tabKey: "card-one", generation: g, seq: 1, rect, clip: rect })).resolves.toBe("refused");
      expect(view.setBounds).not.toHaveBeenCalled();
      // Parked: hidden, same page (no reload).
      await expect(f.nativeIpc({ op: "park", hostId: "local", tabKey: "card-one", generation: g, seq: 2 })).resolves.toBe(true);
      expect(view.setVisible).toHaveBeenLastCalledWith(false);
      expect(f.contentView.removeChildView).not.toHaveBeenCalled(); expect(view.webContents.loads).toHaveLength(1);
      // Parked (not covered): no capture of a page the card does not show.
      const parkedLater = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 5_000);
      try { await expect(f.nativeIpc({ op: "overlay-frame", desk: null, hostId: "local", tabKey: "card-one" })).resolves.toBeNull(); }
      finally { parkedLater.mockRestore(); }
      expect(capturePage).toHaveBeenCalledTimes(2);
      // Only the main window's app frame; exact shapes only.
      await expect(f.nativeIpc({ op: "present", hostId: "local", tabKey: "card-one", desk: null }, { sender: new ContentsMock(new SessionMock()) })).rejects.toMatchObject({ code: "permission_denied" });
      await expect(f.nativeIpc({ op: "present", hostId: "local", tabKey: "card-one", desk: null }, { frame: {} })).rejects.toMatchObject({ code: "permission_denied" });
      await expect(f.nativeIpc({ op: "present", hostId: "local", tabKey: "card-one", desk: null, webContentsId: view.webContents.id })).rejects.toMatchObject({ code: "invalid_request" });
      // An unknown desk / tab is not presented.
      await expect(f.nativeIpc({ op: "present", hostId: "local", tabKey: "card-one", desk: "desk-x" })).resolves.toBeNull();
      await expect(f.nativeIpc({ op: "present", hostId: "local", tabKey: "nope", desk: null })).resolves.toBeNull();
      // Agents cannot hold it in this phase; the presenter keeps the webview path.
      await expect(f.ipc({ op: "grantAgent", tabKey: "card-one", sessionId: "s", settings: DEFAULT_BROWSER_CONTROL_SETTINGS, expected: { guestId: mount.guestId, pageGeneration: (await f.list()).find(tab => tab.tabKey === "card-one")!.pageGeneration } })).rejects.toMatchObject({ code: "unsupported_operation" });
      await expect(f.ipc({ op: "presenterStart", tabKey: "card-one" })).rejects.toMatchObject({ code: "unsupported_operation" });
      // Closing the tab removes the view.
      await f.ipc({ op: "close", tabKey: "card-one" });
      expect(f.contentView.removeChildView).toHaveBeenCalledExactlyOnceWith(view); expect(view.webContents.dead).toBe(true);
    });
    it.runIf(process.platform === "win32").each([false, true])("turning held preview off returns the same native guest to its card (paused: %s)", async paused => {
      const f = fixture(["local"], true, {}, true); await f.enable();
      await f.ipc({ op: "nativeTabs", enabled: true, held: true });
      const tabKey = "held-native", url = "http://localhost:26180/";
      const mount = await f.ipc({ op: "open", tabKey, url }) as BrowserTabMount;
      const view = f.contentView.addChildView.mock.calls[0]![0];
      const guest = view.webContents;
      await until(() => guest.loads.length === 1);
      const card = await f.nativeIpc({ op: "present", hostId: "local", tabKey, desk: null });
      const report = (generation: number, seq: number) => f.nativeIpc({ op: "report", hostId: "local", tabKey, generation, seq, rect, clip: rect });
      await expect(report(card.generation, 1)).resolves.toBe("shown");
      const pending = await pendingOwnerGrant(f, tabKey);
      await f.ipc({ op: "holdReady", tabKey, leaseId: pending.leaseId, held: true });
      await pending.grant;
      guest.debugger.sendCommand.mockImplementation(async method => method === "Page.getFrameTree" ? { frameTree: { frame: { id: "main", url } } } : {});
      const peer = f.peer(), target = { leaseId: pending.leaseId, target: { hostId: "local", deviceId: peer.options.deviceId, guestId: mount.guestId } };
      const wait = () => peer.options.execute(command(peer, { kind: "tab.act", action: { kind: "wait", condition: { kind: "url", url } } }, target), context().value);
      await expect(wait()).resolves.toMatchObject({ kind: "tab.act" });
      await f.ipc({ op: "toBackground", tabKey });
      await expect(report(card.generation, 2)).resolves.toBe("refused");
      await expect(f.nativeIpc({ op: "present", hostId: "local", tabKey, desk: null })).resolves.toBeNull();
      expect(view.setVisible).toHaveBeenLastCalledWith(false);
      await f.ipc({ op: "close", tabKey, unmount: true });
      await expect(f.ipc({ op: "open", tabKey, url, identity: { carrier: "background" } })).resolves.toMatchObject({ engine: "native", carrier: "background", guestId: mount.guestId });
      if (paused) await f.ipc({ op: "pauseLease", tabKey, leaseId: pending.leaseId });
      const generationBeforeOff = (await f.list()).find(tab => tab.tabKey === tabKey)!.pageGeneration;
      await f.ipc({ op: "nativeTabs", held: false });
      expect(f.events.findLast(event => event.tabKey === tabKey && event.kind === "reveal")).toMatchObject({ guestId: mount.guestId });
      const returned = (await f.list()).find(tab => tab.tabKey === tabKey);
      expect(returned?.carrier).toBeUndefined();
      expect(returned).toMatchObject({ nativeReturning: true, ownerNotices: [expect.objectContaining({ kind: "show" })] });
      expect(returned?.pageGeneration).toBe(generationBeforeOff);
      if (paused) await f.ipc({ op: "resumeLease", tabKey, leaseId: pending.leaseId, settings: DEFAULT_BROWSER_CONTROL_SETTINGS });
      await expect(f.ipc({ op: "toBackground", tabKey })).rejects.toMatchObject({ code: "unsupported_operation" });
      await expect(wait()).resolves.toMatchObject({ kind: "tab.act" });
      await expect(f.ipc({ op: "open", tabKey, url, identity: { recoverGuestId: "browser-another-guest" } })).rejects.toMatchObject({ code: "target_closed" });
      const front = await f.ipc({ op: "open", tabKey, url, identity: { recoverGuestId: mount.guestId } }) as BrowserTabMount;
      expect(front).toMatchObject({ engine: "native", guestId: mount.guestId });
      expect(front.carrier).toBeUndefined();
      const shown = await f.nativeIpc({ op: "present", hostId: "local", tabKey, desk: null });
      await expect(report(shown.generation, 1)).resolves.toBe("shown");
      await expect(wait()).resolves.toMatchObject({ kind: "tab.act" });
      expect((await f.list()).find(tab => tab.tabKey === tabKey)).toMatchObject({ lease: { leaseId: pending.leaseId, state: "active" } });
      expect(view.setVisible).toHaveBeenLastCalledWith(true);
      expect(guest.loads).toEqual([url]);
      expect(guest.debugger.attach).toHaveBeenCalledTimes(paused ? 2 : 1);
      expect(mocks.createCarrier).not.toHaveBeenCalled();
      const remounted = await f.nativeIpc({ op: "present", hostId: "local", tabKey, desk: null });
      await f.ipc({ op: "close", tabKey, unmount: true });
      await expect(report(shown.generation, 2)).resolves.toBe("refused");
      await expect(report(remounted.generation, 1)).resolves.toBe("shown");
      await expect(f.nativeIpc({ op: "park", hostId: "local", tabKey, generation: remounted.generation, seq: 2 })).resolves.toBe(true);
      expect(view.setVisible).toHaveBeenLastCalledWith(false);
      expect(guest.dead).toBe(false);
      await f.ipc({ op: "close", tabKey });
      expect(guest.dead).toBe(true);
    });
    it.runIf(process.platform === "win32")("native host services use private tickets and independent owner identity partitions", async () => {
      const f = fixture(["local"], true, {}, true);
      const daemon = f.connections.get("local")!.daemon, client = daemon.activeClient();
      daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", "services-proxy", "services-lifetime"] });
      let lease = 0, ticket = 0;
      client.request.mockImplementation(async (method, path) => {
        if (method === "POST" && path.endsWith("/lease")) return { leaseId: `lease-${++lease}` };
        if (method === "POST" && path.endsWith("/view-ticket"))
          return { hostLabel: `${path.split("/")[3]}.svc.localhost`, authPath: `/__cutex/auth?ticket=fixture-${++ticket}` };
        return {};
      });
      await f.enable();
      const url = "cutex:service/docs/overview", first = crypto.randomUUID(), second = crypto.randomUUID();
      const open = (tabKey: string, identity?: BrowserMountIdentity) => f.ipc({ op: "open", tabKey, url, identity }) as Promise<BrowserTabMount>;
      expect((await open("service-legacy")).engine).toBeUndefined();
      await f.ipc({ op: "close", tabKey: "service-legacy" });
      await f.ipc({ op: "open", tabKey: "native-web", url: "http://localhost:26180/" });
      await f.ipc({ op: "navigate", tabKey: "native-web", url });
      await f.ipc({ op: "navigate", tabKey: "native-web", url: "cutex:service/notes/overview" });
      expect(client.request.mock.calls.some(([method, path]) => method === "POST" && path === "/v2/services/notes/view-ticket")).toBe(true);
      await f.ipc({ op: "close", tabKey: "native-web" });
      lease = 0; ticket = 0;
      f.contentView.addChildView.mockClear();
      await f.ipc({ op: "nativeTabs", features: { services: true } });
      const identity = await mocks.handlers.get(BROWSER_IDENTITY_CHANNEL)!({ sender: f.owner, senderFrame: f.owner.mainFrame },
        { op: "create", name: "Service fixture", color: "teal" });
      await expect(open(first)).resolves.toMatchObject({ engine: "native", partition: "persist:browser-local" });
      await expect(open(second, { browserIdentityId: identity.id })).resolves.toMatchObject({ engine: "native", partition: `persist:browser-id-${identity.id}-local` });
      const [a, b] = f.contentView.addChildView.mock.calls.map(([view]) => view.webContents);
      await until(() => !!a?.loads.length && !!b?.loads.length);
      expect(a!.session).not.toBe(b!.session);
      expect(a!.loads).toEqual(["http://docs.svc.localhost:26111/__cutex/auth?ticket=fixture-1"]);
      expect(b!.loads).toEqual(["http://docs.svc.localhost:26111/__cutex/auth?ticket=fixture-2"]);
      expect(JSON.stringify(f.events)).not.toContain("ticket=fixture");
      expect(JSON.stringify(await f.list())).not.toContain("ticket=fixture");
      await f.ipc({ op: "close", tabKey: first });
      expect(client.request).toHaveBeenCalledWith("DELETE", "/v2/services/docs/lease/lease-1");
      expect(b!.dead).toBe(false);
    });
    it.runIf(process.platform === "win32").each(["visible", "parked", "paused"])("services off preserves the native service when %s", async state => {
      const f = fixture(["local"], true, {}, true);
      const daemon = f.connections.get("local")!.daemon, client = daemon.activeClient();
      daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", "services-proxy"] });
      client.request.mockResolvedValue({ hostLabel: "docs.svc.localhost", authPath: "/__cutex/auth?ticket=fixture" });
      await f.enable();
      await f.ipc({ op: "nativeTabs", enabled: true, held: true, features: { services: true } });
      const tabKey = crypto.randomUUID(), url = "cutex:service/docs/overview";
      const mount = await f.ipc({ op: "open", tabKey, url }) as BrowserTabMount;
      const guest = f.contentView.addChildView.mock.lastCall![0].webContents;
      await until(() => guest.loads.length === 1);
      const pending = await pendingOwnerGrant(f, tabKey);
      const leaseId = pending.leaseId;
      await f.ipc({ op: "holdReady", tabKey, leaseId, held: true }); await pending.grant;
      const present = () => f.nativeIpc({ op: "present", hostId: "local", tabKey, desk: null });
      const report = (generation: number, seq: number) => f.nativeIpc({ op: "report", hostId: "local", tabKey, generation, seq, rect, clip: rect });
      const shown = state === "visible" ? await present() : null;
      if (shown) await expect(report(shown.generation, 1)).resolves.toBe("shown");
      else await f.ipc({ op: "toBackground", tabKey });
      if (state === "paused") await f.ipc({ op: "pauseLease", tabKey, leaseId });
      await f.ipc({ op: "nativeTabs", features: { services: false } });
      expect(f.events.findLast(event => event.tabKey === tabKey && event.kind === "reveal")?.guestId).toBe(shown ? undefined : mount.guestId);
      if (state === "paused") await f.ipc({ op: "resumeLease", tabKey, leaseId, settings: DEFAULT_BROWSER_CONTROL_SETTINGS });
      await expect(f.ipc({ op: "toBackground", tabKey })).rejects.toMatchObject({ code: "unsupported_operation" });
      const front = shown ?? await present();
      await expect(report(front.generation, shown ? 2 : 1)).resolves.toBe("shown");
      expect((await f.list()).find(tab => tab.tabKey === tabKey)).toMatchObject({ guestId: mount.guestId, lease: { leaseId, state: "active" } });
      expect(guest.loads).toHaveLength(1);
      const legacy = await f.ipc({ op: "open", tabKey: crypto.randomUUID(), url }) as BrowserTabMount;
      expect(legacy.engine).toBeUndefined();
    });
    it.runIf(process.platform === "win32")("native WhatsApp reads only its designated owner tab and stops when the preview is switched off", async () => {
      vi.useFakeTimers();
      vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
      mocks.encryptionAvailable.mockReturnValue(true);
      mocks.startProxy.mockResolvedValue({ port: 26391, credentials: { username: "fixture", password: "fixture", realm: "fixture" },
        isPublicBrowserUrl: (url: string) => url === "https://web.whatsapp.com/", close: vi.fn(async () => {}) });
      const f = fixture(["local"], true, {}, true), client = f.connections.get("local")!.daemon.activeClient();
      client.request.mockImplementation(async (_method, path) => {
        if (path.endsWith("/notification-settings")) return { settings: {}, credentialConfigured: false };
        if (path.endsWith("/notification-credential")) return { token: "ctsvc1_" + "a".repeat(43) };
        return { service: { runtime: "integration" } };
      });
      await f.enable();
      const url = "https://web.whatsapp.com/";
      expect((await f.ipc({ op: "open", tabKey: "wa-legacy", url })).engine).toBeUndefined();
      await f.ipc({ op: "close", tabKey: "wa-legacy" });
      await f.ipc({ op: "nativeTabs", features: { whatsApp: true } });
      await f.ipc({ op: "whatsAppModule", enabled: true });
      const watchKey = crypto.randomUUID(), otherKey = crypto.randomUUID();
      for (const tabKey of [watchKey, otherKey])
        await expect(f.ipc({ op: "open", tabKey, url })).resolves.toMatchObject({ engine: "native" });
      const [watch, other] = f.contentView.addChildView.mock.calls.map(([view]) => view.webContents);
      await until(() => watch?.getURL() === url && other?.getURL() === url);
      watch!.executeJavaScriptInIsolatedWorld.mockResolvedValue({ state: "ready", total: 0, rows: [] });
      await expect(f.ipc({ op: "setWhatsAppWatch", tabKey: watchKey, enabled: true, preview: false }))
        .resolves.toMatchObject({ tabKey: watchKey, enabled: true });
      await vi.advanceTimersByTimeAsync(300);
      const reads = (guest: ContentsMock) =>
        guest.executeJavaScriptInIsolatedWorld.mock.calls.filter(([world]) => world === WHATSAPP_WORLD).length;
      const before = reads(watch!);
      expect(before).toBeGreaterThan(0);
      expect(reads(other!)).toBe(0);
      expect(watch!.setBackgroundThrottling).toHaveBeenLastCalledWith(false);
      await f.ipc({ op: "nativeTabs", features: { whatsApp: false } });
      expect(watch!.setBackgroundThrottling).toHaveBeenLastCalledWith(true);
      await vi.advanceTimersByTimeAsync(11_000);
      expect(reads(watch!)).toBe(before);
      expect(reads(other!)).toBe(0);
    });
    it.runIf(process.platform === "win32")("Esc in a focused native page returns focus to the app; the app's shortcuts reach the app, not the page", async () => {
      const f = fixture(["local"], true, {}, true); await f.enable();
      await f.ipc({ op: "open", tabKey: "card-keys", url: "http://localhost:26180/" });
      const view = f.contentView.addChildView.mock.calls[0]![0] as unknown as { webContents: ContentsMock };
      await f.nativeIpc({ op: "shortcuts", desk: null, combos: ["Mod+KeyK", "Alt+Digits", "Slash"] });
      const key = (input: Record<string, unknown>) => { const event = { preventDefault: vi.fn() }; view.webContents.emit("before-input-event", event, input); return event.preventDefault.mock.calls.length > 0; };
      expect(key({ type: "keyDown", key: "k", code: "KeyK", control: true })).toBe(true);
      expect(f.owner.focus).toHaveBeenCalled();
      expect(f.owner.sendInputEvent).toHaveBeenCalledWith({ type: "keyDown", keyCode: "K", modifiers: ["control"] });
      expect(key({ type: "keyDown", key: "3", code: "Digit3", alt: true })).toBe(true);
      // Typing stays in the page: bare keys (a bare-key app binding included), Shift, editing combos.
      f.owner.sendInputEvent.mockClear();
      expect(key({ type: "keyDown", key: "/", code: "Slash" })).toBe(false);
      expect(key({ type: "keyDown", key: "c", code: "KeyC", control: true })).toBe(false);
      expect(key({ type: "keyDown", key: "K", code: "KeyK", shift: true })).toBe(false);
      expect(f.owner.sendInputEvent).not.toHaveBeenCalled();
      f.owner.focus.mockClear();
      key({ type: "keyDown", key: "Escape", code: "Escape" });
      expect(f.owner.focus).toHaveBeenCalledOnce();
    });
    it.runIf(process.platform === "win32")("a press on the page right after an app click waits for the app: dropped under its overlay, replayed otherwise (VM 2026-12-08)", async () => {
      const f = fixture(["local"], true, {}, true); await f.enable();
      await f.ipc({ op: "open", tabKey: "card-hold", url: "http://localhost:26180/" });
      const view = f.contentView.addChildView.mock.calls[0]![0] as unknown as { webContents: ContentsMock };
      const { generation } = await f.nativeIpc({ op: "present", hostId: "local", tabKey: "card-hold", desk: null });
      await expect(f.nativeIpc({ op: "report", hostId: "local", tabKey: "card-hold", generation, seq: 1, rect, clip: rect })).resolves.toBe("shown");
      await f.ipc({ op: "open", tabKey: "card-clear", url: "http://localhost:26180/" });
      const clear = f.contentView.addChildView.mock.calls[1]![0] as unknown as { webContents: ContentsMock; setVisible: Mock };
      const clearMount = await f.nativeIpc({ op: "present", hostId: "local", tabKey: "card-clear", desk: null });
      const clearRect = { ...rect, x: rect.x + rect.width };
      await expect(f.nativeIpc({ op: "report", hostId: "local", tabKey: "card-clear", generation: clearMount.generation, seq: 1, rect: clearRect, clip: clearRect })).resolves.toBe("shown");
      clear.setVisible.mockClear();
      const press = (type = "mouseDown", guest = view.webContents) => { const event = { preventDefault: vi.fn() }; guest.emit("before-mouse-event", event, { type, x: 30, y: 40, button: "left", clickCount: 1 }); return event.preventDefault.mock.calls.length > 0; };
      // No app input just before: the page gets it at once.
      expect(press()).toBe(false); expect(press("mouseUp")).toBe(false);
      await expect(f.nativeIpc({ op: "hold-wait", desk: null })).resolves.toEqual({ outsidePress: 0 });
      // The app renderer's long poll; an app click; a fast press on the page is held and the poll answers with a probe.
      const wait = f.nativeIpc({ op: "hold-wait", desk: null }); await new Promise(resolve => setTimeout(resolve, 0));
      f.owner.emit("before-mouse-event", {}, { type: "mouseDown" }); f.owner.emit("before-mouse-event", {}, { type: "mouseUp" });
      expect(press()).toBe(true); expect(press("mouseUp")).toBe(true);
      expect(press("mouseDown", clear.webContents)).toBe(true); expect(press("mouseUp", clear.webContents)).toBe(true);
      const { nonce } = await wait;
      expect(nonce).toEqual(expect.any(Number));
      // The app's overlay opened (main hid the page): the held click never reaches the page.
      await f.nativeIpc({ op: "occlusion", desk: null, reason: "menu:9", open: true, rects: [rect] });
      await f.nativeIpc({ op: "settled", desk: null, nonce });
      expect(view.webContents.sendInputEvent).not.toHaveBeenCalled();
      expect(clear.setVisible).not.toHaveBeenCalled();
      expect(clear.webContents.sendInputEvent.mock.calls.map(([input]) => (input as { type: string }).type)).toEqual(["mouseDown", "mouseUp"]);
      await f.nativeIpc({ op: "occlusion", desk: null, reason: "menu:9", open: false });
      // Next time nothing opens: replayed in order once the app settled.
      const next = f.nativeIpc({ op: "hold-wait", desk: null }); await new Promise(resolve => setTimeout(resolve, 0));
      f.owner.emit("before-input-event", {}, { type: "keyDown" });
      expect(press()).toBe(true); expect(press("mouseUp")).toBe(true);
      const probe = await next;
      await f.nativeIpc({ op: "settled", desk: null, nonce: probe.nonce });
      expect(view.webContents.sendInputEvent.mock.calls.map(([input]) => (input as { type: string }).type)).toEqual(["mouseDown", "mouseUp"]);
      expect(view.webContents.sendInputEvent).toHaveBeenCalledWith({ type: "mouseDown", x: 30, y: 40, button: "left", clickCount: 1 });
      // Bad shapes are refused.
      await expect(f.nativeIpc({ op: "settled", desk: null, nonce: "1" })).rejects.toMatchObject({ code: "invalid_request" });
    });
    // r49 P3 3 / 4: a display's scale changes under the window; the module goes away with a press held and a poll open.
    it.runIf(process.platform === "win32")("re-snaps on display-metrics-changed; dispose ends the hold timers, the open poll and the display listener", async () => {
      const f = fixture(["local"], true, {}, true); await f.enable();
      await f.ipc({ op: "open", tabKey: "card-scale", url: "http://localhost:26180/" });
      const view = f.contentView.addChildView.mock.calls[0]![0] as unknown as { webContents: ContentsMock; setBounds: Mock };
      const { generation } = await f.nativeIpc({ op: "present", hostId: "local", tabKey: "card-scale", desk: null });
      f.owner.zoom = 1.25;
      await f.nativeIpc({ op: "report", hostId: "local", tabKey: "card-scale", generation, seq: 1, rect, clip: rect });
      expect(view.setBounds).toHaveBeenLastCalledWith({ x: 14, y: 26, width: 498, height: 374 });
      expect(mocks.displayListeners).toHaveLength(1);
      // The display goes to 125 %: DIP (13, 25)–(513, 400) inward to multiples of 4.
      mocks.scale = 1.25;
      for (const run of mocks.displayListeners) run();
      expect(view.setBounds).toHaveBeenLastCalledWith({ x: 16, y: 28, width: 496, height: 372 });
      // A held press (the renderer never answers) and an open poll when the module is disposed.
      const wait = f.nativeIpc({ op: "hold-wait", desk: null }); await new Promise(resolve => setTimeout(resolve, 0));
      vi.useFakeTimers();
      f.owner.emit("before-mouse-event", {}, { type: "mouseDown" });
      const event = { preventDefault: vi.fn() };
      view.webContents.emit("before-mouse-event", event, { type: "mouseDown", x: 30, y: 40, button: "left", clickCount: 1 });
      expect(event.preventDefault).toHaveBeenCalled();
      await expect(wait).resolves.toEqual({ nonce: expect.any(Number) });
      const poll = f.nativeIpc({ op: "hold-wait", desk: null }); await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBeGreaterThan(0);
      f.owner.close();
      await expect(poll).resolves.toBeNull();
      expect(mocks.displayListeners).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(view.webContents.sendInputEvent).not.toHaveBeenCalled();
    });
  });
}
