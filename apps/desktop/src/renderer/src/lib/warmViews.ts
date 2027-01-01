// Switching back to a recently viewed conversation shows its cached timeline at once (owner 2026-12-05 「切会话的时候
// 经常 5 分钟之内的会话都要正在加载」). Pure parts of the store's view cache (store.ts select / resetForHostSwitch /
// forgetHostViews), unit-tested in test/warmSwitch.test.ts:
//   - a host's connection replaced (new routing epoch) or the focus moving keeps the cached views, marked stale
//     (`resyncing`: the 重新同步 line, cards read-only) until a fresh read replaces them — unless the host is gone or
//     now answers as someone else / somewhere else (hostIdentityChanged), then they go as before;
//   - why a switch could not reuse the cache (cacheMiss), logged as a metadata record (viewCacheMissRecord).
import type { HostView } from "../../../shared/hosts";

/** Why a switch shows 正在加载 instead of the cached timeline. `no-thread` is kept for the log's vocabulary: a loaded
 *  view without a thread id is reused now, so it no longer happens. */
export type CacheMissReason = "no-entry" | "loading" | "no-thread" | "error" | "evicted" | "host-reset";

export interface CachedViewLike {
  loading: boolean;
  error: string | null;
}

/**
 * Null: the cached view is reused (shown at once, refreshed in the background) — a loaded one, with or without a thread
 * id, or one whose first read is still in flight (the same view and the same read, no second one). Otherwise the
 * reason the switch starts from an empty view.
 */
export function cacheMiss(cached: CachedViewLike | undefined, opts: { loadInFlight: boolean; evicted: boolean; hostReset: boolean }): CacheMissReason | null {
  if (!cached) return opts.hostReset ? "host-reset" : opts.evicted ? "evicted" : "no-entry";
  if (cached.error) return "error";
  if (cached.loading) return opts.loadInFlight ? null : "loading";
  return null;
}

const addresses = (h: HostView) => JSON.stringify(h.targets?.length ? h.targets : [h.target ?? null]);

/**
 * Whether a host's cached views must go with its connection instead of being kept stale: the host was removed, or it
 * now answers as another identity (another token: a re-pair or a token import — the renderer cannot tell a fresh token
 * of the same owner from someone else's) or at another address / port (maybe another machine). A new epoch alone (a
 * reconnect, the tunnel reopened, the scope or focus changed, the host switched off and on) keeps them.
 */
export function hostIdentityChanged(previous: HostView | undefined, next: HostView | undefined): boolean {
  if (!previous) return false;
  if (!next) return true;
  return previous.kind !== next.kind
    || (previous.tokenId ?? null) !== (next.tokenId ?? null)
    || (previous.connectAs ?? null) !== (next.connectAs ?? null)
    || (previous.remotePort ?? null) !== (next.remotePort ?? null)
    || addresses(previous) !== addresses(next);
}

/**
 * The cached views a host reset keeps: loaded ones (not loading, no error) among `keys`, each marked stale until its
 * fresh read lands (`resyncing`; load clears it). A view still loading or failed goes (its read belonged to the old
 * connection).
 */
export function keptStale<V extends CachedViewLike & { resyncing: boolean }>(sessions: Readonly<Record<string, V>>, keys: readonly string[], keep: (key: string) => boolean): { kept: Record<string, V>; dropped: string[] } {
  const kept: Record<string, V> = {};
  const dropped: string[] = [];
  for (const key of new Set(keys)) {
    const view = sessions[key];
    if (!view) continue;
    if (keep(key) && !view.loading && !view.error) kept[key] = { ...view, resyncing: true };
    else dropped.push(key);
  }
  return { kept, dropped };
}

/** A short, stable tag for a session id in diagnostics (FNV-1a, 8 hex): not reversible, no content. */
export function sessionTag(sessionId: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < sessionId.length; i++) {
    h ^= sessionId.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** The reported record of a cache miss (errors.jsonl, `source: "renderer"`, `kind: "reported"`): reason, session tag, time. */
export function viewCacheMissRecord(sessionId: string, reason: CacheMissReason, now = Date.now()): { source: "view-cache-miss"; reason: CacheMissReason; session: string; at: string } {
  return { source: "view-cache-miss", reason, session: sessionTag(sessionId), at: new Date(now).toISOString() };
}

/** A bounded set of recently seen keys (insertion order; the oldest go past `max`). */
export function boundedAdd(set: Set<string>, keys: Iterable<string>, max = 256): void {
  for (const key of keys) {
    set.delete(key);
    set.add(key);
  }
  while (set.size > max) set.delete(set.values().next().value!);
}

/**
 * Recent views idle past 后台页面保留's conversation limit (lib/keepAlivePolicy, 24 h): those that left the main area
 * more than `idleMin` minutes ago. A view without a leave time (on screen, or never left) is not idle.
 */
export function idleViews(recent: readonly string[], left: ReadonlyMap<string, number>, now: number, idleMin: number): string[] {
  return recent.filter((key) => { const at = left.get(key); return at !== undefined && now - at > idleMin * 60_000; });
}

/**
 * The recent views after `key` joins them (owner 2026-12-10 「切回来立即显示」): at the front when just viewed (the main
 * area's agent, or one a pane let go), at the back when read ahead of time (lib/conversationPrefetch; kept only while
 * there is room or it outranks another). Idle ones go first; past `count` the oldest of the lowest `rank` goes (rank:
 * 2 = the Director of the owner's current project, 1 = another Director, 0 = any other agent), never `key` at the front.
 */
export function keepRecent(recent: readonly string[], key: string | null, count: number, rank: (key: string) => number, idle: ReadonlySet<string> = new Set(), at: "front" | "back" = "front"): string[] {
  const rest = recent.filter((k) => k !== key && !idle.has(k));
  const list = key === null ? rest : at === "front" ? [key, ...rest] : [...rest, key];
  const fixed = key !== null && at === "front" ? 1 : 0;
  const ranks = new Map(list.map((k) => [k, rank(k)]));
  while (list.length > Math.max(count, fixed)) {
    let victim = -1;
    for (let i = list.length - 1; i >= fixed; i--) if (victim < 0 || ranks.get(list[i]!)! < ranks.get(list[victim]!)!) victim = i;
    list.splice(victim, 1);
  }
  return list;
}

/** Where an opened conversation came from: its copy in memory, a bootstrap read ahead (hover, link), or a fresh read. */
export type OpenSource = "memory" | "prefetch" | "fresh";

export interface OpenRecord {
  source: OpenSource;
  /** Session tag (sessionTag), no id. */
  session: string;
  /** From the open to its timeline shown (ms): a memory copy at once, else when its read landed. */
  ms: number;
  at: number;
}

/** The last opens (bounded): counts and median times per source, for the load-speed measurements and diagnostics. */
export class OpenStats {
  private records: OpenRecord[] = [];
  constructor(private readonly max = 200) {}
  add(record: OpenRecord): void {
    this.records.push(record);
    if (this.records.length > this.max) this.records.splice(0, this.records.length - this.max);
  }
  list(): readonly OpenRecord[] {
    return this.records;
  }
  summary(): Record<OpenSource, { n: number; medianMs: number | null }> {
    const out = {} as Record<OpenSource, { n: number; medianMs: number | null }>;
    for (const source of ["memory", "prefetch", "fresh"] as const) {
      const ms = this.records.filter((r) => r.source === source).map((r) => r.ms).sort((a, b) => a - b);
      out[source] = { n: ms.length, medianMs: ms.length ? ms[Math.floor((ms.length - 1) / 2)]! : null };
    }
    return out;
  }
}
