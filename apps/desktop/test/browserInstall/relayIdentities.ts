import { mocks, SessionMock, ContentsMock, deferred, flush, until, cleanups, fixture, command, context, pendingOwnerGrant } from "./relayFixture";
import { addBrowserWindow } from "../../src/main/browser/install";
import { EventEmitter } from "node:events";
import type { BrowserWindow } from "electron";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BROWSER_NATIVE_CHANNEL } from "../../src/shared/browserNativeTabs";
import { describe, expect, it, vi } from "vitest";
import type { RelayExecutionContext } from "../../src/main/browser/relay";
import type { RelayCommand } from "../../src/main/browser/relayTypes";
import type { BrowserTabMount } from "../../src/shared/browser";
import { BROWSER_IDENTITY_CHANNEL, DEFAULT_BROWSER_IDENTITY_ACCESS, type BrowserIdentityAccess } from "../../src/shared/browserIdentity";
import { InAppProvider } from "../../src/main/browser/provider";
import { BrowserIdentities } from "../../src/main/browser/identity/identities";
import { BrowserLanTargets } from "../../src/main/browser/lanTargets";

export function registerRelayIdentities(): void {
  // r308 browser identities (docs/research/browser-identities-r308-contract.md): negotiation, identities.list, the identity
  // of an agent's new tab, the direct claim and the send confirmation, through the installed relay executor.
  describe("browser-identities-v1 (r308)", () => {
    const IDS = "browser-identities-v1";
    it("removes the native handler on destruction before a window is recreated", async () => {
      const first = fixture(); await first.enable();
      expect(mocks.handlers.has(BROWSER_NATIVE_CHANNEL)).toBe(true);
      first.owner.close();
      expect(mocks.handlers.has(BROWSER_NATIVE_CHANNEL)).toBe(false);
      const second = fixture(); await second.enable();
      expect(mocks.handlers.has(BROWSER_NATIVE_CHANNEL)).toBe(true);
    });
    it("a broken identity directory cannot prune a fixed exit or open a named identity", async () => {
      const id = "aabbccdd", binding = JSON.stringify(`exit-${"a".repeat(32)}`);
      const f = fixture(["local"], true, {}, false, userData => {
        writeFileSync(join(userData, "browser-identities.json"), "{bad");
        const dir = join(userData, "browser-fixed-egress.json.bindings");
        mkdirSync(dir);
        writeFileSync(join(dir, `${id}.json`), binding);
      });
      await f.enable(); await f.mount(); await flush();
      expect(readFileSync(join(mocks.userData, "browser-fixed-egress.json.bindings", `${id}.json`), "utf8")).toBe(binding);
      await expect(f.ipc({ op: "reserveOwnerTab", browserIdentityId: id })).rejects.toThrow("browser_identity_storage_unavailable");
      await expect(f.mount("named", "http://localhost:26180/", "local", { browserIdentityId: id })).rejects.toThrow("browser_identity_storage_unavailable");
      expect(await f.list()).toHaveLength(1);
    });
    async function identitiesFixture(listed = true, nativeViews = false, edits = false) {
      const f = fixture(["local"], true, {}, nativeViews);
      f.connections.get("local")!.daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", ...(listed ? [IDS] : []),
        ...(edits ? ["browser-edit-actions-v1"] : [])] });
      await f.enable(); return f;
    }
    const identityIpc = (f: ReturnType<typeof fixture>, request: unknown): Promise<any> =>
      mocks.handlers.get(BROWSER_IDENTITY_CHANNEL)!({ sender: f.owner, senderFrame: f.owner.mainFrame }, request);
    async function setAccess(f: ReturnType<typeof fixture>, access: Partial<BrowserIdentityAccess>, id = "default") {
      const row = (await identityIpc(f, { op: "state" })).identities.find((item: { id: string }) => item.id === id);
      await identityIpc(f, { op: "setAccess", id, expectedRevision: row.revision, access: { ...DEFAULT_BROWSER_IDENTITY_ACCESS, ...access } });
      return row.name as string;
    }
    const PA = { kind: "assistant", assistantId: "pa-one" } as const;
    let sequence = 0;
    const run = (f: ReturnType<typeof fixture>, operation: RelayCommand["operation"], overrides: Partial<RelayCommand> = {}, ctx = context()) =>
      f.peer().options.execute(command(f.peer(), operation, { requestId: `r308-${++sequence}`, ...overrides }), ctx.value);
    async function openAs(f: ReturnType<typeof fixture>, identity: string | undefined, actor?: unknown, url = "http://localhost:26180/r308", visible?: boolean, ctx = context()) {
      const peer = f.peer();
      const request = command(peer, { kind: "tabs.open", url, ...(visible !== undefined && { visible }), ...(identity !== undefined ? { identity } : {}) } as RelayCommand["operation"],
        { requestId: `r308-open-${++sequence}`, ...(actor ? { actor } : {}) });
      const result = peer.options.execute(request, ctx.value); void result.catch(() => {});
      await until(() => f.events.some(event => event.kind === "agent-open" && event.openIntent?.requestId === request.requestId));
      const event = f.events.findLast(event => event.kind === "agent-open" && event.openIntent?.requestId === request.requestId)!;
      return { request, result, event, intent: event.openIntent! };
    }
    /** The renderer side of an agent open: mount, receipt, hold. Resolves with the relay result. */
    async function completeOpen(f: ReturnType<typeof fixture>, open: Awaited<ReturnType<typeof openAs>>, identity: Record<string, unknown>) {
      const reserved = await f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity }) as BrowserTabMount;
      const guest = f.attach(reserved);
      await f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity, receipt: { src: reserved.src, webContentsId: guest.id } });
      await until(() => f.events.some(event => event.tabKey === open.intent.tabKey && event.lease?.state === "pending"));
      const leaseId = f.events.findLast(event => event.tabKey === open.intent.tabKey && event.lease)!.lease!.leaseId;
      await f.ipc({ op: "holdReady", tabKey: open.intent.tabKey, leaseId, held: true });
      return { reserved, guest, result: await open.result };
    }

    it.each([true, false])("registration offers browser-identities-v1 only when the host lists it (listed=%s)", async listed => {
      const f = await identitiesFixture(listed);
      expect(f.peer().options.capabilities?.()).toEqual(listed ? [IDS] : []);
    });
    it("identities.list: own and once first, owner identities only as their access allows the caller", async () => {
      const f = await identitiesFixture();
      const ids = async (actor?: unknown) => ((await run(f, { kind: "identities.list" } as RelayCommand["operation"], actor ? { actor } : {})) as any).identities;
      expect(await ids()).toEqual([{ id: "own", kind: "own", name: "own", confirmSends: false }, { id: "once", kind: "once", name: "once", confirmSends: false }]);
      expect(await ids(PA)).toHaveLength(2); // default access: no assistant
      const name = await setAccess(f, { assistants: "all" });
      const listed = await ids(PA);
      expect(listed.map((item: { kind: string }) => item.kind)).toEqual(["own", "once", "owner"]);
      expect(listed[2]).toMatchObject({ id: "default", kind: "owner", name, confirmSends: true });
      expect(await ids()).toHaveLength(2); // a plain agent never
      expect(await ids({ kind: "director", projectId: "p" })).toHaveLength(2); // directors not ticked
      await setAccess(f, { assistants: "chosen", chosen: [{ hostId: "local", assistantId: "pa-other" }], directors: true });
      expect(await ids(PA)).toHaveLength(2);
      expect(await ids({ kind: "director", projectId: "p" })).toHaveLength(3);
    });
    it("without negotiation identities.list and the direct claim are unsupported_operation", async () => {
      const f = await identitiesFixture(false);
      await expect(run(f, { kind: "identities.list" } as RelayCommand["operation"])).rejects.toMatchObject({ code: "unsupported_operation" });
      await expect(run(f, { kind: "tabs.claim", reason: "read the page" } as RelayCommand["operation"])).rejects.toMatchObject({ code: "unsupported_operation" });
    });
    it("returns current identity access and settings after reading signed-in sites", async () => {
      const f = await identitiesFixture();
      const work = await identityIpc(f, { op: "create", name: "Work", color: "teal" });
      await setAccess(f, { assistants: "all" });
      await setAccess(f, { assistants: "all" }, work.id);
      const sites = deferred<string[]>();
      const read = vi.spyOn(BrowserIdentities.prototype, "signedInSites")
        .mockResolvedValueOnce(["default.example.test"]).mockReturnValueOnce(sites.promise);
      const result = run(f, { kind: "identities.list" }, { actor: PA });
      try {
        await until(() => read.mock.calls.length === 2);
        await setAccess(f, {});
        await setAccess(f, { assistants: "all", confirmSends: false }, work.id);
      } finally {
        sites.resolve(["work.example.test"]);
        read.mockRestore();
      }
      await expect(result).resolves.toEqual({ kind: "identities.list", identities: [
        { id: "own", kind: "own", name: "own", confirmSends: false },
        { id: "once", kind: "once", name: "once", confirmSends: false },
        { id: work.id, kind: "owner", name: "Work", confirmSends: false, signedInSites: ["work.example.test"] },
      ] });
    });
    it.each([false, true])("reads only enough currently allowed identities for the wire limit (withdraw=%s)", async withdraw => {
      const f = await identitiesFixture();
      await setAccess(f, { assistants: "all" });
      const rows = Array.from({ length: 68 }, (_, index) => ({
        id: `owner-${index}`, name: index === 2 ? "Invalid\u0085name" : `Owner ${index}`, legacy: false,
        access: { ...DEFAULT_BROWSER_IDENTITY_ACCESS, assistants: index === 1 ? "none" as const : "all" as const },
      }));
      const eligible = rows.filter((_, index) => index !== 1 && index !== 2);
      const additional = new Map(rows.map(row => [row.id, row]));
      const accessOf = BrowserIdentities.prototype.accessOf;
      const access = vi.spyOn(BrowserIdentities.prototype, "accessOf").mockImplementation(function (this: BrowserIdentities, id) {
        return additional.get(id) ?? accessOf.call(this, id);
      });
      const list = vi.spyOn(BrowserIdentities.prototype, "accessList").mockImplementation(function (this: BrowserIdentities) {
        return [this.accessOf("default")!, ...rows];
      });
      const reached = deferred<void>(), sites = deferred<string[]>();
      const read = vi.spyOn(BrowserIdentities.prototype, "signedInSites").mockImplementation(async id => {
        if (id !== eligible[62]!.id) return [];
        reached.resolve();
        return sites.promise;
      });
      const listing = run(f, { kind: "identities.list" }, { actor: PA });
      try {
        await reached.promise;
        if (withdraw) await setAccess(f, {});
        sites.resolve([]);
        const reply = await listing;
        expect(reply.kind).toBe("identities.list");
        if (reply.kind !== "identities.list") throw Error("Expected identities.list");
        const filled = eligible.slice(0, withdraw ? 64 : 63).map(row => row.id);
        expect(reply.identities.map(row => row.id)).toEqual(["own", "once", ...(withdraw ? [] : ["default"]), ...filled]);
        expect(read.mock.calls.map(([id]) => id)).toEqual(["default", ...filled]);
      } finally {
        sites.resolve([]);
        read.mockRestore(); list.mockRestore(); access.mockRestore();
      }
    });
    it("refuses a WebView attach when its identity has just withdrawn access", async () => {
      const f = await identitiesFixture();
      await setAccess(f, { assistants: "all" });
      const row = (await identityIpc(f, { op: "state" })).identities.find((item: { id: string }) => item.id === "default");
      const open = await openAs(f, "default", PA, undefined, true);
      const mount: BrowserTabMount = await f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url,
        identity: { pendingOpen: open.intent.requestId } });
      const withdraw = identityIpc(f, { op: "setAccess", id: "default", expectedRevision: row.revision, access: DEFAULT_BROWSER_IDENTITY_ACCESS });
      // Electron is ready to attach while the updated list is waiting for its change event.
      const event = { sender: f.owner, preventDefault: vi.fn() };
      f.owner.emit("will-attach-webview", event, { partition: mount.partition }, { partition: mount.partition, src: mount.src });
      expect(event.preventDefault).toHaveBeenCalledOnce();
      await withdraw;
      await expect(open.result).rejects.toMatchObject({ code: "identity_not_allowed" });
      expect(await f.list()).toEqual([]);
      expect(f.peer().grantLease).not.toHaveBeenCalled();
      expect(mocks.carriers).toEqual([]);
    });
    it("withdraws a service open before the first view ticket is requested", async () => {
      const f = fixture(), connection = f.connections.get("local")!;
      connection.daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", IDS, "services-proxy", "services-lifetime"] });
      await f.enable();
      await setAccess(f, { assistants: "all" });
      const row = (await identityIpc(f, { op: "state" })).identities.find((item: { id: string }) => item.id === "default");
      const withdraw = vi.fn(() => identityIpc(f, { op: "setAccess", id: "default", expectedRevision: row.revision, access: DEFAULT_BROWSER_IDENTITY_ACCESS }));
      const ctx = context();
      ctx.value.stage = stage => {
        if (stage === "navigation") queueMicrotask(() => { void withdraw(); });
      };
      const open = await openAs(f, "default", PA, "cutex:service/docs/overview", false, ctx);
      await expect(open.result).rejects.toMatchObject({ code: "identity_not_allowed" });
      expect(withdraw).toHaveBeenCalledOnce();
      await withdraw.mock.results[0]!.value;
      expect(connection.daemon.activeClient().request.mock.calls.some(([, path]) => path.endsWith("/view-ticket"))).toBe(false);
      expect(f.peer().grantLease).not.toHaveBeenCalled();
      expect(mocks.carriers.flatMap(carrier => carrier.guest.loads)).toEqual([]);
    });
    it.each(["carrier", "webview", ...(process.platform === "win32" ? ["native"] : [])])(
      "withdraws a pending owner-identity %s open before page loading",
      async engine => {
        const f = await identitiesFixture(true, engine === "native");
        if (engine === "native") await f.ipc({ op: "nativeTabs", enabled: true, held: true });
        await setAccess(f, { assistants: "all" });
        const session = mocks.sessions.get("persist:browser-local") as SessionMock;
        const preparing = deferred<void>();
        const prepareSession = vi.fn(() => preparing.promise);
        if (engine !== "webview") session.setProxy.mockImplementationOnce(prepareSession);
        const open = await openAs(f, "default", PA, undefined, engine === "webview");
        const identity = { pendingOpen: open.intent.requestId };
        const request = { op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity };
        const mount = engine === "webview" ? await f.ipc(request) as BrowserTabMount : undefined;
        const guest = mount && f.attach(mount);
        try {
          if (engine !== "webview") await until(() => prepareSession.mock.calls.length === 1);
          await setAccess(f, {});
        }
        finally { preparing.resolve(); }
        if (mount && guest) {
          await expect(f.ipc({ ...request, receipt: { src: mount.src, webContentsId: guest.id } })).rejects.toBeDefined();
          expect(guest.loads).toEqual([]);
        }
        await expect(open.result).rejects.toMatchObject({ code: "identity_not_allowed" });
        expect(await f.list()).toEqual([]);
        expect(f.peer().grantLease).not.toHaveBeenCalled();
        expect(mocks.carriers.flatMap(carrier => carrier.guest.loads)).toEqual([]);
        expect(f.contentView.addChildView.mock.calls.flatMap(([view]) => view.webContents.loads)).toEqual([]);
      },
    );
    it.each([true, false])("tabs.open: an omitted identity is the agent's own, reported on the result only when negotiated (negotiated=%s)", async listed => {
      const f = await identitiesFixture(listed), open = await openAs(f, listed ? undefined : "default", listed ? undefined : PA, undefined, true);
      expect(open.event.pool).toBe("agent");
      const { reserved, result } = await completeOpen(f, open, { pendingOpen: open.intent.requestId, agentOpened: true });
      expect(reserved.partition).toMatch(/^persist:browser-ag-[a-f0-9]{32}-local$/); // an old host's identity field is ignored
      expect((result as any).tab.identity).toEqual(listed ? { kind: "own" } : undefined);
    });
    it("tabs.open identity once: a fresh in-memory identity; a fifth live one is lease_limit once_identity_limit", async () => {
      const f = await identitiesFixture();
      const first = await openAs(f, "once");
      const reserved = await f.ipc({ op: "open", tabKey: first.intent.tabKey, url: first.intent.url, identity: { pendingOpen: first.intent.requestId, agentOpened: true } }) as BrowserTabMount;
      expect(reserved.partition).toMatch(/^browser-once-[a-f0-9]{32}-local$/);
      for (let i = 0; i < 3; i++) await openAs(f, "once");
      const storage = mocks.storageWrites.length;
      await expect(run(f, { kind: "tabs.open", url: "http://localhost:26180/fifth", identity: "once" } as RelayCommand["operation"]))
        .rejects.toMatchObject({ code: "lease_limit", detail: { reason: "once_identity_limit" } });
      expect(mocks.storageWrites).toHaveLength(storage);
    });
    it("tabs.open into an owner identity: by id or exact name when access allows, an owner-pool tab, in a carrier of that identity when its card asks", async () => {
      const f = await identitiesFixture(), name = await setAccess(f, { assistants: "all" });
      const open = await openAs(f, `  ${name.toUpperCase()} `, PA, undefined, true);
      expect(open.event.pool).toBe("owner"); expect(open.intent).toMatchObject({ pool: "owner", identity: { kind: "owner", name } });
      const { reserved, result } = await completeOpen(f, open, { pendingOpen: open.intent.requestId });
      expect(reserved).toMatchObject({ pool: "owner", partition: "persist:browser-local" });
      expect(mocks.createCarrier).not.toHaveBeenCalled();
      expect(result).toMatchObject({ kind: "tabs.open", tab: { guestId: reserved.guestId, identity: { kind: "owner", name } } });
      expect(mocks.identity ?? "").not.toContain(open.intent.tabKey); // never agent provenance (absent rows are owner tabs)
      // By id too. Owner 2026-12-02: the agent's own open may run in the background carrier, in the owner identity's partition.
      const second = await openAs(f, "default", PA);
      expect(second.event.pool).toBe("owner");
      await expect(f.ipc({ op: "open", tabKey: second.intent.tabKey, url: second.intent.url, identity: { pendingOpen: second.intent.requestId, carrier: "background" } }))
        .resolves.toMatchObject({ carrier: "background", pool: "owner", partition: "persist:browser-local" });
      expect(mocks.createCarrier).toHaveBeenCalledOnce(); expect(mocks.carriers[0]!.options.identityId).toBeDefined();
    });
    it.each([30, 2400])("owner carrier preserves the actual URL across front reload at query length %s", async length => {
      const f = await identitiesFixture();
      const identity = await identityIpc(f, { op: "create", name: "Study owner", color: "teal" });
      await setAccess(f, { assistants: "all" }, identity.id);
      const open = await openAs(f, identity.id, PA);
      const { tabKey, url, requestId } = open.intent;
      const back = await f.ipc({ op: "open", tabKey, url, identity: { pendingOpen: requestId, carrier: "background" } }) as BrowserTabMount;
      expect(back).toMatchObject({ browserIdentityId: identity.id, partition: `persist:browser-id-${identity.id}-local` });
      await until(() => f.events.some(event => event.tabKey === tabKey && event.lease?.state === "pending"));
      const leaseId = f.events.findLast(event => event.tabKey === tabKey && event.lease)!.lease!.leaseId;
      await f.ipc({ op: "holdReady", tabKey, leaseId, held: true });
      await open.result;
      const oldGuest = mocks.carriers.at(-1)!.guest;
      const destination = "http://localhost:26180/select-account?relayState=" + "x".repeat(length) + "&token=private#private";
      await oldGuest.loadURL(destination);
      const display = length > 2000 ? "about:blank" : destination.split("&")[0];
      const address = length > 2000 ? { kind: "shortened", text: "http://localhost:26180/select-account…" } : undefined;
      const before = (await f.list()).find(row => row.tabKey === tabKey);
      expect(before).toMatchObject({ url: display, carrier: "background", pool: "owner" });
      expect(before?.address).toEqual(address);
      const front = await f.ipc({ op: "open", tabKey, url: display }) as BrowserTabMount;
      expect(front).toMatchObject({ tabKey, guestId: back.guestId, partition: back.partition });
      const visibleGuest = f.attach(front);
      await f.ipc({ op: "open", tabKey, url: display, receipt: { src: front.src, webContentsId: visibleGuest.id } });
      await until(() => visibleGuest.loads.length === 1);
      await flush();
      expect(visibleGuest.loads).toEqual([destination]);
      expect(oldGuest.dead).toBe(true);
      const after = (await f.list()).find(row => row.tabKey === tabKey);
      expect(after).toMatchObject({ url: display, pool: "owner" });
      expect(after?.address).toEqual(address);
      expect(after?.carrier).toBeUndefined();
      await visibleGuest.loadURL("about:blank");
      expect((await f.list()).find(row => row.tabKey === tabKey)?.address).toEqual({ kind: "blank" });
    });
    it.runIf(process.platform === "win32")("agent open in an allowed owner identity starts parked and access revocation keeps the native page for its owner", async () => {
      const f = await identitiesFixture(true, true); await f.ipc({ op: "nativeTabs", enabled: true, held: true });
      const name = await setAccess(f, { assistants: "all" });
      const open = await openAs(f, "default", PA);
      await expect(open.result).resolves.toMatchObject({ kind: "tabs.open", tab: { identity: { kind: "owner", name } } });
      const { tabKey, url } = open.intent;
      const identity = { pendingOpen: open.intent.requestId, carrier: "background" };
      const mount = await f.ipc({ op: "open", tabKey, url, identity }) as BrowserTabMount;
      expect(mount).toMatchObject({ pool: "owner", partition: "persist:browser-local", engine: "native", src: "", carrier: "background" });
      const view = f.contentView.addChildView.mock.calls[0]![0];
      await until(() => f.events.some(event => event.tabKey === tabKey && event.lease?.state === "pending"));
      const leaseId = f.events.findLast(event => event.tabKey === tabKey && event.lease)!.lease!.leaseId;
      await f.ipc({ op: "holdReady", tabKey, leaseId, held: true });
      await expect(open.result).resolves.toMatchObject({ kind: "tabs.open", tab: { guestId: mount.guestId, identity: { kind: "owner", name } } });
      expect(view.setVisible).toHaveBeenLastCalledWith(false);
      expect(mocks.createCarrier).not.toHaveBeenCalled();
      await setAccess(f, {});
      await expect(run(f, { kind: "tab.snapshot" }, { actor: PA, leaseId,
        target: { hostId: "local", deviceId: f.peer().options.deviceId, guestId: mount.guestId } })).rejects.toMatchObject({ code: "identity_not_allowed" });
      expect(view.webContents.dead).toBe(false);
      await expect(f.ipc({ op: "open", tabKey, url })).resolves.toMatchObject({ engine: "native", guestId: mount.guestId });
      expect(view.webContents.loads).toEqual([url]);
    });
    it.runIf(process.platform === "win32")("unmount cancels a parked native open before the agent lease is confirmed", async () => {
      const f = await identitiesFixture(true, true);
      await f.ipc({ op: "nativeTabs", enabled: true, held: true });
      await setAccess(f, { assistants: "all" });
      const { intent, result } = await openAs(f, "default", PA);
      await f.ipc({ op: "open", tabKey: intent.tabKey, url: intent.url, identity: { pendingOpen: intent.requestId, carrier: "background" } });
      const view = f.contentView.addChildView.mock.lastCall![0];
      await until(() => f.events.some(event => event.tabKey === intent.tabKey && event.lease?.state === "pending"));
      await f.ipc({ op: "close", tabKey: intent.tabKey, unmount: true });
      await expect(result).rejects.toMatchObject({ code: "stale_request" });
      expect(view.webContents.dead).toBe(true);
      expect(f.contentView.removeChildView).toHaveBeenCalledWith(view);
    });
    it.runIf(process.platform === "win32").each(["identity removed", "guest crashed"])("parked native page and lease are retired when %s", async reason => {
      const f = await identitiesFixture(true, true);
      await f.ipc({ op: "nativeTabs", enabled: true, held: true });
      const identity = await identityIpc(f, { op: "create", name: "Work", color: "teal" });
      await setAccess(f, { assistants: "all" }, identity.id);
      const { intent, result } = await openAs(f, identity.id, PA);
      const mount = await f.ipc({ op: "open", tabKey: intent.tabKey, url: intent.url,
        identity: { pendingOpen: intent.requestId, carrier: "background" } }) as BrowserTabMount;
      const view = f.contentView.addChildView.mock.lastCall![0];
      await until(() => f.events.some(event => event.tabKey === intent.tabKey && event.lease?.state === "pending"));
      const leaseId = f.events.findLast(event => event.tabKey === intent.tabKey && event.lease)!.lease!.leaseId;
      await f.ipc({ op: "holdReady", tabKey: intent.tabKey, leaseId, held: true });
      await result;
      expect(mount.carrier).toBe("background");
      expect(view.webContents.setBackgroundThrottling).toHaveBeenCalledWith(false);
      if (reason === "identity removed") await identityIpc(f, { op: "remove", id: identity.id });
      else view.webContents.emit("render-process-gone", {}, { reason: "crashed" });
      await until(() => f.peer().revokeLease.mock.calls.some(([id]) => id === leaseId));
      expect(view.webContents.dead).toBe(true);
      expect(f.contentView.removeChildView).toHaveBeenCalledWith(view);
    });
    it("tabs.open refuses an owner identity the caller may not use, or a name that matches none, before any tab", async () => {
      const f = await identitiesFixture();
      await expect(run(f, { kind: "tabs.open", url: "http://localhost:26180/x", identity: "default" } as RelayCommand["operation"], { actor: PA }))
        .rejects.toMatchObject({ code: "identity_not_allowed" });
      await setAccess(f, { assistants: "all" });
      await expect(run(f, { kind: "tabs.open", url: "http://localhost:26180/x", identity: "default" } as RelayCommand["operation"]))
        .rejects.toMatchObject({ code: "identity_not_allowed" }); // a plain agent never
      await expect(run(f, { kind: "tabs.open", url: "http://localhost:26180/x", identity: "nobody" } as RelayCommand["operation"], { actor: PA }))
        .rejects.toMatchObject({ code: "identity_unknown" });
      expect(await f.list()).toEqual([]); expect(mocks.storageWrites).toEqual([]); expect(f.peer().grantLease).not.toHaveBeenCalled();
    });
    it("claims a closed identity's local URL in exactly one new own tab", async () => {
      const f = await identitiesFixture(), url = "http://localhost:26180/page";
      await setAccess(f, { assistants: "chosen", chosen: [] });
      const owner = await f.mount("owner-one", url);
      const request = command(f.peer(), { kind: "tabs.claim", reason: "read", urlHint: url }, { actor: PA, requestId: "claim-local" });
      const result = f.peer().options.execute(request, context().value); void result.catch(() => {});
      await until(() => f.events.some(event => event.kind === "agent-open"));
      const event = f.events.findLast(event => event.kind === "agent-open")!, intent = event.openIntent!;
      const opened = { result: await result, reserved: await f.ipc({ op: "open", tabKey: intent.tabKey, url: intent.url,
        identity: { pendingOpen: intent.requestId, agentOpened: true, carrier: "background" } }) as BrowserTabMount };
      expect(opened.reserved.carrier).toBe("background");
      expect(opened.result).toMatchObject({ kind: "tabs.claim", tab: { identity: { kind: "own" } } });
      expect(opened.reserved.partition).not.toBe(owner.reserved.partition);
      expect(await f.list()).toHaveLength(2);
      expect((await f.list()).find(tab => tab.tabKey === "owner-one")?.lease).toBeUndefined();
      expect(f.peer().grantLease).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ guestId: opened.reserved.guestId, source: { kind: "agent-claim", requestId: "claim-local" } }));
    });
    it("direct claim: main grants the matching owner tab (source agent-claim) before replying; nothing matching is no_matching_tab", async () => {
      const f = await identitiesFixture();
      await expect(run(f, { kind: "tabs.claim", reason: "read the page" } as RelayCommand["operation"])).rejects.toMatchObject({ code: "no_matching_tab" });
      expect(f.peer().grantLease).not.toHaveBeenCalled();
      const name = await setAccess(f, { assistants: "all" });
      const { reserved } = await f.mount("owner-one", "http://localhost:26180/");
      const claimed = run(f, { kind: "tabs.claim", reason: "read the page", urlHint: "http://localhost:26180/" } as RelayCommand["operation"], { actor: PA, requestId: "claim-one" });
      await until(() => f.events.some(event => event.tabKey === "owner-one" && event.lease?.state === "pending"));
      const leaseId = f.events.findLast(event => event.tabKey === "owner-one" && event.lease)!.lease!.leaseId;
      await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId, held: true });
      await expect(claimed).resolves.toEqual({ kind: "tabs.claim", tab: expect.objectContaining({ guestId: reserved.guestId, identity: { kind: "owner", name } }) });
      expect(f.peer().grantLease).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ guestId: reserved.guestId, cutexSessionId: "session-one", source: { kind: "agent-claim", requestId: "claim-one" } }));
      expect((await f.ipc({ op: "claimAudit" }))[0]).toMatchObject({ sessionId: "session-one", reason: "direct", origin: "http://localhost:26180" }); // newest first
      // A granted tab is no longer a candidate; a non-local hint is never opened for the agent.
      await expect(run(f, { kind: "tabs.claim", reason: "again", urlHint: "https://mail.example.com/" } as RelayCommand["operation"], { actor: PA })).rejects.toMatchObject({ code: "no_matching_tab" });
      expect(f.peer().grantLease).toHaveBeenCalledOnce();
    });

    // Audit 2026-12-01 P1: removing an agent from an identity's 「谁可以用」 ends the leases that list admitted, at once.
    async function claimedAs(f: ReturnType<typeof fixture>, actor: unknown = PA, { tabKey = "owner-one", url = "http://localhost:26180/", browserIdentityId }: { tabKey?: string; url?: string; browserIdentityId?: string } = {}) {
      const { reserved, guest } = await f.mount(tabKey, url, "local", { browserIdentityId });
      const claimed = run(f, { kind: "tabs.claim", reason: "read the page", urlHint: url } as RelayCommand["operation"], { actor: actor as RelayCommand["actor"] });
      await until(() => f.events.some(event => event.tabKey === tabKey && event.lease?.state === "pending"));
      const leaseId = f.events.findLast(event => event.tabKey === tabKey && event.lease)!.lease!.leaseId;
      await f.ipc({ op: "holdReady", tabKey, leaseId, held: true });
      await claimed;
      const target = { leaseId, target: { hostId: "local", deviceId: f.peer().options.deviceId, guestId: reserved.guestId } };
      vi.spyOn(InAppProvider.prototype, "snapshot").mockResolvedValue({ pageGeneration: (await f.list())[0]!.pageGeneration, snapshotId: 1, url, nodes: [], truncated: false } as any);
      return { leaseId, target, guest, snapshot: (overrides: Partial<RelayCommand> = {}) => run(f, { kind: "tab.snapshot" }, { ...target, actor: actor as RelayCommand["actor"], ...overrides }) };
    }
    it("removing an agent from the list revokes its claimed lease at once; its next command is identity_not_allowed", async () => {
      const f = await identitiesFixture();
      await setAccess(f, { assistants: "chosen", chosen: [{ hostId: "local", assistantId: "pa-one" }] });
      const c = await claimedAs(f);
      await expect(c.snapshot()).resolves.toMatchObject({ kind: "tab.snapshot" });
      expect(f.peer().revokeLease).not.toHaveBeenCalled();
      await setAccess(f, { assistants: "chosen", chosen: [] });
      await until(() => f.peer().revokeLease.mock.calls.some(([id]) => id === c.leaseId));
      await expect(c.snapshot()).rejects.toMatchObject({ code: "identity_not_allowed" });
      // The tab stays the owner's (open, no agent lease): nothing is closed.
      expect((await f.list()).map(t => t.tabKey)).toContain("owner-one");
      expect(f.events.findLast(event => event.tabKey === "owner-one")?.lease).toBeUndefined();
    });
    it("an access edit that still allows the agent keeps its lease working", async () => {
      const f = await identitiesFixture();
      await setAccess(f, { assistants: "all" });
      const c = await claimedAs(f);
      await setAccess(f, { assistants: "chosen", chosen: [{ hostId: "local", assistantId: "pa-one" }], directors: true });
      await flush();
      await expect(c.snapshot()).resolves.toMatchObject({ kind: "tab.snapshot" });
      expect(f.peer().revokeLease).not.toHaveBeenCalled();
    });
    it("dispatch re-checks the authenticated actor: a command from an actor the list does not allow is refused and revokes", async () => {
      const f = await identitiesFixture();
      await setAccess(f, { assistants: "all" });
      const c = await claimedAs(f);
      await expect(c.snapshot({ actor: { kind: "agent" } as RelayCommand["actor"] })).rejects.toMatchObject({ code: "identity_not_allowed" });
      expect(f.peer().revokeLease).toHaveBeenCalledWith(c.leaseId);
    });
    it("the owner's own hand-over is the owner's per-tab decision: an access edit does not revoke it", async () => {
      const f = await identitiesFixture();
      await setAccess(f, { assistants: "all" });
      await f.mount("owner-one", "http://localhost:26180/");
      const pending = await pendingOwnerGrant(f);
      await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
      await setAccess(f, {});
      await flush();
      expect(f.peer().revokeLease).not.toHaveBeenCalled();
    });

    describe("popup leases and identity access", () => {
      const chosen = [{ hostId: "local", assistantId: PA.assistantId }];
      const expanded = [...chosen, { hostId: "local", assistantId: "pa-other" }];
      const childUrl = "http://localhost:26180/child";
      async function popupFixture() {
        const f = fixture(["local"], true, {}, false);
        f.connections.get("local")!.daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", IDS, "browser-popup-grant"] });
        await f.enable();
        return f;
      }
      async function mountPopup(f: ReturnType<typeof fixture>, guest: ContentsMock, url = childUrl) {
        const open = guest.setWindowOpenHandler.mock.calls[0]![0] as (details: { url: string }) => { action: string };
        const acting = vi.spyOn(InAppProvider.prototype, "agentInput").mockReturnValue(true);
        try { expect(open({ url })).toEqual({ action: "deny" }); } finally { acting.mockRestore(); }
        const event = f.events.findLast(event => event.kind === "new-tab")!;
        expect(event).toMatchObject({ newTabAgent: true, newTabGranted: true });
        const mounted = await f.mount(event.newTabKey!, event.newTabUrl!);
        return { event, ...mounted };
      }
      async function pendingPopup(f: ReturnType<typeof fixture>, opener: { guest: ContentsMock; leaseId: string }) {
        const { reserved, guest } = await mountPopup(f, opener.guest);
        expect(f.peer().grantLease).toHaveBeenLastCalledWith(expect.objectContaining({
          guestId: reserved.guestId, source: { kind: "popup", openerLeaseId: opener.leaseId },
        }));
        const tabKey = reserved.tabKey;
        const current = async () => (await f.list()).find(tab => tab.tabKey === tabKey);
        const row = await current();
        expect(row?.lease?.state).toBe("pending");
        const leaseId = row!.lease!.leaseId;
        return { tabKey, leaseId, guest, current,
          wasActive: () => f.events.some(event => event.tabKey === tabKey && event.lease?.leaseId === leaseId && event.lease.state === "active"),
          hold: () => f.ipc({ op: "holdReady", tabKey, leaseId, held: true }),
          snapshot: () => run(f, { kind: "tab.snapshot" }, { actor: PA, leaseId,
            target: { hostId: "local", deviceId: f.peer().options.deviceId, guestId: reserved.guestId } }),
        };
      }
      async function claimWithPendingPopup() {
        const f = await popupFixture();
        await setAccess(f, { assistants: "chosen", chosen });
        const opener = await claimedAs(f);
        return { f, opener, popup: await pendingPopup(f, opener) };
      }
      async function openInOwnerIdentityWithPopup() {
        const f = await popupFixture();
        await setAccess(f, { assistants: "chosen", chosen });
        const open = await openAs(f, "default", PA, undefined, true);
        const { guest, reserved } = await completeOpen(f, open, { pendingOpen: open.intent.requestId });
        const tabKey = reserved.tabKey;
        const opener = (await f.list()).find(tab => tab.tabKey === tabKey)!.lease!;
        expect(opener.state).toBe("active");
        return { f, tabKey, opener, popup: await pendingPopup(f, { guest, leaseId: opener.leaseId }) };
      }
      function delayActivation(f: ReturnType<typeof fixture>) {
        const reply = deferred<void>();
        const activate = f.peer().activateLease.getMockImplementation()!;
        f.peer().activateLease.mockImplementationOnce(async id => {
          const active = await activate(id);
          await reply.promise;
          return active;
        });
        return reply;
      }
      async function handOver(f: ReturnType<typeof fixture>, tabKey = "owner-one") {
        const pending = await pendingOwnerGrant(f, tabKey);
        await f.ipc({ op: "holdReady", tabKey, leaseId: pending.leaseId, held: true });
        await pending.grant;
        return pending.leaseId;
      }
      async function expectRevokedPopup(f: ReturnType<typeof fixture>, popup: Awaited<ReturnType<typeof pendingPopup>>, code: string) {
        expect(f.peer().revokeLease).toHaveBeenCalledWith(popup.leaseId);
        const row = await popup.current();
        expect(row).toMatchObject({ pool: "owner", status: "attached" });
        expect(row?.lease).toBeUndefined();
        await expect(popup.snapshot()).rejects.toMatchObject({ code });
      }
      it("revokes a holding popup immediately when the assistant loses access", async () => {
        const { f, popup } = await claimWithPendingPopup();
        await setAccess(f, { assistants: "chosen", chosen: [] });
        await expectRevokedPopup(f, popup, "identity_not_allowed");
        await expect(popup.hold()).rejects.toMatchObject({ code: "lease_revoked" });
        expect(f.peer().activateLease).not.toHaveBeenCalledWith(popup.leaseId);
        expect(popup.wasActive()).toBe(false);
      });
      it("discards an activation already in flight when the assistant loses access", async () => {
        const { f, popup } = await claimWithPendingPopup();
        const reply = delayActivation(f);
        const held = expect(popup.hold()).rejects.toMatchObject({ code: "lease_revoked" });
        await until(() => f.peer().activateLease.mock.calls.some(([id]) => id === popup.leaseId));
        const providerSnapshot = vi.mocked(InAppProvider.prototype.snapshot);
        providerSnapshot.mockClear();
        const snapshot = expect(popup.snapshot()).rejects.toMatchObject({ code: "identity_not_allowed" });
        await setAccess(f, { assistants: "chosen", chosen: [] });
        await expectRevokedPopup(f, popup, "identity_not_allowed");
        reply.resolve();
        await held;
        await snapshot;
        expect(providerSnapshot).not.toHaveBeenCalled();
        expect(popup.wasActive()).toBe(false);
        await expectRevokedPopup(f, popup, "identity_not_allowed");
      });
      it("revokes an active popup when the assistant loses access", async () => {
        const { f, popup } = await claimWithPendingPopup();
        await popup.hold();
        await expect(popup.snapshot()).resolves.toMatchObject({ kind: "tab.snapshot" });
        await setAccess(f, { assistants: "chosen", chosen: [] });
        expect(f.peer().revokeLease).toHaveBeenCalledWith(popup.leaseId);
        await expect(popup.snapshot()).rejects.toMatchObject({ code: "identity_not_allowed" });
        expect((await popup.current())?.lease).toBeUndefined();
      });
      it("keeps a pending popup when an access edit still allows its assistant", async () => {
        const { f, popup } = await claimWithPendingPopup();
        await setAccess(f, { assistants: "chosen", chosen: expanded });
        await popup.hold();
        expect((await popup.current())?.lease?.state).toBe("active");
        await expect(popup.snapshot()).resolves.toMatchObject({ kind: "tab.snapshot" });
        expect(f.peer().revokeLease).not.toHaveBeenCalled();
      });
      it("restored access allows a fresh claim and leaves the revoked popup lease ended", async () => {
        const { f, popup } = await claimWithPendingPopup();
        await setAccess(f, { assistants: "chosen", chosen: [] });
        await setAccess(f, { assistants: "chosen", chosen });
        await expect(popup.hold()).rejects.toMatchObject({ code: "lease_revoked" });
        await expect(popup.snapshot()).rejects.toMatchObject({ code: "identity_not_allowed" });
        expect(f.peer().revokeLease).toHaveBeenCalledWith(popup.leaseId);
        const claim = run(f, { kind: "tabs.claim", reason: "read", urlHint: childUrl } as RelayCommand["operation"], { actor: PA });
        void claim.catch(() => {});
        await until(() => f.events.some(event => event.tabKey === popup.tabKey && event.lease?.state === "pending" && event.lease.leaseId !== popup.leaseId));
        const leaseId = (await popup.current())!.lease!.leaseId;
        await f.ipc({ op: "holdReady", tabKey: popup.tabKey, leaseId, held: true });
        await expect(claim).resolves.toMatchObject({ kind: "tabs.claim" });
        await setAccess(f, { assistants: "chosen", chosen: expanded });
        expect((await popup.current())?.lease).toMatchObject({ leaseId, state: "active" });
        await expect(popup.snapshot()).rejects.toMatchObject({ code: "identity_not_allowed" });
      });
      it("refuses a pending popup after the opener is released", async () => {
        const { f, opener, popup } = await claimWithPendingPopup();
        await expect(run(f, { kind: "tab.release" }, { ...opener.target, actor: PA })).resolves.toMatchObject({ kind: "tab.release" });
        await expect(popup.hold()).rejects.toBeDefined();
        await expectRevokedPopup(f, popup, "lease_revoked");
        expect(f.peer().activateLease).not.toHaveBeenCalledWith(popup.leaseId);
        expect(popup.wasActive()).toBe(false);
      });
      it("refuses the in-flight activation of a popup after its claimed opener ends", async () => {
        const { f, opener, popup } = await claimWithPendingPopup();
        const reply = delayActivation(f);
        const held = expect(popup.hold()).rejects.toMatchObject({ code: "lease_revoked" });
        await until(() => f.peer().activateLease.mock.calls.some(([id]) => id === popup.leaseId));
        await f.ipc({ op: "close", tabKey: "owner-one" });
        expect(f.peer().revokeLease).toHaveBeenCalledWith(opener.leaseId);
        reply.resolve();
        await held;
        expect(popup.wasActive()).toBe(false);
        await expectRevokedPopup(f, popup, "lease_revoked");
      });
      it.each(["release", "close"])("keeps an active popup when its claimed opener ends by %s", async action => {
        const { f, opener, popup } = await claimWithPendingPopup();
        await popup.hold();
        expect((await popup.current())?.lease?.state).toBe("active");
        if (action === "release") await run(f, { kind: "tab.release" }, { ...opener.target, actor: PA });
        else await f.ipc({ op: "close", tabKey: "owner-one" });
        expect(f.peer().revokeLease).toHaveBeenCalledWith(opener.leaseId);
        expect(f.peer().revokeLease).not.toHaveBeenCalledWith(popup.leaseId);
        expect((await popup.current())?.lease).toMatchObject({ leaseId: popup.leaseId, state: "active" });
        await expect(popup.snapshot()).resolves.toMatchObject({ kind: "tab.snapshot" });
      });
      it("keeps the active popup of an assistant-opened owner tab until its own access is lost", async () => {
        const { f, tabKey, opener, popup } = await openInOwnerIdentityWithPopup();
        await popup.hold();
        const row = (await popup.current())!;
        vi.spyOn(InAppProvider.prototype, "snapshot").mockResolvedValue({ pageGeneration: row.pageGeneration, snapshotId: 1, url: childUrl, nodes: [], truncated: false } as any);
        await f.ipc({ op: "close", tabKey });
        expect(f.peer().revokeLease).toHaveBeenCalledWith(opener.leaseId);
        expect(f.peer().revokeLease).not.toHaveBeenCalledWith(popup.leaseId);
        await expect(popup.snapshot()).resolves.toMatchObject({ kind: "tab.snapshot" });
        await setAccess(f, { assistants: "chosen", chosen: [] });
        await expectRevokedPopup(f, popup, "identity_not_allowed");
      });
      it("revokes a holding popup that inherited access from an assistant-opened owner tab", async () => {
        const { f, opener, popup } = await openInOwnerIdentityWithPopup();
        await setAccess(f, { assistants: "chosen", chosen: [] });
        expect(f.peer().revokeLease).toHaveBeenCalledWith(opener.leaseId);
        await expectRevokedPopup(f, popup, "identity_not_allowed");
        await expect(popup.hold()).rejects.toMatchObject({ code: "lease_revoked" });
        expect(popup.wasActive()).toBe(false);
      });
      it("refuses the default identity at grant time when a site lock sends a popup outside", async () => {
        vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
        const classify = vi.spyOn(BrowserLanTargets.prototype, "classify").mockResolvedValue(null);
        const url = "https://chatgpt.com/", outside = "https://example.test/child";
        const startProxy = mocks.startProxy.getMockImplementation()!;
        mocks.startProxy.mockImplementation(async (...args) => ({
          ...await startProxy(...args), isPublicBrowserUrl: (value: string) => value === url || value === outside,
        }));
        try {
          const f = await popupFixture();
          const work = await identityIpc(f, { op: "create", name: "Work", color: "teal" });
          await setAccess(f, { assistants: "chosen", chosen }, work.id);
          const tabKey = "10000000-0000-4000-8000-000000000001";
          const opener = await claimedAs(f, PA, { tabKey, url, browserIdentityId: work.id });
          // A fresh site-locked tab cannot be claimed. Set the lock on an already-mounted fixture tab.
          await expect(f.ipc({ op: "open", tabKey, url, identity: { siteLock: "chatgpt" } })).rejects.toMatchObject({ code: "busy" });
          const { event, reserved } = await mountPopup(f, opener.guest, outside);
          expect(event.newTabOutside).toBe(true);
          expect(reserved).toMatchObject({ pool: "owner", browserIdentityId: "default" });
          expect(f.peer().grantLease).toHaveBeenCalledOnce();
          const row = (await f.list()).find(tab => tab.tabKey === reserved.tabKey);
          expect(row).toMatchObject({ pool: "owner", status: "attached" });
          expect(row?.lease).toBeUndefined();
        } finally { classify.mockRestore(); }
      });
      it("keeps the popup of an explicit owner hand-over outside identity access revocation", async () => {
        const f = await popupFixture();
        await setAccess(f, { assistants: "chosen", chosen });
        const { guest } = await f.mount();
        const leaseId = await handOver(f);
        const popup = await pendingPopup(f, { guest, leaseId });
        await setAccess(f, { assistants: "chosen", chosen: [] });
        await popup.hold();
        expect((await popup.current())?.lease?.state).toBe("active");
        expect(f.peer().revokeLease).not.toHaveBeenCalled();
      });
      it.each(["takeback", "close"])("returns an active popup to the owner when the opener hand-over ends by %s", async action => {
        const f = await popupFixture();
        const { guest } = await f.mount();
        const leaseId = await handOver(f);
        const popup = await pendingPopup(f, { guest, leaseId });
        await popup.hold();
        expect((await popup.current())?.lease?.state).toBe("active");
        if (action === "takeback") await f.ipc({ op: "releaseLease", tabKey: "owner-one", leaseId });
        else await f.ipc({ op: "close", tabKey: "owner-one" });
        expect(f.peer().revokeLease).toHaveBeenCalledWith(leaseId);
        expect((await f.list()).find(tab => tab.tabKey === "owner-one")?.lease).toBeUndefined();
        await expectRevokedPopup(f, popup, "lease_revoked");
      });
      it("revokes nested active and holding popups when the original hand-over ends", async () => {
        const f = await popupFixture();
        const { guest } = await f.mount();
        const leaseId = await handOver(f);
        const child = await pendingPopup(f, { guest, leaseId });
        await child.hold();
        const grandchild = await pendingPopup(f, child);
        await grandchild.hold();
        const holding = await pendingPopup(f, grandchild);
        await f.ipc({ op: "releaseLease", tabKey: "owner-one", leaseId });
        for (const popup of [child, grandchild, holding]) await expectRevokedPopup(f, popup, "lease_revoked");
        await expect(holding.hold()).rejects.toMatchObject({ code: "lease_revoked" });
        expect(f.peer().activateLease).not.toHaveBeenCalledWith(holding.leaseId);
        expect(holding.wasActive()).toBe(false);
      });
      it("discards the late activation reply of a popup after the owner takes back its opener", async () => {
        const f = await popupFixture();
        const { guest } = await f.mount();
        const leaseId = await handOver(f);
        const popup = await pendingPopup(f, { guest, leaseId });
        const reply = delayActivation(f);
        const held = expect(popup.hold()).rejects.toMatchObject({ code: "lease_revoked" });
        await until(() => f.peer().activateLease.mock.calls.some(([id]) => id === popup.leaseId));
        await f.ipc({ op: "releaseLease", tabKey: "owner-one", leaseId });
        reply.resolve();
        await held;
        expect(popup.wasActive()).toBe(false);
        await expectRevokedPopup(f, popup, "lease_revoked");
      });
      it("preserves a fresh hand-over on a former popup and an independent lease", async () => {
        const f = await popupFixture();
        const { guest } = await f.mount();
        const leaseId = await handOver(f);
        const popup = await pendingPopup(f, { guest, leaseId });
        await popup.hold();
        await f.ipc({ op: "releaseLease", tabKey: popup.tabKey, leaseId: popup.leaseId });
        const newLeaseId = await handOver(f, popup.tabKey);
        await f.mount("owner-other");
        const otherLeaseId = await handOver(f, "owner-other");
        await f.ipc({ op: "releaseLease", tabKey: "owner-one", leaseId });
        expect(f.peer().revokeLease).not.toHaveBeenCalledWith(newLeaseId);
        expect(f.peer().revokeLease).not.toHaveBeenCalledWith(otherLeaseId);
        expect((await popup.current())?.lease).toMatchObject({ leaseId: newLeaseId, state: "active" });
        expect((await f.list()).find(tab => tab.tabKey === "owner-other")?.lease).toMatchObject({ leaseId: otherLeaseId, state: "active" });
        await expect(popup.snapshot()).rejects.toMatchObject({ code: "lease_revoked" });
      });
    });

    describe("send confirmation", () => {
      const SEND = { tag: "button", type: "submit", role: "button", name: "Send", editable: false, formOwner: true, formHasSubmit: true, formTextFields: 1 };
      const OTHER = { tag: "div", type: null, role: null, name: "Next", editable: false, formOwner: false, formHasSubmit: false, formTextFields: 0 };
      async function grantedOwnerTab(target: typeof SEND | typeof OTHER = SEND, background = false, edits = false) {
        const f = await identitiesFixture(true, false, edits);
        const { guest, reserved } = await f.mount("owner-one", "http://localhost:26180/");
        const pending = await pendingOwnerGrant(f);
        await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
        if (background) await f.ipc({ op: "toBackground", tabKey: "owner-one" });
        const pageGeneration = (await f.list())[0]!.pageGeneration;
        const spies: { mockRestore(): void }[] = [
          vi.spyOn(InAppProvider.prototype, "snapshot").mockResolvedValue({ pageGeneration, snapshotId: 1, url: "http://localhost:26180/", nodes: [{ ref: "send-ref", role: "button", name: "Send" }, { ref: "wrapper", role: "generic", name: "" }], truncated: false } as any),
          vi.spyOn(InAppProvider.prototype, "describeCommit").mockResolvedValue(target as any),
        ];
        const action = vi.spyOn(InAppProvider.prototype, "action").mockResolvedValue({ status: "dispatched", pageGeneration } as any); spies.push(action);
        cleanups.push(() => { for (const spy of spies) spy.mockRestore(); });
        const target_ = { leaseId: pending.leaseId, target: { hostId: "local", deviceId: f.peer().options.deviceId, guestId: reserved.guestId } };
        await run(f, { kind: "tab.snapshot" }, target_);
        const click = (ctx = context(), ref = "send-ref") => run(f, { kind: "tab.act", action: { kind: "click", ref } }, target_, ctx);
        const gesture = () => f.owner.emit("before-mouse-event", {}, { type: "mouseUp", button: "left" });
        const edit = (space: boolean) => run(f, { kind: "tab.act", action: space
          ? { kind: "press", key: "Space", ref: "send-ref" } : { kind: "dblclick", ref: "send-ref" } }, target_);
        const pressDelete = (ref = "wrapper") => run(f, { kind: "tab.act", action: { kind: "press", key: "Delete", ref } }, target_);
        return { ...f, guest, reserved, action, click, gesture, edit, pressDelete };
      }
      const cards = (f: ReturnType<typeof fixture>) => f.ipc({ op: "sendConfirms" }) as Promise<any[]>;
      it.each([false, null])("blocks Delete on an owner's row before focus (editable=%s)", async editable => {
        const f = await grantedOwnerTab(OTHER, false, true);
        const describe = vi.mocked(InAppProvider.prototype.describeCommit);
        describe.mockResolvedValue({ ...OTHER, name: "Message", role: "row", editable });
        await expect(f.pressDelete("unreturned")).rejects.toMatchObject({ code: "stale_ref" });
        expect(describe).not.toHaveBeenCalled();
        await expect(f.pressDelete()).rejects.toMatchObject({ code: "not_actionable", reason: "not_editable" });
        expect(describe).toHaveBeenCalledWith(f.reserved.guestId, { kind: "press", key: "Delete", ref: "wrapper" },
          expect.objectContaining({ editActions: true }));
        expect(f.action).not.toHaveBeenCalled();
        expect(await cards(f)).toHaveLength(0);
      });
      it("keeps Delete available in an owner's editor and checks the same ref again on the next command", async () => {
        const f = await grantedOwnerTab(OTHER, false, true);
        vi.mocked(InAppProvider.prototype.describeCommit).mockResolvedValueOnce({
          ...OTHER, tag: "input", type: "text", role: "textbox", name: "Draft", editable: true,
        });
        await expect(f.pressDelete()).resolves.toMatchObject({ kind: "tab.act" });
        await expect(f.pressDelete()).rejects.toMatchObject({ code: "not_actionable", reason: "not_editable" });
        expect(f.action).toHaveBeenCalledOnce();
        expect(f.action).toHaveBeenCalledWith(f.reserved.guestId, { kind: "press", key: "Delete", ref: "wrapper" },
          expect.objectContaining({ editActions: true, checkInput: expect.any(Function) }));
        expect(await cards(f)).toHaveLength(0);
      });
      it.each([true, false])("binds a new activation to its own card and rechecks before dispatch (Space=%s)", async space => {
        const f = await grantedOwnerTab(SEND, false, true);
        expect(f.peer().options.capabilities?.()).toContain("browser-edit-actions-v1");
        const acting = f.edit(space);
        await until(() => f.events.some(event => event.kind === "send-confirm"));
        const [card] = await cards(f);
        expect(card).toMatchObject({ action: space ? "press" : "dblclick", label: "Send", ...(space && { key: "Space" }) });
        expect(f.action).not.toHaveBeenCalled();
        f.gesture();
        await f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: true });
        await expect(acting).resolves.toMatchObject({ kind: "tab.act" });
        expect(f.action).toHaveBeenCalledOnce();
        const control = f.action.mock.calls[0]![2]!;
        expect(control.editActions).toBe(true);
        expect(control.verifyClick!(SEND)).toBe(true);
        expect(control.verifyClick!({ ...SEND, name: "Send to Bob" })).toBe(false);
        expect(control.verifyClick!({ ...SEND, backendNodeId: 42 })).toBe(false);
      });
      it.each([[true, false], [false, true], [false, false]])("requires both host=%s and registration=%s before a new activation", async (host, registered) => {
        const f = await grantedOwnerTab(SEND, false, host);
        expect(f.peer().options.capabilities?.().includes("browser-edit-actions-v1")).toBe(host);
        f.peer().negotiated.mockReturnValue(registered);
        for (const space of [false, true]) await expect(f.edit(space)).rejects.toMatchObject({ code: "unsupported_operation" });
        expect(await cards(f)).toHaveLength(0);
        expect(f.action).not.toHaveBeenCalled();
      });
      it("keeps the refused region across click, double-click and Space", async () => {
        const f = await grantedOwnerTab(SEND, false, true);
        const box: [number, number, number, number] = [1, 2, 101, 32];
        for (const [i, kind] of ["click", "dblclick", "press"].entries()) {
          vi.mocked(InAppProvider.prototype.describeCommit).mockResolvedValue({ ...(i ? OTHER : SEND), box });
          const acting = i ? f.edit(kind === "press") : f.click();
          const denied = expect(acting).rejects.toMatchObject({ code: "approval_denied" });
          await until(() => f.events.filter(e => e.kind === "send-confirm").length === i + 1);
          const [card] = await cards(f);
          expect(card.action).toBe(kind);
          await f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: false });
          await denied;
        }
        expect(f.action).not.toHaveBeenCalled();
      });
      it("holds a recognised send in an identity with 发送/提交前问我; allow needs the owner's native gesture", async () => {
        const f = await grantedOwnerTab();
        const acting = f.click(); void acting.catch(() => {});
        await until(() => f.events.some(event => event.kind === "send-confirm"));
        const [card] = await cards(f);
        expect(card).toMatchObject({ tabKey: "owner-one", sessionId: "session-one", identityId: "default", action: "click", label: "Send" });
        expect(f.events.find(event => event.kind === "send-confirm")?.sendConfirm).toMatchObject({ confirmId: card.confirmId });
        expect(f.action).not.toHaveBeenCalled();
        await expect(f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: true })).rejects.toMatchObject({ code: "permission_denied", message: "owner_gesture_required" });
        f.owner.emit("before-input-event", {}, { type: "keyDown", key: "x" });
        await expect(f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: true })).rejects.toMatchObject({ code: "permission_denied" });
        expect(f.action).not.toHaveBeenCalled();
        f.gesture();
        await f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: true });
        await expect(acting).resolves.toMatchObject({ kind: "tab.act" });
        expect(f.action).toHaveBeenCalledOnce();
        expect(f.events.find(event => event.kind === "send-confirm-ended")?.sendConfirm).toMatchObject({ confirmId: card.confirmId, outcome: "allowed" });
        expect(await cards(f)).toEqual([]);
      });
      function registeredDesk() {
        const desk = new ContentsMock(new SessionMock());
        const deskWindow = Object.assign(new EventEmitter(), { webContents: desk, isDestroyed: () => desk.dead, isVisible: () => true, isMinimized: () => false });
        expect(addBrowserWindow(deskWindow as unknown as BrowserWindow)).toBe(true);
        return desk;
      }
      it("only the desk currently displaying the tab can approve its pending send", async () => {
        const f = await grantedOwnerTab();
        const desk = registeredDesk();
        const acting = f.click(); void acting.catch(() => {});
        await until(() => f.events.some(event => event.kind === "send-confirm"));
        const [card] = await cards(f);
        f.guest.hostWebContents = desk;
        const approve = () => f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: true });
        f.gesture();
        await expect(approve()).rejects.toMatchObject({ message: "owner_gesture_required" });
        desk.emit("before-mouse-event", {}, { type: "mouseUp", button: "left" });
        await approve();
        await expect(acting).resolves.toMatchObject({ kind: "tab.act" });
        expect(f.action).toHaveBeenCalledOnce();
        desk.close();
      });
      it("a carried owner tab accepts the card from a live registered desk, not a closed one", async () => {
        const f = await grantedOwnerTab(SEND, true);
        expect((await f.list())[0]).toMatchObject({ carrier: "background", pool: "owner" });
        const acting = f.click(); void acting.catch(() => {});
        await until(() => f.events.some(event => event.kind === "send-confirm"));
        const [card] = await cards(f);
        const approve = () => f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: true });
        const closed = registeredDesk();
        closed.emit("before-mouse-event", {}, { type: "mouseUp", button: "left" });
        closed.close();
        await expect(approve()).rejects.toMatchObject({ message: "owner_gesture_required" });
        const desk = registeredDesk();
        await expect(approve()).rejects.toMatchObject({ message: "owner_gesture_required" });
        desk.emit("before-mouse-event", {}, { type: "mouseUp", button: "left" });
        await approve();
        await expect(acting).resolves.toMatchObject({ kind: "tab.act" });
        await expect(approve()).rejects.toMatchObject({ code: "stale_request" });
        expect(f.action).toHaveBeenCalledOnce();
        desk.close();
      });
      it("a refusal holds a replacement ref on the same region even after its label changes", async () => {
        const f = await grantedOwnerTab();
        const box: [number, number, number, number] = [1, 2, 101, 32];
        vi.mocked(InAppProvider.prototype.describeCommit).mockResolvedValue({ ...SEND, box });
        for (const ref of ["send-ref", "wrapper"]) {
          const acting = f.click(context(), ref); void acting.catch(() => {});
          await until(() => f.events.filter(event => event.kind === "send-confirm").length === (ref === "wrapper" ? 2 : 1));
          const [card] = await cards(f);
          await f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: false });
          await expect(acting).rejects.toMatchObject({ code: "approval_denied" });
          vi.mocked(InAppProvider.prototype.describeCommit).mockResolvedValue({ ...OTHER, box });
        }
        expect(f.action).not.toHaveBeenCalled();
      });
      it("a refusal is approval_denied and nothing runs", async () => {
        const f = await grantedOwnerTab();
        const acting = f.click(); void acting.catch(() => {});
        await until(() => f.events.some(event => event.kind === "send-confirm"));
        const [card] = await cards(f);
        await f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: false }); // no gesture needed to refuse
        await expect(acting).rejects.toMatchObject({ code: "approval_denied" });
        expect(f.action).not.toHaveBeenCalled(); expect(await cards(f)).toEqual([]);
      });
      it("unanswered before the deadline is approval_required; the card stays and its allow lets the identical retry through once", async () => {
        const f = await grantedOwnerTab();
        const controller = new AbortController(), deadline = Date.now() + 1_200;
        const short = { controller, value: { signal: controller.signal, deadline, remainingMs: () => Math.max(0, deadline - Date.now()), stage: vi.fn() } as RelayExecutionContext };
        await expect(f.click(short)).rejects.toMatchObject({ code: "approval_required" });
        expect(f.action).not.toHaveBeenCalled();
        const [card] = await cards(f);
        f.gesture(); await f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: true });
        await expect(f.click()).resolves.toMatchObject({ kind: "tab.act" });
        expect(f.action).toHaveBeenCalledOnce();
        expect(f.events.filter(event => event.kind === "send-confirm")).toHaveLength(1);
        // One-shot: the next identical send asks again.
        const again = f.click(); void again.catch(() => {});
        await until(() => f.events.filter(event => event.kind === "send-confirm").length === 2);
      });
      it.each([false, true])("replaces a retained card if the price changed (already allowed: %s)", async alreadyAllowed => {
        const f = await grantedOwnerTab();
        const price = { ...SEND, backendNodeId: 42, name: "支付 ¥10" };
        vi.mocked(InAppProvider.prototype.describeCommit).mockResolvedValue(price);
        const controller = new AbortController(), deadline = Date.now() + 1_200;
        const short = { controller, value: { signal: controller.signal, deadline, remainingMs: () => Math.max(0, deadline - Date.now()), stage: vi.fn() } as RelayExecutionContext };
        await expect(f.click(short)).rejects.toMatchObject({ code: "approval_required" });
        const [old] = await cards(f);
        if (alreadyAllowed) {
          f.gesture();
          await f.ipc({ op: "sendConfirmAnswer", confirmId: old.confirmId, allow: true });
        }
        vi.mocked(InAppProvider.prototype.describeCommit).mockResolvedValue({ ...price, name: "支付 ¥1000" });
        const retry = f.click(); void retry.catch(() => {});
        await until(() => f.events.filter(event => event.kind === "send-confirm").length === 2);
        const [current] = await cards(f);
        expect(current.label).toBe("支付 ¥1000");
        expect(current.confirmId).not.toBe(old.confirmId);
        await expect(f.ipc({ op: "sendConfirmAnswer", confirmId: old.confirmId, allow: true })).rejects.toMatchObject({ code: "stale_request" });
        await f.ipc({ op: "sendConfirmAnswer", confirmId: current.confirmId, allow: false });
        await expect(retry).rejects.toMatchObject({ code: "approval_denied" });
        expect(f.action).not.toHaveBeenCalled();
      });
      it("checks the entire approved label and node again at dispatch", async () => {
        const f = await grantedOwnerTab();
        const target = { ...SEND, backendNodeId: 42, name: "发送 (59)" };
        vi.mocked(InAppProvider.prototype.describeCommit).mockResolvedValue(target);
        const acting = f.click();
        await until(() => f.events.some(event => event.kind === "send-confirm"));
        const [card] = await cards(f);
        f.gesture();
        await f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: true });
        await acting;
        const verify = f.action.mock.calls[0]![2]!.verifyClick!;
        expect(verify({ ...target })).toBe(true);
        expect(verify({ ...target, name: "发送 (58)" })).toBe(false);
        expect(verify({ ...target, name: "发送给 Bob (57)" })).toBe(false);
        expect(verify({ ...target, name: "删除" })).toBe(false);
        expect(verify({ ...target, backendNodeId: 43 })).toBe(false);
      });
      it("reclassifies ordinary clicks instead of comparing a changing label", async () => {
        const f = await grantedOwnerTab(OTHER);
        await f.click();
        const verify = f.action.mock.calls[0]![2]!.verifyClick!;
        expect(verify({ ...OTHER, name: "Play 0:13" })).toBe(true);
        expect(verify({ ...OTHER, ancestors: [SEND] })).toBe(false);
        expect(verify({ ...OTHER, tag: null })).toBe(false);
      });
      it.each([
        ["Send", "Delete account"],
        ["确认预约 14:30", "确认预约 09:30"],
        ["删除订单 (100245)", "删除订单 (100201)"],
        ["支付 (100)", "支付 (10)"],
        ["购买 (30)", "购买 (3)"],
        ["发送 (59)", "发送 (58)"],
      ])("asks again on the same node when its label changes from %s to %s", async (before, after) => {
        const f = await grantedOwnerTab();
        const target = { ...SEND, backendNodeId: 42, name: before };
        vi.mocked(InAppProvider.prototype.describeCommit).mockResolvedValue(target);
        const acting = f.click(); void acting.catch(() => {});
        await until(() => f.events.some(event => event.kind === "send-confirm"));
        const [card] = await cards(f);
        expect(card.label).toBe(before);
        vi.mocked(InAppProvider.prototype.describeCommit).mockResolvedValue({ ...target, name: after });
        f.gesture(); await f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: true });
        await until(() => f.events.filter(event => event.kind === "send-confirm").length === 2);
        expect(f.events.filter(event => event.kind === "send-confirm")[1]!.sendConfirm).toMatchObject({ label: after });
        expect(f.action).not.toHaveBeenCalled();
        const [second] = await cards(f);
        expect(second.confirmId).not.toBe(card.confirmId);
        await f.ipc({ op: "sendConfirmAnswer", confirmId: second.confirmId, allow: false });
        await expect(acting).rejects.toMatchObject({ code: "approval_denied" });
        expect(f.action).not.toHaveBeenCalled();
      });
      it("an allow kept for the retry expires when the page navigated meanwhile; the retry asks again", async () => {
        const f = await grantedOwnerTab();
        const controller = new AbortController(), deadline = Date.now() + 1_200;
        const short = { controller, value: { signal: controller.signal, deadline, remainingMs: () => Math.max(0, deadline - Date.now()), stage: vi.fn() } as RelayExecutionContext };
        await expect(f.click(short)).rejects.toMatchObject({ code: "approval_required" });
        const [card] = await cards(f);
        f.gesture(); await f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: true });
        // Another origin now (the ref and page generation the agent holds are unchanged).
        (f.guest as unknown as { url: string }).url = "http://localhost:26181/other";
        const retry = f.click(); void retry.catch(() => {});
        await until(() => f.events.filter(event => event.kind === "send-confirm").length === 2);
        expect(f.events.findLast(event => event.kind === "send-confirm-ended" && event.sendConfirm?.confirmId === card.confirmId)?.sendConfirm).toMatchObject({ outcome: "expired" });
        expect(f.action).not.toHaveBeenCalled();
      });
      it("an unheld action followed within 2 s by a page write is recorded (never blocked); reads are not", async () => {
        const f = await grantedOwnerTab(OTHER);
        await expect(f.click()).resolves.toMatchObject({ kind: "tab.act" });
        expect(f.events.some(event => event.kind === "send-confirm")).toBe(false);
        const ownerSession = mocks.sessions.get("persist:browser-local") as SessionMock;
        const before = ownerSession.webRequest.onBeforeRequest.mock.calls.at(-1)![1] as (details: unknown, done: (value: { cancel?: boolean }) => void) => void;
        const request = (method: string, url: string) => { let cancel: boolean | undefined; before({ id: ++sequence, webContentsId: f.guest.id, url, method, resourceType: "xhr", initiatorOrigin: "http://localhost:26180" }, value => { cancel = value.cancel; }); return cancel; };
        expect(request("GET", "http://localhost:26180/api/read")).not.toBe(true);
        expect(request("POST", "http://localhost:26180/api/send?token=private")).not.toBe(true);
        expect(await f.ipc({ op: "sendAudit" })).toEqual([expect.objectContaining({ sessionId: "session-one", origin: "http://localhost:26180", path: "/api/send", method: "POST" })]);
        expect(JSON.stringify(await f.ipc({ op: "sendAudit" }))).not.toContain("private");
      });
    });
  });
}
