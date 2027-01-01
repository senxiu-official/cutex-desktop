import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { testModuleArguments } from "../src/main/testModulePreset";
import { DESKTOP_INSTALL_TIERS, desktopSelection, desktopTestPreset, type DesktopTestPreset } from "../src/shared/desktopInstall";
import type { ModulePacksView } from "../src/shared/modulePacks";
import { DEFAULT_FLIPS } from "../src/renderer/src/modules/defaultFlips";
import { DESKTOP_RECEIPT, applyDesktopPlan, desktopPlan, initializeDesktopInstall, receiptFrom, undoDesktopPlan, type DesktopActions } from "../src/renderer/src/modules/desktopInstall";
import type { PackRuntime } from "../src/renderer/src/modules/packs";
import type { AppModule } from "../src/renderer/src/modules/slots";
import { MODULES_PREFS_KEY } from "../src/renderer/src/modules/types";

const focus = { id: "remote", kind: "ssh", features: new Set(["jobs"]) } as const;
function fixture() {
  const data = new Map<string, string>();
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, raw: string) => { data.set(key, raw); } };
  const modules: AppModule[] = ["projects", "archive", "storage", "jobs", "browser", "whatsapp", "home", "world-clock",
    ...DESKTOP_INSTALL_TIERS.standard].map(id => ({ id, titleKey: "modules.title", contributes: {},
      required: ["archive", "storage", "projects"].includes(id),
      requires: id === "whatsapp" ? { modules: ["browser"] } : id === "jobs" ? { capabilities: ["jobs"] } : undefined }));
  const enabled = new Set<string>();
  const setEnabled = vi.fn(async (id: string, on: boolean) => { if (on) enabled.add(id); else enabled.delete(id); });
  const host = { modules, isEnabled: (id: string) => enabled.has(id), setEnabled, statuses: () => new Map() };
  const view = { installed: [], broken: [], local: { held: [] }, index: { serial: 27, offline: false,
    packs: [{ id: "nci", version: "1.2.0", compat: "ok", size: 300, unpackedBytes: 800 }] } } as unknown as ModulePacksView;
  const runtime: PackRuntime = { view, active: {}, bundled: Object.fromEntries(modules.map(def => [def.id, null])), decisions: {} };
  const installId = "2".repeat(32);
  const installMissing = vi.fn(async () => ({ ...view, installed: [{ id: "nci", version: "1.2.0", installId,
    moduleApi: "^1.1", compat: "ok" as const, entry: "entry.js", styles: [], host: {} }] }));
  const undoInstall = vi.fn(async () => ({ ...view, installed: [] }));
  const actions: DesktopActions = {
    storage, host, runtime: () => runtime, api: { installMissing, undoInstall }, changed() {},
    async settle(next) { runtime.view = next; runtime.active = Object.fromEntries(next.installed.map(pack => [pack.id, pack.version])); },
  };
  const start = (existing = false, seed?: DesktopTestPreset) => initializeDesktopInstall(storage, host, existing, seed);
  const read = () => receiptFrom(storage.getItem(DESKTOP_RECEIPT));
  const plan = (...ids: string[]) => desktopPlan("custom", ids, host, focus, runtime);
  return { data, storage, modules, actions, enabled, setEnabled, host, view, runtime, installId, installMissing, undoInstall, start, read, plan };
}

describe("device setup", () => {
  it("takes the startup snapshot before the first desktop preference is written", async () => {
    const main = readFileSync(join(__dirname, "../src/renderer/src/main.tsx"), "utf8");
    expect(main.match(/^\s*import\b.*$/m)?.[0]?.trim()).toBe('import "./lib/accountRenamePrime";');
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      get length() { return values.size; },
      key: (index: number) => [...values.keys()][index],
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    });
    try {
      vi.resetModules();
      expect((await import("../src/renderer/src/lib/accountRenamePrime")).hadDesktopSettings).toBe(false);
      expect(values.get("cutex-desktop.accountRenameNotice")).toBe("done");
      vi.resetModules();
      expect((await import("../src/renderer/src/lib/accountRenamePrime")).hadDesktopSettings).toBe(true);
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });

  it("passes only explicit fixture presets to isolated, unpackaged desktop instances", () => {
    const normal = resolve("default-profile");
    const env = { CUTEX_DESKTOP_USER_DATA: resolve("private-profile"), CUTEX_DESKTOP_MULTI_INSTANCE: "1", CUTEX_DESKTOP_TEST_MODULES: "standard" };
    expect(desktopTestPreset(testModuleArguments(false, normal, env))).toBe("standard");
    expect(desktopTestPreset(testModuleArguments(false, normal, { ...env, CUTEX_DESKTOP_TEST_MODULES: "all" }))).toBe("all");
    expect(testModuleArguments(true, normal, env)).toEqual([]);
    for (const invalid of [{ CUTEX_DESKTOP_USER_DATA: normal }, { CUTEX_DESKTOP_USER_DATA: "" }, { CUTEX_DESKTOP_USER_DATA: "relative" },
      { CUTEX_DESKTOP_MULTI_INSTANCE: "0" }, { CUTEX_DESKTOP_TEST_MODULES: undefined }, { CUTEX_DESKTOP_TEST_MODULES: "third-party" }]) {
      expect(testModuleArguments(false, normal, { ...env, ...invalid })).toEqual([]);
    }
  });

  it.each(["standard", "all"] as const)("seeds %s only once, never provisioning downloads or changing upgraded preferences", seed => {
    const { start, read, modules, storage } = fixture();
    modules.push(...["nci", "baidu-pan", "other-vendor"].map(id => ({ id, titleKey: "modules.title" as const, contributes: {} })));
    start(false, seed);
    const prefs = JSON.parse(storage.getItem(MODULES_PREFS_KEY)!);
    expect(read()?.state).toBe("existing");
    expect(DESKTOP_INSTALL_TIERS.standard.every(id => prefs.enabled[id])).toBe(true);
    expect(prefs.enabled.browser).toBe(seed === "all");
    expect(prefs.enabled.nci).toBe(false);
    expect(prefs.enabled["baidu-pan"]).toBe(false);
    expect(prefs.enabled["other-vendor"]).toBeUndefined();
    const saved = JSON.stringify({ v: 1, enabled: { browser: false, goal: false }, place: { "other:slot": "target" } });
    storage.setItem(MODULES_PREFS_KEY, saved);
    start(true, seed);
    expect(storage.getItem(MODULES_PREFS_KEY)).toBe(saved);
    const prior = fixture();
    for (const flip of DEFAULT_FLIPS) prior.data.set(flip.marker, "1");
    prior.storage.setItem(MODULES_PREFS_KEY, saved);
    prior.start(true, seed);
    expect(prior.storage.getItem(MODULES_PREFS_KEY)).toBe(saved);
  });

  it.each([...DEFAULT_FLIPS.map(flip => flip.marker), MODULES_PREFS_KEY])("recovers a new receipt interrupted before %s without adopting a later test preset", boundary => {
    const { storage, read, start, data } = fixture();
    const persist = storage.setItem;
    storage.setItem = (key, value) => {
      if (key === boundary) throw Error("interrupted");
      persist(key, value);
    };
    expect(() => start()).toThrow("interrupted");
    expect([...data.keys()][0]).toBe(DESKTOP_RECEIPT);
    expect(read()?.state).toBe("new");
    expect(data.has(MODULES_PREFS_KEY)).toBe(false);
    storage.setItem = persist;
    start(true, "all");
    expect(read()?.state).toBe("new");
    expect(JSON.parse(data.get(MODULES_PREFS_KEY)!).enabled.browser).toBe(false);
    data.set(MODULES_PREFS_KEY, "saved even if damaged");
    start(true);
    expect(data.get(MODULES_PREFS_KEY)).toBe("saved even if damaged");
  });

  it("never writes the all-off preference if saving the fresh receipt failed", () => {
    const { start, storage, data } = fixture();
    const persist = storage.setItem;
    storage.setItem = (key, value) => { if (key !== DESKTOP_RECEIPT) persist(key, value); };
    start();
    expect(data.size).toBe(0);
  });

  it("waits for capabilities before offering or applying standard, even when the module index is ready", async () => {
    const { start, read, host, runtime, actions } = fixture();
    start();
    const gated = new Set(["delegations", "alarms", "terminal", "artifacts", "owner-notify"]);
    host.modules = host.modules.map(def => gated.has(def.id) ? { ...def, requires: { capabilities: [def.id] } } : def);
    const pending = desktopPlan("standard", [], host, { ...focus, features: null }, runtime);
    expect(pending.items).toEqual([]);
    await expect(applyDesktopPlan(actions, pending, focus.id)).rejects.toThrow("host_pending");
    expect(read()?.state).toBe("new");
    expect(host.setEnabled).not.toHaveBeenCalled();

    const legacy = desktopPlan("standard", [], host, { ...focus, features: new Set() }, runtime);
    expect(legacy.items).toHaveLength(8);
    const ready = desktopPlan("standard", [], host, { ...focus, features: gated }, runtime);
    await applyDesktopPlan(actions, ready, focus.id);
    expect(read()?.requested).toEqual(DESKTOP_INSTALL_TIERS.standard);
    expect(host.setEnabled).toHaveBeenCalledTimes(13);
  });

  it("omits unsupported standard features from the preview, application and receipt while custom explains the block", async () => {
    const { start, read, host, runtime, actions, enabled, plan } = fixture();
    start();
    host.modules = host.modules.map(def => def.id === "goal" ? { ...def, requires: { capabilities: ["goals"] } } : def);
    const legacy = desktopPlan("standard", [], host, focus, runtime);
    const supported = DESKTOP_INSTALL_TIERS.standard.filter(id => id !== "goal");
    expect(legacy.requested).toEqual(supported);
    expect(legacy.items.map(item => item.id)).toEqual(supported);
    expect(plan("goal").items[0]?.block).toBe("host");
    expect(desktopPlan("standard", [], host, { ...focus, features: new Set(["goals"]) }, runtime).items).toHaveLength(13);
    await applyDesktopPlan(actions, legacy, focus.id);
    expect([...enabled]).toEqual(supported);
    const receipt = read()!;
    expect(receipt.entries.map(entry => entry.id)).toEqual(supported);
    expect(receiptFrom(JSON.stringify({ ...receipt, requested: [...receipt.requested].reverse() }))).toBeNull();
    expect(receiptFrom(JSON.stringify({ ...receipt, requested: [...receipt.requested, "browser"] }))).toBeNull();
    await undoDesktopPlan(actions);
    expect(enabled.size).toBe(0);
  });

  it("starts minimal once, keeps core and project controls out of preferences, then only applies on request", async () => {
    const { start, read, storage, host, runtime, enabled, actions, installMissing } = fixture();
    start();
    expect(read()?.state).toBe("new");
    const prefs = JSON.parse(storage.getItem(MODULES_PREFS_KEY)!);
    expect(prefs.enabled).toMatchObject({ browser: false, nci: false, goal: false });
    for (const id of ["archive", "storage", "agenda", "member-requests"]) expect(prefs.enabled[id]).toBeUndefined();
    expect(desktopSelection("slim", ["browser"])).toEqual([]);
    expect(desktopSelection("custom", ["private", "whatsapp", "storage", "project-board"])).toEqual(["browser", "whatsapp"]);
    const plan = desktopPlan("standard", [], host, focus, runtime);
    expect(plan.items).toHaveLength(13);
    expect(plan.bytes).toBe(0);
    expect(enabled.size).toBe(0);
    await applyDesktopPlan(actions, plan, focus.id);
    expect([...enabled]).toEqual(DESKTOP_INSTALL_TIERS.standard);
    expect(installMissing).not.toHaveBeenCalled();
    start(true);
    expect(read()?.state).toBe("done");
    await expect(applyDesktopPlan(actions, plan, focus.id)).rejects.toThrow("receipt_changed");
    await undoDesktopPlan(actions);
    expect(enabled.size).toBe(0);
    await applyDesktopPlan(actions, desktopPlan("slim", [], host, focus, runtime), focus.id);
    expect(read()?.entries).toEqual([]);
  });

  it.each(["saved", "empty", "corrupt", "marker", "other"])("preserves %s upgrade state on every start", async kind => {
    const { data, start, read, actions, plan } = fixture();
    if (kind !== "other") for (const flip of DEFAULT_FLIPS) data.set(flip.marker, "1");
    if (kind === "saved") data.set(MODULES_PREFS_KEY, JSON.stringify({ v: 1, enabled: { goal: false, unknown: true }, place: { "one:two": "three" } }));
    if (kind === "empty") data.set(MODULES_PREFS_KEY, JSON.stringify({ v: 1, enabled: {}, place: {} }));
    if (kind === "corrupt") data.set(MODULES_PREFS_KEY, "{");
    const before = data.get(MODULES_PREFS_KEY);
    start(kind === "other");
    start();
    expect(read()?.state).toBe("existing");
    await expect(applyDesktopPlan(actions, plan("goal"), focus.id)).rejects.toThrow("receipt_changed");
    expect(data.get(MODULES_PREFS_KEY)).toBe(before);
  });

  it("skips unsupported or unpriced choices and their unused dependencies", () => {
    const { host, runtime, view, plan } = fixture();
    const unsupported = desktopPlan("custom", ["nci"], host, { ...focus, features: new Set() }, runtime);
    expect(unsupported.items.map(item => item.block)).toEqual(["host", "dependency"]);
    expect(unsupported.bytes).toBe(0);
    view.index!.packs[0]!.unpackedBytes = undefined;
    expect(plan("nci").items.map(item => item.block)).toEqual(["dependency", "unlisted"]);
    expect(plan("baidu-pan").items[0]?.block).toBe("host");
    expect(plan("agenda").items[0]?.block).toBe("managed");
    view.index!.packs[0]!.compat = "needsNewerApp";
    expect(plan("nci").items.at(-1)?.block).toBe("incompatible");
  });

  it.each([false, true])("quotes missing bytes, imports only signed choices, and undoes its own installation (offline=%s)", async offline => {
    const { start, actions, plan, view, read, enabled, setEnabled, installMissing, undoInstall, installId } = fixture();
    start();
    view.index!.offline = offline;
    const selected = plan("nci");
    expect(selected).toMatchObject({ bytes: offline ? 0 : 300, expanded: 800 });
    expect(selected.items[0]?.requiredBy).toEqual(["nci"]);
    await applyDesktopPlan(actions, selected, focus.id);
    expect(installMissing).toHaveBeenCalledWith({ id: "nci", serial: 27, offline, version: "1.2.0" });
    expect([...enabled]).toEqual(["jobs", "nci"]);
    expect(read()?.entries.at(-1)).toMatchObject({ result: "enabled", added: true, installId });
    await undoDesktopPlan(actions);
    expect(setEnabled.mock.calls).toEqual([["jobs", true], ["nci", true], ["nci", false], ["jobs", false]]);
    expect(undoInstall).toHaveBeenCalledWith({ id: "nci", installId });
  });

  it("keeps a replaced pack, a later dependent and modules already on before setup", async () => {
    const { start, actions, plan, enabled, runtime, undoInstall, read } = fixture();
    start();
    enabled.add("plan");
    await applyDesktopPlan(actions, plan("browser", "plan", "nci"), focus.id);
    runtime.view!.installed[0]!.installId = "3".repeat(32);
    enabled.add("whatsapp");
    await undoDesktopPlan(actions);
    expect(undoInstall).not.toHaveBeenCalled();
    expect(enabled.has("browser")).toBe(true);
    expect(enabled.has("jobs")).toBe(true);
    expect(enabled.has("plan")).toBe(true);
    expect(read()?.entries.find(entry => entry.id === "nci")?.result).toBe("retained");
  });

  it("refuses a damaged rollback record rather than touching modules outside the chosen preset", async () => {
    const { actions, read, start, plan, data, enabled } = fixture();
    start();
    await applyDesktopPlan(actions, plan("goal"), focus.id);
    const receipt = read()!;
    receipt.entries[0]!.id = "browser";
    enabled.add("browser");
    data.set(DESKTOP_RECEIPT, JSON.stringify(receipt));
    expect(read()).toBeNull();
    await expect(undoDesktopPlan(actions)).rejects.toThrow("receipt_changed");
    expect([...enabled]).toEqual(["goal", "browser"]);
  });

  it("rolls back a failed activation without undoing the rest or calling a local install", async () => {
    const { start, actions, plan, read, enabled, undoInstall } = fixture();
    start();
    const settle = actions.settle;
    actions.settle = async view => { await settle(view); if (view.installed.length) throw Error("loading failed"); };
    await applyDesktopPlan(actions, plan("goal", "nci"), focus.id);
    expect(read()?.entries.at(-1)?.result).toBe("failed");
    expect(undoInstall).toHaveBeenCalledOnce();
    expect(enabled.has("goal")).toBe(true);
    expect(enabled.has("nci")).toBe(false);
  });

  it("does not start without a durable receipt; an interrupted change is undoable but is never replayed", async () => {
    const { start, actions, plan, data, read, enabled, storage } = fixture();
    start();
    const save = storage.setItem;
    storage.setItem = () => {};
    await expect(applyDesktopPlan(actions, plan("plan"), focus.id)).rejects.toThrow("receipt_unavailable");
    expect(enabled.size).toBe(0);
    storage.setItem = save;
    await applyDesktopPlan(actions, plan("goal"), focus.id);
    const receipt = read()!;
    receipt.state = "applying";
    receipt.entries[0]!.result = "pending";
    data.set(DESKTOP_RECEIPT, JSON.stringify(receipt));
    start(true);
    expect(read()).toEqual(receipt);
    await undoDesktopPlan(actions);
    expect(enabled.size).toBe(0);
    data.set(DESKTOP_RECEIPT, '{"v":2}');
    start();
    expect(data.get(DESKTOP_RECEIPT)).toBe('{"v":2}');
  });
});
