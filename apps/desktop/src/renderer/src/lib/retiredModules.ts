// Modules removed from the app (shared/modulePacks RETIRED_MODULE_IDS; Claude Science, owner 2026-12-04). An install that
// had one starts cleanly: its saved Shelf tabs are dropped at restore (not kept dormant like a module that is only off),
// its title-bar / nav pins and launch-page choices are forgotten, and its module preferences are removed. Main deletes
// an installed pack of it (main/modulePacks.ts).
import { RETIRED_MODULE_IDS } from "../../../shared/modulePacks";

const PAGE = "page:";

/** The module id a kind / nav id belongs to: `claude-science.x`, `page:claude-science.page` → `claude-science`. */
function moduleOf(id: string): string {
  const bare = id.startsWith(PAGE) ? id.slice(PAGE.length) : id;
  const dot = bare.indexOf(".");
  return dot < 0 ? bare : bare.slice(0, dot);
}

/** A Shelf kind, launcher kind or nav id of a removed module. */
export function isRetiredKind(id: string): boolean {
  return RETIRED_MODULE_IDS.includes(moduleOf(id));
}

/** `record` without the keys of removed modules (the same object when there are none). */
export function withoutRetiredKeys<T>(record: Record<string, T>): Record<string, T> {
  if (!Object.keys(record).some(isRetiredKind)) return record;
  return Object.fromEntries(Object.entries(record).filter(([k]) => !isRetiredKind(k)));
}

interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length: number;
  key(index: number): string | null;
}

/** Start-up: the removed modules' switches and their own preferences (`cutex-desktop.module.<id>…`, seed markers). */
export function forgetRetiredModules(storage: KeyValueStorage, prefsKey = "cutex-desktop.modules"): void {
  try {
    const raw = storage.getItem(prefsKey);
    const prefs = raw ? (JSON.parse(raw) as { enabled?: Record<string, unknown>; place?: Record<string, unknown> } | null) : null;
    if (prefs && typeof prefs === "object") {
      let changed = false;
      for (const field of ["enabled", "place"] as const) {
        const map = prefs[field];
        if (!map || typeof map !== "object") continue;
        const next = withoutRetiredKeys(map as Record<string, unknown>);
        if (next !== map) {
          prefs[field] = next;
          changed = true;
        }
      }
      if (changed) storage.setItem(prefsKey, JSON.stringify(prefs));
    }
    const own = RETIRED_MODULE_IDS.flatMap((id) => [`cutex-desktop.module.${id}`, `cutex-desktop.modules.seed.${id}`]);
    const drop: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && own.some((p) => key === p || key.startsWith(`${p}.`) || key.startsWith(`${p}:`))) drop.push(key);
    }
    for (const key of drop) storage.removeItem(key);
  } catch {
    /* unreadable storage: nothing to forget */
  }
}
