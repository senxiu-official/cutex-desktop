// @vitest-environment jsdom
// 后台页面保留 (owner 2026-12-06; design D:/at/release-slim/warm-cache-policy-20261206.md v2): the tier table, 自动, the
// owner's 自定义, the one pure selection (per class allowance from the last time each page left view, 常用 pages,
// protected and visible ones, one memory budget with a shared process counted once, pressure, 离开), 常用 tracking, the
// conversation limit, the Shelf layer's use of it and main's 离开 watch. Fake clocks throughout.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { getAppMetrics: () => [] }, powerMonitor: { on: vi.fn(), removeListener: vi.fn() }, BrowserWindow: { getAllWindows: () => [] } }));

import { autoTier, cleanKeepCustom, keepClassOfKind, keepCustomized, keepPlan, KEEP_TIERS, resolveKeepPolicy, type KeepEntry, type KeepPolicy } from "../src/renderer/src/lib/keepAlivePolicy";
import { favouriteKeys, keepFavouritesTesting, recordReturn } from "../src/renderer/src/lib/keepFavourites";
import { idleViews } from "../src/renderer/src/lib/warmViews";
import { mountPlan } from "../src/renderer/src/lib/sideKeep";
import { migrateKeepCustom } from "../src/renderer/src/lib/prefs";
import { AwayTracker, AWAY_AFTER_MS } from "../src/main/keepAliveSignals";

const GIB = 1024;
const MIN = 60_000;
const NOW = 10_000_000_000;
const LOOSE = KEEP_TIERS.loose;
const hidden = (key: string, cls: KeepEntry["cls"], agoMin: number, extra: Partial<KeepEntry> = {}): KeepEntry => ({ key, cls, visible: false, lastSeen: NOW - agoMin * MIN, ...extra });
const plan = (entries: KeepEntry[], p: KeepPolicy = LOOSE, opts: Partial<{ pressure: boolean; away: boolean; favourites: string[] }> = {}) =>
  keepPlan(entries, NOW, p, { pressure: false, away: false, ...opts });
const kept = (d: ReturnType<typeof plan>) => [...d.kept].sort();

describe("tiers", () => {
  it("自动 picks by installed memory: ≤16 GiB 省内存, under 64 GiB 标准, else 宽松 (EVA's 96 GiB: 宽松); unknown: 标准", () => {
    expect(autoTier(16 * GIB)).toBe("save");
    expect(autoTier(15.8 * GIB)).toBe("save");
    expect(autoTier(32 * GIB)).toBe("standard");
    expect(autoTier(63.9 * GIB)).toBe("loose");
    expect(autoTier(93.1 * GIB)).toBe("loose");
    expect(autoTier(null)).toBe("standard");
  });
  it("the design's table: 宽松 = native 16/45, site 10/20, tabs 14/20, services 10/20, previews 5/15, 1.5 GiB, 常用 3/60, conversations 12/24h", () => {
    expect(LOOSE.classes).toEqual({ native: { pages: 16, idleMin: 45 }, site: { pages: 10, idleMin: 20 }, tab: { pages: 14, idleMin: 20 }, service: { pages: 10, idleMin: 20 }, preview: { pages: 5, idleMin: 15 } });
    expect(LOOSE.budgetMB).toBe(1536);
    expect(LOOSE.favourites).toEqual({ count: 3, idleMin: 60 });
    expect(LOOSE.conversations).toEqual({ count: 12, idleMin: 1440 });
    expect(KEEP_TIERS.save.budgetMB).toBe(384);
    expect(KEEP_TIERS.standard.classes.site).toEqual({ pages: 6, idleMin: 15 });
  });
  it("自定义 lines override the tier; out-of-range values are clamped, unknown ones dropped, 不限 kept", () => {
    const custom = cleanKeepCustom({ classes: { site: { pages: 99, idleMin: null }, tab: { idleMin: 1 }, bogus: { pages: 3 } }, budgetMB: 100 });
    expect(custom).toEqual({ classes: { site: { pages: 20, idleMin: null }, tab: { idleMin: 5 } }, budgetMB: 256 });
    expect(keepCustomized(custom)).toBe(true);
    expect(keepCustomized({})).toBe(false);
    const { tier, policy } = resolveKeepPolicy("auto", 96 * GIB, custom);
    expect(tier).toBe("loose");
    expect(policy.classes.site).toEqual({ pages: 20, idleMin: null });
    expect(policy.classes.tab).toEqual({ pages: 14, idleMin: 5 });
    expect(policy.budgetMB).toBe(256);
    expect(resolveKeepPolicy("save", 96 * GIB).tier).toBe("save");
  });
  it("an explicitly chosen old 隐藏时保持加载 count becomes the 组件 line once; the default 4 keeps the tier", () => {
    expect(migrateKeepCustom(undefined, 8)).toEqual({ classes: { native: { pages: 8 } } });
    expect(migrateKeepCustom(undefined, 4)).toEqual({});
    expect(migrateKeepCustom(undefined, undefined)).toEqual({});
    expect(migrateKeepCustom({}, 8)).toEqual({}); // stored already (the owner reset it): no second migration
  });
  it("Shelf kinds: agent web tabs count as tabs, a site's own page (WhatsApp) as a site page, others as components", () => {
    expect(keepClassOfKind("browser.tab")).toBe("tab");
    expect(keepClassOfKind("whatsapp.web")).toBe("site");
    expect(keepClassOfKind("notes.board")).toBe("native");
  });
});

describe("keepPlan", () => {
  it("per class: the most recently seen hidden pages within the allowance; the oldest past it go (count)", () => {
    const entries = Array.from({ length: 11 }, (_, i) => hidden(`s${i}`, "site", i + 1));
    const d = plan(entries);
    expect(d.kept.size).toBe(10);
    expect(d.kept.has("s10")).toBe(false);
    expect(d.evicted.get("s10")).toBe("count");
  });
  it("counts from the last time the page left view: exactly at its minutes it stays, a moment later it goes (idle)", () => {
    const d = keepPlan([{ key: "edge", cls: "site", visible: false, lastSeen: NOW - 20 * MIN }, { key: "late", cls: "site", visible: false, lastSeen: NOW - 20 * MIN - 1 }], NOW, LOOSE, { pressure: false, away: false });
    expect(kept(d)).toEqual(["edge"]);
    expect(d.evicted.get("late")).toBe("idle");
  });
  it("classes have their own allowances: many hidden site pages do not push out tabs or services", () => {
    const d = plan([...Array.from({ length: 12 }, (_, i) => hidden(`s${i}`, "site", i + 1)), hidden("t", "tab", 15), hidden("v", "service", 15)]);
    expect(d.kept.has("t")).toBe(true);
    expect(d.kept.has("v")).toBe(true);
  });
  it("visible and protected pages always stay and take no place; all protected may exceed the allowance", () => {
    const p = resolveKeepPolicy("loose", null, { classes: { site: { pages: 1 } } }).policy;
    const d = plan([hidden("a", "site", 1, { protectedBy: "media" }), hidden("b", "site", 2, { protectedBy: "lease" }), hidden("c", "site", 300, { protectedBy: "watch" }), hidden("d", "site", 3), { key: "v", cls: "site", visible: true, lastSeen: NOW }], p);
    expect(kept(d)).toEqual(["a", "b", "c", "d", "v"]);
    expect(d.keptBy.get("c")).toBe("protected");
    expect(d.keptBy.get("d")).toBe("recent");
  });
  it("heavy pages share one budget across classes; a process shared by pages counts once; past it the least recently seen go", () => {
    const p = resolveKeepPolicy("loose", null, { budgetMB: 512 }).policy;
    const d = plan([
      hidden("s1", "site", 1, { memory: { pid: 10, privateMB: 200 } }), hidden("s2", "site", 2, { memory: { pid: 10, privateMB: 200 } }),
      hidden("t1", "tab", 3, { memory: { pid: 11, privateMB: 250 } }), hidden("v1", "service", 4, { memory: { pid: 12, privateMB: 100 } }),
      hidden("n1", "native", 5),
    ], p);
    expect(kept(d)).toEqual(["n1", "s1", "s2", "t1"]);
    expect(d.evicted.get("v1")).toBe("memory");
  });
  it("memory not known counts as nothing (the allowance still limits it)", () => {
    const p = resolveKeepPolicy("loose", null, { budgetMB: 256 }).policy;
    expect(kept(plan([hidden("a", "site", 1), hidden("b", "site", 2)], p))).toEqual(["a", "b"]);
  });
  it("pressure keeps only pages on screen or protected", () => {
    const d = plan([hidden("a", "site", 1), hidden("n", "native", 1), hidden("p", "tab", 1, { protectedBy: "lease" }), { key: "v", cls: "tab", visible: true, lastSeen: NOW }], LOOSE, { pressure: true });
    expect(kept(d)).toEqual(["p", "v"]);
    expect(d.evicted.get("a")).toBe("pressure");
  });
  it("常用 pages stay past their class's minutes, up to the tier's count, at most one heavy, never a preview", () => {
    const entries = [hidden("site1", "site", 40), hidden("site2", "site", 41), hidden("n1", "native", 50), hidden("n2", "native", 52), hidden("pv", "preview", 30), hidden("n3", "native", 70)];
    const d = plan(entries, LOOSE, { favourites: ["site1", "site2", "pv", "n1", "n2", "n3"] });
    expect(kept(d)).toEqual(["n1", "n2", "site1"]);
    expect(d.keptBy.get("site1")).toBe("favourite");
    expect(d.kept.has("n3")).toBe(false); // past the 常用 minutes (60)
  });
  it("离开 keeps only the 常用 set besides pages on screen or protected", () => {
    const d = plan([hidden("a", "site", 1), hidden("fav", "native", 1), hidden("p", "tab", 2, { protectedBy: "media" })], LOOSE, { away: true, favourites: ["fav"] });
    expect(kept(d)).toEqual(["fav", "p"]);
    expect(d.evicted.get("a")).toBe("away");
  });
  it("seen again (lastSeen renewed) cancels a release that was due", () => {
    const stale = hidden("x", "site", 25);
    expect(plan([stale]).kept.has("x")).toBe(false);
    expect(plan([{ ...stale, lastSeen: NOW }]).kept.has("x")).toBe(true);
  });
  it("EVA 宽松: ten site pages looked at in a row stay for five minutes without a reload; 20 minutes after the last, only 常用 ones", () => {
    const at = (min: number) => NOW - min * MIN;
    const sites = Array.from({ length: 10 }, (_, i) => ({ key: `site${i}`, cls: "site" as const, visible: false, lastSeen: at(5 + (9 - i) * 0.5) }));
    expect(keepPlan(sites, NOW, LOOSE, { pressure: false, away: false }).kept.size).toBe(10);
    const later = keepPlan(sites, NOW + 20 * MIN, LOOSE, { pressure: false, away: false, favourites: ["site3"] });
    expect([...later.kept]).toEqual(["site3"]);
  });
});

describe("常用 pages", () => {
  beforeEach(() => keepFavouritesTesting.reset(null));
  it("need returns in two sittings over 7 days; quick back-and-forth counts once", () => {
    recordReturn("a", NOW); recordReturn("a", NOW + 10_000); recordReturn("a", NOW + 20 * MIN);
    expect(favouriteKeys(NOW + 21 * MIN)).toEqual([]); // one sitting
    recordReturn("a", NOW + 2 * 3600_000);
    expect(favouriteKeys(NOW + 2 * 3600_000)).toEqual(["a"]);
    recordReturn("b", NOW); recordReturn("b", NOW + 3600_000); recordReturn("b", NOW + 7200_000);
    expect(favouriteKeys(NOW + 7200_000)).toEqual(["b", "a"]); // three sittings rank first
    expect(favouriteKeys(NOW + 9 * 24 * 3600_000)).toEqual([]); // older than 7 days
  });
  it("persist per device (keys only)", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    keepFavouritesTesting.reset(storage);
    recordReturn("local\u0000tab", NOW); recordReturn("local\u0000tab", NOW + 3600_000);
    keepFavouritesTesting.reset(storage);
    expect(favouriteKeys(NOW + 3600_000)).toEqual(["local\u0000tab"]);
    expect([...store.values()].join("")).not.toMatch(/https?:/);
  });
});

describe("conversations", () => {
  it("a recent view idle past 24 h goes; one without a leave time (on screen) never does", () => {
    const left = new Map([["a", NOW - 24 * 60 * MIN - 1], ["b", NOW - 60 * MIN]]);
    expect(idleViews(["c", "a", "b"], left, NOW, 24 * 60)).toEqual(["a"]);
  });
});

describe("the Shelf layer's mount plan with the policy", () => {
  const base = { kept: [] as string[], held: new Set<string>(), modeKept: [] as string[], keepHidden: 4 };
  const keep = (lastSeen: Record<string, number>, policy: KeepPolicy = LOOSE, extra: Partial<{ pressure: boolean; away: boolean; favourites: string[] }> = {}) =>
    ({ classOf: () => "native" as const, lastSeen: (id: string) => lastSeen[id] ?? NOW, now: NOW, policy, pressure: false, away: false, favourites: [], ...extra });
  it("hidden components stay within the class's minutes and go past them; a held one stays regardless", () => {
    const step1 = mountPlan({ ...base, onScreen: ["a", "b", "c"], keepable: () => true, keep: keep({}) });
    const step2 = mountPlan({ ...base, kept: step1.kept, onScreen: [], keepable: () => true, held: new Set(["c"]), keep: keep({ a: NOW - 44 * MIN, b: NOW - 46 * MIN, c: NOW - 999 * MIN }) });
    expect(step2.mounted).toEqual(["a", "c"]);
    expect(step2.evicted.get("b")).toBe("idle");
  });
  it("a page the browser's view cache manages takes no place here (not keepable): it unmounts once that cache lets go", () => {
    const managed = new Set(["web"]);
    const step1 = mountPlan({ ...base, onScreen: ["web", "n"], keepable: (id) => !managed.has(id), keep: keep({}) });
    const step2 = mountPlan({ ...base, kept: step1.kept, onScreen: [], keepable: (id) => !managed.has(id), keep: keep({}) });
    expect(step2.mounted).toEqual(["n"]);
  });
  it("without a policy the old count applies (unchanged callers)", () => {
    const step1 = mountPlan({ ...base, onScreen: ["a", "b", "c"], keepable: () => true, keepHidden: 2 });
    expect(mountPlan({ ...base, kept: step1.kept, onScreen: [], keepable: () => true, keepHidden: 2 }).mounted).toEqual(["a", "b"]);
  });
});

describe("离开 in main", () => {
  it("only after 5 minutes with no owner window shown (or the screen locked); coming back ends it at once", () => {
    const t = new AwayTracker();
    expect(t.update(false, 0)).toBe(false);
    expect(t.update(false, AWAY_AFTER_MS - 1)).toBe(false);
    expect(t.update(false, AWAY_AFTER_MS)).toBe(true);
    expect(t.away).toBe(true);
    expect(t.update(true, AWAY_AFTER_MS + 10)).toBe(true);
    expect(t.away).toBe(false);
    // A minute away (another app in front for a while) is not 离开.
    t.update(false, 1_000_000); t.update(false, 1_060_000);
    expect(t.away).toBe(false);
  });
});
