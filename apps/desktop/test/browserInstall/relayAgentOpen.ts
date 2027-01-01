import { mocks, flush, until, fixture, command, context, pendingOwnerGrant, pendingAgentOpen } from "./relayFixture";
import { describe, expect, it, vi, type Mock } from "vitest";
import type { BrowserTabMount } from "../../src/shared/browser";
import { BROWSER_CHANNEL } from "../../src/shared/browser";
import { InAppProvider } from "../../src/main/browser/provider";

export function registerRelayAgentOpen(): void {
  describe("agent opens independent of card rendering", () => {
    it.each([undefined, false, true])("opens exactly once before a delayed card (visible=%s)", async visible => {
      vi.useFakeTimers();
      const f = fixture(); await f.enable();
      const peer = f.peer(), ctx = context();
      const url = "http://localhost:26180/live?token=private&view=one";
      const start = Date.now();
      const request = command(peer, { kind: "tabs.open", url, ...(visible !== undefined && { visible }) });
      const open = peer.options.execute(request, ctx.value);
      await vi.advanceTimersByTimeAsync(visible ? 250 : 0);
      const intent = f.events.find(event => event.kind === "agent-open")!.openIntent!;
      const guest = mocks.carriers.at(-1)!.guest;
      expect(guest.loads).toEqual([url]);
      expect(peer.activateLease).toHaveBeenCalledOnce();
      await expect(open).resolves.toMatchObject({ kind: "tabs.open", tab: { url: intent.url } });
      expect(Date.now() - start).toBeLessThanOrEqual(250);
      await vi.advanceTimersByTimeAsync(11_000);
      const row = (await f.list())[0]!;
      expect(row.lease?.state).toBe("active");
      const identity = { agentOpened: true, pendingOpen: intent.requestId, ...(!visible && { carrier: "background" }) };
      const late = { op: "open", tabKey: intent.tabKey, url: intent.url, identity };
      await expect(f.ipc(late)).resolves.toMatchObject({ guestId: row.guestId, carrier: "background", src: "" });
      await f.ipc({ op: "holdReady", tabKey: intent.tabKey, leaseId: row.lease!.leaseId, held: true });
      expect(mocks.createCarrier).toHaveBeenCalledOnce();
      expect(peer.grantLease).toHaveBeenCalledOnce();
      expect(peer.activateLease).toHaveBeenCalledOnce();
      expect(guest.loads).toEqual([url]);
      expect(JSON.stringify(f.events)).not.toContain("private");
      await expect(f.ipc({ ...late, tabKey: "another-tab" })).rejects.toMatchObject({ code: "stale_request" });
    });
    it("does not wait for a stalled foreground webview receipt or let it replace the live page", async () => {
      vi.useFakeTimers();
      const f = fixture(); await f.enable();
      const peer = f.peer(), url = "http://localhost:26180/visible";
      const open = peer.options.execute(command(peer, { kind: "tabs.open", url, visible: true }), context().value);
      const intent = f.events.find(event => event.kind === "agent-open")!.openIntent!;
      const request = { op: "open", tabKey: intent.tabKey, url, identity: { agentOpened: true, pendingOpen: intent.requestId } };
      const mount = await f.ipc(request) as BrowserTabMount;
      const blank = f.attach(mount);
      await vi.advanceTimersByTimeAsync(250);
      await expect(open).resolves.toMatchObject({ kind: "tabs.open" });
      const guest = mocks.carriers[0]!.guest;
      await f.ipc({ ...request, receipt: { src: mount.src, webContentsId: blank.id } });
      expect(blank.dead).toBe(true);
      expect(blank.loads).toEqual([]);
      expect(guest.dead).toBe(false);
      expect(guest.loads).toEqual([url]);
      expect(peer.activateLease).toHaveBeenCalledOnce();
    });
    it("cancels the exact background open if the shell refuses placement while activation is in flight", async () => {
      const f = fixture(); await f.enable();
      f.peer().activateLease.mockImplementationOnce(() => new Promise<never>(() => {}));
      const open = await pendingAgentOpen(f, undefined, "local", false);
      await until(() => open.peer.activateLease.mock.calls.length === 1);
      await f.ipc({ op: "openRefused", requestId: open.intent.requestId, code: "scope_invalid" });
      await expect(open.result).rejects.toMatchObject({ code: "scope_invalid" });
      expect(mocks.carriers[0]!.guest.dead).toBe(true);
      expect(open.peer.revokeLease).toHaveBeenCalledOnce();
      expect(await f.list()).toEqual([]);
      expect(f.events.some(event => event.kind === "agent-open-confirm")).toBe(false);
    });
  });
  describe("installed I3 held background agent-open", () => {
    // 2026-11-29: the card of an agent's open let go before it mounted (close with unmount) is the desktop dropping the
    // request before it ran — stale_request, which the agent may send again; the owner closing that tab is target_closed.
    it("a pending open whose card unmounts before mounting is stale_request; the owner closing it is target_closed", async () => {
      const f = fixture(); await f.enable();
      const dropped = await pendingAgentOpen(f);
      await f.ipc({ op: "close", tabKey: dropped.intent.tabKey, unmount: true });
      await expect(dropped.result).rejects.toMatchObject({ code: "stale_request" });
      expect((await f.list()).some(row => row.tabKey === dropped.intent.tabKey)).toBe(false);
      const closed = await pendingAgentOpen(f, "http://localhost:26180/other");
      await f.ipc({ op: "close", tabKey: closed.intent.tabKey });
      await expect(closed.result).rejects.toMatchObject({ code: "target_closed" });
      expect((await f.list()).some(row => row.tabKey === closed.intent.tabKey)).toBe(false);
    });
    it("an explicit retry from an agent tab opens an owner tab without granting the agent's pool the target", async () => {
      const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f);
      const { guest } = await f.mount(open.intent.tabKey, open.intent.url, "local", { pendingOpen: open.intent.requestId, agentOpened: true });
      await until(() => open.peer.options.localLeases().length === 1);
      const lease = open.peer.options.localLeases()[0]!;
      await f.ipc({ op: "holdReady", tabKey: open.intent.tabKey, leaseId: lease.leaseId, held: true }); await open.result;
      const previous = guest.url, target = "http://localhost:26190/private";
      const event = { url: target, isMainFrame: true, preventDefault: vi.fn() };
      guest.emit("will-navigate", event); expect(event.preventDefault).toHaveBeenCalledOnce();
      const notice = f.events.at(-1)!.blockedNavigation!; expect(notice.canOpen).toBe(true);
      await f.ipc({ op: "openBlockedNavigation", tabKey: open.intent.tabKey, id: notice.id });
      const recovery = f.events.findLast(event => event.kind === "new-tab")!;
      expect(recovery).toMatchObject({ newTabOwner: true, pool: "agent", newTabUrl: target });
      expect(guest.url).toBe(previous);
      const owner = await f.mount(recovery.newTabKey!, target);
      expect(owner.reserved.partition).toBe("persist:browser-local"); expect(owner.guest.url).toBe(target);
      expect((await f.list()).find(row => row.tabKey === open.intent.tabKey)?.pool).toBe("agent");
      expect((await f.list()).find(row => row.tabKey === recovery.newTabKey)?.pool).toBe("owner");
    });
    it.each(["local", "ssh", "dev-direct"] as const)("%s opens a main-resolved service alias and never sends its private bootstrap URL to the relay", async kind => {
      const f = fixture(["local"], true, { local: kind }), conn = f.connections.get("local")!;
      conn.daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", "services-proxy", "services-lifetime"] });
      const client = conn.daemon.activeClient();
      client.request.mockImplementation(async (method, path) => path.endsWith("/view-ticket")
        ? { hostLabel: "docs.svc.localhost", authPath: "/__cutex/auth?ticket=private-bootstrap" }
        : method === "POST" && path.endsWith("/lease") ? { leaseId: "service-lease" } : {});
      await f.enable();
      const open = await pendingAgentOpen(f, "cutex:service/docs/encoded%252Fpart%3Fq%3Da%2526b");
      const { guest } = await f.mount(open.intent.tabKey, open.intent.url, "local", { pendingOpen: open.intent.requestId, agentOpened: true });
      await until(() => open.peer.options.localLeases().length === 1);
      const lease = open.peer.options.localLeases()[0]!;
      await f.ipc({ op: "holdReady", tabKey: open.intent.tabKey, leaseId: lease.leaseId, held: true });
      const result = await open.result;
      expect(result).toMatchObject({ kind: "tabs.open", tab: { url: "http://docs.svc.localhost:26111/encoded%2Fpart?q=a%26b" } });
      expect(client.request).toHaveBeenCalledWith("POST", "/v2/services/docs/view-ticket", { body: { path: "/encoded%2Fpart?q=a%26b", start: true, routing: "host" } });
      expect(guest.loads).toEqual(["http://docs.svc.localhost:26111/__cutex/auth?ticket=private-bootstrap"]);
      expect(JSON.stringify([result, f.events, open.peer.grantLease.mock.calls])).not.toMatch(/__cutex|ticket|private-bootstrap/);
      expect(guest.debugger.attach).not.toHaveBeenCalled();
    });
    it.each([["https://example.com/", "external_pages_off"], ["http://100.64.0.27:8765/", "private_address_blocked"], ["http://nas.local/", "private_address_blocked"], ["http://docs.svc.localhost/first", "service_proxy_required"],
      ["cutex:service/docs/first", "service_proxy_required"]])("pre-dispatch refusal of %s is immediate and allocates no card/provenance", async (url, code) => {
      // A host without browser-refusal-reasons gets the established external_pages_unavailable.
      const legacy = code === "external_pages_off" || code === "private_address_blocked" ? "external_pages_unavailable" : code;
      const f = fixture(); await f.enable(); const peer = f.peer();
      await expect(peer.options.execute(command(peer, { kind: "tabs.open", url }), context().value)).rejects.toMatchObject({ code: legacy });
      expect(f.events.some(event => event.kind === "agent-open")).toBe(false); expect(await f.list()).toEqual([]);
      expect(mocks.storageWrites).toEqual([]); expect(peer.grantLease).not.toHaveBeenCalled();
    });
    it.each([["https://example.com/", "external_pages_off"], ["http://nas.local/", "private_address_blocked"]])("a host advertising browser-refusal-reasons receives the precise refusal for %s", async (url, code) => {
      const f = fixture(), conn = f.connections.get("local")!;
      conn.daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", "browser-refusal-reasons"] });
      await f.enable(); const peer = f.peer();
      await expect(peer.options.execute(command(peer, { kind: "tabs.open", url }), context().value)).rejects.toMatchObject({ code });
    });
    it("a forged receipt from the main frame rejects the pending open immediately and rolls back only its unconfirmed provenance", async () => {
      const original = JSON.stringify([["local", "12345678-1234-4234-8234-123456789abc"]]); mocks.identity = original;
      const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f);
      const identity = { pendingOpen: open.intent.requestId, agentOpened: true as const };
      const reserved = await f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity }); const guest = f.attach(reserved);
      await expect(f.ipc({ op: "open", tabKey: open.intent.tabKey, url: "http://localhost:26180/forged", identity,
        receipt: { src: reserved.src, webContentsId: guest.id } })).rejects.toMatchObject({ code: "invalid_request" });
      await expect(open.result).rejects.toMatchObject({ code: "invalid_request" });
      expect(await f.list()).toEqual([]); expect(mocks.identity).toBe(original); expect(guest.loads).toEqual([]);
      expect(open.peer.grantLease).not.toHaveBeenCalled();
    });
    it("a failed guest navigation reports navigation_failed, destroys the pending card and does not wait for its deadline", async () => {
      const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f);
      const identity = { pendingOpen: open.intent.requestId, agentOpened: true as const };
      const reserved = await f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity }); const guest = f.attach(reserved);
      vi.spyOn(guest, "loadURL").mockRejectedValueOnce(Error("private native navigation failure"));
      await f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity, receipt: { src: reserved.src, webContentsId: guest.id } });
      await expect(open.result).rejects.toMatchObject({ code: "navigation_failed" });
      expect(guest.dead).toBe(true); expect(await f.list()).toEqual([]); expect(mocks.identity).toBe("[]");
      expect(JSON.stringify(f.events)).not.toContain("private native");
    });
    // 2026-10-15 (Windows audit, agent on an SSH host): an agent opened cutex:service/<slug> after its
    // ephemeral service had been reclaimed. The daemon's 404 service_not_found is not a relay code, so
    // it became browser_unavailable and the relay reported the write as outcome_unknown, while the card
    // flashed and was discarded. A daemon refusal about the service is a definite service_unavailable.
    it.each(["service_not_found", "service_reclaimed", "service_start_failed"])("a %s from the daemon fails the open as service_unavailable, not an uncertain outcome", async daemonCode => {
      const f = fixture(["local", "ssh-a"], true, { "ssh-a": "ssh" }), connection = f.connections.get("ssh-a")!;
      connection.daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", "services-proxy", "services-lifetime"] });
      connection.daemon.activeClient().request.mockImplementation(async () => { throw Object.assign(Error("private daemon detail"), { code: daemonCode }); });
      await f.enable(); const open = await pendingAgentOpen(f, "cutex:service/ccusage-flow/", "ssh-a");
      const identity = { pendingOpen: open.intent.requestId, agentOpened: true as const };
      const reserved = await f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity }, { hostId: "ssh-a" }); const guest = f.attach(reserved);
      await f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity, receipt: { src: reserved.src, webContentsId: guest.id } }, { hostId: "ssh-a" });
      await expect(open.result).rejects.toMatchObject({ code: "service_unavailable" });
      expect(open.peer.grantLease).not.toHaveBeenCalled(); expect(await f.list("ssh-a")).toEqual([]);
      expect(f.events.some(event => event.kind === "agent-open-cancel" && event.openRequestId === open.intent.requestId)).toBe(true);
      expect(JSON.stringify(f.events)).not.toContain("private daemon");
    });
    it("main deadline cancels a post-mount grant stalled during provider preparation", async () => {
      vi.useFakeTimers(); const f = fixture(); await f.enable(); const peer = f.peer(), ctx = context();
      vi.spyOn(InAppProvider.prototype, "grant").mockImplementationOnce(() => new Promise<never>(() => {}));
      ctx.value.remainingMs = () => 1000;
      const result = peer.options.execute(command(peer, { kind: "tabs.open", url: "http://localhost:26180/", visible: true }), ctx.value); void result.catch(() => {});
      await until(() => f.events.some(event => event.kind === "agent-open")); const intent = f.events.find(event => event.openIntent)!.openIntent!;
      const { guest } = await f.mount(intent.tabKey, intent.url, "local", { pendingOpen: intent.requestId, agentOpened: true });
      await until(() => peer.options.localLeases().length === 1);
      await vi.advanceTimersByTimeAsync(1000); await expect(result).rejects.toMatchObject({ code: "deadline_exceeded" });
      expect(await f.list()).toEqual([]); expect(guest.dead).toBe(true); expect(peer.activateLease).not.toHaveBeenCalled();
      expect(mocks.identity).toBe("[]");
    });
    it("a lost renderer confirmation followed by fallback discard closes the confirmed main record too", async () => {
      const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f);
      const { guest } = await f.mount(open.intent.tabKey, open.intent.url, "local", { pendingOpen: open.intent.requestId, agentOpened: true });
      await until(() => open.peer.options.localLeases().length === 1); const lease = open.peer.options.localLeases()[0]!;
      await f.ipc({ op: "holdReady", tabKey: open.intent.tabKey, leaseId: lease.leaseId, held: true }); await open.result;
      await f.ipc({ op: "openRefused", requestId: open.intent.requestId, code: "stale_connection" });
      expect(await f.list()).toEqual([]); expect(guest.dead).toBe(true); expect(open.peer.options.localLeases()).toEqual([]);
      // Confirmed provenance is retained, naming the agent's own identity (r308 store v4).
      expect(JSON.parse(mocks.identity!)).toEqual({ version: 4, strict: false, agent: [["local", open.intent.tabKey, expect.stringMatching(/^ag-[a-f0-9]{32}$/)]], owner: [] });
    });
    it("corrupt provenance keeps its original bytes and recovers unknown owner cards only in the isolated pool", async () => {
      mocks.identity = "{broken-original"; const f = fixture(); await f.enable();
      const { reserved, guest } = await f.mount();
      // r308: an unproven tab gets a fresh one-time identity, never the old shared pool's logins.
      expect(reserved).toMatchObject({ pool: "agent", partition: expect.stringMatching(/^browser-once-[a-f0-9]{32}-local$/), recovery: "browser_identity_recovered" });
      expect(guest.dead).toBe(false); expect((await f.list())[0]?.pool).toBe("agent");
      expect(mocks.identity).toBe("{broken-original"); expect(mocks.storageWrites).toEqual([]);
    });
    it("new main-reserved owner tabs stay owner when degraded; reset/restart cannot promote an old unproven tab", async () => {
      mocks.identity="{broken-original"; const f=fixture(); await f.enable();
      const old="00000000-0000-4000-8000-000000000001", unknown="00000000-0000-4000-8000-000000000002";
      const recovered=await f.mount(old); expect(recovered.reserved.pool).toBe("agent");
      const fresh=await f.ipc({op:"reserveOwnerTab"}); expect(fresh).toEqual({tabKey:expect.stringMatching(/^[0-9a-f-]{36}$/)}); expect(fresh.tabKey).not.toBe(old);
      const owner=await f.mount(fresh.tabKey); expect(owner.reserved).toMatchObject({pool:"owner",partition:"persist:browser-local"});
      expect(owner.reserved.recovery).toBeUndefined(); expect(mocks.identity).toBe("{broken-original");
      await expect(f.ipc({op:"resetOrigins"},{frame:{}})).rejects.toThrow("untrusted_sender"); expect(mocks.storageArchives).toEqual([]);
      await f.ipc({op:"resetOrigins"}); expect(mocks.storageArchives).toEqual(["{broken-original"]);
      expect(recovered.guest.dead).toBe(false); expect(owner.guest.dead).toBe(false); // no repartition/reload
      f.owner.close(); const restarted=fixture(); await restarted.enable();
      expect((await restarted.mount(old)).reserved.pool).toBe("agent");
      expect((await restarted.mount(fresh.tabKey)).reserved.pool).toBe("owner");
      expect((await restarted.mount(unknown)).reserved).toMatchObject({pool:"agent",recovery:"browser_identity_recovered"});
      await expect(restarted.ipc({op:"reserveOwnerTab",tabKey:old})).rejects.toThrow("invalid_browser_request");
    });
    it("a full strict owner store admits new tabs and isolates the evicted restored tab", async () => {
      const rows = Array.from({ length: 4096 }, (_, n) => ["local", `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`]);
      mocks.identity = JSON.stringify({ version: 2, strict: true, agent: [], owner: rows });
      const f = fixture(); await f.enable();
      expect((await f.mount(rows[0]![1]!)).reserved.pool).toBe("owner");
      const fresh = await f.ipc({ op: "reserveOwnerTab" });
      expect((await f.mount(fresh.tabKey)).reserved.pool).toBe("owner");
      expect(JSON.parse(mocks.identity!).owner).toHaveLength(4096);
      f.owner.close(); const restarted = fixture(); await restarted.enable();
      expect((await restarted.mount(rows[1]![1]!)).reserved).toMatchObject({ pool: "agent", recovery: "browser_identity_recovered" });
      expect((await restarted.mount(rows[0]![1]!)).reserved.pool).toBe("owner");
    });
    it("renderer crash retires reserved owner rows before re-enabling", async () => {
      const f = fixture(); await f.enable();
      await f.ipc({ op: "reserveOwnerTab" });
      expect(await f.list()).toHaveLength(1);
      f.owner.emit("render-process-gone", {}, { reason: "crashed" });
      await f.enable(); expect(await f.list()).toEqual([]);
      await f.ipc({ op: "reserveOwnerTab" }); expect(await f.list()).toHaveLength(1);
    });
    it("failed provenance writes do not publish a fresh owner record; reset failure leaves the original and isolation intact", async () => {
      mocks.identity=JSON.stringify({version:2,strict:true,agent:[],owner:[]});
      const f=fixture(); await f.enable(); mocks.storageFailure=true;
      await expect(f.ipc({op:"reserveOwnerTab"})).rejects.toMatchObject({code:"browser_identity_unavailable"});
      expect(await f.list()).toEqual([]); expect(mocks.storageWrites).toEqual([]);
      f.owner.close(); mocks.identity="broken"; const next=fixture();await next.enable();
      await expect(next.ipc({op:"resetOrigins"})).rejects.toMatchObject({code:"browser_identity_unavailable"});
      expect(mocks.identity).toBe("broken"); expect(mocks.storageArchives).toEqual([]);
      expect((await next.mount()).reserved.pool).toBe("agent");
    });
    it("ignores a proven owner's LRU refresh write failure", async () => {
      const proven = "12345678-1234-4234-8234-123456789abc";
      mocks.identity = JSON.stringify({ version: 2, strict: true, agent: [], owner: [["local", proven], ["local", "12345678-1234-4234-8234-123456789abd"]] });
      const f = fixture(); await f.enable(); mocks.storageFailure = true;
      await expect(f.ipc({ op: "open", tabKey: proven, url: "http://localhost/" })).resolves.toMatchObject({ tabKey: proven, pool: "owner" });
      expect(await f.list()).toHaveLength(1);
    });
    it("closes the record ensured just before a failing first owner proof", async () => {
      // Strict routing sends an unproven canonical tab to the agent recovery pool before
      // registerOwner, so the first-proof failure path needs identity routing that treats the tab
      // as owner-intended without proof (identityOwnerRouting) — a strict first proof then writes
      // and must fail before owner cookies are mounted, closing the record registry.ensure made.
      mocks.identityOwnerRouting = true;
      const fresh = "12345678-1234-4234-8234-123456789abe";
      mocks.identity = JSON.stringify({ version: 2, strict: true, agent: [], owner: [] });
      const f = fixture(); await f.enable(); mocks.storageFailure = true;
      await expect(f.ipc({ op: "open", tabKey: fresh, url: "http://localhost/" })).rejects.toMatchObject({ code: "browser_identity_unavailable" });
      expect(await f.list()).toEqual([]); // not left behind for the next mount to adopt
      expect(mocks.storageWrites).toEqual([]);
    });
    it("only native embedder input/window focus marks device activity; guest/CDP input and owner IPC do not", async () => {
      const f = fixture(); await f.enable(); const { guest } = await f.mount(), peer = f.peer();
      guest.emit("before-input-event", {}, { type: "keyDown" }); guest.emit("before-mouse-event", {}, { type: "mouseDown" });
      await f.ipc({ op: "ownerInput", tabKey: "owner-one", kind: "pointerdown" }); expect(peer.noteOwnerActivity).not.toHaveBeenCalled();
      f.owner.emit("before-input-event", {}, { type: "keyDown" }); f.owner.emit("before-mouse-event", {}, { type: "mouseDown" }); f.window.emit("focus");
      expect(peer.noteOwnerActivity).toHaveBeenCalledTimes(3);
      await f.ipc({ op: "setEnabled", enabled: false }); f.window.emit("focus"); expect(peer.noteOwnerActivity).toHaveBeenCalledTimes(3);
      f.owner.close(); expect(f.window.listenerCount("focus")).toBe(0);
    });
    it("a native listener-removal failure cannot interrupt the remaining authority-reducing cleanup", async () => {
      const f = fixture(); await f.enable(); const { guest } = await f.mount(), peer = f.peer();
      vi.spyOn(f.owner, "removeListener").mockImplementation(() => { throw Error("native already destroyed"); });
      expect(() => f.owner.close()).not.toThrow();
      expect(guest.dead).toBe(true); expect(peer.dispose).toHaveBeenCalledOnce(); expect(mocks.handlers.has(BROWSER_CHANNEL)).toBe(false);
      expect(f.window.listenerCount("focus")).toBe(0); expect(mocks.appListeners.get("login")?.size).toBe(0);
      expect(mocks.appListeners.get("web-contents-created")?.size).toBe(0); expect(mocks.appListeners.get("before-quit")?.size).toBe(0);
    });
    it("mounts the exact receipt in agent partition, preserves raw URL only for navigation, confirms after hold without revealing or attaching CDP", async () => {
      const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f), intent = open.intent;
      const raw = (open.request.operation as { kind: "tabs.open"; url: string }).url;
      expect(intent.url).toBe("http://localhost:26180/new?view=one"); expect(open.event.pool).toBe("agent");
      expect(mocks.storageWrites).toHaveLength(1); expect(JSON.parse(mocks.storageWrites[0]!)).toEqual({ version: 4, strict: false, agent: [["local", intent.tabKey, expect.stringMatching(/^ag-[a-f0-9]{32}$/)]], owner: [] });
      f.window.isVisible.mockReturnValue(false); // A truly hidden host cannot accidentally pass visibility.
      const identity = { pendingOpen: intent.requestId, agentOpened: true as const };
      const reserved = await f.ipc({ op: "open", tabKey: intent.tabKey, url: intent.url, identity }) as BrowserTabMount;
      expect(reserved.partition).toMatch(/^persist:browser-ag-[a-f0-9]{32}-local$/); const guest = f.attach(reserved);
      const receipt = { op: "open", tabKey: intent.tabKey, url: intent.url, identity, receipt: { src: reserved.src, webContentsId: guest.id } };
      await expect(f.ipc(receipt, { frame: {} })).rejects.toThrow("untrusted_sender");
      expect(guest.loads).toEqual([]); await f.ipc(receipt);
      await until(() => open.peer.grantLease.mock.calls.length === 1);
      expect(guest.loads).toEqual([raw]); const pending = (await f.list())[0]!;
      expect(pending.url).toBe(intent.url); expect(pending.pool).toBe("agent"); expect(pending.lease?.state).toBe("pending");
      expect(open.peer.grantLease).toHaveBeenCalledWith(expect.objectContaining({ source: { kind: "agent-open", requestId: intent.requestId }, url: intent.url }));
      expect(f.events.some(event => event.kind === "agent-open-confirm")).toBe(false);
      await f.ipc({ op: "holdReady", tabKey: intent.tabKey, leaseId: pending.lease!.leaseId, held: true });
      await expect(open.result).resolves.toMatchObject({ kind: "tabs.open", tab: { guestId: reserved.guestId, url: intent.url } });
      expect((open.ctx.value.stage as Mock).mock.calls.map(([stage]) => stage)).toEqual([
        "mount_wait", "mount", "navigation", "grant_http", "hold_prepare", "prepare", "activate_http", "open_confirm",
      ]);
      expect(f.events.filter(event => event.kind === "agent-open-confirm").map(event => event.openRequestId)).toEqual([intent.requestId]);
      expect(f.events.some(event => event.kind === "reveal")).toBe(false); expect(f.owner.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
      expect(guest.debugger.attach).not.toHaveBeenCalled(); expect(guest.debugger.sendCommand).not.toHaveBeenCalled();
      expect((await f.list())[0]?.control?.state).toBe("granted"); expect((await f.list())[0]?.lease?.state).toBe("active");
      expect(JSON.stringify(f.events)).not.toContain("private");
      await expect(f.ipc(receipt)).rejects.toMatchObject({ code: "invalid_request" }); // Receipt is one-use.
    });
    it("staged open (browser-open-stages-v1): answers loading once the first navigation commits; legacy hosts get no loadState", async () => {
      for (const staged of [true, false]) {
        const f = fixture();
        f.connections.get("local")!.daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", ...(staged ? ["browser-open-stages-v1"] : [])] });
        await f.enable(); const open = await pendingAgentOpen(f), intent = open.intent;
        const identity = { pendingOpen: intent.requestId, agentOpened: true as const };
        const reserved = await f.ipc({ op: "open", tabKey: intent.tabKey, url: intent.url, identity }) as BrowserTabMount;
        const guest = f.attach(reserved);
        // The response commits but the load never finishes.
        let finish!: () => void;
        vi.spyOn(guest, "loadURL").mockImplementation(async url => { guest.loads.push(url); guest.url = url; guest.emit("did-navigate", {}, url); await new Promise<void>(yes => { finish = yes; }); });
        await f.ipc({ op: "open", tabKey: intent.tabKey, url: intent.url, identity, receipt: { src: reserved.src, webContentsId: guest.id } });
        if (!staged) {
          await flush(); expect(open.peer.grantLease).not.toHaveBeenCalled(); finish();
        }
        await until(() => open.peer.grantLease.mock.calls.length === 1);
        const pending = (await f.list())[0]!;
        await f.ipc({ op: "holdReady", tabKey: intent.tabKey, leaseId: pending.lease!.leaseId, held: true });
        const result = await open.result as { kind: string; loadState?: string };
        expect(result).toMatchObject({ kind: "tabs.open", tab: { guestId: reserved.guestId } });
        if (staged) { expect(result.loadState).toBe("loading"); finish(); }
        else expect(result).not.toHaveProperty("loadState");
        expect((await f.list())[0]?.lease?.state).toBe("active");
      }
    });
    it.each(["scope_invalid", "scope_unsupported"] as const)("renderer %s refusal preserves its typed result and closes the pending guest", async code => {
      const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f);
      await expect(f.ipc({ op: "openRefused", requestId: open.intent.requestId, code }, { frame: {} })).rejects.toThrow("untrusted_sender");
      await f.ipc({ op: "openRefused", requestId: open.intent.requestId, code });
      await expect(open.result).rejects.toMatchObject({ code }); expect(await f.list()).toEqual([]);
      expect(open.peer.grantLease).not.toHaveBeenCalled(); expect(f.events.some(event => event.kind === "agent-open-confirm")).toBe(false);
      expect(f.events.some(event => event.kind === "agent-open-cancel" && event.openRequestId === open.intent.requestId)).toBe(true);
    });
    it("an owner click in a shared agent tab opens its popup in the agent pool, without inheriting a lease or opener", async () => {
      const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f);
      const { guest } = await f.mount(open.intent.tabKey, open.intent.url, "local", { pendingOpen: open.intent.requestId, agentOpened: true });
      await until(() => open.peer.options.localLeases().length === 1); const lease = open.peer.options.localLeases()[0]!;
      await f.ipc({ op: "holdReady", tabKey: open.intent.tabKey, leaseId: lease.leaseId, held: true }); await open.result;
      const handler = (guest.setWindowOpenHandler.mock.calls as unknown as [(details: { url: string }) => { action: string }][])[0]![0];
      // Co-control: the owner's own click during the lease is the owner's gesture (not the agent's).
      guest.emit("before-mouse-event", {}, { type: "mouseDown" });
      expect(handler({ url: "http://localhost:26180/popup?code=secret" })).toEqual({ action: "deny" });
      const event = f.events.findLast(event => event.kind === "new-tab")!;
      expect(event.pool).toBe("agent"); expect(event.newTabKey).not.toBe(open.intent.tabKey); expect(event.newTabAgent).toBeUndefined();
      expect(event.newTabUrl).toBe("http://localhost:26180/popup"); // display URL only; main keeps the exact one
      const next = await f.mount(event.newTabKey!, event.newTabUrl!, "local", { agentOpened: true });
      expect(next.reserved.partition).toMatch(/^persist:browser-ag-[a-f0-9]{32}-local$/); // the opener agent's own identity
      expect(next.guest.loads.at(-1)).toBe("http://localhost:26180/popup?code=secret");
      // Same-origin owner inheritance must not give this agent-pool popup private redirect intent.
      const redirect = { url: "http://localhost:26190/private", isMainFrame: true, preventDefault: vi.fn() };
      next.guest.emit("will-redirect", redirect); expect(redirect.preventDefault).toHaveBeenCalledOnce();
      expect(next.guest.loads).not.toContain(redirect.url);
      expect((await f.list()).find(row => row.tabKey === event.newTabKey)?.lease).toBeUndefined();
      expect(f.peer().grantLease).toHaveBeenCalledOnce();
      expect(guest.setWindowOpenHandler).toHaveBeenCalledOnce();
    });
    it("the leased agent's own click opens a tab granted to it under the opener lease when the host has browser-popup-grant", async () => {
      const f = fixture(), conn = f.connections.get("local")!;
      conn.daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", "browser-popup-grant"] });
      await f.enable(); const open = await pendingAgentOpen(f);
      const { guest } = await f.mount(open.intent.tabKey, open.intent.url, "local", { pendingOpen: open.intent.requestId, agentOpened: true });
      await until(() => open.peer.options.localLeases().length === 1); const lease = open.peer.options.localLeases()[0]!;
      await f.ipc({ op: "holdReady", tabKey: open.intent.tabKey, leaseId: lease.leaseId, held: true }); await open.result;
      const handler = (guest.setWindowOpenHandler.mock.calls as unknown as [(details: { url: string }) => { action: string }][])[0]![0];
      const acting = vi.spyOn(InAppProvider.prototype, "agentInput").mockReturnValue(true);
      try { expect(handler({ url: "http://localhost:26180/child" })).toEqual({ action: "deny" }); } finally { acting.mockRestore(); }
      const event = f.events.findLast(item => item.kind === "new-tab")!;
      expect(event).toMatchObject({ pool: "agent", newTabAgent: true, newTabGranted: true });
      await f.mount(event.newTabKey!, event.newTabUrl!, "local", { agentOpened: true });
      await until(() => open.peer.grantLease.mock.calls.length === 2);
      expect(open.peer.grantLease.mock.calls[1]![0]).toMatchObject({ cutexSessionId: lease.cutexSessionId, source: { kind: "popup", openerLeaseId: lease.leaseId } });
    });
    it("without browser-popup-grant the agent's popup tab stays ungranted", async () => {
      const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f);
      const { guest } = await f.mount(open.intent.tabKey, open.intent.url, "local", { pendingOpen: open.intent.requestId, agentOpened: true });
      await until(() => open.peer.options.localLeases().length === 1); const lease = open.peer.options.localLeases()[0]!;
      await f.ipc({ op: "holdReady", tabKey: open.intent.tabKey, leaseId: lease.leaseId, held: true }); await open.result;
      const handler = (guest.setWindowOpenHandler.mock.calls as unknown as [(details: { url: string }) => { action: string }][])[0]![0];
      const acting = vi.spyOn(InAppProvider.prototype, "agentInput").mockReturnValue(true);
      try { handler({ url: "http://localhost:26180/child" }); } finally { acting.mockRestore(); }
      const event = f.events.findLast(item => item.kind === "new-tab")!;
      expect(event.newTabAgent).toBe(true); expect(event.newTabGranted).toBeUndefined();
      await f.mount(event.newTabKey!, event.newTabUrl!, "local", { agentOpened: true }); await flush();
      expect(open.peer.grantLease).toHaveBeenCalledOnce();
    });
    it("abort before receipt rejects the old intent and closes pending registry state", async () => {
      const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f); open.ctx.controller.abort();
      await expect(open.result).rejects.toMatchObject({ code: "cancelled" }); expect(await f.list()).toEqual([]);
      await expect(f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity: { pendingOpen: open.intent.requestId, agentOpened: true } })).rejects.toMatchObject({ code: "stale_request" });
      expect(open.peer.grantLease).not.toHaveBeenCalled(); expect(f.owner.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
    });
    it("abort while awaiting activation revokes the pending relay lease and destroys the mounted agent guest", async () => {
      const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f);
      open.peer.activateLease.mockImplementationOnce(() => new Promise<never>(() => {}));
      const { guest } = await f.mount(open.intent.tabKey, open.intent.url, "local", { pendingOpen: open.intent.requestId, agentOpened: true });
      await until(() => open.peer.options.localLeases().length === 1); const lease = open.peer.options.localLeases()[0]!;
      open.ctx.controller.abort(); await expect(open.result).rejects.toMatchObject({ code: "cancelled" }); await flush();
      expect(open.peer.revokeLease).toHaveBeenCalledWith(lease.leaseId); expect(open.peer.options.localLeases()).toEqual([]);
      expect(guest.dead).toBe(true); expect(await f.list()).toEqual([]); expect(guest.debugger.attach).not.toHaveBeenCalled();
      expect(f.events.some(event => event.kind === "agent-open-confirm")).toBe(false);
    });
    it("module disable aborts pending open and cannot be undone by late renderer receipt", async () => {
      const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f);
      await f.ipc({ op: "setEnabled", enabled: false }); await expect(open.result).rejects.toMatchObject({ code: "browser_disabled" });
      await expect(f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity: { pendingOpen: open.intent.requestId } })).rejects.toThrow("module_disabled");
      expect(open.peer.grantLease).not.toHaveBeenCalled(); expect(open.peer.dispose).toHaveBeenCalledOnce();
      expect(f.events.some(event => event.kind === "agent-open-confirm")).toBe(false);
    });
    it("forged command lease/session cannot reach the real provider through the installed execute callback", async () => {
      const f = fixture(); await f.enable(); const { reserved, guest } = await f.mount(), peer = f.peer();
      const pending = await pendingOwnerGrant(f); await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
      guest.debugger.sendCommand.mockClear(); const ctx = context();
      for (const overrides of [{ leaseId: "forged" }, { leaseId: pending.leaseId, cutexSessionId: "other-session" },
        { leaseId: pending.leaseId, target: { hostId: "local", deviceId: peer.options.deviceId, guestId: "browser-other-guest" } }]) {
        const request = command(peer, { kind: "tab.snapshot" }, {
          target: { hostId: "local", deviceId: peer.options.deviceId, guestId: reserved.guestId }, ...overrides });
        await expect(peer.options.execute(request, ctx.value)).rejects.toMatchObject({ code: "lease_revoked" });
      }
      expect(guest.debugger.sendCommand).not.toHaveBeenCalled();
      const release = command(peer, { kind: "tab.release" }, { leaseId: pending.leaseId,
        target: { hostId: "local", deviceId: peer.options.deviceId, guestId: reserved.guestId } });
      await expect(peer.options.execute(release, ctx.value)).resolves.toEqual({ kind: "tab.release" });
      expect((await f.list())[0]?.lease).toBeUndefined(); expect((await f.list())[0]?.control).toBeUndefined();
    });
  });
}
