// @vitest-environment jsdom
// 项目 › 构筑 › 流量 (G5; design §3.4):
// - the newest page first with the host's counts (a count it does not give is —, never 0), 加载更早的 for the next page;
// - 刷新 reads only what is new (`after` the last read's seq) and puts it on top; filters are asked of the host;
// - a read saying continuity broke shows the note; an incremental one reads a fresh snapshot;
// - a row's reason: 当时 / 现在 / 下一步 as the host gives them; facts that are gone say so (never today's state);
// - 用这条事件预演 opens 预演 with the event as the sample; a failed read says so with its code, never an empty list.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrafficQuery, TrafficRow } from "../src/shared/workModes";

const fx = vi.hoisted(() => ({
  api: null as unknown,
  calls: [] as { name: string; args: unknown[] }[],
  catalog: {} as Record<string, string>,
  opened: [] as unknown[],
}));
const fill = (text: string, vars?: Record<string, unknown>) => text.replace(/\{(\w+)\}/g, (all, name: string) => (vars && name in vars ? String(vars[name]) : all));

vi.mock("../src/renderer/src/bridge", () => ({
  api: { openExternal: () => Promise.resolve() }, apiFor: () => ({}), onEvent: () => () => {}, cleanIpcMessage: (m: string) => m,
  bridge: { on: () => () => {} },
}));
vi.mock("../src/renderer/src/lib/hostLists", async (original) => ({
  ...(await original<object>()),
  hostApi: () => new Proxy({}, {
    get: (_t, name: string) => (...args: unknown[]) => {
      fx.calls.push({ name, args });
      return (fx.api as Record<string, (...a: unknown[]) => unknown>)[name]!(...args);
    },
  }),
}));
vi.mock("../src/renderer/src/store", async (original) => ({ ...(await original<object>()), featuresOf: () => new Set(["work-modes-v1"]) }));
vi.mock("../src/renderer/src/i18n", async (original) => ({
  ...(await original<object>()),
  useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => fill(fx.catalog[key] ?? key, vars), locale: "zh-CN" }),
  translate: (key: string, vars?: Record<string, unknown>) => fill(fx.catalog[key] ?? key, vars),
}));
vi.mock("../src/renderer/src/lib/undoToast", () => ({ offerUndo: () => {}, deferWithUndo: () => {} }));
vi.mock("../src/renderer/src/lib/shelves", async (original) => ({ ...(await original<object>()), showShelfToast: () => {} }));
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => true, useModulePref: (_m: string, _k: string, d: unknown) => [d, () => {}], useModuleStatuses: () => new Map() }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { side: { open: () => ({ status: "opened" }) }, refs: {}, ui: { notice: () => {}, openPage: (...a: unknown[]) => fx.opened.push(a) } } }));
vi.mock("../src/renderer/src/modules/work-modes/graphLook", () => ({
  useMemberLooks: (_host: string, ids: readonly string[]) => new Map(ids.map((id) => [id, { row: null, signal: "idle", needs: null, paused: false, director: id === "eva" }])),
}));

const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
const { zhCN: moduleZh } = await import("../src/renderer/src/modules/work-modes/i18n");
fx.catalog = { ...zhCN, ...moduleZh } as Record<string, string>;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MEMBERS = ["eva", "mika", "alden", "helper", "kai", "lead"];

async function open(wm: string, over?: (api: Record<string, unknown>) => void) {
  vi.resetModules();
  vi.stubGlobal("location", { search: `?wm=${wm}` });
  const { mock } = await import("../src/renderer/src/modules/work-modes/mock");
  const core = { projectRecords: () => ({ projects: { projects: [{ project_id: "desktop", director_cutex_session_id: "eva" }] } }), emitHost: () => {} };
  const api = mock.api!(core as never) as Record<string, unknown>;
  over?.(api);
  fx.api = api;
  const { useApp } = await import("../src/renderer/src/store");
  useApp.setState({
    sidebar: {
      active: MEMBERS.map((id) => ({ cutexSessionId: id, displayName: id[0]!.toUpperCase() + id.slice(1) })),
      retired: [],
      hostRows: Object.fromEntries(MEMBERS.map((id) => [id, { projectId: "desktop" }])),
    } as never,
  });
  return { page: await import("../src/renderer/src/modules/work-modes/Page") };
}

describe("构筑 › 流量", { timeout: 30_000 }, () => {
  let node: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    node = document.createElement("div");
    document.body.append(node);
    root = createRoot(node);
    fx.calls = [];
    fx.opened = [];
    localStorage.clear();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 1000, bottom: 600, width: 1000, height: 600, toJSON: () => ({}) } as DOMRect);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => void (await new Promise((r) => setTimeout(r, 0)))); };
  const q = <E extends HTMLElement = HTMLElement>(sel: string) => node.querySelector<E>(sel);
  const click = async (el: HTMLElement | null) => { await act(async () => { el!.click(); }); await flush(); };
  const radio = (label: string) => [...node.querySelectorAll<HTMLButtonElement>("[role=radio]")].find((b) => b.textContent === label)!;
  const setValue = async (el: HTMLSelectElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
    await act(async () => { setter.call(el, value); el.dispatchEvent(new Event("change", { bubbles: true })); });
    await flush();
  };
  const reads = () => fx.calls.filter((c) => c.name === "workModesTraffic").map((c) => c.args[1] as TrafficQuery);
  const rows = () => [...node.querySelectorAll<HTMLElement>("[data-work-mode-traffic-row]")].map((r) => r.dataset.workModeTrafficRow);
  const count = (key: string) => q(`[data-work-mode-traffic-count='${key}']`)!.textContent!;
  const toTraffic = async (wm: string, over?: (api: Record<string, unknown>) => void) => {
    const { page } = await open(wm, over);
    await act(async () => root.render(h(page.WorkModesPage as never, { hostId: "local", projectId: "desktop" } as never)));
    await flush();
    await click(radio(fx.catalog["work-modes.view.traffic"]!));
  };

  it("the newest page first with the host's counts (a count it does not give is —, not 0); 加载更早的 reads the next page", async () => {
    await toTraffic("traffic");
    expect(reads()).toHaveLength(1);
    const first = reads()[0]!;
    expect(first.limit).toBe(50);
    expect(first.after).toBeUndefined();
    // 最近 24 小时 by default.
    expect(Date.now() - Date.parse(first.from!)).toBeGreaterThan(86_000_000);
    expect(rows()).toHaveLength(50);
    expect(rows()[0]).toBe("ev-75");
    expect(count("resultQueued")).toBe(`${fx.catalog["work-modes.disp.resultQueued"]} —`);
    expect(count("sealed")).toBe(`${fx.catalog["work-modes.disp.sealed"]} 0`);
    await click(q("[data-work-mode-traffic-more]"));
    expect(reads().at(-1)).toMatchObject({ cursor: "50", limit: 50 });
    expect(rows()).toHaveLength(75);
    expect(rows().at(-1)).toBe("ev-1");
    expect(q("[data-work-mode-traffic-more]")).toBeNull();
  });

  it("刷新 reads only what is new (after the last seq) and puts it on top", async () => {
    await toTraffic("traffic");
    const before = reads().length;
    const held = Number(count("held").split(" ").at(-1));
    await click(q("[data-work-mode-traffic-refresh]"));
    // What is new (after the last seq), then one snapshot page for the counts (contract: never narrowed by after).
    const [asked, counted] = reads().slice(before);
    expect(asked!.after).toBe("1075");
    expect(asked!.cursor).toBeUndefined();
    expect(counted).toMatchObject({ limit: 1 });
    expect(counted!.after).toBeUndefined();
    expect(rows()[0]).toBe("ev-76");
    expect(rows()).toHaveLength(51);
    expect(count("held")).toBe(`${fx.catalog["work-modes.disp.held"]} ${held + 1}`);
    await click(q("[data-work-mode-traffic-refresh]"));
    expect(reads().filter((x) => x.after).at(-1)!.after).toBe("1076");
    expect(rows().slice(0, 2)).toEqual(["ev-77", "ev-76"]);
  });

  it("filters are asked of the host: channel, result, a member and its direction, time", async () => {
    await toTraffic("traffic");
    expect(q("[data-work-mode-traffic-direction]")).toBeNull();
    await setValue(q<HTMLSelectElement>("[data-work-mode-traffic-member]")!, "mika");
    expect(reads().at(-1)).toMatchObject({ sessionId: "mika" });
    expect(reads().at(-1)!.direction).toBeUndefined();
    await setValue(q<HTMLSelectElement>("[data-work-mode-traffic-direction]")!, "send");
    expect(reads().at(-1)).toMatchObject({ sessionId: "mika", direction: "send" });
    for (const id of rows()) expect(q(`[data-work-mode-traffic-row='${id}'] td:nth-child(2)`)!.textContent!.split("→")[0]).toContain("Mika");
    await setValue(q<HTMLSelectElement>("[data-work-mode-traffic-result-filter]")!, "held");
    await setValue(q<HTMLSelectElement>("[data-work-mode-traffic-channel]")!, "delegate");
    await setValue(q<HTMLSelectElement>("[data-work-mode-traffic-span]")!, "all");
    const last = reads().at(-1)!;
    expect(last).toMatchObject({ sessionId: "mika", direction: "send", disposition: "held", channel: "delegate" });
    expect(last.from).toBeUndefined();
    // Nothing matches: said, not an error.
    if (!rows().length) expect(q("[data-work-mode-traffic-empty]")).not.toBeNull();
  });

  it("gap: the note shows and the unknown counts are —; an incremental read that says gap reads a fresh snapshot", async () => {
    await toTraffic("gap");
    expect(q("[data-work-mode-traffic-gap]")).not.toBeNull();
    expect(count("accepted")).toBe(`${fx.catalog["work-modes.disp.accepted"]} —`);
    await click(q("[data-work-mode-traffic-gap] button"));
    expect(q("[data-work-mode-traffic-gap]")).toBeNull();
    const before = reads().length;
    await click(q("[data-work-mode-traffic-refresh]"));
    const after = reads().slice(before);
    expect(after[0]!.after).toBe("1009");
    // Continuity broke: the kept rows are dropped and the newest page read again, with the note.
    expect(after[1]!.after).toBeUndefined();
    expect(after[1]!.cursor).toBeUndefined();
    expect(q("[data-work-mode-traffic-gap]")).not.toBeNull();
    expect(rows()[0]).toBe("ev-9");
  });

  it("a row's reason: 当时 / 现在 / 下一步; facts that are gone say so, never today's state instead", async () => {
    await toTraffic("gap");
    await click(q("[data-work-mode-traffic-row='ev-7']"));
    const panel = q("[data-work-mode-traffic-reason='ev-7']")!;
    expect(fx.calls.filter((c) => c.name === "workModesReason").map((c) => c.args[1])).toEqual(["ev-7"]);
    expect(panel.querySelector("[data-work-mode-traffic-then-gone]")!.textContent).toBe(fx.catalog["work-modes.traffic.thenGone"]);
    expect(panel.querySelector("[data-work-mode-traffic-part='then'] dl")).toBeNull();
    expect(panel.querySelector("[data-work-mode-traffic-changes]")!.textContent).toBe(fill(fx.catalog["work-modes.traffic.changes"]!, { facts: "未知", policy: "未知", outcome: "未知" }));
    expect(panel.querySelector("[data-work-mode-traffic-next-action='requestSubmit']")!.textContent).toBe(fx.catalog["work-modes.channel.requestSubmit"]);
    // Another row: its own reason, as it was then.
    await click(q("[data-work-mode-traffic-row='ev-9']"));
    const held = q("[data-work-mode-traffic-reason='ev-9']")!;
    expect(held.querySelector("[data-work-mode-traffic-part='then'] dl")!.textContent).toContain(fx.catalog["work-modes.effect.hold"]);
    expect(held.querySelector("[data-work-mode-traffic-part='next']")!.textContent).toContain(fx.catalog["work-modes.traffic.nextNone"]);
    // 在项目通信中查看: the project's communications, about the sender.
    await click(held.querySelector<HTMLElement>("[data-work-mode-traffic-comms]"));
    expect(fx.opened.at(-1)).toEqual(["projects.page", { project: "desktop", tab: "communications", focus: "alden" }]);
  });

  it("用这条事件预演 opens 预演 with the event as the sample, also one older than the recent events offered there", async () => {
    await toTraffic("traffic");
    await click(q("[data-work-mode-traffic-more]"));
    await click(q("[data-work-mode-traffic-row='ev-3']"));
    await click(q("[data-work-mode-traffic-try]"));
    expect(q("[data-work-mode-preview]")).not.toBeNull();
    const pick = q<HTMLSelectElement>("[data-work-mode-preview-form] select")!;
    expect(pick.value).toBe("ev-3");
    expect([...pick.options].some((o) => o.value === "ev-3")).toBe(true);
  });

  it("review r49 G5 P3: the reason code is asked once typing pauses; a later read that gets through clears a failure", async () => {
    let fail = true;
    await toTraffic("traffic", (api) => {
      const real = api.workModesTraffic as (...a: unknown[]) => Promise<unknown>;
      api.workModesTraffic = async (...a: unknown[]) => ((a[1] as TrafficQuery).after && fail ? { ok: false, code: "unreachable", message: "offline" } : real(...a));
    });
    await click(q("[data-work-mode-traffic-refresh]"));
    expect(q("[data-work-mode-traffic-error]")!.textContent).toContain("unreachable");
    fail = false;
    await click(q("[data-work-mode-traffic-refresh]"));
    expect(q("[data-work-mode-traffic-error]")).toBeNull();
    const input = node.querySelector<HTMLInputElement>("[data-work-mode-traffic] input")!;
    const before = reads().length;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    for (const text of ["p", "po", "poo", "pool_full"]) await act(async () => { setter.call(input, text); input.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(reads().length).toBe(before);
    await act(async () => void (await new Promise((r) => setTimeout(r, 450))));
    await flush();
    expect(reads().slice(before).map((x) => x.reason)).toEqual(["pool_full"]);
  });

  it("review r49 G5 P3-5: 用这条事件预演 does not cover a failed read of the recent events", async () => {
    await toTraffic("traffic", (api) => {
      const real = api.workModesTraffic as (...a: unknown[]) => Promise<unknown>;
      // 预演's recent events (limit 20) fail; 流量's own reads work.
      api.workModesTraffic = async (...a: unknown[]) => ((a[1] as TrafficQuery).limit === 20 ? { ok: false, code: "brand_new_refusal", message: "no" } : real(...a));
    });
    await click(q("[data-work-mode-traffic-row='ev-70']"));
    await click(q("[data-work-mode-traffic-try]"));
    const pick = q<HTMLSelectElement>("[data-work-mode-preview-form] select")!;
    expect(pick.value).toBe("ev-70");
    expect(pick.options[0]!.textContent).toContain("brand_new_refusal");
  });

  it("very long names are cut with the whole name on hover; another host's member keeps @host", async () => {
    await toTraffic("traffic");
    const cell = q("[data-work-mode-traffic-row='ev-73'] td:nth-child(2)")!;
    const names = [...cell.querySelectorAll<HTMLElement>("[data-tip]")];
    expect(names.map((n) => n.dataset.tip)).toEqual(["Kai", "backend-maintenance-agent-with-a-very-long-session-name@remote-remote-maintenance-host"]);
    expect(names.every((n) => n.className.includes("truncate"))).toBe(true);
  });

  it("a failed read says so with its code — never an empty list", async () => {
    await toTraffic("traffic", (api) => { api.workModesTraffic = async () => ({ ok: false, code: "unreachable", message: "offline" }); });
    expect(q("[data-work-mode-traffic-error]")!.textContent).toContain("unreachable");
    expect(q("[data-work-mode-traffic-empty]")).toBeNull();
    expect(q("[data-work-mode-traffic-table]")).toBeNull();
  });
});

// The store against a host whose answers the test writes (review r49 G5 probes made tests).
describe("构筑 › 流量's reads (review r49 G5)", { timeout: 60_000 }, () => {
  const row = (n: number) => ({ eventId: `e${n}`, seq: String(n), at: new Date(Date.now() - (10000 - n) * 1000).toISOString(), logicalId: "l", generation: 1, channel: "delegate", stage: "deliver", source: null, target: null, disposition: n % 2 ? "held" : "accepted", reason: null, attempt: 1 });
  const count = (rows: { disposition: string }[]) => { const c: Record<string, number> = {}; for (const r of rows) c[r.disposition] = (c[r.disposition] ?? 0) + 1; return c; };
  const store = async () => { vi.resetModules(); return import("../src/renderer/src/modules/work-modes/traffic"); };

  it("P1: an incremental read never replaces the counts with the new events' own; they are the host's whole count again", async () => {
    const tr = await store();
    let all = Array.from({ length: 20 }, (_, i) => row(i + 1)).reverse();
    const asked: TrafficQuery[] = [];
    // A host that (wrongly, as the first mock did) counts only what `after` matched: the desktop must not take those.
    fx.api = { workModesTraffic: async (_p: string, q: TrafficQuery) => {
      asked.push(q);
      const rows = all.filter((r) => !q.after || Number(r.seq) > Number(q.after));
      return { ok: true, value: { items: rows.slice(0, q.limit ?? 50), nextCursor: null, seq: String(all.length), gap: false, counts: count(q.after ? rows : all) } };
    } };
    await tr.loadTraffic("h", "p", tr.ALL_TRAFFIC);
    expect(tr.useTrafficStore.getState().reads["h\np"]!.counts).toEqual({ accepted: 10, held: 10 });
    all = [row(21), ...all];
    await tr.refreshTraffic("h", "p", tr.ALL_TRAFFIC);
    const after = tr.useTrafficStore.getState().reads["h\np"]!;
    expect(after.rows).toHaveLength(21);
    expect(after.counts).toEqual({ accepted: 10, held: 11 });
    expect(after.countsStale).toBe(false);
    // The counts came from a snapshot page: neither after nor cursor.
    expect(asked.at(-1)!.after).toBeUndefined();
    expect(asked.at(-1)!.cursor).toBeUndefined();
    // Reading them again fails: the kept ones stay, marked as maybe changed — never the new events' own.
    all = [row(22), ...all];
    fx.api = { workModesTraffic: async (_p: string, q: TrafficQuery) => q.after
      ? { ok: true, value: { items: [row(22)], nextCursor: null, seq: "22", gap: false, counts: { accepted: 1 } } }
      : { ok: false, code: "unreachable", message: "offline" } };
    await tr.refreshTraffic("h", "p", tr.ALL_TRAFFIC);
    const kept = tr.useTrafficStore.getState().reads["h\np"]!;
    expect(kept.counts).toEqual({ accepted: 10, held: 11 });
    expect(kept.countsStale).toBe(true);
  });

  it("P2: more new events than one refresh reads is a gap — the note and a fresh snapshot, nothing skipped silently", async () => {
    const tr = await store();
    let all = Array.from({ length: 10 }, (_, i) => row(i + 1)).reverse();
    fx.api = { workModesTraffic: async (_p: string, q: TrafficQuery) => {
      const rows = all.filter((r) => !q.after || Number(r.seq) > Number(q.after));
      const start = q.cursor ? Number(q.cursor) : 0, size = q.limit ?? 50;
      return { ok: true, value: { items: rows.slice(start, start + size), nextCursor: start + size < rows.length ? String(start + size) : null, seq: String(all.length), gap: false, counts: null } };
    } };
    await tr.loadTraffic("h", "p", tr.ALL_TRAFFIC);
    all = [...Array.from({ length: 600 }, (_, i) => row(11 + i)).reverse(), ...all];
    await tr.refreshTraffic("h", "p", tr.ALL_TRAFFIC);
    const s = tr.useTrafficStore.getState().reads["h\np"]!;
    expect(s.gapAt).not.toBeNull();
    // The newest page again, the rest reachable with 加载更早的: no hole between what is shown and what is older.
    expect(s.rows.map((r) => Number(r.seq))).toEqual(Array.from({ length: 50 }, (_, i) => 610 - i));
    expect(s.nextCursor).not.toBeNull();
  });

  it("a filter changed while 加载更早的 is on its way: only the new filter's rows", async () => {
    const tr = await store();
    let release: (() => void) | null = null;
    fx.api = { workModesTraffic: async (_p: string, q: TrafficQuery) => {
      if (q.cursor) await new Promise<void>((r) => { release = r; });
      const ch = q.channel ?? "any";
      return { ok: true, value: { items: [{ ...row(q.cursor ? 1 : 2), eventId: `${ch}-${q.cursor ? "old" : "new"}` }], nextCursor: q.cursor ? null : "c", seq: "2", gap: false, counts: {} } };
    } };
    await tr.loadTraffic("h", "p", tr.ALL_TRAFFIC);
    const more = tr.moreTraffic("h", "p");
    await new Promise((r) => setTimeout(r, 10));
    const other = { ...tr.ALL_TRAFFIC, channel: "tell" };
    await tr.loadTraffic("h", "p", other);
    release!();
    await more;
    const s = tr.useTrafficStore.getState().reads["h\np"]!;
    expect(s.of).toBe(tr.filtersKey(other));
    expect(s.rows.map((r) => r.eventId)).toEqual(["tell-new"]);
  });

  it("the time window starts anew at every snapshot read", async () => {
    const tr = await store();
    const asked: TrafficQuery[] = [];
    fx.api = { workModesTraffic: async (_p: string, q: TrafficQuery) => { asked.push(q); return { ok: true, value: { items: [], nextCursor: null, seq: "0", gap: false, counts: {} } }; } };
    await tr.loadTraffic("h", "p", { ...tr.ALL_TRAFFIC, span: "1h" }, 1_000_000_000_000);
    await tr.loadTraffic("h", "p", { ...tr.ALL_TRAFFIC, span: "1h" }, 1_000_000_600_000);
    expect(asked.map((q) => Date.parse(q.from!))).toEqual([1_000_000_000_000 - 3_600_000, 1_000_000_600_000 - 3_600_000]);
  });
});

describe("构筑 › 流量's pure parts", () => {
  const row = (n: number, seq = String(1000 + n)): TrafficRow => ({ eventId: `e${n}`, seq, at: new Date(n * 1000).toISOString(), logicalId: `l${n}`, generation: 1, channel: "tell", stage: "deliver", source: null, target: null, disposition: "accepted", reason: null, attempt: 1 });

  it("rows: each event once, newest first by seq (as a number); the newer read's copy wins", async () => {
    const tr = await import("../src/renderer/src/modules/work-modes/traffic");
    const merged = tr.mergeRows([row(2), row(1)], [{ ...row(2), disposition: "read" }, row(10)]);
    expect(merged.map((r) => r.eventId)).toEqual(["e10", "e2", "e1"]);
    expect(merged[1]!.disposition).toBe("read");
    // "999" < "1000" as numbers, not as text.
    expect(tr.mergeRows([], [row(1, "999"), row(2, "1000")]).map((r) => r.eventId)).toEqual(["e2", "e1"]);
  });

  it("counts: every known result (— when not given), then the host's other keys raw; null is all unknown", async () => {
    const tr = await import("../src/renderer/src/modules/work-modes/traffic");
    const line = tr.countsLine({ accepted: 3, brand_new: 2 });
    expect(line.find((c) => c.key === "accepted")).toEqual({ key: "accepted", value: 3, known: true });
    expect(line.find((c) => c.key === "held")!.value).toBeNull();
    expect(line.at(-1)).toEqual({ key: "brand_new", value: 2, known: false });
    expect(tr.countsLine(null).every((c) => c.value === null)).toBe(true);
  });

  it("the query: direction only with a member; the time window from now; a reason code trimmed", async () => {
    const tr = await import("../src/renderer/src/modules/work-modes/traffic");
    expect(tr.queryOf({ ...tr.ALL_TRAFFIC, direction: "send" }, 0)).toEqual({ from: new Date(-86_400_000).toISOString() });
    expect(tr.queryOf({ ...tr.ALL_TRAFFIC, member: "m", direction: "receive", reason: " pool_full ", span: "all" }, 0)).toEqual({ sessionId: "m", direction: "receive", reason: "pool_full" });
  });
});
