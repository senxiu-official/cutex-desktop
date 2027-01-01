// @vitest-environment jsdom
// The Services overview (owner 2026-12-06, design C + D + B with 置顶): the model (marks, buckets, the number strip and
// its filters, 待处理 lanes, idleBlockedReason, memory / CPU), the pin list, the batch bar and a render of the pieces.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceView } from "../src/shared/ipc";

vi.mock("../src/renderer/src/bridge", () => ({
  api: {}, apiFor: () => ({ serviceTile: async () => null }), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m,
}));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key), locale: "zh-CN" }),
}));
// Each host's own chosen icon for the same project id (docs/ui/identity.md B1): 🚀 on host-a, 🐟 on host-b.
vi.mock("../src/renderer/src/lib/projectIconSync", async () => {
  const { hostKey } = await import("../src/renderer/src/lib/hostKeys");
  const icons = { [hostKey("host-a", "p1")]: { kind: "emoji", value: "🚀" }, [hostKey("host-b", "p1")]: { kind: "emoji", value: "🐟" } };
  return { useProjectIcons: () => icons };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const O = await import("../src/renderer/src/modules/services/overview");
const P = await import("../src/renderer/src/lib/servicePinList");
const { ServiceOverview } = await import("../src/renderer/src/modules/services/overview/ServiceOverview");
const { BatchBar } = await import("../src/renderer/src/modules/services/overview/BatchBar");
const { ServicesEntry } = await import("../src/renderer/src/modules/services/overview/ServicesEntry");
type Api = import("../src/renderer/src/modules/services/overview/api").OverviewApi;
type Row = import("../src/renderer/src/modules/services/overview/api").Row;

const NOW = Date.parse("2026-12-06T12:00:00Z");
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const sv = (slug: string, extra: Partial<ServiceView> = {}): ServiceView => ({
  slug, displayName: slug, host: "h", port: 1, path: null, ownerCutexSessionId: null, projectId: null, runtime: "managed", lifetime: "persistent",
  health: "reachable", createdAt: ago(100), lastSeenAt: null, url: `http://h/${slug}`, localUrl: null, idleStopPreset: "24h", lastTrafficAt: ago(1), ...extra,
} as ServiceView);
const row = (item: ServiceView, hostId = "h1"): Row => ({ hostId, key: JSON.stringify([hostId, item.slug]), item });
const ctx = { now: NOW, idleOn: () => true };

describe("overview model", () => {
  it("a dot only for a process; a quiet page glyph for a static page (red when it can't be served); a link glyph for external", () => {
    expect(O.markOf(sv("a"))).toEqual({ glyph: "dot", tone: "ok" });
    expect(O.markOf(sv("b", { health: "stoppedIdle" }))).toEqual({ glyph: "dot", tone: "idle" });
    expect(O.markOf(sv("c", { health: "starting" }))).toEqual({ glyph: "dot", tone: "warn" });
    expect(O.markOf(sv("d", { health: "crashLooped" }))).toEqual({ glyph: "dot", tone: "danger" });
    expect(O.markOf(sv("e", { health: "stoppedIdle", idleWakeFailedAt: ago(0.1) }))).toEqual({ glyph: "dot", tone: "danger" });
    expect(O.markOf(sv("f", { health: "paused" as ServiceView["health"] }))).toEqual({ glyph: "dot", tone: "warn" });
    expect(O.markOf(sv("g", { runtime: "static" }))).toEqual({ glyph: "page", tone: "quiet" });
    expect(O.markOf(sv("h", { runtime: "static", health: "unreachable" }))).toEqual({ glyph: "page", tone: "danger" });
    expect(O.markOf(sv("i", { runtime: "external" }))).toEqual({ glyph: "link", tone: "quiet" });
    expect(O.markOf(sv("j", { runtime: "worker", health: "unreachable" }))).toEqual({ glyph: "dot", tone: "warn" });
  });

  it("buckets: running / sleeping / failed / static / external; an unknown health on a process counts as failed", () => {
    expect([sv("a"), sv("b", { health: "stopped" }), sv("c", { health: "crashLooped" }), sv("d", { runtime: "static" }), sv("e", { runtime: "integration" }), sv("f", { health: "paused" as ServiceView["health"] })].map(O.bucketOf))
      .toEqual(["running", "idle", "failed", "static", "external", "failed"]);
  });

  it("永久且闲置 is a web service running forever unused for 30 days; never a background program or an external one", () => {
    expect(O.isWaste(sv("a", { idleStopPreset: "forever", lastTrafficAt: ago(31) }), NOW, true)).toBe(true);
    expect(O.isWaste(sv("b", { idleStopPreset: "forever", lastTrafficAt: ago(29) }), NOW, true)).toBe(false);
    expect(O.isWaste(sv("c", { idleStopPreset: "24h", lastTrafficAt: ago(90) }), NOW, true)).toBe(false);
    expect(O.isWaste(sv("d", { runtime: "worker", idleStopPreset: "forever", lastTrafficAt: null, createdAt: ago(90) }), NOW, true)).toBe(false);
    expect(O.isWaste(sv("e", { runtime: "external", lastTrafficAt: ago(90) }), NOW, true)).toBe(false);
  });

  it("the number strip counts what the filters leave, and each number filters the list", () => {
    const rows = [
      row(sv("run")), row(sv("forever", { idleStopPreset: "forever" })), row(sv("waste", { idleStopPreset: "forever", lastTrafficAt: ago(40) })),
      row(sv("crash", { health: "crashLooped" })), row(sv("page", { runtime: "static" })), row(sv("asleep", { health: "stoppedIdle" })),
      row(sv("odd", { health: "paused" as ServiceView["health"] })), row(sv("paused", { idleBlockedReason: "usage_ledger_unreadable" })),
    ];
    const c = O.tileCounts(rows, ctx);
    expect({ running: c.running, forever: c.forever, waste: c.waste, failed: c.failed, static: c.static, triage: c.triage }).toEqual({ running: 4, forever: 2, waste: 1, failed: 2, static: 1, triage: 3 });
    expect(rows.filter((r) => O.inTile(r, "forever", ctx)).map((r) => r.item.slug)).toEqual(["forever", "waste"]);
    expect(rows.filter((r) => O.inTile(r, "triage", ctx)).map((r) => O.laneOf(r, ctx))).toEqual(["waste", "failed", "unknown", "blocked"]);
  });

  it("memory and CPU are read when the host reports them (feature-detected), dimmed when stale, summed with how many report", () => {
    expect(O.processUsage(sv("a", { process: { pid: 1, startedAt: null, restarts: 0, lastExitCode: null, lastExitAt: null, nextRestartAt: null } }), NOW)).toBeNull();
    const fresh = sv("b", { process: { pid: 1, startedAt: null, restarts: 0, lastExitCode: null, lastExitAt: null, nextRestartAt: null, rssBytes: 300 * 1024 ** 2, cpuPercent: 125, sampledAt: new Date(NOW - 10_000).toISOString() } });
    const stale = sv("c", { process: { pid: 1, startedAt: null, restarts: 0, lastExitCode: null, lastExitAt: null, nextRestartAt: null, rssBytes: 1.5 * 1024 ** 3, sampledAt: new Date(NOW - 120_000).toISOString() } });
    expect(O.processUsage(fresh, NOW)).toMatchObject({ rssBytes: 300 * 1024 ** 2, cpuPercent: 125, stale: false });
    expect(O.processUsage(stale, NOW)?.stale).toBe(true);
    expect([O.formatBytes(300 * 1024 ** 2), O.formatBytes(1.5 * 1024 ** 3), O.cpuText(125)]).toEqual(["300 MiB", "1.5 GiB", { percent: "125%", cores: "1.3" }]);
    const c = O.tileCounts([row(fresh), row(stale), row(sv("none"))], ctx);
    expect([c.memory, c.memorySampled, c.memoryOf]).toEqual([300 * 1024 ** 2 + 1.5 * 1024 ** 3, 2, 3]);
    expect(O.tileCounts([row(sv("x"))], ctx).memory).toBeNull();
  });

  it("idleBlockedReason: the code (trimmed), or null; the purpose tag only on a persistent service", () => {
    expect([O.blockedReason(sv("a", { idleBlockedReason: " usage_ledger_unreadable " })), O.blockedReason(sv("b")), O.blockedReason(sv("c", { idleBlockedReason: "" }))]).toEqual(["usage_ledger_unreadable", null, null]);
    expect([O.purposeOf(sv("a", { purpose: "foreground" })), O.purposeOf(sv("b", { purpose: "kiosk" })), O.purposeOf(sv("c", { lifetime: "ephemeral", purpose: "foreground" }))]).toEqual(["foreground", "kiosk", null]);
  });

  it("one project for 请主管定策略 only when every row shares it", () => {
    expect(O.oneProject([row(sv("a", { projectId: "p" })), row(sv("b", { projectId: "p" }))])).toEqual({ hostId: "h1", projectId: "p" });
    expect(O.oneProject([row(sv("a", { projectId: "p" })), row(sv("b", { projectId: "q" }))])).toBeNull();
    expect(O.oneProject([row(sv("a", { projectId: "p" })), row(sv("b", { projectId: "p" }), "h2")])).toBeNull();
  });
});

describe("pin list", () => {
  it("keeps well-formed unique keys, adds, moves and removes by key, follows renames", () => {
    expect(P.migrateServicePins(["a", { key: "b", name: "B" }, { key: "a" }, 3, { name: "x" }])).toEqual([{ key: "a", name: "" }, { key: "b", name: "B" }]);
    expect(P.migrateServicePins("nope")).toEqual([]);
    let pins = P.withPin([], "a", "A");
    pins = P.withPin(pins, "b", "B");
    pins = P.withPin(pins, "c", "C", 0);
    expect(pins.map((p) => p.key)).toEqual(["c", "a", "b"]);
    expect(P.movePin(pins, "b", "c").map((p) => p.key)).toEqual(["b", "c", "a"]);
    expect(P.movePin(pins, "c", "b", true).map((p) => p.key)).toEqual(["a", "b", "c"]);
    expect(P.withoutPin(pins, "a").map((p) => p.key)).toEqual(["c", "b"]);
    expect(P.refreshPinNames(pins, new Map([["a", "A2"]]))?.find((p) => p.key === "a")?.name).toBe("A2");
    expect(P.refreshPinNames(pins, new Map([["a", "A"]]))).toBeNull();
  });
});

describe("overview render", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => { host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); });

  const api = (over: Partial<Api> = {}): Api => ({
    now: NOW, narrow: false, pinColumns: 4, hostLook: () => undefined, marks: false, idleOn: () => true, stale: () => false, organizable: () => true, tileEnabled: () => false,
    policyEditable: (r) => r.item.runtime === "managed", stoppable: (r) => r.item.health === "reachable", setPreset: vi.fn(), action: vi.fn(), hide: vi.fn(), menu: () => [],
    open: vi.fn(), toggleLogs: vi.fn(), logs: () => null, timing: () => null, projectOf: () => null, askDirector: () => null, badgeOf: () => null,
    selected: new Set(), toggleSelected: vi.fn(), clearSelected: vi.fn(), pins: [], pinned: new Set(), pin: vi.fn(), unpin: vi.fn(), movePin: vi.fn(),
    tile: null, setTile: vi.fn(), purpose: null, setPurpose: vi.fn(), ...over,
  });
  const live = row(sv("live", { purpose: "foreground", idleStopPreset: "forever" }));
  const sleepy = row(sv("sleepy", { health: "stoppedIdle" }));
  const page = row(sv("page", { runtime: "static" }));
  const odd = row(sv("odd", { idleBlockedReason: "ledger_clock_skew" }));
  const rows = [live, sleepy, page, odd];
  const draw = (ov: Api, pinnedCount = 0) => act(() => root.render(h(ServiceOverview, { ov, rows, counts: O.tileCounts(rows, ctx), organize: true, pinnedCount,
    groups: [{ key: "g", label: "Group", hostId: "h1", projectId: null, rows }] })));

  it("no pinned area without pins; rows without boxes; static pages without a stop policy; an unknown pause code inline", () => {
    draw(api());
    expect(host.querySelector("[data-service-pins]")).toBeNull();
    expect(host.querySelectorAll("[data-service-row]")).toHaveLength(4);
    expect(host.querySelector(`[data-service-row='${page.key}'] [data-service-mark]`)?.getAttribute("data-service-mark")).toBe("page-quiet");
    expect(host.querySelector(`[data-service-row='${page.key}'] [data-service-policy]`)).toBeNull();
    expect(host.querySelector(`[data-service-row='${odd.key}'] [data-service-blocked]`)?.textContent).toContain("ledger_clock_skew");
    expect(host.querySelector(`[data-service-row='${live.key}'] [data-service-policy]`)?.getAttribute("data-forever")).toBe("true");
    for (const el of host.querySelectorAll("[data-service-row]")) expect(el.className).not.toMatch(/\bborder\b/);
    expect(host.querySelector("[data-service-batch]")).toBeNull();
    expect(host.querySelector("[data-memory-placeholder]")).not.toBeNull();
  });

  it("管理服务 has no pinned cards: a 「置顶 N」 filter and 📌 on the rows; the columns line up on one grid", () => {
    const setPinnedOnly = vi.fn(), pin = vi.fn();
    draw(api({ pins: [{ key: sleepy.key, name: "sleepy" }], pinned: new Set([sleepy.key]), setPinnedOnly, pin }), 1);
    expect(host.querySelector("[data-service-pin]")).toBeNull();
    act(() => host.querySelector<HTMLButtonElement>("[data-service-pinned-filter='1']")!.click());
    expect(setPinnedOnly).toHaveBeenCalledWith(true);
    act(() => host.querySelector<HTMLButtonElement>(`[data-service-row='${live.key}'] [data-service-pin-toggle=off]`)!.click());
    expect(pin).toHaveBeenCalledWith(live);
    const grids = [...host.querySelectorAll("[data-service-grid]")].map((el) => el.className);
    expect(new Set(grids).size).toBe(1);
    expect(host.querySelector("[data-service-col=uptime]")).not.toBeNull();
    draw(api({ dense: true }));
    expect(host.querySelector("[data-service-col=uptime]")).toBeNull();
    expect(host.querySelector("[data-service-pinned-filter]")).toBeNull();
  });

  it("kinds: one 16 px icon slot per row, normal is quiet (no dot while running; amber starting, red failed or an unservable page), a filled kind tag except on a web service; the kind chips filter", () => {
    const worker = row(sv("w", { runtime: "worker" }));
    const ext = row(sv("x", { runtime: "external" }));
    const lost = row(sv("lost", { runtime: "static", health: "unreachable" }));
    const setKind = vi.fn();
    const all = [live, worker, page, ext, lost];
    act(() => root.render(h(ServiceOverview, { ov: api({ setKind }), rows: all, counts: O.tileCounts(all, ctx), organize: true, kindCounts: { web: 1, worker: 1, static: 2, external: 1 },
      groups: [{ key: "g", label: "Group", hostId: "h1", projectId: null, rows: all }] })));
    const mark = (r: Row) => host.querySelector(`[data-service-row='${r.key}'] [data-service-mark]`)!;
    for (const r of all) expect(mark(r).className).toContain("size-4");
    expect(all.map((r) => mark(r).getAttribute("data-service-kind-icon"))).toEqual(["serviceWeb", "serviceWorker", "serviceStatic", "serviceExternal", "serviceStatic"]);
    expect(all.map((r) => mark(r).querySelector("[data-service-badge]")?.getAttribute("data-service-badge") ?? null)).toEqual([null, null, null, null, "danger"]);
    expect(host.querySelector(`[data-service-row='${live.key}'] [data-service-kind-tag], [data-service-row='${live.key}'] [data-worker-badge]`)).toBeNull();
    expect(host.querySelector(`[data-service-row='${worker.key}'] [data-worker-badge]`)).not.toBeNull();
    expect(host.querySelector(`[data-service-row='${ext.key}'] [data-service-kind-tag]`)?.textContent).toBe("services.ov.kindTag.external");
    expect(host.querySelector(`[data-service-row='${page.key}'] [data-service-kind-tag]`)?.textContent).toBe("services.kind.static");
    act(() => host.querySelector<HTMLButtonElement>("[data-service-kind-chip=static]")!.click());
    expect(setKind).toHaveBeenCalledWith("static");
    expect(O.kindGroupOf({ runtime: "integration" })).toBe("external");
    expect(O.kindIconOf({ runtime: "container" as ServiceView["runtime"] })).toBe("serviceContainer");
  });

  it("quiet normal: running is a muted word; policy is plain text (永久 amber, only 永久且闲置 a chip) followed by its timing; narrow moves the timing to the tooltip", () => {
    const sleepsSoon = row(sv("soon"));
    const waste = row(sv("waste", { idleStopPreset: "forever", lastTrafficAt: ago(40) }));
    const starting = row(sv("starting", { health: "starting" }));
    const all = [live, sleepsSoon, waste, starting];
    const timing = (r: Row) => (r === sleepsSoon ? { text: "in 19 hr. · sleeps", title: "exact", warn: false, reclaim: null } : null);
    const draw2 = (narrow: boolean) => act(() => root.render(h(ServiceOverview, { ov: api({ timing, narrow }), rows: all, counts: O.tileCounts(all, ctx), organize: true,
      groups: [{ key: "g", label: "Group", hostId: "h1", projectId: null, rows: all }] })));
    draw2(false);
    const at = (r: Row, sel: string) => host.querySelector<HTMLElement>(`[data-service-row='${r.key}'] ${sel}`);
    expect(at(live, "[data-service-state]")!.className).toContain("text-muted");
    expect(at(live, "[data-service-policy]")!.className).toContain("text-warn-text");
    expect(at(live, "[data-service-policy]")!.className).not.toContain("bg-warn");
    expect(at(waste, "[data-service-policy]")!.className).toContain("bg-warn/15");
    expect(at(sleepsSoon, "[data-service-col=policy] [data-service-timing]")!.textContent).toBe("in 19 hr. · sleeps");
    expect(at(sleepsSoon, "[data-service-col=state]")!.textContent).toBe("services.state.running");
    expect(at(starting, "[data-service-badge]")!.getAttribute("data-service-badge")).toBe("warn");
    draw2(true);
    expect(at(sleepsSoon, "[data-service-timing]")).toBeNull();
    expect(at(sleepsSoon, "[data-service-policy]")!.title).toContain("in 19 hr. · sleeps");
  });

  it("a tick re-renders only rows whose labels change: minutes under an hour, then hours; under a minute is 「now」", async () => {
    const { rowSig } = await import("../src/renderer/src/modules/services/overview/rowSig");
    const { relativeAt } = await import("../src/renderer/src/modules/services/serviceTime");
    const t = ((k: string, v?: Record<string, unknown>) => (v ? `${k}:${JSON.stringify(v)}` : k)) as never;
    const r = row(sv("x", { lastTrafficAt: new Date(NOW - 3 * 3_600_000).toISOString(), process: { pid: 1, startedAt: new Date(NOW - 5 * 3_600_000).toISOString(), restarts: 0 } as ServiceView["process"] }));
    const sig = (now: number) => rowSig(r, api({ now }), t, "en");
    expect(sig(NOW + 30_000)).toBe(sig(NOW));
    expect(sig(NOW + 3_600_000)).not.toBe(sig(NOW));
    expect(relativeAt(new Date(NOW - 20_000).toISOString(), NOW, "en")).toBe(relativeAt(new Date(NOW - 50_000).toISOString(), NOW, "en"));
  });

  it("a page kept mounted in a hidden Shelf instance reads not shown (its clock stops)", async () => {
    const { InstanceShownContext, useInstanceShown } = await import("../src/renderer/src/lib/instanceShown");
    const seen: boolean[] = [];
    const Probe = () => { seen.push(useInstanceShown()); return null; };
    act(() => root.render(h(Probe)));
    act(() => root.render(h(InstanceShownContext.Provider, { value: false }, h(Probe))));
    expect(seen).toEqual([true, false]);
  });

  it("restarts and auto-sleep paused sit after the state, not by the name; tags that do not fit are dropped whole (the name's tooltip has them)", () => {
    const flaky = row(sv("flaky", { process: { pid: 1, startedAt: ago(1), restarts: 2 } as ServiceView["process"], idleBlockedReason: "usage_ledger_unreadable", purpose: "foreground", runtime: "worker" }));
    act(() => root.render(h(ServiceOverview, { ov: api(), rows: [flaky], counts: O.tileCounts([flaky], ctx), organize: true,
      groups: [{ key: "g", label: "Group", hostId: "h1", projectId: null, rows: [flaky] }] })));
    const state = host.querySelector("[data-service-col=state]")!;
    expect(state.querySelector("[data-service-restarts]")?.textContent).toContain("services.ov.restarts");
    expect(state.querySelector("[data-service-blocked=usage_ledger_unreadable]")).not.toBeNull();
    const nameCol = host.querySelector("[data-service-name]")!.parentElement!;
    expect(nameCol.querySelector("[data-service-restarts], [data-service-blocked]")).toBeNull();
    const tags = host.querySelector("[data-service-tags]")!;
    expect(tags.className).toMatch(/flex-wrap/); expect(tags.className).toMatch(/overflow-hidden/);
    expect(tags.firstElementChild!.className).toContain("w-0");
    // The app tip (ReasonButton's data-tip, multi-line) carries them; it is the reason instead while blocked.
    const title = host.querySelector<HTMLElement>("[data-service-name]")!.getAttribute("data-tip")!;
    expect(title).toContain("services.kind.worker"); expect(title.split("\n")).toHaveLength(4);
  });

  it("pinned cards (the 服务 entry): a gone pin stays with 取消置顶; a sleeping one is grey", () => {
    const unpin = vi.fn();
    const ov = api({ pins: [{ key: sleepy.key, name: "sleepy" }, { key: JSON.stringify(["h1", "gone"]), name: "Old gallery" }], pinned: new Set([sleepy.key]), unpin, tile: "running" });
    act(() => root.render(h(ServicesEntry, { ov, all: new Map(rows.map((r) => [r.key, r])), rows: [sleepy], searching: false, triage: 0, manage: vi.fn() })));
    const cards = host.querySelectorAll("[data-service-pin]");
    expect(cards).toHaveLength(2);
    expect(cards[0]!.getAttribute("data-asleep")).toBe("true");
    expect(cards[1]!.getAttribute("data-gone")).toBe("true");
    expect(cards[1]!.textContent).toContain("Old gallery");
    act(() => cards[1]!.querySelector<HTMLButtonElement>("[data-service-unpin]")!.click());
    expect(unpin).toHaveBeenCalledWith(JSON.stringify(["h1", "gone"]));
    expect(host.querySelector(`[data-service-entry-row='${sleepy.key}']`)).not.toBeNull();
  });

  it("a number and a purpose tag filter; 待处理 shows the lanes", () => {
    const setTile = vi.fn(), setPurpose = vi.fn();
    draw(api({ setTile, setPurpose }));
    act(() => host.querySelector<HTMLButtonElement>("[data-service-tile=forever]")!.click());
    expect(setTile).toHaveBeenCalledWith("forever");
    act(() => host.querySelector<HTMLButtonElement>(`[data-service-row='${live.key}'] [data-service-purpose]`)!.click());
    expect(setPurpose).toHaveBeenCalledWith("foreground");
    draw(api({ tile: "triage" }));
    expect([...host.querySelectorAll("[data-triage-lane]")].map((el) => el.getAttribute("data-triage-lane"))).toEqual(["blocked"]);
  });

  it("the batch bar appears only with a selection: presets for the rows that take one, the rest counted as skipped", () => {
    const setPreset = vi.fn(), action = vi.fn();
    const ov = api({ setPreset, action, selected: new Set([live.key, page.key]) });
    act(() => root.render(h(BatchBar, { rows: [live, page], ov, organize: true })));
    expect(host.querySelector("[data-batch-skipped]")?.getAttribute("data-batch-skipped")).toBe("1");
    act(() => host.querySelector<HTMLButtonElement>("[data-batch-preset='7d']")!.click());
    expect(setPreset).toHaveBeenCalledWith([live], "7d");
    act(() => host.querySelector<HTMLButtonElement>("[data-batch-stop]")!.click());
    expect(action).toHaveBeenCalledWith([live, page], "stop");
    expect(host.querySelector<HTMLButtonElement>("[data-batch-ask]")!.getAttribute("aria-disabled")).toBe("true");
    expect(host.querySelector<HTMLButtonElement>("[data-batch-ask]")!.getAttribute("data-disabled-reason")).toBeTruthy();
    act(() => root.render(h(BatchBar, { rows: [], ov, organize: true })));
    expect(host.querySelector("[data-service-batch]")).toBeNull();
  });

  it("the entry: pins, 最近用过 with open only (no policy, numbers or batch), the quiet 需要处理 · 管理 line", () => {
    const open = vi.fn(), manage = vi.fn();
    const ov = api({ open, pins: [{ key: sleepy.key, name: "sleepy" }], pinned: new Set([sleepy.key]), selected: new Set([live.key]) });
    act(() => root.render(h(ServicesEntry, { ov, all: new Map(rows.map((r) => [r.key, r])), rows: [live, page], searching: false, triage: 2, manage })));
    expect(host.querySelectorAll("[data-service-pin]")).toHaveLength(1);
    expect(host.querySelector("[data-services-entry-list]")?.getAttribute("data-services-entry-list")).toBe("recent");
    expect([...host.querySelectorAll("[data-service-entry-row]")].map((el) => el.getAttribute("data-service-entry-row"))).toEqual([live.key, page.key]);
    for (const sel of ["[data-service-policy]", "[data-service-tile]", "[data-service-batch]", "input[type=checkbox]"]) expect(host.querySelector(sel)).toBeNull();
    act(() => host.querySelector<HTMLButtonElement>(`[data-service-entry-row='${live.key}'] [data-service-entry-open]`)!.click());
    expect(open).toHaveBeenCalledWith(live);
    act(() => host.querySelector<HTMLButtonElement>("[data-services-entry-triage]")!.click());
    expect(manage).toHaveBeenLastCalledWith(true);
    act(() => host.querySelector<HTMLButtonElement>("[data-services-entry-manage]")!.click());
    expect(manage).toHaveBeenLastCalledWith(false);
    // Nothing to handle: only 管理. Searching: the results, no pinned cards.
    act(() => root.render(h(ServicesEntry, { ov, all: new Map(rows.map((r) => [r.key, r])), rows: [], searching: true, triage: 0, manage })));
    expect(host.querySelector("[data-services-entry-triage]")).toBeNull();
    expect(host.querySelector("[data-service-pin]")).toBeNull();
    expect(host.querySelector("[data-services-entry-list]")?.getAttribute("data-services-entry-list")).toBe("search");
  });

  it("the entry's 本项目 (owner 2026-12-07): after the pins, before 最近用过, the first 5 then 「全部 N 个 →」 into 管理 filtered", () => {
    const manage = vi.fn();
    const mine = Array.from({ length: 7 }, (_, i) => row(sv(`p${i}`, { projectId: "p1" })));
    const ov = api({ pins: [{ key: sleepy.key, name: "sleepy" }], pinned: new Set([sleepy.key]) });
    const here = { hostId: "host-a", id: "p1", name: "Alpha", badge: "A", color: "#36f", rows: mine };
    act(() => root.render(h(ServicesEntry, { ov, all: new Map(rows.map((r) => [r.key, r])), rows: [live], here, searching: false, triage: 0, manage })));
    const lists = [...host.querySelectorAll("[data-services-entry-list]")];
    expect(lists.map((el) => el.getAttribute("data-services-entry-list"))).toEqual(["project", "recent"]);
    expect(host.querySelector("[data-service-pin]")!.compareDocumentPosition(lists[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(lists[0]!.querySelectorAll("[data-service-entry-row]")).toHaveLength(5);
    expect(lists[0]!.textContent).toContain("Alpha");
    act(() => lists[0]!.querySelector<HTMLButtonElement>("[data-services-entry-project-all]")!.click());
    expect(manage).toHaveBeenLastCalledWith(false, "p1");
    // Few rows: no 「全部」.
    act(() => root.render(h(ServicesEntry, { ov, all: new Map(rows.map((r) => [r.key, r])), rows: [live], here: { ...here, rows: mine.slice(0, 2) }, searching: false, triage: 0, manage })));
    expect(host.querySelector("[data-services-entry-project-all]")).toBeNull();
    expect(host.querySelectorAll("[data-services-entry-list=project] [data-service-entry-row]")).toHaveLength(2);
  });

  it("B1: 本项目, a recent row and a pin draw the project's chosen icon from their own host (same id on two hosts)", () => {
    const mine = [row(sv("pa", { projectId: "p1" }))];
    const ov = api({ pins: [{ key: live.key, name: "live" }], pinned: new Set([live.key]), projectOf: (r: Row) => ({ hostId: r.key === live.key ? "host-a" : "host-b", id: "p1", name: "Alpha", badge: "A", color: "#36f", directorId: null, director: null }) });
    act(() => root.render(h(ServicesEntry, { ov, all: new Map(rows.map((r) => [r.key, r])), rows: [sleepy], here: { hostId: "host-a", id: "p1", name: "Alpha", badge: "A", color: "#36f", rows: mine }, searching: false, triage: 0, manage: vi.fn() })));
    const badge = (el: Element | null) => el?.querySelector("[data-project-badge]")?.textContent;
    expect(badge(host.querySelector("[data-services-entry-list=project] h2"))).toBe("🚀");
    expect(badge([...host.querySelectorAll<HTMLElement>("[data-service-pin]")].find((e) => e.dataset.servicePin === live.key) ?? null)).toBe("🚀");
    expect(badge([...host.querySelectorAll<HTMLElement>("[data-services-entry-list=recent] [data-service-entry-row]")].find((e) => e.dataset.serviceEntryRow === sleepy.key) ?? null)).toBe("🐟");
  });

  it("entry rows take the management menu: right-click and ⋯ build ov.menu(row); a stale row has none", () => {
    const menu = vi.fn(() => [{ label: "services.entry.viewInManage", onSelect: vi.fn() }]);
    const ov = api({ menu, stale: (r: Row) => r.key === page.key });
    act(() => root.render(h(ServicesEntry, { ov, all: new Map(rows.map((r) => [r.key, r])), rows: [live, page], searching: false, triage: 0, manage: vi.fn() })));
    const li = host.querySelector<HTMLElement>(`[data-service-entry-row='${live.key}']`)!;
    act(() => { li.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
    expect(menu).toHaveBeenLastCalledWith(live);
    act(() => li.querySelector<HTMLButtonElement>("[data-service-entry-more]")!.click());
    expect(menu).toHaveBeenCalledTimes(2);
    menu.mockClear();
    act(() => { host.querySelector(`[data-service-entry-row='${page.key}']`)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
    expect(menu).not.toHaveBeenCalled();
  });

  // UI audit P1-12 (item-with-actions rule 4): a stale entry keeps 打开 / ⋯ in place and says why; nothing runs.
  it("a stale entry's 打开 and ⋯ stay in place with the reason, and do nothing", () => {
    const menu = vi.fn(() => []), open = vi.fn();
    const ov = api({ menu, open, stale: (r: Row) => r.key === page.key });
    act(() => root.render(h(ServicesEntry, { ov, all: new Map(rows.map((r) => [r.key, r])), rows: [page], searching: false, triage: 0, manage: vi.fn() })));
    const li = host.querySelector<HTMLElement>(`[data-service-entry-row='${page.key}']`)!;
    for (const sel of ["[data-service-name]", "[data-service-entry-open]", "[data-service-entry-more]"]) {
      const b = li.querySelector<HTMLButtonElement>(sel)!;
      expect(b.className).not.toContain("disabled:hidden");
      expect(b.getAttribute("data-disabled-reason")).toBe("services.reason.stale");
      act(() => b.click());
    }
    expect(open).not.toHaveBeenCalled();
    expect(menu).not.toHaveBeenCalled();
  });

  // Review P1-12 r1 P2: the overview row's name and a pinned card's 打开 said nothing while greyed (native disabled).
  it("a stale or archived overview row's name and a stale pin's 打开 say why; left or middle click opens nothing", () => {
    const open = vi.fn();
    const shelved = row(sv("shelved", { archived: true } as Partial<ServiceView>));
    const all = [live, page, shelved];
    const ov = api({ open, stale: (r: Row) => r.key === page.key, pins: [{ key: page.key, name: "page" }], pinned: new Set([page.key]) });
    act(() => root.render(h(ServiceOverview, { ov, rows: all, counts: O.tileCounts(all, ctx), organize: true, pinnedCount: 0, groups: [{ key: "g", label: "Group", hostId: "h1", projectId: null, rows: all }] })));
    const nameOf = (r: Row) => host.querySelector<HTMLButtonElement>(`[data-service-row='${r.key}'] [data-service-name]`)!;
    const press = (b: HTMLButtonElement) => act(() => { b.click(); b.dispatchEvent(new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 })); });
    expect(nameOf(page).getAttribute("data-disabled-reason")).toBe("services.reason.stale");
    expect(nameOf(shelved).getAttribute("data-disabled-reason")).toBe("services.reason.archived");
    for (const b of [nameOf(page), nameOf(shelved)]) {
      expect(b.disabled).toBe(false);
      press(b);
    }
    expect(open).not.toHaveBeenCalled();
    act(() => nameOf(live).click());
    expect(open).toHaveBeenCalledWith(live);

    open.mockClear();
    act(() => root.render(h(ServicesEntry, { ov, all: new Map(all.map((r) => [r.key, r])), rows: [], searching: false, triage: 0, manage: vi.fn() })));
    const pinOpen = host.querySelector<HTMLButtonElement>(`[data-service-pin='${page.key}'] [data-service-pin-open]`)!;
    expect(pinOpen.getAttribute("data-disabled-reason")).toBe("services.reason.stale");
    press(pinOpen);
    expect(open).not.toHaveBeenCalled();
  });
});

// Review P1-12 r1 P2: ReasonButton passed the middle click through — 管理服务's name opened a new tab for a disconnected or
// archived service. Blocked, a middle click does nothing; unblocked it still reaches onAuxClick.
describe("ReasonButton middle click", () => {
  it("is swallowed while blocked and passed through otherwise", async () => {
    const { ReasonButton } = await import("../src/renderer/src/components/ReasonButton");
    const div = document.body.appendChild(document.createElement("div"));
    const r = createRoot(div);
    const aux = vi.fn();
    const mid = () => act(() => { div.querySelector("button")!.dispatchEvent(new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 })); });
    act(() => r.render(h(ReasonButton, { reason: "services.reason.stale", onAuxClick: aux }, "x")));
    mid();
    expect(aux).not.toHaveBeenCalled();
    act(() => r.render(h(ReasonButton, { reason: null, onAuxClick: aux }, "x")));
    mid();
    expect(aux).toHaveBeenCalledTimes(1);
    act(() => r.unmount());
    div.remove();
  });
});
