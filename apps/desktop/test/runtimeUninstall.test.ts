// 0.3.0 plan batch C, 「装完可撤销」 (cutex runtime-setup-uninstall-v1, docs/contracts/runtime-setup-v1.md 「Uninstall」):
// the refusal details main reads, the operation's freed bytes, when 开始使用 offers 撤销安装 (this desktop's receipt,
// still the selected only version, never Native), the receipts themselves, and main's route with only its two fields.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ clients: [] as any[], reply: null as unknown, fail: null as unknown }));
vi.mock("electron", () => ({ BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] }, dialog: {}, shell: {} }));
vi.mock("@cutex-desktop/cutex-client", async (orig) => {
  const real = await orig<Record<string, unknown>>();
  class CutexApiError extends Error {
    constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
  }
  return {
    ...real,
    CutexClient: class {
      request = vi.fn(async () => {
        if (fixture.fail) throw fixture.fail;
        return fixture.reply;
      });
      constructor(public endpoint: unknown) { fixture.clients.push(this); }
      host() { return new Promise(() => {}); }
    },
    CutexApiError,
  };
});
import { CutexApiError } from "@cutex-desktop/cutex-client";
import { DaemonService } from "../src/main/daemon";
import { readRuntimeSetup, readSetupOperation, readUninstallBlock, RUNTIME_SETUP_UNINSTALL_FEATURE } from "../src/shared/runtimeSetup";
import { uninstallEnded, uninstallOffer } from "../src/renderer/src/modules/start/setupView";
import { forgetInstall, installReceipt, recordInstall } from "../src/renderer/src/lib/setupInstallReceipts";

const ref = (id: string, extra: Record<string, unknown> = {}) => ({ cutexSessionId: `cutex.${id}`, archived: false, via: "pin", ...extra });

describe("the contract's shapes", () => {
  it("names the capability as cutex lists it", () => {
    expect(RUNTIME_SETUP_UNINSTALL_FEATURE).toBe("runtime-setup-uninstall-v1");
  });

  it("reads who keeps a version, field by field, and the versions a host has instead", () => {
    expect(readUninstallBlock({ references: [ref("a", { name: "Ari" }), ref("b", { archived: true, via: "undo" }), { name: "no id" }, null], referenceCount: 9, blockedReasons: ["pinned"] })).toEqual({
      references: [
        { cutexSessionId: "cutex.a", name: "Ari", archived: false, via: "pin" },
        { cutexSessionId: "cutex.b", name: null, archived: true, via: "undo" },
      ],
      referenceCount: 9, selected: null, installed: [],
    });
    // The count is never below the rows sent.
    expect(readUninstallBlock({ references: [ref("a"), ref("b")], referenceCount: 1 })?.referenceCount).toBe(2);
    expect(readUninstallBlock({ selected: "kimi-r5", installed: ["kimi-r5", "kimi-r6", 3] })).toEqual({ references: [], referenceCount: 0, selected: "kimi-r5", installed: ["kimi-r5", "kimi-r6"] });
    for (const empty of [null, [], "x", {}, { reason: "io_error" }]) expect(readUninstallBlock(empty)).toBeNull();
  });

  it("keeps an uninstall's freed bytes and nothing for other actions", () => {
    const op = (action: string, result: unknown) => readSetupOperation({ id: "op", name: "kimi-runtime", action, state: "done", result });
    expect(op("uninstall", { name: "kimi-runtime", version: "kimi-r5", freedBytes: 9_100_000 })?.freedBytes).toBe(9_100_000);
    expect(op("uninstall", null)?.freedBytes).toBeNull();
    expect(op("install", { freedBytes: 5 })?.freedBytes).toBeNull();
  });
});

describe("when 开始使用 offers 撤销安装", () => {
  const setup = (rows: Record<string, unknown>[], operation: unknown = null) => readRuntimeSetup({ components: rows, operation });
  const kimi = (extra: Record<string, unknown> = {}) => ({ name: "kimi-runtime", installed: true, selectedVersion: "kimi-r5", versions: [{ version: "kimi-r5", installed: true, sizeBytes: 9_100_000 }], ...extra });

  it("for this desktop's install while it is still the selected, only version", () => {
    expect(uninstallOffer(setup([kimi()]), "kimi-runtime", "kimi-r5")).toEqual({ component: "kimi-runtime", version: "kimi-r5", sizeBytes: 9_100_000, running: null });
    // No receipt (there before, or installed some other way), another selection, not installed, two versions: no offer.
    expect(uninstallOffer(setup([kimi()]), "kimi-runtime", null)).toBeNull();
    expect(uninstallOffer(setup([kimi({ selectedVersion: "kimi-r6" })]), "kimi-runtime", "kimi-r5")).toBeNull();
    expect(uninstallOffer(setup([kimi({ installed: false })]), "kimi-runtime", "kimi-r5")).toBeNull();
    expect(uninstallOffer(setup([kimi({ versions: [{ version: "kimi-r5", installed: true }, { version: "kimi-r4", installed: true }] })]), "kimi-runtime", "kimi-r5")).toBeNull();
    expect(uninstallOffer(setup([kimi()]), "other-runtime", "kimi-r5")).toBeNull();
    expect(uninstallOffer(null, "kimi-runtime", "kimi-r5")).toBeNull();
  });

  it("never for Native, which comes with cutex", () => {
    expect(uninstallOffer(setup([{ name: "native", installed: true, selectedVersion: "r327", versions: [] }]), "native", "r327")).toBeNull();
  });

  it("shows a running uninstall without the receipt (dropped when cutex accepted), and says when it ended", () => {
    const running = { id: "op-1", name: "kimi-runtime", action: "uninstall", state: "running", step: "remove" };
    expect(uninstallOffer(setup([kimi()], running), "kimi-runtime", null)?.running?.id).toBe("op-1");
    expect(uninstallEnded(setup([kimi()], running), "kimi-runtime")).toBeNull();
    const done = { ...running, state: "done", result: { freedBytes: 42 } };
    expect(uninstallEnded(setup([kimi({ installed: false, selectedVersion: null })], done), "kimi-runtime")?.freedBytes).toBe(42);
    expect(uninstallEnded(setup([kimi()], { ...done, action: "install" }), "kimi-runtime")).toBeNull();
    expect(uninstallEnded(setup([kimi()], done), "claude-runtime")).toBeNull();
  });
});

describe("this desktop's install receipts", () => {
  const data = new Map<string, string>();
  const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) } as Storage;
  beforeEach(() => data.clear());

  it("are kept per host and component, and dropped one at a time", () => {
    recordInstall("h1", "kimi-runtime", "kimi-r5", store);
    recordInstall("h1", "claude-runtime", "claude-r66", store);
    recordInstall("h2", "kimi-runtime", "kimi-r4", store);
    expect([installReceipt("h1", "kimi-runtime", store), installReceipt("h1", "claude-runtime", store), installReceipt("h2", "kimi-runtime", store), installReceipt("h3", "kimi-runtime", store)]).toEqual(["kimi-r5", "claude-r66", "kimi-r4", null]);
    forgetInstall("h1", "kimi-runtime", store);
    expect(installReceipt("h1", "kimi-runtime", store)).toBeNull();
    expect(installReceipt("h1", "claude-runtime", store)).toBe("claude-r66");
    forgetInstall("h1", "claude-runtime", store);
    forgetInstall("h2", "kimi-runtime", store);
    expect(data.has("cutex-desktop.setupInstalls")).toBe(false);
  });

  it("survive a damaged entry (the undo is simply not offered)", () => {
    store.setItem("cutex-desktop.setupInstalls", "{not json");
    expect(installReceipt("h1", "kimi-runtime", store)).toBeNull();
    store.setItem("cutex-desktop.setupInstalls", JSON.stringify({ h1: { "kimi-runtime": 5, "dsh-runtime": "dsh-r12" }, h2: [] }));
    expect([installReceipt("h1", "kimi-runtime", store), installReceipt("h1", "dsh-runtime", store)]).toEqual([null, "dsh-r12"]);
  });
});

describe("main's uninstall route", () => {
  let service: DaemonService;
  beforeEach(() => {
    fixture.clients.length = 0;
    fixture.reply = null;
    fixture.fail = null;
    service = new DaemonService(() => {});
    service.useEndpoint({ baseUrl: "http://a.invalid", token: "fake" } as any, { remote: true });
  });
  afterEach(() => service.stop());
  const sent = () => fixture.clients.at(-1).request.mock.calls.at(-1);

  it("posts exactly {name, version} and returns cutex's operation", async () => {
    fixture.reply = { operation: { id: "op-9", name: "kimi-runtime", action: "uninstall", state: "running" } };
    const result = await service.runtimeSetupAction("uninstall", { name: "kimi-runtime", version: "kimi-r5", ignored: true } as never);
    expect(sent()).toEqual(["POST", "/v2/components/runtime-setup/uninstall", { body: { name: "kimi-runtime", version: "kimi-r5" } }]);
    expect(result).toMatchObject({ ok: true, value: { id: "op-9", action: "uninstall" } });
  });

  it("checks the name and version before sending anything", () => {
    expect(() => service.runtimeSetupAction("uninstall", { name: "kimi-runtime" })).toThrow("invalid_request: component version");
    expect(() => service.runtimeSetupAction("uninstall", { name: "../x", version: "kimi-r5" })).toThrow("invalid_request: component name");
    expect(() => service.runtimeSetupAction("uninstall", { name: "kimi-runtime", version: "a b" })).toThrow("invalid_request: component version");
  });

  it("returns a 409 as a refusal with who keeps the version", async () => {
    fixture.fail = new (CutexApiError as any)(409, "in_use_by_agents", "in_use_by_agents: agents still use this runtime version (pinned)", { references: [ref("a", { name: "Ari" })], referenceCount: 3, blockedReasons: ["selected", "pinned"] });
    const result = await service.runtimeSetupAction("uninstall", { name: "kimi-runtime", version: "kimi-r5" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatchObject({ status: 409, code: "in_use_by_agents", message: "agents still use this runtime version (pinned)" });
    expect(result.error.uninstall).toEqual({ references: [{ cutexSessionId: "cutex.a", name: "Ari", archived: false, via: "pin" }], referenceCount: 3, selected: null, installed: [] });
  });

  it("adds no uninstall details to an install refusal", async () => {
    fixture.fail = new (CutexApiError as any)(409, "upgrade_blocked", "busy", { references: [ref("a")] });
    const result = await service.runtimeSetupAction("install", { name: "kimi-runtime", version: "kimi-r5" });
    expect(!result.ok && result.error.uninstall).toBeUndefined();
  });
});
