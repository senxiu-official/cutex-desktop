// The plain @ list's categories (owner 2026-11-28/29; design .claude/reports/mention-grants-20261128.md §Picker
// navigation, §Category switching while typing): 全部 · {{agents}} / Profile in the owner's 「@ 列表顺序」 · 项目 · 成果 · 文件,
// only those this host has (成果: mention-grants-v1 hosts with artifacts; its rows only in its own category). 全部 is the entry view; the query stays when switching; a category lists all of its matches.
// Keys: Ctrl+←/→ (Windows / Linux) or ⌘⌥←/→ (macOS) while the list is open, or ↑ from the first result into the strip.

/** In the combined `@` panel each group shows at most this many rows (agents, profiles); typing narrows them. */
export const AT_GROUP_ROWS = 5;
/** 「@ 列表顺序」 (prefs atMentionOrder): which group a plain `@` lists first. */
export type AtMentionOrder = "agents" | "profiles";
/**
 * Where each group of the plain `@` panel starts in the one flat list (rows, keyboard index, pick): agents and profiles
 * in the owner's order, paths always last.
 */
export function atGroupOffsets(order: AtMentionOrder, agents: number, profiles: number): { agents: number; profiles: number; paths: number } {
  return order === "profiles" ? { profiles: 0, agents: profiles, paths: agents + profiles } : { agents: 0, profiles: agents, paths: agents + profiles };
}
/** Puts the two groups in the owner's order (then the paths). */
export function atOrdered<T>(order: AtMentionOrder, agents: readonly T[], profiles: readonly T[], paths: readonly T[]): T[] {
  return order === "profiles" ? [...profiles, ...agents, ...paths] : [...agents, ...profiles, ...paths];
}
/** The agent rows the `@` panel shows: all of them without a profile group, else at most AT_GROUP_ROWS (the header says how many of how many). */
export function atAgentRows<T>(agents: readonly T[], profileRows: number): { shown: readonly T[]; total: number; cut: boolean } {
  const shown = profileRows ? agents.slice(0, AT_GROUP_ROWS) : agents;
  return { shown, total: agents.length, cut: shown.length < agents.length };
}
export type AtCategory = "all" | "agents" | "profiles" | "projects" | "artifacts" | "files";

export function atCategories(order: AtMentionOrder, has: { profiles: boolean; projects: boolean; artifacts?: boolean; files: boolean }): AtCategory[] {
  const pair: AtCategory[] = order === "profiles" ? ["profiles", "agents"] : ["agents", "profiles"];
  return ["all", ...pair.filter((c) => c !== "profiles" || has.profiles), ...(has.projects ? ["projects" as const] : []),
    ...(has.artifacts ? ["artifacts" as const] : []), ...(has.files ? ["files" as const] : [])];
}

export interface CategoryKeyEvent { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; isComposing?: boolean; keyCode?: number }

/**
 * Ctrl+←/→ (⌘⌥←/→ on macOS) while the main @ list is open: the previous / next category. Nothing during an IME
 * composition (keyCode 229 too), with a selection, with another modifier (Shift extends a selection), or with fewer than
 * two categories: the editor keeps those keys (word jump).
 */
export function atCategoryStep(e: CategoryKeyEvent, mac: boolean, ctx: { open: boolean; categories: number; collapsed: boolean }): -1 | 1 | null {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return null;
  if (e.isComposing || e.keyCode === 229) return null;
  if (!ctx.open || ctx.categories < 2 || !ctx.collapsed || e.shiftKey) return null;
  const chord = mac ? e.metaKey && e.altKey && !e.ctrlKey : e.ctrlKey && !e.metaKey && !e.altKey;
  if (!chord) return null;
  return e.key === "ArrowLeft" ? -1 : 1;
}

export function stepCategory(list: readonly AtCategory[], current: AtCategory, step: -1 | 1): AtCategory {
  const at = Math.max(0, list.indexOf(current));
  return list[(at + step + list.length) % list.length] ?? "all";
}

/** ↑ on the first result (or an empty list) moves into the strip: plain ↑ only, no IME composition. */
export function atStripEnter(e: CategoryKeyEvent, ctx: { strip: boolean; selected: number }): boolean {
  return ctx.strip && e.key === "ArrowUp" && ctx.selected === 0 && !e.isComposing && e.keyCode !== 229 && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
}

export type AtEntry<A, P, J, R = never> =
  | { kind: "agent"; agent: A }
  | { kind: "profile"; profile: P; index: number }
  | { kind: "project"; project: J }
  | { kind: "artifact"; artifact: R }
  | { kind: "file"; path: string };

export interface AtGroup<T> { shown: readonly T[]; total: number; cut: boolean }
const cut = <T,>(rows: readonly T[], max: number): AtGroup<T> => ({ shown: rows.slice(0, max), total: rows.length, cut: rows.length > max });

/**
 * The flat list a category shows (rows, keyboard index and pick all read it). 全部: agents and profiles in the owner's
 * order, then projects, then files; agents and projects show at most AT_GROUP_ROWS each while another group has rows
 * (profiles are already at most that many). A category: all of its own matches.
 */
export function atEntries<A, P, J, R = never>(category: AtCategory, order: AtMentionOrder, src: { agents: readonly A[]; profilesPreview: readonly P[]; profilesAll: readonly P[]; projects: readonly J[]; artifacts?: readonly R[]; files: readonly string[] }) {
  const all = category === "all";
  const profiles = all ? src.profilesPreview : category === "profiles" ? src.profilesAll : [];
  const others = profiles.length + (all ? src.projects.length : 0);
  const agents: AtGroup<A> = all ? (others ? cut(src.agents, AT_GROUP_ROWS) : cut(src.agents, Infinity)) : category === "agents" ? cut(src.agents, Infinity) : cut([], 0);
  const projects: AtGroup<J> = all ? (profiles.length + src.agents.length ? cut(src.projects, AT_GROUP_ROWS) : cut(src.projects, Infinity)) : category === "projects" ? cut(src.projects, Infinity) : cut([], 0);
  const files = all || category === "files" ? src.files : [];
  type E = AtEntry<A, P, J, R>;
  const agentEntries: E[] = agents.shown.map((agent) => ({ kind: "agent", agent }));
  const profileEntries: E[] = profiles.map((profile, index) => ({ kind: "profile", profile, index }));
  const entries: E[] = [
    ...(order === "profiles" ? [...profileEntries, ...agentEntries] : [...agentEntries, ...profileEntries]),
    ...projects.shown.map((project): E => ({ kind: "project", project })),
    ...(category === "artifacts" ? src.artifacts ?? [] : []).map((artifact): E => ({ kind: "artifact", artifact })),
    ...files.map((path): E => ({ kind: "file", path })),
  ];
  return { entries, agents, projects, profiles };
}
