// The app holds the first activation until the focus host's capabilities are known (or a timeout),
// so modules start once with them instead of once without and again with them.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createModuleHost, type SlotItemBase } from "../src/index.js";

type Item = SlotItemBase;
type Slots = { "nav.primary": Item };
type Options = Parameters<typeof createModuleHost<Slots>>[0];
type Definition = Options["modules"][number];
type Host = ReturnType<typeof createModuleHost<Slots>>;
const slots: Options["slots"] = { "nav.primary": { unavailable: "disable" } };
const target = (id: string, features: readonly string[] | null) => ({ id, kind: id === "local" ? "local" as const : "ssh" as const, features: features === null ? null : new Set(features) });
const deferred = () => { let resolve!: () => void, reject!: (error: unknown) => void; const promise = new Promise<void>((y, n) => { resolve = y; reject = n; }); return { promise, resolve, reject }; };
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const hosts: Host[] = [];
function fixture(modules: Definition[], focus: ReturnType<typeof target>, activationGate?: Promise<unknown>) {
  const host = createModuleHost<Slots>({ modules, slots, host: focus, hosts: { focus, others: [], scope: [focus.id] } }, activationGate ? { activationGate } : undefined);
  hosts.push(host);
  return host;
}
afterEach(async () => { await Promise.all(hosts.splice(0).map(host => host.dispose())); });

describe("activation gate (plugin-host start option)", () => {
  it("holds activation, then starts each module once with the capabilities that arrived meanwhile", async () => {
    const gate = deferred();
    const browser = vi.fn(), stop = vi.fn();
    const host = fixture([{ id: "browser", titleKey: "browser", activate: ctx => { browser([...(ctx.host.features ?? [])]); ctx.signal.addEventListener("abort", stop); } }], target("local", null), gate.promise);
    await flush();
    expect(browser).not.toHaveBeenCalled();
    // Capabilities arrive while held: no start without them, no restart.
    void host.setHosts({ focus: target("local", ["browser"]), others: [], scope: ["local"] });
    gate.resolve();
    await host.ready;
    await host.whenSettled();
    expect(browser).toHaveBeenCalledOnce();
    expect(browser).toHaveBeenCalledWith(["browser"]);
    expect(stop).not.toHaveBeenCalled();
    expect(host.statuses().browser?.state.kind).toBe("active");
  });

  it("without a gate the same sequence starts twice (the behaviour the gate removes)", async () => {
    const browser = vi.fn();
    const host = fixture([{ id: "browser", titleKey: "browser", activate: () => { browser(); } }], target("local", null));
    await host.ready;
    await host.setHosts({ focus: target("local", ["browser"]), others: [], scope: ["local"] });
    expect(browser).toHaveBeenCalledTimes(2);
  });

  it("static entries show while held, including entries whose module dependencies have not started", async () => {
    const gate = deferred();
    const host = fixture([
      { id: "base", titleKey: "base", contributes: { "nav.primary": [{ id: "base.nav" }] } },
      { id: "child", titleKey: "child", requires: { modules: ["base"] }, contributes: { "nav.primary": [{ id: "child.nav" }] } },
    ], target("local", []), gate.promise);
    const seen: (readonly (string | boolean)[])[][] = [];
    host.subscribe(() => seen.push(host.snapshot("nav.primary").map(entry => [entry.item.id, entry.available])));
    expect(host.snapshot("nav.primary").map(entry => [entry.item.id, entry.available])).toEqual([["base.nav", true], ["child.nav", true]]);
    gate.resolve();
    await host.ready;
    expect(host.snapshot("nav.primary").map(entry => [entry.item.id, entry.available])).toEqual([["base.nav", true], ["child.nav", true]]);
    // No flicker to unavailable while the dependency starts.
    expect(seen.every(rows => rows.every(([, available]) => available === true))).toBe(true);
  });

  it("a rejected gate releases activation too", async () => {
    const gate = deferred();
    const activate = vi.fn();
    const host = fixture([{ id: "notes", titleKey: "notes", activate }], target("local", []), gate.promise);
    gate.reject(new Error("no capabilities"));
    await host.ready;
    expect(activate).toHaveBeenCalledOnce();
    expect(host.statuses().notes?.state.kind).toBe("active");
  });

  it("modules switched off while held stay off; a later focus switch restarts as before", async () => {
    const gate = deferred();
    const notes = vi.fn(), extra = vi.fn();
    const host = fixture([{ id: "notes", titleKey: "notes", activate: ctx => { notes(ctx.host.id); } }, { id: "extra", titleKey: "extra", activate: extra }], target("local", []), gate.promise);
    void host.setEnabled("extra", false);
    gate.resolve();
    await host.ready;
    await host.whenSettled();
    expect(extra).not.toHaveBeenCalled();
    expect(host.statuses().extra?.state.kind).toBe("disabled");
    await host.setHosts({ focus: target("ssh-t", []), others: [target("local", [])], scope: ["ssh-t"] });
    expect(notes.mock.calls).toEqual([["local"], ["ssh-t"]]);
  });
});
