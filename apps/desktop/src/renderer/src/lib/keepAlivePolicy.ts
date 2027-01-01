// 后台页面保留 (owner 2026-12-06, design D:/at/release-slim/warm-cache-policy-20261206.md, REVISED v2): which hidden
// Shelf pages stay loaded. One table of tiers (省内存 / 标准 / 宽松; 自动 picks one by this machine's memory) and one pure
// selection used by both places that keep pages: the browser module's view cache (web pages: 网站专页 / 普通浏览器标签 /
// 服务网页, modules/browser/viewCache.ts) and the Shelf instance layer (other keepAlive "hidden" cards: 原生模块 / 重文件预览,
// lib/sideKeep mountPlan). Conversations keep their own 12 most recent (store.ts) with the table's idle limit.
//
// Rules (the design's v2):
// - every hidden page counts from the last time it left view; page polling, heartbeats and memory samples never renew it;
// - per class, a short-lived allowance: the `pages` most recently seen hidden pages within `idleMin` minutes;
// - a small set of 常用 pages (often switched back to over days) may stay past that, up to `favourites.count` for
//   `favourites.idleMin`, at most one heavy page;
// - heavy pages (web guests, big previews) also share one private-memory budget, a process shared by several pages
//   counted once; past it the least recently seen go first; memory not known counts as nothing (the allowance still
//   limits it);
// - pages on screen and protected ones (a lease, sound, a watch, unsaved input, a transfer …: their own holds) always
//   stay and take no place;
// - memory pressure keeps only what is on screen or protected; 离开 (every cutex window hidden / the screen locked for
//   5 minutes) keeps only the 常用 set besides those.
// Non-component file (Fast Refresh).

export type KeepClass = "native" | "site" | "tab" | "service" | "preview";
export const KEEP_CLASSES: readonly KeepClass[] = ["native", "site", "tab", "service", "preview"];
/** Classes whose pages are heavy (a web guest, a big picture): they share the memory budget. */
export const HEAVY_CLASSES: ReadonlySet<KeepClass> = new Set(["site", "tab", "service", "preview"]);

export type KeepTier = "save" | "standard" | "loose";
export type KeepTierPref = "auto" | KeepTier;
export const KEEP_TIER_PREFS: readonly KeepTierPref[] = ["auto", "save", "standard", "loose"];

/** One class's allowance: hidden pages kept, and minutes after last seen (null: no limit). */
export interface KeepClassLimit { pages: number; idleMin: number | null }
export interface KeepPolicy {
  classes: Record<KeepClass, KeepClassLimit>;
  /** Heavy pages' shared private-memory budget (MiB). */
  budgetMB: number;
  /** 常用 pages kept past their class's allowance: how many (all classes), and for how long after last seen. */
  favourites: { count: number; idleMin: number };
  /** Conversation timelines: the most recent ones kept, and for how long after last seen. */
  conversations: { count: number; idleMin: number };
}

const policy = (n: number[], budgetMB: number, fav: [number, number]): KeepPolicy => ({
  classes: {
    native: { pages: n[0]!, idleMin: n[1]! }, site: { pages: n[2]!, idleMin: n[3]! }, tab: { pages: n[4]!, idleMin: n[5]! },
    service: { pages: n[6]!, idleMin: n[7]! }, preview: { pages: n[8]!, idleMin: n[9]! },
  },
  budgetMB,
  favourites: { count: fav[0], idleMin: fav[1] },
  conversations: { count: 12, idleMin: 24 * 60 },
});

/** The design's table (v2): native / site / tab / service / preview as pages, minutes. */
export const KEEP_TIERS: Readonly<Record<KeepTier, Readonly<KeepPolicy>>> = {
  save: policy([6, 20, 3, 10, 4, 10, 3, 10, 2, 5], 384, [1, 30]),
  standard: policy([10, 30, 6, 15, 8, 15, 6, 15, 3, 10], 768, [2, 45]),
  loose: policy([16, 45, 10, 20, 14, 20, 10, 20, 5, 15], 1536, [3, 60]),
};

/**
 * The class of a Shelf component kind the instance layer keeps (lib/sideKeep): web tabs the browser's view cache does
 * not manage (an agent's) count as 普通浏览器标签, a site's own page (WhatsApp) as 网站专页, every other keepAlive "hidden"
 * component as 原生模块.
 */
export function keepClassOfKind(kind: string): KeepClass {
  if (kind.startsWith("browser.")) return "tab";
  if (kind.startsWith("whatsapp.")) return "site";
  return "native";
}

const GIB = 1024;
/** 自动: ≤16 GiB 省内存, under 64 GiB 标准, else 宽松 (by this machine's installed memory, MiB; unknown: 标准). */
export function autoTier(totalMB: number | null | undefined): KeepTier {
  if (typeof totalMB !== "number" || !Number.isFinite(totalMB) || totalMB <= 0) return "standard";
  // Installed 16 GiB reads a little under it (the system reserves some).
  if (totalMB <= 16.5 * GIB) return "save";
  return totalMB < 63 * GIB ? "standard" : "loose";
}

/** 自定义's bounds: pages per class, idle minutes (null = 不限), budget. */
export const KEEP_PAGE_RANGE: Readonly<Record<KeepClass, readonly [number, number]>> = { native: [1, 20], site: [1, 20], tab: [1, 30], service: [1, 12], preview: [1, 10] };
export const KEEP_IDLE_RANGE = [5, 24 * 60] as const;
export const KEEP_BUDGET_RANGE = [256, 8 * GIB] as const;

/** The owner's 自定义 values (per device): any line left out follows the tier. */
export interface KeepCustom {
  classes?: Partial<Record<KeepClass, Partial<KeepClassLimit>>>;
  budgetMB?: number;
}

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, Math.round(v)));
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** A stored 自定义 value cleaned: unknown classes / fields dropped, numbers clamped, idle null kept (不限). */
export function cleanKeepCustom(raw: unknown): KeepCustom {
  const out: KeepCustom = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const r = raw as { classes?: unknown; budgetMB?: unknown };
  if (r.classes && typeof r.classes === "object" && !Array.isArray(r.classes)) {
    const classes: Partial<Record<KeepClass, Partial<KeepClassLimit>>> = {};
    for (const cls of KEEP_CLASSES) {
      const line = (r.classes as Record<string, unknown>)[cls];
      if (!line || typeof line !== "object") continue;
      const l = line as { pages?: unknown; idleMin?: unknown };
      const clean: Partial<KeepClassLimit> = {};
      if (finite(l.pages)) clean.pages = clamp(l.pages, KEEP_PAGE_RANGE[cls]);
      if (l.idleMin === null) clean.idleMin = null;
      else if (finite(l.idleMin)) clean.idleMin = clamp(l.idleMin, KEEP_IDLE_RANGE);
      if (Object.keys(clean).length) classes[cls] = clean;
    }
    if (Object.keys(classes).length) out.classes = classes;
  }
  if (finite(r.budgetMB)) out.budgetMB = clamp(r.budgetMB, KEEP_BUDGET_RANGE);
  return out;
}

/** Whether any 自定义 value is set (the setting then says 已自定义). */
export const keepCustomized = (custom: KeepCustom): boolean => !!custom.classes && Object.keys(custom.classes).length > 0 || custom.budgetMB !== undefined;

/** The tier actually used, and the policy: the tier's row with the owner's 自定义 values over it. */
export function resolveKeepPolicy(pref: KeepTierPref, totalMB: number | null | undefined, custom: KeepCustom = {}): { tier: KeepTier; policy: KeepPolicy } {
  const tier = pref === "auto" ? autoTier(totalMB) : pref;
  const base = KEEP_TIERS[tier];
  const classes = { ...base.classes };
  for (const cls of KEEP_CLASSES) {
    const over = custom.classes?.[cls];
    if (over) classes[cls] = { pages: over.pages ?? base.classes[cls].pages, idleMin: over.idleMin !== undefined ? over.idleMin : base.classes[cls].idleMin };
  }
  return { tier, policy: { ...base, classes, budgetMB: custom.budgetMB ?? base.budgetMB } };
}

// ── The selection ─────────────────────────────────────────────────────────────────────────────

export interface KeepEntry {
  key: string;
  cls: KeepClass;
  /** On screen in some window now. */
  visible: boolean;
  /** Something else holds it (a lease, sound, a watch, unsaved input, a transfer, the owner's 保持加载): it stays and
   *  takes no place. The reason, for diagnostics. */
  protectedBy?: string | null;
  /** When it last left view (ms; for a page on screen: now). */
  lastSeen: number;
  /** Gone for good (its service stopped / unregistered): let go now. */
  gone?: boolean;
  /** Its page process (pid: a process shared by pages counts once) and private memory (MiB), when known. */
  memory?: { pid: number | null; privateMB: number | null };
}

export type KeepReason = "visible" | "protected" | "recent" | "favourite";
export type EvictReason = "count" | "idle" | "memory" | "pressure" | "away" | "gone";

export interface KeepOptions {
  pressure: boolean;
  away: boolean;
  /** 常用 pages, best first (lib/keepFavourites): may stay past their class's allowance. */
  favourites?: readonly string[];
}

export interface KeepDecision {
  kept: Set<string>;
  /** Why each kept page stays. */
  keptBy: Map<string, KeepReason>;
  /** Why each other page goes. */
  evicted: Map<string, EvictReason>;
}

const within = (now: number, lastSeen: number, idleMin: number | null) => idleMin === null || now - lastSeen <= idleMin * 60_000;

/**
 * Which pages stay (pure). Visible and protected ones always; then per class the most recently seen hidden ones within
 * the class's allowance; then 常用 pages past it; heavy ones within the shared memory budget (least recently seen go
 * first). Pressure keeps only the first two; 离开 also the 常用 set.
 */
export function keepPlan(entries: readonly KeepEntry[], now: number, p: KeepPolicy, opts: KeepOptions): KeepDecision {
  const kept = new Set<string>(), keptBy = new Map<string, KeepReason>(), evicted = new Map<string, EvictReason>();
  const candidates: KeepEntry[] = [];
  for (const e of entries) {
    if (e.visible) { kept.add(e.key); keptBy.set(e.key, "visible"); }
    else if (e.protectedBy) { kept.add(e.key); keptBy.set(e.key, "protected"); }
    else if (e.gone) evicted.set(e.key, "gone");
    else candidates.push(e);
  }
  if (opts.pressure) {
    for (const e of candidates) evicted.set(e.key, "pressure");
    return { kept, keptBy, evicted };
  }
  // The short-lived allowance, per class (skipped while away).
  const recent = new Set<string>();
  if (!opts.away) {
    for (const cls of KEEP_CLASSES) {
      const limit = p.classes[cls];
      const mine = candidates.filter((e) => e.cls === cls).sort((a, b) => b.lastSeen - a.lastSeen);
      let n = 0;
      for (const e of mine) {
        if (!within(now, e.lastSeen, limit.idleMin)) { evicted.set(e.key, "idle"); continue; }
        if (n < limit.pages) { n++; recent.add(e.key); evicted.delete(e.key); } else evicted.set(e.key, "count");
      }
    }
  }
  // 常用 pages past the allowance: up to `count`, at most one heavy, within their own idle limit.
  const fav = new Set<string>();
  if (opts.favourites?.length && p.favourites.count > 0) {
    const byKey = new Map(candidates.map((e) => [e.key, e]));
    let heavy = 0;
    for (const key of opts.favourites) {
      if (fav.size >= p.favourites.count) break;
      const e = byKey.get(key);
      if (!e || recent.has(key) || e.cls === "preview" || !within(now, e.lastSeen, p.favourites.idleMin)) continue;
      if (HEAVY_CLASSES.has(e.cls)) { if (heavy >= 1) continue; heavy++; }
      fav.add(key);
    }
  }
  // Heavy ones within the shared budget, the most recently seen first (on-screen / protected ones use memory too).
  const counted = new Set<number>();
  let total = 0;
  for (const e of entries) {
    if (!kept.has(e.key) || !HEAVY_CLASSES.has(e.cls)) continue;
    const pid = e.memory?.pid ?? null;
    if (pid !== null && counted.has(pid)) continue;
    total += e.memory?.privateMB ?? 0;
    if (pid !== null) counted.add(pid);
  }
  const chosen = candidates.filter((e) => recent.has(e.key) || fav.has(e.key)).sort((a, b) => b.lastSeen - a.lastSeen);
  let over = false;
  for (const e of chosen) {
    if (HEAVY_CLASSES.has(e.cls)) {
      const pid = e.memory?.pid ?? null;
      const add = pid !== null && counted.has(pid) ? 0 : (e.memory?.privateMB ?? 0);
      if (over || (add > 0 && total + add > p.budgetMB)) { over = true; evicted.set(e.key, "memory"); continue; }
      total += add;
      if (pid !== null) counted.add(pid);
    }
    kept.add(e.key);
    keptBy.set(e.key, recent.has(e.key) ? "recent" : "favourite");
    evicted.delete(e.key);
  }
  for (const e of candidates) if (!kept.has(e.key) && !evicted.has(e.key)) evicted.set(e.key, opts.away ? "away" : "count");
  return { kept, keptBy, evicted };
}
