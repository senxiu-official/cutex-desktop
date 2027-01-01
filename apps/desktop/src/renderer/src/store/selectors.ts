import type { SidebarSnapshot } from "../../../shared/ipc";
import { isViewOf, viewKey, viewKeyParts, type ViewKey } from "../lib/viewKey";
import type { AppState, HostReadSource, SessionView } from "./types";

/** An agent's entry in a per-agent map of the store (outbox, steers, queue rows, models …: keyed by view key). */
export function agentState<T>(map: Readonly<Record<ViewKey, T>>, hostId: string, sessionId: string): T | undefined {
  return map[viewKey(hostId, sessionId)];
}

export const focusOf = (s: Pick<AppState, "hosts">) => s.hosts?.active ?? "local";

/** The sidebar snapshot of a host: the focus host's top-level one, else its slice's (null: not followed). */
export function sidebarOf(s: HostReadSource, hostId: string | null | undefined): SidebarSnapshot | null {
  if (!hostId || hostId === focusOf(s)) return s.sidebar;
  return s.byHost[hostId]?.sidebar ?? null;
}

type ActiveRow = SidebarSnapshot["active"][number];
/** Per published active or retired array, the first row of each id (as find returns). */
const rowIndexes = new WeakMap<readonly ActiveRow[], { length: number; byId: Map<string, ActiveRow> }>();

/**
 * A session's row in a sidebar snapshot's active list: the same row `active.find(id)` returns, from an index built once
 * per array (audit 2026-12-30 FS-01: every mounted sidebar row looked its session up in the whole list on every store
 * publish — 80 rows meant 3,240 comparisons per publish). Snapshots replace the array when a row changes (the store
 * never edits one in place); a length change still rebuilds, for safety.
 */
export function activeRow(sidebar: Pick<SidebarSnapshot, "active"> | null | undefined, sessionId: string): ActiveRow | undefined {
  return indexedRow(sidebar?.active, sessionId);
}

export function indexedRow(rows: readonly ActiveRow[] | undefined, sessionId: string): ActiveRow | undefined {
  if (!rows) return undefined;
  let index = rowIndexes.get(rows);
  if (!index || index.length !== rows.length) {
    const byId = new Map<string, ActiveRow>();
    for (const row of rows) if (!byId.has(row.cutexSessionId)) byId.set(row.cutexSessionId, row);
    index = { length: rows.length, byId };
    rowIndexes.set(rows, index);
  }
  return index.byId.get(sessionId);
}

/**
 * Whether any listed agent (any host, active or retired) other than `except` wears avatar `value`; true when a
 * host's list is not loaded (unknown counts as in use: a picture is never removed on a guess).
 */
export function pictureInUse(s: AppState, value: string, except: string): boolean {
  const hosts = s.hosts?.hosts.map((h) => h.id) ?? [];
  const ids = hosts.length ? hosts : [focusOf(s)];
  for (const hostId of ids) {
    const sidebar = sidebarOf(s, hostId);
    if (!sidebar) return true;
    for (const row of [...sidebar.active, ...sidebar.retired]) if (row.cutexSessionId !== except && row.avatar?.kind === "icon" && row.avatar.value === value) return true;
  }
  return false;
}

/** The cutex capabilities of a host (empty when not followed / not loaded). */
export function featuresOf(s: HostReadSource, hostId: string | null | undefined): ReadonlySet<string> {
  if (!hostId || hostId === focusOf(s)) return s.features;
  return s.byHost[hostId]?.features ?? EMPTY_FEATURES;
}
const EMPTY_FEATURES: ReadonlySet<string> = new Set();

/** The host of the selected agent (the focus host when none is selected). */
export function agentHost(s: Pick<AppState, "hosts" | "selectedHost">): string {
  return s.selectedHost ?? focusOf(s);
}

/** The selected agent's host's sidebar snapshot (its resource, project, host row). */
export function selectedSidebar(s: HostReadSource & Pick<AppState, "selectedHost">): SidebarSnapshot | null {
  return sidebarOf(s, agentHost(s));
}

/** The selected agent's host's capabilities. */
export function selectedFeatures(s: HostReadSource & Pick<AppState, "selectedHost">): ReadonlySet<string> {
  return featuresOf(s, agentHost(s));
}

/** The store's agent views of one host, by session id (`sessions` holds the views of every host). */
export function hostSessionViews(sessions: Readonly<Record<ViewKey, SessionView>>, hostId: string): Record<string, SessionView> {
  const out: Record<string, SessionView> = {};
  for (const [key, view] of Object.entries(sessions)) if (isViewOf(key, hostId)) out[viewKeyParts(key).sessionId] = view;
  return out;
}

/** The store's agent views of the focus host only, by session id (`sessions` may also hold agents of other hosts). */
export function focusSessionViews(s: Pick<AppState, "hosts" | "sessions">): Record<string, SessionView> {
  return hostSessionViews(s.sessions, focusOf(s));
}
