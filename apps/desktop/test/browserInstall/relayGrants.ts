import { mocks, deferred, flush, until, fixture, command, context, pendingOwnerGrant, mountDesktopLoopback } from "./relayFixture";
import { describe, expect, it, vi, type Mock } from "vitest";
import type { RelayLease } from "../../src/main/browser/relayTypes";
import { BROWSER_OWNER_INPUT_KINDS, DEFAULT_BROWSER_CONTROL_SETTINGS } from "../../src/shared/browser";
import { syncBrowserHosts } from "../../src/main/browser/install";
import type { HostsState } from "../../src/shared/hosts";

export function registerRelayGrants(): void {
  describe("installed I3 per-host relay lifetime", () => {
    it("reuses the notification snapshot when restarting a relay on a new routing epoch", async () => {
      const f = fixture(["local", "dev-b"]);
      await f.enable();
      const readState = vi.spyOn(f.hosts, "state");
      const old = f.peer();
      const snapshot = readState() as HostsState;
      readState.mockClear();

      f.connections.get("local")!.routingEpoch = "replacement-epoch";
      syncBrowserHosts(snapshot);
      expect(old.dispose).toHaveBeenCalledOnce();
      await until(() => f.peer() !== old && f.peer().online);
      expect(readState).not.toHaveBeenCalled();

      syncBrowserHosts();
      expect(readState).toHaveBeenCalledOnce();
    });
    it("stays absent while disabled and creates one relay per actual HostConnection/client", async () => {
      const f = fixture(["local", "dev-b"]); syncBrowserHosts(); await flush(); expect(mocks.relays).toHaveLength(0);
      await f.enable(); expect(mocks.relays).toHaveLength(2); expect(mocks.device).toHaveBeenCalledOnce();
      for (const id of ["local", "dev-b"]) expect(f.peer(id).options.client).toBe(f.connections.get(id)!.daemon.activeClient());
      expect(f.peer("local").options.client).not.toBe(f.peer("dev-b").options.client);
      syncBrowserHosts(); syncBrowserHosts(); await flush(); expect(mocks.relays).toHaveLength(2);
      await f.ipc({ op: "setEnabled", enabled: false });
      for (const peer of mocks.relays) { expect(peer.dispose).toHaveBeenCalledOnce(); expect(peer.online).toBe(false); }
      await expect(f.ipc({ op: "list" })).rejects.toThrow("module_disabled");
    });
    it("missing capability never constructs a relay or writes device storage", async () => {
      const f = fixture(["local"], false); await f.ipc({ op: "setEnabled", enabled: true }); await flush();
      expect(mocks.relays).toHaveLength(0); expect(mocks.device).not.toHaveBeenCalled();
    });
    it.each(["epoch", "generation", "disconnect", "remove"])("%s retires only the affected host relay and its authority", async change => {
      const f = fixture(["local", "dev-b"]); await f.enable();
      const first = await f.mount(), second = await f.mount("other", "http://localhost:26181/", "dev-b");
      const pending = await pendingOwnerGrant(f);
      await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
      const old = f.peer(), unaffected = f.peer("dev-b"), conn = f.connections.get("local")!;
      if (change === "epoch") conn.routingEpoch = "epoch-replaced";
      if (change === "generation") conn.daemon.generation++;
      if (change === "disconnect") conn.daemon.currentState.kind = "unreachable";
      if (change === "remove") f.connections.delete("local");
      syncBrowserHosts(); await flush();
      expect(old.dispose).toHaveBeenCalledOnce(); expect(old.options.localLeases()).toEqual([]);
      expect(f.events.filter(event => event.guestId === first.reserved.guestId).at(-1)?.control).toBeUndefined();
      expect(first.guest.debugger.isAttached()).toBe(false);
      expect(unaffected.dispose).not.toHaveBeenCalled(); expect(second.guest.dead).toBe(false);
      // Daemon health/generation revokes agent authority but preserves the owner's DOM.
      // A different host connection still retires the old page.
      expect(first.guest.dead).toBe(change !== "disconnect" && change !== "generation");
    });
  });

  describe("installed I3 owner two-phase grants and IPC identity", () => {
    it.each([false, true])("SSH desktop loopback cannot be owner- or claim-granted (remembered=%s)", async remembered => {
      const f = fixture(["ssh-one"], true, { "ssh-one": "ssh" }); await f.enable();
      await mountDesktopLoopback(f, remembered);
      const row = (await f.list())[0]!;
      expect(row.desktopLoopback).toBe(true);
      for (const approvalId of [undefined, "apr-desktop"]) {
        await expect(f.ipc({ op: "grantAgent", tabKey: row.tabKey, sessionId: "session-one", settings: DEFAULT_BROWSER_CONTROL_SETTINGS,
          ...(approvalId ? { approvalId } : {}), expected: { guestId: row.guestId, pageGeneration: row.pageGeneration } })).rejects.toMatchObject({ code: approvalId ? "unsupported_operation" : "remote_loopback" });
      }
      expect(f.peer().grantLease).not.toHaveBeenCalled();
    });
    it.each([false, true])("agent tabs exclude an SSH desktop loopback page (remembered=%s)", async remembered => {
      const f = fixture(["ssh-one"], true, { "ssh-one": "ssh" }); await f.enable();
      if (remembered) await f.ipc({ op: "desktopLoopback", enabled: true });
      const { guest, reserved } = await f.mount("owner-one", "about:blank"), pending = await pendingOwnerGrant(f, "owner-one", "ssh-one");
      await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
      guest.url = "http://127.0.0.1:59273/"; guest.emit("did-navigate", {}, guest.url);
      expect((await f.list())[0]).toMatchObject({ desktopLoopback: true, lease: { leaseId: pending.leaseId } });
      guest.debugger.sendCommand.mockClear();
      await expect(f.peer().options.execute(command(f.peer(), { kind: "tab.snapshot" }, { leaseId: pending.leaseId,
        target: { hostId: "ssh-one", deviceId: f.peer().options.deviceId, guestId: reserved.guestId } }), context().value)).rejects.toMatchObject({ code: "permission_denied" });
      expect(guest.debugger.sendCommand).not.toHaveBeenCalled();
    });
    it("owner navigation to SSH desktop loopback revokes an existing grant before loading", async () => {
      const f = fixture(["ssh-one"], true, { "ssh-one": "ssh" }); await f.enable();
      const { guest, reserved } = await f.mount("owner-one", "about:blank"), pending = await pendingOwnerGrant(f, "owner-one", "ssh-one");
      await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
      await f.ipc({ op: "desktopLoopback", enabled: true });
      await f.ipc({ op: "navigate", tabKey: "owner-one", url: "http://127.0.0.1:59273/" });
      expect(guest.loads.at(-1)).toBe("http://127.0.0.1:59273/");
      expect((await f.list())[0]).toMatchObject({ desktopLoopback: true });
      expect((await f.list())[0]?.lease).toBeUndefined();
      expect(f.peer().revokeLease).toHaveBeenCalledWith(pending.leaseId);
      await expect(f.peer().options.execute(command(f.peer(), { kind: "tab.snapshot" }, { leaseId: pending.leaseId,
        target: { hostId: "ssh-one", deviceId: f.peer().options.deviceId, guestId: reserved.guestId } }), context().value)).rejects.toMatchObject({ code: "lease_revoked" });
    });
    it("main rejects a consented old document before contacting the lease peer", async () => {
      const f = fixture(); await f.enable(); const { guest } = await f.mount(); const row = (await f.list())[0]!;
      guest.emit("did-navigate", {}, guest.getURL());
      await expect(f.ipc({ op: "grantAgent", tabKey: row.tabKey, sessionId: "session-one", settings: DEFAULT_BROWSER_CONTROL_SETTINGS,
        expected: { guestId: row.guestId, pageGeneration: row.pageGeneration } })).rejects.toMatchObject({ code: "stale_request" });
      expect(f.peer().grantLease).not.toHaveBeenCalled();
    });
    it("main detects same-URL reload while the pending grant waits for a hold", async () => {
      const f = fixture(); await f.enable(); const { guest } = await f.mount(); const pending = await pendingOwnerGrant(f);
      guest.emit("did-start-navigation", {}, guest.getURL(), false, true);
      await expect(f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true })).rejects.toMatchObject({ code: "stale_connection" });
      // The owner's grant call learns why it ended, not a bare revocation.
      await expect(pending.grant).rejects.toMatchObject({ code: "stale_connection" });
      expect(f.peer().activateLease).not.toHaveBeenCalled(); expect(guest.debugger.attach).not.toHaveBeenCalled();
    });
    it.each(BROWSER_OWNER_INPUT_KINDS)("0.1.3 co-control: owner %s (capture IPC, guest mouse / keyboard) never pauses the grant", async kind => {
      const f = fixture(); await f.enable(); const { guest } = await f.mount(), pending = await pendingOwnerGrant(f);
      await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
      const input = { op: "ownerInput", tabKey: "owner-one", kind };
      for (const source of [{ frame: {} }, { frame: null }, { sender: guest }])
        await expect(f.ipc(input, source)).rejects.toThrow("untrusted_sender");
      await f.ipc(input, { epoch: "old" }); await flush();
      for (const type of ["mouseDown", "mouseUp", "mouseMove", "mouseWheel"]) guest.emit("before-mouse-event", {}, { type });
      guest.emit("before-input-event", {}, { type: "keyDown" });
      expect((await f.list())[0]?.control?.state).toBe("granted");
      expect(f.peer().revokeLease).not.toHaveBeenCalled();
    });

    it("0.1.3: explicit pause keeps the lease; one-click resume continues the same lease; revoke is separate; pause stops the agent's turn (059)", async () => {
      const f = fixture(); await f.enable(); const { guest } = await f.mount(), pending = await pendingOwnerGrant(f);
      await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
      await f.ipc({ op: "pauseLease", tabKey: "owner-one", leaseId: "someone-else" });
      expect((await f.list())[0]?.control?.state).toBe("granted");
      const stopTurn = (f.connections.get("local")!.daemon as unknown as { stopTurn: Mock }).stopTurn;
      expect(stopTurn).not.toHaveBeenCalled();
      const { guestId } = (await f.list())[0]!;
      const observe = () => f.peer().options.observeTab?.(guestId);
      vi.spyOn(guest, "getURL").mockReturnValue("https://user:secret@example.test/path?token=private#anchor");
      const title = vi.spyOn(guest, "getTitle").mockReturnValue("x".repeat(199) + "🙂" + "end");
      guest.emit("did-navigate", {}, guest.getURL(), 200);
      expect(observe()).toMatchObject({ committedUrl: "https://example.test/path", title: "x".repeat(199) + "🙂" });
      title.mockReturnValue("Hello\ud83d\u0085");
      guest.emit("page-title-updated");
      expect(observe()).toMatchObject({ title: "Hello� " });
      await f.ipc({ op: "pauseLease", tabKey: "owner-one", leaseId: pending.leaseId }); await flush();
      expect(stopTurn).toHaveBeenCalledExactlyOnceWith("session-one");
      const paused = (await f.list())[0]!;
      expect(paused.control?.state).toBe("paused"); expect(paused.lease?.leaseId).toBe(pending.leaseId);
      expect(observe()).toMatchObject({ committedUrl: null, pendingUrl: null, title: "", controller: "owner", availability: "paused" });
      expect(guest.debugger.isAttached()).toBe(false); expect(f.peer().revokeLease).not.toHaveBeenCalled();
      await f.ipc({ op: "resumeLease", tabKey: "owner-one", leaseId: pending.leaseId, settings: DEFAULT_BROWSER_CONTROL_SETTINGS });
      const resumed = (await f.list())[0]!;
      expect(resumed.control?.state).toBe("granted"); expect(resumed.lease?.leaseId).toBe(pending.leaseId);
      expect(f.peer().activateLease).toHaveBeenCalledOnce();
      await f.ipc({ op: "pauseLease", tabKey: "missing", leaseId: pending.leaseId }); // idempotent no-op
      expect(stopTurn).toHaveBeenCalledOnce();
    });
    it("requires pending lease then exact holdReady before provider preparation and activation", async () => {
      const f = fixture(); await f.enable(); const { guest } = await f.mount(), pending = await pendingOwnerGrant(f), peer = f.peer();
      expect(pending.row.pool).toBe("owner"); expect(pending.row.lease?.state).toBe("pending");
      expect(guest.debugger.attach).not.toHaveBeenCalled(); expect(peer.activateLease).not.toHaveBeenCalled();
      expect(f.owner.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
      expect(peer.grantLease).toHaveBeenCalledWith(expect.objectContaining({ source: { kind: "owner" }, cutexSessionId: "session-one", guestId: pending.row.guestId }));
      const activation = deferred<RelayLease>(); peer.activateLease.mockReturnValueOnce(activation.promise);
      const held = f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true });
      await until(() => peer.activateLease.mock.calls.length === 1);
      expect(guest.debugger.attach).not.toHaveBeenCalled(); expect(f.owner.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
      expect(peer.options.localLeases()[0]?.state).toBe("active"); // Relay may receive commands; execution still awaits HTTP confirmation.
      expect((await f.list())[0]?.lease?.state).toBe("pending"); // UI waits for confirmation.
      activation.resolve({ ...peer.options.localLeases()[0]!, state: "active" }); await held; await pending.grant;
      expect((await f.list())[0]?.lease?.state).toBe("active");
      await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true });
      expect(peer.activateLease).toHaveBeenCalledOnce(); expect(guest.debugger.attach).not.toHaveBeenCalled();
    });
    it("rejects wrong frames, guest senders, forged leases and cross-host readiness without activating", async () => {
      const f = fixture(["local", "dev-b"]); await f.enable(); const { guest } = await f.mount();
      await f.mount("owner-one", "http://localhost:26181/", "dev-b"); const pending = await pendingOwnerGrant(f);
      const hold = { op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true };
      for (const source of [{ frame: {} }, { frame: null }, { sender: guest }]) {
        await expect(f.ipc({ op: "grantAgent", tabKey: "owner-one", sessionId: "session-two", settings: DEFAULT_BROWSER_CONTROL_SETTINGS, expected: { guestId: pending.row.guestId, pageGeneration: pending.row.pageGeneration } }, source)).rejects.toThrow("untrusted_sender");
        await expect(f.ipc(hold, source)).rejects.toThrow("untrusted_sender");
        await expect(f.ipc({ op: "releaseLease", tabKey: "owner-one", leaseId: pending.leaseId }, source)).rejects.toThrow("untrusted_sender");
      }
      await expect(f.ipc({ ...hold, leaseId: "forged" })).rejects.toMatchObject({ code: "lease_revoked" });
      await expect(f.ipc(hold, { hostId: "dev-b" })).rejects.toMatchObject({ code: "lease_revoked" });
      await expect(f.ipc(hold, { epoch: "stale" })).rejects.toThrow("host binding");
      await f.ipc({ op: "releaseLease", tabKey: "owner-one", leaseId: "forged" });
      expect((await f.list())[0]?.lease?.state).toBe("pending"); expect(f.peer().activateLease).not.toHaveBeenCalled();
      expect(guest.debugger.attach).not.toHaveBeenCalled();
      await f.ipc({ ...hold, held: false }, { epoch: "stale" }); await expect(pending.grant).rejects.toMatchObject({ code: "lease_limit" });
      expect(f.peer().options.localLeases()).toEqual([]);
    });
    it.each([false, true])("waits for activation before executing a racing command; aborted=%s", async aborted => {
      const f = fixture(); await f.enable(); const { reserved } = await f.mount(), pending = await pendingOwnerGrant(f), peer = f.peer();
      const activation = deferred<RelayLease>(); peer.activateLease.mockReturnValueOnce(activation.promise);
      const held = f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true });
      await until(() => peer.activateLease.mock.calls.length === 1);
      const ctx = context(), request = command(peer, { kind: "tab.release" }, { leaseId: pending.leaseId,
        target: { hostId: "local", deviceId: peer.options.deviceId, guestId: reserved.guestId } });
      const execution = peer.options.execute(request, ctx.value); void execution.catch(() => {});
      await flush();
      expect(peer.revokeLease).not.toHaveBeenCalled();
      expect((await f.list())[0]?.lease?.state).toBe("pending");
      if (aborted) ctx.controller.abort();
      activation.resolve({ ...peer.options.localLeases()[0]!, state: "active" });
      await held; await pending.grant;
      if (aborted) {
        await expect(execution).rejects.toMatchObject({ code: "cancelled" });
        expect((await f.list())[0]?.lease?.state).toBe("active");
        expect(peer.revokeLease).not.toHaveBeenCalled();
      } else {
        await expect(execution).resolves.toEqual({ kind: "tab.release" });
        expect((await f.list())[0]?.lease).toBeUndefined();
        expect(peer.revokeLease).toHaveBeenCalledOnce();
      }
    });
    it("forged renderer pool and lease authority are rejected before relay calls", async () => {
      const f = fixture(); await f.enable(); await f.mount();
      await expect(f.ipc({ op: "grantAgent", tabKey: "owner-one", sessionId: "session-one", settings: DEFAULT_BROWSER_CONTROL_SETTINGS, leaseId: "forged" })).rejects.toThrow("invalid_browser_request");
      await expect(f.ipc({ op: "open", tabKey: "new-owner", url: "http://localhost/", identity: { agentOpened: true } })).rejects.toMatchObject({ code: "permission_denied" });
      await expect(f.ipc({ op: "open", tabKey: "new-owner", url: "http://localhost/", identity: { pendingOpen: "forged" } })).rejects.toMatchObject({ code: "stale_request" });
      expect(f.peer().grantLease).not.toHaveBeenCalled(); expect(mocks.storageWrites).toEqual([]);
    });
    // Owner 2026-11-10 (「修吧」): a card tab an agent holds a lease on keeps running at full speed off screen.
    it("a leased card tab is unthrottled from grant until release; owner tabs without a lease are untouched", async () => {
      const f = fixture(); await f.enable(); const { guest } = await f.mount(), other = (await f.mount("owner-two", "http://localhost:26181/")).guest;
      expect(guest.setBackgroundThrottling).not.toHaveBeenCalled();
      const pending = await pendingOwnerGrant(f);
      expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false]]);
      await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
      expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false]]);
      guest.emit("did-navigate-in-page", {}, "http://localhost:26180/#two"); await flush();
      expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false]]);
      guest.emit("did-navigate", {}, "http://localhost:26180/two"); await flush();
      expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false], [false]]);
      await f.ipc({ op: "releaseLease", tabKey: "owner-one", leaseId: pending.leaseId });
      expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false], [false], [true]]);
      guest.emit("did-navigate", {}, "http://localhost:26180/three"); await flush();
      expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false], [false], [true]]);
      expect(other.setBackgroundThrottling).not.toHaveBeenCalled();
    });
    it("a leased card tab is throttled again when the agent releases it or its host disconnects", async () => {
      const f = fixture(); await f.enable(); const { guest, reserved } = await f.mount(), peer = f.peer();
      let pending = await pendingOwnerGrant(f);
      await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
      const request = command(peer, { kind: "tab.release" }, { leaseId: pending.leaseId, target: { hostId: "local", deviceId: peer.options.deviceId, guestId: reserved.guestId } });
      await expect(peer.options.execute(request, context().value)).resolves.toEqual({ kind: "tab.release" });
      expect((await f.list())[0]?.lease).toBeUndefined();
      expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false], [true]]);
      pending = await pendingOwnerGrant(f);
      expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false], [true], [false]]);
      peer.options.revokeLocal(pending.leaseId, "stale_connection"); await flush();
      expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false], [true], [false], [true]]);
    });
    it("closing a leased card tab ends its lease without touching the destroyed guest", async () => {
      const f = fixture(); await f.enable(); const { guest } = await f.mount();
      const pending = await pendingOwnerGrant(f);
      expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false]]);
      guest.close(); await flush(); await expect(pending.grant).rejects.toBeTruthy();
      expect((await f.list()).some(row => row.lease)).toBe(false);
      expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false]]);
    });
    it("late activation cannot resurrect a released lease or attached debugger", async () => {
      const f = fixture(); await f.enable(); const { guest } = await f.mount(), pending = await pendingOwnerGrant(f), peer = f.peer();
      const activation = deferred<RelayLease>(); peer.activateLease.mockReturnValueOnce(activation.promise);
      const held = f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); void held.catch(() => {});
      await until(() => peer.activateLease.mock.calls.length === 1); const active = peer.options.localLeases()[0]!;
      await f.ipc({ op: "releaseLease", tabKey: "owner-one", leaseId: pending.leaseId });
      await expect(pending.grant).rejects.toMatchObject({ code: "lease_revoked" });
      activation.resolve(active); await expect(held).rejects.toMatchObject({ code: "lease_revoked" }); await flush();
      expect(peer.options.localLeases()).toEqual([]); expect((await f.list())[0]?.lease).toBeUndefined();
      expect((await f.list()).find((row: any) => row.guestId === pending.row.guestId)?.control).toBeUndefined(); expect(guest.debugger.isAttached()).toBe(false);
    });
    it("activates the lease of a hidden tab without attaching a debugger", async () => {
      const f = fixture(); await f.enable(); const { guest } = await f.mount(), pending = await pendingOwnerGrant(f), peer = f.peer();
      f.window.isVisible.mockReturnValue(false);
      await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true });
      await pending.grant;
      expect(peer.activateLease).toHaveBeenCalledOnce();
      expect(peer.revokeLease).not.toHaveBeenCalled();
      expect((await f.list())[0]?.lease).toMatchObject({ state: "active" });
      expect(guest.debugger.isAttached()).toBe(false);
    });
    it("activation refusal cleans provider and local lease without retrying grant or activation", async () => {
      const f = fixture(); await f.enable(); const { guest } = await f.mount(), pending = await pendingOwnerGrant(f), peer = f.peer();
      peer.activateLease.mockRejectedValueOnce(Object.assign(Error("approval_denied"), { code: "approval_denied" }));
      await expect(f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true })).rejects.toMatchObject({ code: "approval_denied" });
      await expect(pending.grant).rejects.toMatchObject({ code: "approval_denied" }); await flush();
      expect(peer.grantLease).toHaveBeenCalledOnce(); expect(peer.activateLease).toHaveBeenCalledOnce(); expect(peer.revokeLease).toHaveBeenCalledWith(pending.leaseId);
      expect((await f.list())[0]?.control).toBeUndefined(); expect(guest.debugger.isAttached()).toBe(false);
    });
  });
}
