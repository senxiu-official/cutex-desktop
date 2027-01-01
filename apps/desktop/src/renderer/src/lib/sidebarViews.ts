// 侧栏视图 (owner 2026-12-26): named presets that narrow the sidebar to a few projects. 「全部」 is built in and is
// always one step away (the bar's first chip, Mod+Shift+A). A view only filters what the sidebar draws: 需要你, Ctrl+K,
// notifications and the tray count keep reading every project (lib/sidebar buildSidebar, before this filter).
// Definitions sync with the person's sidebar layout (lib/userLayoutModel `views`); which view is active stays per device.
import { parseHostKey } from "./hostKeys";

export interface SidebarView {
  id: string;
  name: string;
  /** Project host keys (lib/sidebarSections memberKey), any host. */
  projects: string[];
  /** Draw the owner's sections (分区) in this view; off = one flat list. */
  sections: boolean;
  /** Show the 个人助理 row(s). */
  assistants: boolean;
  /** Show 独立智能体 (agents in no project). */
  independent: boolean;
  /** Show 快速对话. */
  chats: boolean;
}

export const VIEW_TOGGLES = ["sections", "assistants", "independent", "chats"] as const;
export type ViewToggle = typeof VIEW_TOGGLES[number];
const NAME_MAX = 40;

export function newViewId(): string {
  return `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** One stored view, or null when its shape is unknown. Missing toggles default to on. */
export function readView(raw: unknown): SidebarView | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Partial<Record<keyof SidebarView, unknown>>;
  if (typeof v.id !== "string" || !v.id || typeof v.name !== "string") return null;
  const projects = Array.isArray(v.projects) ? v.projects.filter((p): p is string => typeof p === "string" && parseHostKey(p) !== null) : [];
  return {
    id: v.id,
    name: v.name.slice(0, NAME_MAX),
    projects: [...new Set(projects)],
    sections: v.sections !== false,
    assistants: v.assistants !== false,
    independent: v.independent !== false,
    chats: v.chats !== false,
  };
}

/** Sanitised `sidebarViews` from storage: unknown shapes dropped, ids unique. */
export function migrateViews(value: unknown): SidebarView[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  const out: SidebarView[] = [];
  for (const raw of value) {
    const v = readView(raw);
    if (!v || ids.has(v.id)) continue;
    ids.add(v.id);
    out.push(v);
  }
  return out;
}

export function viewDraft(name = ""): SidebarView {
  return { id: newViewId(), name, projects: [], sections: true, assistants: true, independent: true, chats: true };
}

/** Adds or replaces `view` (by id), keeping the list order. */
export function putView(views: readonly SidebarView[], view: SidebarView): SidebarView[] {
  const clean = { ...view, name: view.name.trim().slice(0, NAME_MAX) };
  return views.some((v) => v.id === view.id) ? views.map((v) => (v.id === view.id ? clean : v)) : [...views, clean];
}

export function deleteView(views: readonly SidebarView[], id: string): SidebarView[] {
  return views.filter((v) => v.id !== id);
}

/** Adds or removes one project of a view. */
export function setViewProject(views: readonly SidebarView[], id: string, key: string, present: boolean): SidebarView[] {
  return views.map((v) => {
    if (v.id !== id) return v;
    const has = v.projects.includes(key);
    if (has === present) return v;
    return { ...v, projects: present ? [...v.projects, key] : v.projects.filter((p) => p !== key) };
  });
}

/** The view in effect: null = 全部 (also when the stored id no longer names a view). */
export function activeView(views: readonly SidebarView[], id: string | null | undefined): SidebarView | null {
  return (id && views.find((v) => v.id === id)) || null;
}

/**
 * Mod+Shift+A: from a view back to 全部; from 全部 to the last view used (else the first). Returns the new active id and
 * the last-used id to remember; null active = 全部, and nothing happens with no views.
 */
export function toggleViewTarget(views: readonly SidebarView[], active: string | null, last: string | null): { active: string | null; last: string | null } {
  const now = activeView(views, active);
  if (now) return { active: null, last: now.id };
  const back = activeView(views, last) ?? views[0] ?? null;
  return { active: back?.id ?? null, last: back?.id ?? last };
}

export interface ViewFilterGroup<R = unknown> { kind: "project" | "independent"; id: string; hostId?: string; online: R[]; offline: R[] }

/**
 * What the sidebar draws in `view`: the view's projects, plus `keep` (the open agent's project, so the conversation in
 * front never loses its row; Sidebar tags it 「不在此视图」), and independent agents when the view shows them.
 * A view without independent agents still lists the open one (`keepRow`), alone in its group.
 * `outside` = the keys (`keyOf`) of the groups listed only for the open agent.
 */
export function filterByView<R, G extends ViewFilterGroup<R>>(groups: readonly G[], view: SidebarView, keyOf: (g: G) => string, keep: string | null, keepRow: (row: R) => boolean = () => false): { groups: G[]; outside: Set<string> } {
  const inView = new Set(view.projects);
  const outside = new Set<string>();
  const out: G[] = [];
  for (const g of groups) {
    if (g.kind === "independent") {
      if (view.independent) { out.push(g); continue; }
      const online = g.online.filter(keepRow), offline = g.offline.filter(keepRow);
      if (online.length + offline.length) { out.push({ ...g, online, offline }); outside.add(keyOf(g)); }
      continue;
    }
    const key = keyOf(g);
    if (inView.has(key)) out.push(g);
    else if (keep && key === keep) { outside.add(key); out.push(g); }
  }
  return { groups: out, outside };
}

/** A view without 个人助理 still lists the open assistant's row. */
export function assistantRowsInView<R>(rows: { online: R[]; offline: R[] }, view: SidebarView, keepRow: (row: R) => boolean): { online: R[]; offline: R[] } {
  return view.assistants ? rows : { online: rows.online.filter(keepRow), offline: rows.offline.filter(keepRow) };
}

/** A project the view editor offers (Sidebar collects them from every host of the view scope). */
export interface ViewProjectOption {
  key: string;
  name: string;
  /** The host's label while the scope has several hosts; null = one host. */
  host: string | null;
  /** Not listed now (archived, a host not reached): the name and host last seen on this device. */
  gone?: boolean;
}

/** The name and host last seen of a project a view holds (lib/sidebarViewActions keeps them on this device). */
export type SeenName = { name: string; host: string | null };

/** The stored names, malformed entries dropped. */
export function parseSeenNames(raw: unknown): Record<string, SeenName> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, SeenName> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const e = v as Partial<SeenName> | null;
    if (e && typeof e.name === "string") out[k] = { name: e.name, host: typeof e.host === "string" && e.host ? e.host : null };
  }
  return out;
}

/**
 * The names to keep: the views' projects (`held`) only, the stored ones updated from what this window lists now.
 * A window that names no host (one host in its scope) keeps the host stored by another window.
 */
export function mergeSeenNames(stored: Record<string, SeenName>, held: readonly string[], listed: readonly ViewProjectOption[]): Record<string, SeenName> {
  const keep = new Set(held);
  const out: Record<string, SeenName> = {};
  for (const key of keep) if (stored[key]) out[key] = stored[key];
  for (const o of listed) if (keep.has(o.key) && !o.gone) out[o.key] = { name: o.name, host: o.host || stored[o.key]?.host || null };
  return out;
}

/** The editor's answer: the saved view, 删除, or null on cancel. */
export type SidebarViewResult = { view: SidebarView } | { remove: true } | null;
