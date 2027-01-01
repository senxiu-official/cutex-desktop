// Project membership (DESIGN §4.18): the project page's agent tab is the one place members and the
// Director are managed. Pure helpers for its pickers (添加成员 / 指定 or 更换 Director): who can be
// picked, search / filter / sort. No React, no store.
//
// cutex rules mirrored here (agent_management/projects.rs, projects/director.rs):
// - add_member: an active managed agent in NO project (an agent of another project is refused with
//   `agent_already_has_active_project`; cutex does not move it, so the picker shows it but disabled).
// - assign_director (no Director yet) / rotate_director (owner-rotation: replace the Director in one
//   commit, the old one stays a member): the picker offers this project's members.
import { type AgentRow, type SidebarGroup } from "./sidebar";import { isQuickChat } from "@cutex-desktop/cutex-client/mentions";
import { runtimeOf, type RuntimeFilter } from "./agentList";
import { agentMatches } from "./agentAlias";
import { byNameThenId, compareNames } from "./rosterOrder";

export type MemberStatusFilter = "all" | "online" | "offline";
/** 独立 = in no project (can join); elsewhere = in another project (cutex refuses until it leaves there). */
export type MembershipFilter = "all" | "independent" | "elsewhere";
/** project: independent first (they can join), then by the project they are in (owner 2026-11-09). */
export type MemberPickerSort = "recent" | "name" | "project";

export interface MemberCandidate {
  row: AgentRow;
  /** The agent's current project (null: independent). */
  projectId: string | null;
  projectName: string | null;
  online: boolean;
  /** Can be picked (add: independent; Director: a member without a Director or operator role). */
  pickable: boolean;
  /** Director picker only. An operator must give up the grant before taking the seat. */
  operator?: boolean;
  /** A quick chat outside any project: listed only while searching (owner 2026-11-09). */
  quickChat?: boolean;
}

/** Index the full list, independent of the search. Preserve selection order for the add batch. */
export function choosePickable(all: readonly MemberCandidate[]) {
  const eligible = new Set(all.filter(c => c.pickable).map(c => c.row.id));
  return (selected: ReadonlySet<string>) => [...selected].filter(id => eligible.has(id));
}

export interface MemberPickerQuery {
  query: string;
  runtime: RuntimeFilter;
  status: MemberStatusFilter;
  membership: MembershipFilter;
  sort: MemberPickerSort;
}

export const DEFAULT_PICKER_QUERY: MemberPickerQuery = { query: "", runtime: "all", status: "all", membership: "all", sort: "recent" };

const isOnline = (row: AgentRow) => row.status !== "offline" && row.status !== "unknown";

/**
 * Agents that could join `projectId`: every agent of the host's sidebar groups outside this project.
 * `managed`: cutex's `available_agents` ids (null = the host does not list them: everyone is offered).
 */
export function addCandidates(groups: readonly SidebarGroup[], projectId: string, managed: ReadonlySet<string> | null = null): MemberCandidate[] {
  const out: MemberCandidate[] = [];
  for (const g of groups) {
    if (g.kind === "project" && g.id === projectId) continue;
    const project = g.kind === "project" ? g : null;
    for (const row of [...g.online, ...g.offline]) {
      if (managed && !managed.has(row.id)) continue;
      const quickChat = !project && isQuickChat(row.session);
      out.push({ row, projectId: project?.id ?? null, projectName: project?.name ?? null, online: isOnline(row), pickable: !project, ...(quickChat ? { quickChat } : {}) });
    }
  }
  return out;
}

/** Prefer the roster once available. Until then, keep known sidebar operators visible but disabled. */
export function directorChoices(groups: readonly SidebarGroup[], projectId: string, directorId: string | null, operators?: ReadonlySet<string>): MemberCandidate[] {
  const g = groups.find((x) => x.kind === "project" && x.id === projectId);
  if (!g || g.kind !== "project") return [];
  return [...g.online, ...g.offline].map((row) => {
    const operator = row.id !== directorId && (operators?.has(row.id) ?? !!row.isOperator);
    return { row, projectId, projectName: g.name, online: isOnline(row), operator, pickable: row.id !== directorId && !operator };
  });
}

/** Search (name, note, id, the project it is in) + runtime / status / membership filters, then sort; pickable agents come first (the rest is context). */
export function filterCandidates(list: readonly MemberCandidate[], q: MemberPickerQuery, lastOf: (row: AgentRow) => number): MemberCandidate[] {
  const needle = q.query.trim().toLowerCase();
  const out = list.filter((c) => {
    if (q.runtime !== "all" && runtimeOf(c.row.session) !== q.runtime) return false;
    if (q.status === "online" && !c.online) return false;
    if (q.status === "offline" && c.online) return false;
    if (q.membership === "independent" && c.projectId !== null) return false;
    if (q.membership === "elsewhere" && c.projectId === null) return false;
    if (!needle) return !c.quickChat;
    return agentMatches(c.row.session, c.row.name, needle) || (c.projectName ?? "").toLowerCase().includes(needle);
  });
  const byName = byNameThenId<MemberCandidate>((c) => c.row.name, (c) => c.row.id);
  const pickFirst = (a: MemberCandidate, b: MemberCandidate) => Number(b.pickable) - Number(a.pickable);
  if (q.sort === "name") return out.sort((a, b) => pickFirst(a, b) || byName(a, b));
  if (q.sort === "project") return out.sort((a, b) => pickFirst(a, b) || compareNames(a.projectName ?? "", b.projectName ?? "") || (a.projectId ?? "").localeCompare(b.projectId ?? "") || byName(a, b));
  return out.sort((a, b) => pickFirst(a, b) || lastOf(b.row) - lastOf(a.row) || byName(a, b));
}

/** Quick chats the empty search leaves out (the picker says how many). */
export function hiddenQuickChats(list: readonly MemberCandidate[], q: MemberPickerQuery): number {
  return q.query.trim() ? 0 : list.filter((c) => c.quickChat).length;
}

/** Ids of `selected` that `run` may detach: never the Director (cutex: primary_director_requires_rotation). */
export function detachable(selected: readonly string[], directorId: string | null): string[] {
  return selected.filter((id) => id !== directorId);
}

/**
 * Why the picker's step cannot act now, by what actually blocks it (review P1-7 52e06fc19): no member to pick a Director
 * from, nothing to add, nothing pickable, the filters hide every pickable one, or simply nothing chosen yet. null: it can.
 */
export type PickerBlock = "noMembers" | "noCandidates" | "nonePickable" | "noneVisible" | "filtered" | "pickFirst";
export function pickerBlock(mode: "add" | "director", all: readonly MemberCandidate[], shown: readonly MemberCandidate[], chosen: number): PickerBlock | null {
  if (chosen > 0) return null;
  if (all.length === 0) return mode === "director" ? "noMembers" : "noCandidates";
  // With no row on screen 「原因见各行」 points at nothing (review 083af0269), and widening the filters cannot help.
  if (!all.some((c) => c.pickable)) return shown.length ? "nonePickable" : "noneVisible";
  if (!shown.some((c) => c.pickable)) return "filtered";
  return "pickFirst";
}
