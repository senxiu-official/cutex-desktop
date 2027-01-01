// Web page view cache (owner 2026-11-18: switching agent A → B → A reloaded a service page; 2026-12-06: every ChatGPT
// tab switch reloaded the page; 后台页面保留, design D:/at/release-slim/warm-cache-policy-20261206.md v2). An owner web
// tab — 网站专页 (站点锁定, WhatsApp's page), 普通浏览器标签, 服务网页 — holds itself mounted (an uncapped hold beside the
// lease / media ones, media.ts) while 后台页面保留 keeps it (lib/keepAlivePolicy keepPlan: per class the most recently
// seen hidden pages within their minutes, 常用 pages past that, every heavy page within one shared memory budget, pages
// on screen or protected always, pressure / 离开 trimming). Its card can leave the screen — another tab, page or
// conversation's Shelf — and come back without a reload. The Shelf's own off-screen places never keep a page this cache
// let go (cacheManaged, lib/sideKeep mountPlan). Before letting go the card asks main to remember the page's place
// (rememberView); the page loads again at its own address, says 「已重新载入」 (`reloaded`) and main puts the place back
// (restoreView). The same guest, partition and admission as before: only how long a hidden card stays mounted changes.
import { keepPlan, type EvictReason, type KeepClass, type KeepEntry } from "../../lib/keepAlivePolicy";
import { keepAliveNow, onKeepAliveChange } from "../../lib/keepAliveState";
import { favouriteKeys, recordReturn } from "../../lib/keepFavourites";
import { keepStats } from "../../lib/keepAliveStats";
import { manageInstance, reportResident } from "../../lib/keepManaged";

/** Web page classes here (the policy's others are the Shelf layer's). */
export type ViewCacheClass = Extract<KeepClass, "site" | "tab" | "service">;
export const VIEW_CACHE_TICK_MS = 60_000;
/** 离开: at most this many pages let go per batch, the next batch after AWAY_BATCH_MS (a return cancels the rest). */
const AWAY_BATCH = 2;
const AWAY_BATCH_MS = 10_000;
/** Pages let go remembered for `reloaded` (bounded; the oldest is forgotten first). */
const LET_GO_MEMORY = 64;

export interface ViewCacheState { visible: boolean; gone: boolean; protectedBy?: string | null }

interface Registered {
  entry: KeepEntry;
  instanceId: string | null;
  unmanage: () => void;
  held: boolean;
  /** Hold (true) or let go (false; the card remembers its place first). */
  apply(hold: boolean): void;
  /** This page's process memory and the machine's state (main's viewMemory); null: unknown. */
  measure(): Promise<{ pid: number | null; privateMB: number | null; pressure: boolean } | null>;
}

const registered = new Map<string, Registered>();
/** Keys whose page the cache let go while hidden (its next mount loads it again), and why. */
const letGo = new Map<string, { why: EvictReason; lastSeen: number }>();
let measuredPressure = false;
let timer: ReturnType<typeof setInterval> | undefined;
let awayTimer: ReturnType<typeof setTimeout> | undefined;
let offPolicy: (() => void) | null = null;
let now = () => Date.now();

function rebalance(): void {
  const { policy, signals } = keepAliveNow();
  const away = !!signals?.away;
  const at = now();
  const decision = keepPlan([...registered.values()].map((r) => r.entry), at, policy, { pressure: !!signals?.pressure || measuredPressure, away, favourites: favouriteKeys(at) });
  let released = 0, more = false;
  for (const r of registered.values()) {
    const want = decision.kept.has(r.entry.key);
    if (want === r.held) continue;
    if (!want && away && released >= AWAY_BATCH) { more = true; continue; }
    r.held = want;
    if (want) letGo.delete(r.entry.key);
    else {
      released++;
      const why = decision.evicted.get(r.entry.key) ?? "count";
      letGo.delete(r.entry.key);
      letGo.set(r.entry.key, { why, lastSeen: r.entry.lastSeen });
      while (letGo.size > LET_GO_MEMORY) letGo.delete(letGo.keys().next().value!);
      keepStats.evicted(r.entry.cls, why);
    }
    r.apply(want);
  }
  reportResident("browser", viewCacheResident());
  if (awayTimer) { clearTimeout(awayTimer); awayTimer = undefined; }
  if (more) awayTimer = setTimeout(() => { awayTimer = undefined; rebalance(); }, AWAY_BATCH_MS);
}

async function tick(): Promise<void> {
  const hidden = [...registered.values()].filter((r) => r.held && !r.entry.visible);
  let short = false;
  for (const r of hidden) {
    const m = await r.measure().catch(() => null);
    if (!m) continue;
    r.entry.memory = { pid: m.pid, privateMB: m.privateMB };
    short ||= m.pressure;
  }
  measuredPressure = short;
  rebalance();
}

function ensureTimer(): void {
  if (registered.size && !timer) { timer = setInterval(() => void tick(), VIEW_CACHE_TICK_MS); offPolicy = onKeepAliveChange(rebalance); }
  if (!registered.size && timer) { clearInterval(timer); timer = undefined; offPolicy?.(); offPolicy = null; }
}

/** Hidden pages kept now, per class, with their known private memory (MiB, a shared process once): 自定义's counts. */
export function viewCacheResident(): Record<ViewCacheClass, { pages: number; memoryMB: number }> {
  const out: Record<ViewCacheClass, { pages: number; memoryMB: number }> = { site: { pages: 0, memoryMB: 0 }, tab: { pages: 0, memoryMB: 0 }, service: { pages: 0, memoryMB: 0 } };
  const counted = new Set<number>();
  for (const r of registered.values()) {
    if (!r.held || r.entry.visible) continue;
    const line = out[r.entry.cls as ViewCacheClass];
    line.pages++;
    const pid = r.entry.memory?.pid ?? null;
    if (pid !== null && counted.has(pid)) continue;
    if (pid !== null) counted.add(pid);
    line.memoryMB += r.entry.memory?.privateMB ?? 0;
  }
  return out;
}

/**
 * A card's place in the cache (`cls`: its class's allowance). `apply` and `measure` are the card's own (BrowserBody);
 * `instanceId`: its Shelf instance. `reloaded`: the cache let this page go before, so this mount loads it again (the
 * card says so briefly).
 */
export function registerViewCache(key: string, apply: (hold: boolean) => void, measure: Registered["measure"], cls: ViewCacheClass = "service", instanceId: string | null = null) {
  // The Shelf's own off-screen places skip this instance while it is registered (lib/keepManaged).
  const r: Registered = { entry: { key, cls, visible: false, lastSeen: now(), gone: false }, instanceId, unmanage: instanceId ? manageInstance(instanceId) : () => {}, held: false, apply, measure };
  const gone = letGo.get(key);
  const reloaded = !!gone;
  letGo.delete(key);
  if (gone) { keepStats.returned(cls, now() - gone.lastSeen, false); recordReturn(key, now()); }
  registered.get(key)?.apply(false);
  registered.set(key, r);
  ensureTimer();
  return {
    reloaded,
    update(state: ViewCacheState): void {
      if (registered.get(key) !== r) return;
      const was = r.entry.visible, at = now();
      // Shown again while still mounted: a hit (and an active return for 常用).
      if (state.visible && !was && r.held) { keepStats.returned(cls, at - r.entry.lastSeen, true); recordReturn(key, at); }
      // Kept off screen by something else (a lease, sound, a watch …): counted once per time it is hidden that way.
      if (!state.visible && state.protectedBy && (was || r.entry.protectedBy !== state.protectedBy)) keepStats.protectedBy(cls, state.protectedBy);
      // Counted from the last time it left view (the time it was last on screen).
      if (state.visible || was) r.entry.lastSeen = at;
      r.entry.visible = state.visible;
      r.entry.gone = state.gone;
      r.entry.protectedBy = state.protectedBy ?? null;
      rebalance();
    },
    dispose(): void {
      r.unmanage();
      if (registered.get(key) !== r) return;
      registered.delete(key);
      ensureTimer();
      rebalance();
    },
  };
}

/** Tests only. */
export const viewCacheTesting = {
  reset(): void {
    for (const r of registered.values()) r.unmanage();
    registered.clear(); letGo.clear(); measuredPressure = false;
    if (timer) clearInterval(timer);
    if (awayTimer) clearTimeout(awayTimer);
    timer = undefined; awayTimer = undefined; offPolicy?.(); offPolicy = null; now = () => Date.now();
  },
  setNow(fn: () => number): void { now = fn; },
  tick,
  rebalance,
  held: (): string[] => [...registered.values()].filter((r) => r.held).map((r) => r.entry.key).sort(),
};
