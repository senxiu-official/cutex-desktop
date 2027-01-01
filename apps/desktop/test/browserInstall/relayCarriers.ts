import { mocks, SessionMock, ContentsMock, deferred, flush, until, fixture, command, context, pendingOwnerGrant, pendingAgentOpen } from "./relayFixture";
import { describe, expect, it, vi, type Mock } from "vitest";
import type { BrowserTabMount } from "../../src/shared/browser";
import { DEFAULT_BROWSER_CONTROL_SETTINGS } from "../../src/shared/browser";
import { InAppProvider } from "../../src/main/browser/provider";
import { BrowserLanTargets } from "../../src/main/browser/lanTargets";
import type { ApprovalRecord } from "../../src/shared/ipc";

export function registerRelayCarriers(): void {
  describe("browser claims decided in main", () => {
    const digest = "c".repeat(64);
    const claim = (id: string, session: string, urlHint?: string): ApprovalRecord => ({ approvalId: id, kind: "browser_claim", state: "pending",
      reason: "browser_owner_tab_selection", requesterCutexSessionId: session, requesterName: "Reader", summary: "Select an owner browser tab",
      requestSha256: digest, createdAt: new Date().toISOString(), details: { version: 1, cutexSessionId: session, agentName: "Reader",
        requestId: "request", deviceId: "device", hostId: "local", connectionGeneration: "connection", threadId: "thread", runtimeGeneration: 1,
        intentDigest: digest, reason: "Read the page", sharesOwnerLogin: true, ...(urlHint ? { urlHint } : {}) } });
    it("does not scan or grant a legacy host's local claim and rejects approval-based grants", async () => {
      const f = fixture(); await f.enable(); await f.mount("owner-one", "http://localhost:26180/");
      const daemon = f.connections.get("local")!.daemon as unknown as { approvals: Mock };
      daemon.approvals = vi.fn(async () => [claim("apr-local", "session-local", "http://localhost:26180/")]);
      const target = (await f.list())[0]!, expected = { guestId: target.guestId, pageGeneration: target.pageGeneration };
      await expect(f.ipc({ op: "grantAgent", tabKey: "owner-one", sessionId: "session-local", settings: DEFAULT_BROWSER_CONTROL_SETTINGS, expected, approvalId: "apr-local" })).rejects.toMatchObject({ code: "unsupported_operation" });
      await expect(f.ipc({ op: "claimOpen", approvalId: "apr-local", settings: DEFAULT_BROWSER_CONTROL_SETTINGS })).rejects.toMatchObject({ code: "unsupported_operation" });
      expect(daemon.approvals).not.toHaveBeenCalled();
      expect(f.peer().grantLease).not.toHaveBeenCalled();
      expect(f.events.some(event => event.kind === "claim-open" || event.kind === "claim-granted")).toBe(false);
    });
    it("a forged renderer cannot grant beyond policy", async () => {
      const f = fixture(); await f.enable(); await f.mount("owner-one", "http://localhost:26180/");
      const target = (await f.list())[0]!, expected = { guestId: target.guestId, pageGeneration: target.pageGeneration };
      // 一直允许 only rides on a claim cutex consumes; a page URL is never renderer-chosen.
      await expect(f.ipc({ op: "grantAgent", tabKey: "owner-one", sessionId: "s", settings: DEFAULT_BROWSER_CONTROL_SETTINGS, expected, remember: true })).rejects.toThrow("invalid_browser_request");
      await expect(f.ipc({ op: "claimOpen", approvalId: "apr-x", settings: DEFAULT_BROWSER_CONTROL_SETTINGS, url: "https://mail.example.com/" })).rejects.toThrow("invalid_browser_request");
      await expect(f.ipc({ op: "claimPolicy", profile: "p", mode: "everything" })).rejects.toThrow("invalid_browser_request");
      expect(f.peer().grantLease).not.toHaveBeenCalled(); expect(f.events.some(event => event.kind === "claim-open")).toBe(false);
    });
  });

  // Owner option C (2026-10-18): agent-opened tabs run in main's offscreen background carrier and are
  // operated while hidden; owner tabs (and owner tabs granted to an agent) keep the visible-only rule.
  describe("background carrier for agent tabs", () => {
    const PAGE = "http://localhost:26180/page?token=private-one";
    async function backgroundAgentTab(f: ReturnType<typeof fixture>, url = PAGE) {
      const open = await pendingAgentOpen(f, url, "local", false);
      const identity = { pendingOpen: open.intent.requestId, agentOpened: true as const, carrier: "background" as const };
      const mount = await f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity }) as BrowserTabMount;
      const carrier = mocks.carriers.at(-1)!;
      await until(() => open.peer.options.localLeases().length === 1);
      const lease = open.peer.options.localLeases()[0]!;
      await f.ipc({ op: "holdReady", tabKey: open.intent.tabKey, leaseId: lease.leaseId, held: true });
      await open.result;
      const frame = (guest: ContentsMock, wait?: Promise<void>) => guest.debugger.sendCommand.mockImplementation(async (method: string) => {
        if (method === "Page.getFrameTree") { await wait; return { frameTree: { frame: { id: "main", url: guest.url } } }; }
        return {};
      });
      const act = (url = PAGE) => open.peer.options.execute(command(open.peer, { kind: "tab.act", action: { kind: "wait", condition: { kind: "url", url } } },
        { leaseId: lease.leaseId, requestId: `request-${Math.random()}`, target: { hostId: "local", deviceId: open.peer.options.deviceId, guestId: mount.guestId } }), context().value);
      return { open, mount, carrier, guest: carrier.guest as ContentsMock, lease, act, frame, tabKey: open.intent.tabKey };
    }
    it("main creates the carrier itself: agent partition session, popup / WebRTC guard, exact main-only URL, no webview", async () => {
      const f = fixture(); await f.enable();
      const { mount, carrier, guest } = await backgroundAgentTab(f);
      expect(mount).toMatchObject({ carrier: "background", pool: "agent", partition: expect.stringMatching(/^persist:browser-ag-[a-f0-9]{32}-local$/), src: "" });
      expect(mocks.createCarrier).toHaveBeenCalledOnce(); expect(carrier.options.hostId).toBe("local");
      expect(guest.session).toBe(mocks.sessions.get(mount.partition));
      expect(guest.setWindowOpenHandler).toHaveBeenCalledOnce(); expect(guest.setWebRTCIPHandlingPolicy).toHaveBeenCalledWith("disable_non_proxied_udp");
      expect(guest.loads).toEqual([PAGE]);
      expect(guest.setBackgroundThrottling).not.toHaveBeenCalled(); // created unthrottled; the lease sync leaves it alone
      // The same partition session hooks attribute (and only admit) the carrier by its webContents id.
      const agentSession = mocks.sessions.get(mount.partition) as SessionMock;
      const before = agentSession.webRequest.onBeforeRequest.mock.calls[0]![1] as (details: unknown, done: (value: { cancel?: boolean }) => void) => void;
      const denied = (webContentsId: number, url: string) => { let cancel: boolean | undefined; before({ webContentsId, url, resourceType: "script", initiatorOrigin: "http://localhost:26180" }, value => { cancel = value.cancel; }); return cancel === true; };
      expect(denied(guest.id, "http://localhost:26180/app.js")).toBe(false);
      expect(denied(guest.id + 999, "http://localhost:26180/app.js")).toBe(true);
      expect(denied(guest.id, "http://localhost:26111/v2/sessions")).toBe(true); // the host's control endpoint
      expect((await f.list())[0]).toMatchObject({ carrier: "background", pool: "agent" });
      expect(JSON.stringify(f.events)).not.toContain("private-one");
      // The card's re-render gets the same carrier back, never a second one.
      await expect(f.ipc({ op: "open", tabKey: mount.tabKey, url: "http://localhost:26180/page", identity: { agentOpened: true, carrier: "background" } })).resolves.toMatchObject({ carrier: "background", guestId: mount.guestId });
      expect(mocks.createCarrier).toHaveBeenCalledOnce();
    });
    it("requires a visible, current card for each offscreen preview and retires stale pulls", async () => {
      const f = fixture(); await f.enable();
      const { carrier, mount, tabKey } = await backgroundAgentTab(f);
      const { pageGeneration } = (await f.list())[0]!;
      const request = { op: "carrier-preview", hostId: "local", tabKey, guestId: mount.guestId, pageGeneration, desk: null, edge: 720, refresh: true };
      const invalidate = carrier.guest.invalidate = vi.fn();
      expect(carrier.options.wanted()).toBe(false);
      await expect(f.nativeIpc({ ...request, edge: -1 })).rejects.toThrow();
      await expect(f.nativeIpc(request, { frame: {} })).rejects.toThrow("permission_denied");
      for (const stale of [{ desk: "gone" }, { guestId: "old" }, { pageGeneration: pageGeneration + 1 }])
        expect(await f.nativeIpc({ ...request, ...stale })).toBeNull();
      await f.nativeIpc({ ...request, pageGeneration: pageGeneration - 1 });
      expect(f.events.at(-1)).toMatchObject({ kind: "changed", pageGeneration });
      const first = f.nativeIpc(request); await flush();
      expect(invalidate).toHaveBeenCalledOnce();
      expect(carrier.options.wanted()).toBe(true);
      const image = "data:image/jpeg;base64,YQ==";
      carrier.options.thumbnail(image);
      expect(await first).toBe(image);
      expect(carrier.options.wanted()).toBe(false);
      expect(f.events.some(e => e.kind === "thumbnail")).toBe(false);
      const pending = f.nativeIpc(request); await flush();
      f.window.isVisible.mockReturnValue(false);
      expect(carrier.options.wanted()).toBe(false);
      carrier.options.thumbnail(image);
      expect(await pending).toBeNull();
      expect(await f.nativeIpc(request)).toBeNull();
      f.window.isVisible.mockReturnValue(true);
      const cancel = f.nativeIpc(request); await flush();
      await f.nativeIpc({ ...request, edge: 0 });
      expect(await cancel).toBeNull();
      const closing = f.nativeIpc(request); await flush();
      await f.ipc({ op: "close", tabKey });
      expect(await closing).toBeNull();
    });
    it("「后台网页帧率」: new carriers start at the stored rate, a change reaches the open ones at once through main", async () => {
      const f = fixture(); await f.enable();
      const { carrier } = await backgroundAgentTab(f);
      expect(carrier.options.frameRate).toBe(15);
      await expect(f.ipc({ op: "carrierFrameRate" })).resolves.toEqual({ frameRate: 15 });
      await expect(f.ipc({ op: "carrierFrameRate", frameRate: 30 })).resolves.toEqual({ frameRate: 30 });
      expect(carrier.setFrameRate).toHaveBeenCalledExactlyOnceWith(30);
      await expect(f.ipc({ op: "carrierFrameRate", frameRate: 15 })).resolves.toEqual({ frameRate: 15 });
      expect(carrier.setFrameRate).toHaveBeenLastCalledWith(15);
    });
    it("never idles a held or captured page, and restores the preference before preview and media playback", async () => {
      vi.useFakeTimers();
      try {
        const f = fixture(); await f.enable();
        const { carrier, mount, lease, open, tabKey } = await backgroundAgentTab(f);
        carrier.guest.isBeingCaptured = vi.fn(() => false);
        carrier.guest.isCurrentlyAudible = vi.fn(() => false);
        carrier.guest.invalidate = vi.fn();
        vi.advanceTimersByTime(20_000);
        expect(carrier.setFrameRate).not.toHaveBeenCalled();
        const peer = open.peer;
        await peer.options.execute(command(peer, { kind: "tab.release" }, { leaseId: lease.leaseId,
          target: { hostId: "local", deviceId: peer.options.deviceId, guestId: mount.guestId } }), context().value);
        carrier.guest.isBeingCaptured.mockReturnValue(true);
        vi.advanceTimersByTime(20_000);
        expect(carrier.setFrameRate).not.toHaveBeenCalled();
        carrier.guest.isBeingCaptured.mockReturnValue(false);
        vi.advanceTimersByTime(20_000);
        expect(carrier.setFrameRate).toHaveBeenLastCalledWith(5);
        await f.ipc({ op: "carrierFrameRate", frameRate: 30 });
        expect(carrier.setFrameRate).toHaveBeenLastCalledWith(30);
        vi.advanceTimersByTime(20_000);
        expect(carrier.setFrameRate).toHaveBeenLastCalledWith(5);
        const { pageGeneration } = (await f.list())[0]!;
        const pull = f.nativeIpc({ op: "carrier-preview", hostId: "local", tabKey, guestId: mount.guestId, pageGeneration, desk: null, edge: 640, refresh: true });
        await flush();
        expect(carrier.setFrameRate).toHaveBeenLastCalledWith(30);
        carrier.options.thumbnail("data:image/jpeg;base64,YQ==");
        await pull;
        vi.advanceTimersByTime(20_000);
        expect(carrier.setFrameRate).toHaveBeenLastCalledWith(5);
        carrier.guest.emit("media-started-playing");
        expect(carrier.setFrameRate).toHaveBeenLastCalledWith(30);
        vi.advanceTimersByTime(20_000);
        expect(carrier.setFrameRate).toHaveBeenLastCalledWith(30);
        expect(await f.ipc({ op: "carrierFrameRate" })).toEqual({ frameRate: 30 });
      } finally { vi.useRealTimers(); }
    });
    it("the agent acts while the app window is hidden; the visibility probe never runs and app focus is untouched", async () => {
      const f = fixture(); await f.enable();
      const { guest, act, frame } = await backgroundAgentTab(f);
      f.window.isVisible.mockReturnValue(false); f.owner.executeJavaScriptInIsolatedWorld.mockClear(); frame(guest);
      await expect(act()).resolves.toMatchObject({ kind: "tab.act" });
      // The carrier's dialog guard held the debugger and handed it to the provider (no tab_busy).
      expect(guest.debugger.attach).toHaveBeenCalledTimes(2); expect(guest.debugger.detach).toHaveBeenCalledOnce();
      expect(guest.debugger.sendCommand).toHaveBeenCalledWith("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false, scale: 1 });
      expect(f.owner.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
    });
    it("while no agent binding holds it, the carrier's guard dismisses page dialogs (none reaches the owner's desktop)", async () => {
      const f = fixture(); await f.enable();
      const { guest, act, frame } = await backgroundAgentTab(f);
      expect(guest.debugger.isAttached()).toBe(true);
      expect(guest.debugger.sendCommand.mock.calls.some(([method]) => method === "Page.enable")).toBe(true);
      guest.debugger.emit("message", {}, "Page.javascriptDialogOpening", { type: "confirm", message: "page dialog" });
      expect(guest.debugger.sendCommand).toHaveBeenCalledWith("Page.handleJavaScriptDialog", { accept: false });
      // Bound: the guard is out of the way; exactly one answer comes (the executor's own dismissal).
      frame(guest); await act(); guest.debugger.sendCommand.mockClear();
      guest.debugger.emit("message", {}, "Page.javascriptDialogOpening", { type: "alert", message: "x" });
      await vi.waitFor(() => expect(guest.debugger.sendCommand.mock.calls.filter(([method]) => method === "Page.handleJavaScriptDialog")).toHaveLength(1));
    });
    it("a hidden legacy owner tab keeps its lease and returns a retryable visibility refusal for a foreground read", async () => {
      const f = fixture(); await f.enable();
      await expect(f.ipc({ op: "open", tabKey: "owner-x", url: "http://localhost:26180/", identity: { carrier: "background" } })).rejects.toMatchObject({ code: "permission_denied" });
      await expect(f.ipc({ op: "open", tabKey: "owner-x", url: "http://localhost:26180/", identity: { carrier: "background" }, receipt: { src: "x", webContentsId: 1 } })).rejects.toThrow("invalid_browser_request");
      expect(mocks.createCarrier).not.toHaveBeenCalled();
      const { guest, reserved } = await f.mount();
      await expect(f.ipc({ op: "toBackground", tabKey: "owner-one" })).rejects.toMatchObject({ code: "permission_denied" });
      const pending = await pendingOwnerGrant(f); await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
      f.window.isVisible.mockReturnValue(false);
      guest.debugger.sendCommand.mockImplementation(async (method: string) => method === "Page.getFrameTree" ? { frameTree: { frame: { id: "main", url: guest.url } } } : {});
      await expect(f.peer().options.execute(command(f.peer(), { kind: "tab.act", action: { kind: "wait", condition: { kind: "url", url: guest.url } } },
        { leaseId: pending.leaseId, target: { hostId: "local", deviceId: f.peer().options.deviceId, guestId: reserved.guestId } }), context().value))
        .rejects.toMatchObject({ code: "target_hidden", reason: "target_not_visible", stage: "bind_visibility" });
      expect(mocks.createCarrier).not.toHaveBeenCalled();
      expect((await f.list()).find(tab => tab.guestId === reserved.guestId)).toMatchObject({ lease: { leaseId: pending.leaseId, state: "active" } });
    });
    it("with native holding disabled, a hidden owner write moves the page to its own identity carrier", async () => {
      const f = fixture(); await f.enable();
      const { guest, reserved } = await f.mount();
      const pending = await pendingOwnerGrant(f); await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
      f.window.isVisible.mockReturnValue(false);
      const target = { leaseId: pending.leaseId, target: { hostId: "local", deviceId: f.peer().options.deviceId, guestId: reserved.guestId } };
      await expect(f.peer().options.execute(command(f.peer(), { kind: "tab.act", action: { kind: "press", key: "Enter" } as never }, target), context().value)) // ref-less: a real agent read the page first (refs are checked before visibility)
        .rejects.toMatchObject({ code: "busy", reason: "moving_to_background" });
      // Refused before any input (PA dr-7f73a5): the agent's retry on the moved page cannot act twice.
      expect(guest.debugger.sendCommand.mock.calls.filter(([method]) => String(method).startsWith("Input."))).toEqual([]);
      await vi.waitFor(() => expect(mocks.carriers).toHaveLength(1));
      const carrier = mocks.carriers[0]!;
      expect(carrier.options.identityId).toBe(reserved.browserIdentityId ?? "default"); expect(carrier.options.agentIdentity).toBeUndefined();
      await until(() => carrier.guest.loads.length === 1); await flush();
      expect(carrier.guest.loads).toEqual([guest.url]);
      const view = (await f.list()).find(item => item.tabKey === "owner-one")!;
      expect(view).toMatchObject({ pool: "owner", carrier: "background", lease: { leaseId: pending.leaseId, state: "active" } });
      // Its card re-renders as background (no webview); a plain owner tab nobody holds is still refused the carrier.
      await expect(f.ipc({ op: "open", tabKey: "owner-one", url: guest.url, identity: { carrier: "background" } })).resolves.toMatchObject({ carrier: "background", pool: "owner" });
      await expect(f.ipc({ op: "open", tabKey: "owner-x", url: "http://localhost:26180/", identity: { carrier: "background" } })).rejects.toMatchObject({ code: "permission_denied" });
    });
    it("asks the owner to show the tab if the legacy background carrier cannot start", async () => {
      const f = fixture(); await f.enable();
      const { reserved } = await f.mount();
      const pending = await pendingOwnerGrant(f);
      await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
      f.window.isVisible.mockReturnValue(false);
      mocks.createCarrier.mockImplementationOnce(() => { throw new Error("Carrier unavailable"); });
      const peer = f.peer();
      await expect(peer.options.execute(command(peer, { kind: "tab.act", action: { kind: "press", key: "Enter" } as never }, {
        leaseId: pending.leaseId, target: { hostId: "local", deviceId: peer.options.deviceId, guestId: reserved.guestId },
      }), context().value)).rejects.toMatchObject({ code: "busy", reason: "moving_to_background" });
      await vi.waitFor(() => expect(f.events.some(event => event.guestId === reserved.guestId && event.ownerNotices?.some(notice => notice.kind === "show"))).toBe(true));
      expect(mocks.carriers).toHaveLength(0);
    });
    // PA dr-9212239 / route B (owner 2026-12-08): the owner brought the carried tab to the front between two presses. The
    // agent's next press used to carry it back (a second reload under the owner, the page's state lost each way). On screen
    // without the app's focus, its keys now go through the page's own input path (hostKeyboard): no move, no reload. Only a
    // Turning on native holding also stops automatic moves for pre-existing webviews.
    it("a held owner tab the owner brought to the front stays there for the agent's next keystroke while on screen", async () => {
      const f = fixture(); await f.enable();
      const { guest, reserved } = await f.mount();
      const pending = await pendingOwnerGrant(f); await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
      f.window.isVisible.mockReturnValue(false);
      const target = { leaseId: pending.leaseId, target: { hostId: "local", deviceId: f.peer().options.deviceId, guestId: reserved.guestId } };
      const press = () => f.peer().options.execute(command(f.peer(), { kind: "tab.act", action: { kind: "press", key: "ArrowUp" } as never }, target), context().value);
      await expect(press()).rejects.toMatchObject({ code: "busy", reason: "moving_to_background" });
      await vi.waitFor(() => expect(mocks.carriers).toHaveLength(1)); await flush();
      await f.ipc({ op: "open", tabKey: "owner-one", url: guest.url, identity: { carrier: "background" } });
      // The owner's 显示到前台 (the card is on screen): the card mounts a webview again (a front hand-over, the lease kept).
      f.window.isVisible.mockReturnValue(true);
      const front = await f.ipc({ op: "open", tabKey: "owner-one", url: guest.url }) as BrowserTabMount;
      const webview = f.attach(front);
      await f.ipc({ op: "open", tabKey: "owner-one", url: guest.url, receipt: { src: front.src, webContentsId: webview.id } });
      await until(() => webview.loads.length === 1); await flush();
      expect((await f.list())[0]).toMatchObject({ pool: "owner", lease: { leaseId: pending.leaseId, state: "active" } });
      expect((await f.list())[0]!.carrier).toBeUndefined();
      // On screen (the probe gives the card's size), not focused (not `true`): the press goes to the page itself. This
      // ref-less press stops at the executor's own action check; it is never a move, a reload or a CDP key.
      const onScreen = await press().then(() => null, (error: { code?: string; reason?: string }) => error);
      expect(onScreen).toMatchObject({ code: "invalid_request" }); // the executor's own check: main let the press through
      await flush();
      expect(mocks.carriers.length).toBe(1);
      expect(webview.loads).toEqual([guest.url]);
      expect(webview.debugger.sendCommand.mock.calls.filter(([method]) => String(method).startsWith("Input."))).toEqual([]);
      if (process.platform !== "win32") return;
      await f.ipc({ op: "nativeTabs", enabled: true, held: true });
      f.window.isVisible.mockReturnValue(false);
      await expect(press()).rejects.toMatchObject({ code: "unsupported_operation", reason: "legacy_tab_layout_unavailable" });
      expect(mocks.carriers).toHaveLength(1);
      expect(webview.dead).toBe(false);
      expect(f.events.some(event => event.ownerNotices?.some(notice => notice.kind === "show"))).toBe(false);
    });
    it("bring to front: the running action finishes first, new ones are busy, the lease survives and the webview reopens the exact URL", async () => {
      const f = fixture(); await f.enable();
      const { guest, act, frame, tabKey, lease, mount } = await backgroundAgentTab(f);
      const gate = deferred<void>(); frame(guest, gate.promise);
      const running = act(); let runningDone = false; void running.then(() => { runningDone = true; }, () => {});
      await until(() => guest.debugger.sendCommand.mock.calls.some(([method]) => method === "Page.getFrameTree"));
      let reserved: BrowserTabMount | undefined;
      const front = f.ipc({ op: "open", tabKey, url: "http://localhost:26180/page", identity: { agentOpened: true } }).then((value: BrowserTabMount) => { reserved = value; });
      await flush();
      expect(reserved).toBeUndefined(); expect((await f.list())[0]?.handover).toBe(true);
      await expect(act()).rejects.toMatchObject({ code: "busy" });
      gate.resolve(); await running; expect(runningDone).toBe(true);
      await front;
      expect(reserved).toMatchObject({ guestId: mount.guestId, pool: "agent" }); expect(reserved!.carrier).toBeUndefined();
      const webview = f.attach(reserved!);
      await f.ipc({ op: "open", tabKey, url: "http://localhost:26180/page", identity: { agentOpened: true }, receipt: { src: reserved!.src, webContentsId: webview.id } });
      await until(() => webview.loads.length === 1); await flush();
      expect(webview.loads).toEqual([PAGE]); expect(guest.dead).toBe(true);
      expect(f.peer().options.localLeases().map(item => item.leaseId)).toEqual([lease.leaseId]);
      const row = (await f.list())[0]!;
      expect(row).toMatchObject({ guestId: mount.guestId, pool: "agent", lease: { leaseId: lease.leaseId, state: "active" }, control: { state: "granted" } });
      expect(row.carrier).toBeUndefined(); expect(row.handover).toBeUndefined();
      // In front the visible-only rule applies again.
      f.window.isVisible.mockReturnValue(false); frame(webview);
      await expect(act()).rejects.toMatchObject({ code: "target_hidden", reason: "target_not_visible", stage: "bind_visibility" });
    });
    it("run in background: the webview page moves into a new carrier, the lease and a pause survive", async () => {
      const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f, PAGE);
      const { guest: webview, reserved } = await f.mount(open.intent.tabKey, open.intent.url, "local", { pendingOpen: open.intent.requestId, agentOpened: true });
      await until(() => open.peer.options.localLeases().length === 1); const lease = open.peer.options.localLeases()[0]!;
      await f.ipc({ op: "holdReady", tabKey: open.intent.tabKey, leaseId: lease.leaseId, held: true }); await open.result;
      await f.ipc({ op: "pauseLease", tabKey: open.intent.tabKey, leaseId: lease.leaseId });
      await f.ipc({ op: "toBackground", tabKey: open.intent.tabKey });
      const carrier = mocks.carriers.at(-1)!;
      expect(webview.dead).toBe(true); expect(carrier.guest.loads).toEqual([PAGE]);
      const row = (await f.list())[0]!;
      expect(row).toMatchObject({ guestId: reserved.guestId, carrier: "background", lease: { leaseId: lease.leaseId }, control: { state: "paused" } });
      await f.ipc({ op: "resumeLease", tabKey: open.intent.tabKey, leaseId: lease.leaseId, settings: DEFAULT_BROWSER_CONTROL_SETTINGS });
      f.window.isVisible.mockReturnValue(false);
      carrier.guest.debugger.sendCommand.mockImplementation(async (method: string) => method === "Page.getFrameTree" ? { frameTree: { frame: { id: "main", url: carrier.guest.url } } } : {});
      await expect(open.peer.options.execute(command(open.peer, { kind: "tab.act", action: { kind: "wait", condition: { kind: "url", url: PAGE } } },
        { leaseId: lease.leaseId, target: { hostId: "local", deviceId: open.peer.options.deviceId, guestId: reserved.guestId } }), context().value)).resolves.toMatchObject({ kind: "tab.act" });
      // Closing the tab destroys the carrier and ends the lease.
      await f.ipc({ op: "close", tabKey: open.intent.tabKey });
      expect(carrier.guest.dead).toBe(true); expect(open.peer.options.localLeases()).toEqual([]);
    });
    it.each(["background", "front", "reload", "back", "forward", "agent reload"])("never mints a LAN admission on %s", async operation => {
      vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
      const f = fixture(); await f.enable();
      const url = "https://example.test/private";
      const target = new BrowserLanTargets(async () => [{ address: "10.0.0.12", family: 4 }]);
      const lan = await target.classify(url);
      expect(lan).not.toBeNull();
      const classify = vi.spyOn(BrowserLanTargets.prototype, "classify");
      try {
        if (operation === "agent reload") {
          const { tabKey } = await backgroundAgentTab(f, url);
          classify.mockResolvedValue(lan);
          await f.ipc({ op: "reload", tabKey });
        } else {
          const tabKey = "owner-one";
          const { guest } = await f.mount();
          const pending = await pendingOwnerGrant(f);
          await f.ipc({ op: "holdReady", tabKey, leaseId: pending.leaseId, held: true }); await pending.grant;
          if (operation === "front") await f.ipc({ op: "toBackground", tabKey });
          const page = operation === "front" ? mocks.carriers.at(-1)!.guest : guest;
          page.url = url;
          classify.mockResolvedValue(lan);
          if (operation === "background") await f.ipc({ op: "toBackground", tabKey });
          else if (operation === "front") await f.mount(tabKey, url);
          else {
            guest.navigationHistory.getAllEntries = () => [{ url }, { url }, { url }] as never;
            guest.navigationHistory.getActiveIndex = () => 1;
            await expect(f.ipc({ op: operation, tabKey })).rejects.toMatchObject({ code: "private_address_blocked" });
          }
        }
        await flush();
        expect(mocks.startProxy.mock.calls[0]![0].lanAllowed("example.test", 443)).toBe(false);
      } finally { classify.mockRestore(); }
    });
    it("N2 answers the proxy challenge for the exact carrier only (no hostWebContents), never for a stray window", async () => {
      vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
      const f = fixture(); await f.enable();
      const { guest } = await backgroundAgentTab(f, "https://example.test/page");
      expect(guest.hostWebContents).toBeUndefined(); await flush();
      const info = { isProxy: true, host: "127.0.0.1", port: 26391, scheme: "basic", realm: "test-realm" };
      const challenge = (contents: unknown) => { const callback = vi.fn(); for (const fn of mocks.appListeners.get("login") ?? []) fn({ preventDefault() {} }, contents, {}, info, callback); return callback.mock.calls; };
      expect(challenge(guest)).toEqual([["test-only", "not-a-real-credential"]]);
      const stray = new ContentsMock(mocks.sessions.get("persist:browser-agent-local") as SessionMock);
      expect(challenge(stray)).toEqual([[]]); expect(challenge(f.owner)).toEqual([[]]);
    });
  });


  const loginFixture = () => {
    mocks.identity = JSON.stringify([["local", "11111111-2222-4333-8444-555555555501"], ["local", "11111111-2222-4333-8444-555555555502"], ["local", "11111111-2222-4333-8444-555555555503"], ["local", "11111111-2222-4333-8444-555555555504"], ["local", "11111111-2222-4333-8444-555555555505"]]);
    return fixture();
  };

  describe("agent-pool login warning boundary", () => {
    it("warns only after actual owner input, ignores agent dispatch and clears on navigation", async () => {
      const f = loginFixture(); await f.enable();
      const { guest } = await f.mount("11111111-2222-4333-8444-555555555501", "http://localhost:26180/login", "local", { agentOpened: true });
      expect((await f.list())[0]?.loginOrigin).toBeNull();
      guest.executeJavaScriptInIsolatedWorld.mockResolvedValue(true);
      const agentInput = vi.spyOn(InAppProvider.prototype, "agentInput").mockReturnValue(true);
      guest.emit("before-input-event", {}, { type: "keyDown", key: "a" }); await flush();
      expect(guest.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
      agentInput.mockRestore();
      guest.emit("before-mouse-event", {}, { type: "mouseDown" }); await flush();
      expect((await f.list())[0]?.loginOrigin).toBe("http://localhost:26180");
      expect(f.events.findLast(event => event.tabKey === "11111111-2222-4333-8444-555555555501")?.loginOrigin).toBe("http://localhost:26180");
      guest.emit("did-start-navigation", {}, guest.getURL(), false, true);
      expect((await f.list())[0]?.loginOrigin).toBeNull();
      const owner = await f.mount("real-owner", "http://localhost:26180/login");
      owner.guest.executeJavaScriptInIsolatedWorld.mockClear().mockResolvedValue(true);
      owner.guest.emit("before-input-event", {}, { type: "keyDown", key: "a" }); await flush();
      expect(owner.guest.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
    });
    it("does not lose the first login keystroke while a mouse-focus probe is pending", async () => {
      const f = loginFixture(); await f.enable();
      const { guest } = await f.mount("11111111-2222-4333-8444-555555555501", "http://localhost:26184/login", "local", { agentOpened: true });
      const focus = deferred<boolean>();
      guest.executeJavaScriptInIsolatedWorld.mockReturnValueOnce(focus.promise).mockResolvedValue(true);
      guest.emit("before-mouse-event", {}, { type: "mouseDown" });
      guest.emit("before-input-event", {}, { type: "keyDown", key: "a" });
      focus.resolve(false); await flush();
      expect(guest.executeJavaScriptInIsolatedWorld).toHaveBeenCalledTimes(2);
      expect((await f.list())[0]?.loginOrigin).toBe("http://localhost:26184");
    });
    it.each([true, false])("drops a late same-URL navigation result (main frame %s) and page messages cannot trigger detection", async mainFrame => {
      const f = loginFixture(); await f.enable();
      const { guest } = await f.mount("11111111-2222-4333-8444-555555555502", "http://localhost:26181/login", "local", { agentOpened: true });
      const pending = deferred<boolean>();
      guest.executeJavaScriptInIsolatedWorld.mockReturnValue(pending.promise);
      guest.emit("ipc-message", { channel: "login-intent", args: [true] });
      expect(guest.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
      guest.emit("before-input-event", {}, { type: "keyDown", key: "a" });
      guest.emit("did-start-navigation", {}, guest.getURL(), false, mainFrame);
      pending.resolve(true); await flush();
      expect((await f.list())[0]?.loginOrigin).toBeNull();
    });
    it("dismisses by host and origin across agent tabs and rejects forged or stale owner requests", async () => {
      const f = loginFixture(); await f.enable();
      const a = await f.mount("11111111-2222-4333-8444-555555555503", "http://localhost:26182/a", "local", { agentOpened: true });
      const b = await f.mount("11111111-2222-4333-8444-555555555504", "http://localhost:26182/b", "local", { agentOpened: true });
      for (const { guest } of [a, b]) { guest.executeJavaScriptInIsolatedWorld.mockResolvedValue(true); guest.emit("before-mouse-event", {}, { type: "mouseUp" }); }
      await flush();
      const request = { op: "dismissLoginWarning", tabKey: "11111111-2222-4333-8444-555555555503", origin: "http://localhost:26182" };
      await expect(f.ipc(request, { sender: a.guest })).rejects.toThrow("untrusted_sender");
      await expect(f.ipc(request, { frame: {} })).rejects.toThrow("untrusted_sender");
      await expect(f.ipc({ ...request, origin: "http://elsewhere.invalid" })).rejects.toMatchObject({ code: "invalid_request" });
      await f.ipc(request);
      expect((await f.list()).every(row => row.loginOrigin === null)).toBe(true);
      b.guest.executeJavaScriptInIsolatedWorld.mockClear();
      b.guest.emit("before-input-event", {}, { type: "keyDown", key: "a" }); await flush();
      expect(b.guest.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
    });
    it("opens a fresh owner-pool copy with the exact current URL kept only in main", async () => {
      const f = loginFixture(); await f.enable();
      const raw = "http://localhost:26183/login?token=copy-secret&view=one#return-secret";
      const source = await f.mount("11111111-2222-4333-8444-555555555505", raw, "local", { agentOpened: true });
      const before = (await f.list()).find(row => row.tabKey === "11111111-2222-4333-8444-555555555505")!;
      await expect(f.ipc({ op: "openOwnerCopy", tabKey: "11111111-2222-4333-8444-555555555505" }, { sender: source.guest })).rejects.toThrow("untrusted_sender");
      await expect(f.ipc({ op: "openOwnerCopy", tabKey: "11111111-2222-4333-8444-555555555505" }, { epoch: "stale" })).rejects.toThrow();
      const copy = await f.ipc({ op: "openOwnerCopy", tabKey: "11111111-2222-4333-8444-555555555505" });
      expect(copy.tabKey).not.toBe("11111111-2222-4333-8444-555555555505");
      expect(copy.url).toBe("http://localhost:26183/login?view=one");
      const mounted = await f.mount(copy.tabKey, copy.url);
      expect(mounted.reserved.pool).toBe("owner");
      expect(mounted.reserved.partition).toBe("persist:browser-local");
      expect(mounted.guest.loads.at(-1)).toBe(raw);
      expect((await f.list()).find(row => row.tabKey === "11111111-2222-4333-8444-555555555505")).toEqual(before);
      expect(source.guest.getURL()).toBe(raw);
      expect(JSON.stringify(f.events)).not.toContain("copy-secret");
      expect(JSON.stringify(mocks.storageWrites)).not.toContain("copy-secret");
      await expect(f.ipc({ op: "openOwnerCopy", tabKey: copy.tabKey })).rejects.toMatchObject({ code: "permission_denied" });
    });
  });
}
