// The sidebar's top entries (`nav.primary`, area "top"): a first screen of pinned entries and a last
// row 「更多」 with the rest (owner 2026-10-14); by default every entry is pinned (owner 2026-12-09). Pure model, unit-tested in test/navPins.test.ts; the
// pin list is a per-device desktop pref (lib/prefs `navPins`, not per host) like the title bar's
// launcher pins (lib/sideLaunchers), but ordered: entries show in the order they were pinned.
//
// An unpinned entry that needs the owner right now (its badge is `attention`, e.g. 审批 ⚠ 2)
// surfaces in the first screen after the pinned ones until that clears; 「更多」 carries a dot while
// a folded entry has attention (none can, as such entries surface, unless they are unavailable).

/**
 * Until the owner changes the pins (stored null), every entry shows (owner 2026-12-09: 「默认应该把这些展开，而不是等用户来
 * pin」 — a new user found no way to 项目, folded in 「更多」): these lead — 个人助理 (the front desk; only where a host has
 * personal assistants), 新建智能体, 快速启动 — then every other entry in its slot order, which puts 项目 right after
 * them (order 300), then 项目看板, 服务, 委托, 工作流, 作业, 搜索, 审批 and module entries. Until 2026-12-09 only
 * 个人助理, 新建智能体, 快速启动, 委托, 审批 showed and 项目 waited in 「更多」.
 */
export const DEFAULT_NAV_LEAD: readonly string[] = ["personal-assistants.nav", "agent-config.newAgent", "quick-chats.nav"];

/** The default pins over the entries `ids` (slot order): the lead first (kept even where absent, so a list made on a
 *  host without 个人助理 still shows it on one with), then the rest of `ids`. */
export function defaultNavPins(ids: readonly string[]): string[] {
  return [...DEFAULT_NAV_LEAD, ...ids.filter((id) => !DEFAULT_NAV_LEAD.includes(id))];
}
const ID = /^[A-Za-z0-9:._-]{1,200}$/;
const MAX = 100;

/** The stored pin list (null = never changed: the defaults). */
export function migrateNavPins(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  return [...new Set(raw.filter((id): id is string => typeof id === "string" && ID.test(id)))].slice(0, MAX);
}

/** The pins in effect over the entries `ids`: the stored list, or by default all of them (defaultNavPins). */
export function navPins(stored: readonly string[] | null, ids: readonly string[]): readonly string[] {
  return stored ?? defaultNavPins(ids);
}

/**
 * The pin list with `id` pinned (appended: the newest pin comes last) or unpinned. From the defaults the list starts as
 * every entry `ids` (the bar's own), so unpinning one keeps the others.
 */
export function withNavPin(stored: readonly string[] | null, id: string, on: boolean, ids: readonly string[]): string[] {
  const pins = navPins(stored, ids).filter((p) => p !== id);
  return on ? [...pins, id].slice(-MAX) : pins;
}

export interface NavLayout {
  /** Pinned entries that exist here, in pin order. */
  pinned: string[];
  /** Unpinned entries that need the owner now (entry order), shown after the pinned ones. */
  surfaced: string[];
  /** Everything else (entry order): only in 「更多」. */
  folded: string[];
  /** A folded entry has attention (the 「更多」 dot). */
  moreAttention: boolean;
}

/**
 * Split the available entries (`ids`, in their slot order) into the first screen and 「更多」.
 * `attention`: entries whose badge needs the owner; `available`: entries that can surface (a disabled
 * one stays folded even with a count).
 */
export function layoutNav(ids: readonly string[], stored: readonly string[] | null, attention: ReadonlySet<string>, available: (id: string) => boolean = () => true): NavLayout {
  const present = new Set(ids);
  const pins = navPins(stored, ids);
  const pinnedSet = new Set(pins);
  const pinned = pins.filter((id) => present.has(id));
  const unpinned = ids.filter((id) => !pinnedSet.has(id));
  const surfaced = unpinned.filter((id) => attention.has(id) && available(id));
  const folded = unpinned.filter((id) => !surfaced.includes(id));
  return { pinned, surfaced, folded, moreAttention: folded.some((id) => attention.has(id)) };
}
