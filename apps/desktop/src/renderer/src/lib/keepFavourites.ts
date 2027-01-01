// 常用 pages for 后台页面保留 (lib/keepAlivePolicy, design v2): a page the owner switched back to in at least two
// different sittings over the last 7 days may stay loaded a while past its class's short allowance. Only active returns
// count (a hidden page shown again by the owner); quick back-and-forth within a minute counts once; a sitting is a run
// of returns with gaps under 30 minutes. Ranked by sittings, then the latest return. Per device (localStorage), page
// keys only (a host + tab key or an instance id: no address, title or content). Non-component file.

const STORE_KEY = "cutex-desktop.keepFavourites";
const WEEK_MS = 7 * 24 * 3600_000;
const JITTER_MS = 60_000;
const SITTING_GAP_MS = 30 * 60_000;
const MAX_KEYS = 200;
const MAX_RETURNS = 40;

type Returns = Record<string, number[]>;

let returns: Returns | null = null;
let storage: Pick<Storage, "getItem" | "setItem"> | null = typeof localStorage !== "undefined" ? localStorage : null;

function load(): Returns {
  if (returns) return returns;
  returns = {};
  try {
    const raw = JSON.parse(storage?.getItem(STORE_KEY) ?? "{}") as unknown;
    if (raw && typeof raw === "object" && !Array.isArray(raw))
      for (const [key, list] of Object.entries(raw as Record<string, unknown>))
        if (Array.isArray(list)) returns[key] = list.filter((t): t is number => typeof t === "number" && Number.isFinite(t)).slice(-MAX_RETURNS);
  } catch { /* a broken record starts over */ }
  return returns;
}

function save(): void {
  try { storage?.setItem(STORE_KEY, JSON.stringify(returns ?? {})); } catch { /* full or unavailable: memory only */ }
}

function prune(all: Returns, now: number): void {
  for (const [key, list] of Object.entries(all)) {
    const fresh = list.filter((t) => now - t <= WEEK_MS);
    if (fresh.length) all[key] = fresh; else delete all[key];
  }
  const keys = Object.keys(all);
  if (keys.length > MAX_KEYS) {
    keys.sort((a, b) => (all[b]!.at(-1) ?? 0) - (all[a]!.at(-1) ?? 0));
    for (const key of keys.slice(MAX_KEYS)) delete all[key];
  }
}

/** The owner switched back to page `key` (it was hidden and is shown again). */
export function recordReturn(key: string, now = Date.now()): void {
  const all = load();
  const list = all[key] ?? [];
  if (list.length && now - list.at(-1)! < JITTER_MS) return;
  list.push(now);
  all[key] = list.slice(-MAX_RETURNS);
  prune(all, now);
  save();
}

/** Sittings among the returns (runs with gaps under 30 min). */
function sittings(list: readonly number[]): number {
  let n = 0, last = -Infinity;
  for (const t of [...list].sort((a, b) => a - b)) { if (t - last >= SITTING_GAP_MS) n++; last = t; }
  return n;
}

/** 常用 pages, best first: returned to in at least two sittings over the last 7 days. */
export function favouriteKeys(now = Date.now()): string[] {
  const all = load();
  const ranked: { key: string; n: number; last: number }[] = [];
  for (const [key, list] of Object.entries(all)) {
    const fresh = list.filter((t) => now - t <= WEEK_MS);
    const n = sittings(fresh);
    if (n >= 2) ranked.push({ key, n, last: Math.max(...fresh) });
  }
  return ranked.sort((a, b) => b.n - a.n || b.last - a.last).map((r) => r.key);
}

/** A closed page leaves the record. */
export function forgetFavourite(key: string): void {
  const all = load();
  if (!(key in all)) return;
  delete all[key];
  save();
}

/** Tests only. */
export const keepFavouritesTesting = {
  reset(store: Pick<Storage, "getItem" | "setItem"> | null = null): void { returns = null; storage = store; },
};
