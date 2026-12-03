// The 个人助理 group of the sidebar (owner 2026-11-28): every PA agent of the scope's hosts, listed directly under one
// group locked at the very top, above the project folders. A PA agent sits in its PA's coordination project in cutex
// (r299: one project per PA, named after it, badge "PA"); the sidebar shows no such project level. Which agents are
// PAs comes from the hosts' PA lists (lib/paNames, matched by PaAssistant.sessionId and coordinationProjectId; never
// guessed from names). The group's label follows the 个人助理 term (Settings → 通用 → 术语; en: its plural) unless
// the owner names the group; its colour and icon are the owner's or the default below (prefs `sidebarAssistantsGroup`).
// Types only from lib/sidebar (lib/prefs reads this file; lib/sidebar → rosterOrder → prefs would be a cycle).
import type { AgentRow, SidebarGroup } from "./sidebar";
import { hostKey } from "./hostKeys";
import { readFolderLookChoice, type FolderLookChoice } from "./folderLook";

/** The group's fold key (foldedProjects) and its id for the look's automatic parts. */
export const ASSISTANTS_GROUP_ID = "__assistants__";
/** The default look: violet with sparkles (an owner choice replaces either part). */
export const ASSISTANTS_DEFAULT_LOOK: Required<FolderLookChoice> = { color: "#8B5CF6", icon: "sparkles" };

/**
 * The owner's label, colour and icon for the group; all optional (absent = the term / the default look). `keepShown`
 * (owner 2026-11-29 「滑动时也不折叠」, the group menu's 滚动时保持显示): the group stays above the list instead of scrolling
 * with it (components/Sidebar, KEPT_GROUP_CAP).
 */
export interface AssistantsGroupPrefs {
  name?: string;
  look?: FolderLookChoice;
  keepShown?: true;
}

export function readAssistantsGroupPrefs(value: unknown): AssistantsGroupPrefs {
  if (!value || typeof value !== "object") return {};
  const v = value as Record<string, unknown>;
  const name = typeof v.name === "string" && v.name.trim() ? v.name.trim().slice(0, 64) : undefined;
  const look = readFolderLookChoice(v.look);
  return { ...(name && { name }), ...(look && { look }), ...(v.keepShown === true && { keepShown: true as const }) };
}

/**
 * The group's label: the owner's own name, else the 个人助理 term (`termLabel` = 「{{Assistants}}」 in the UI language:
 * the plural where the language has one, the singular in zh / ja / ko; lib/terms termHasPlural). Owner 2026-11-28/29.
 */
export function assistantsGroupName(prefs: AssistantsGroupPrefs, termLabel: string): string {
  return prefs.name ?? termLabel;
}

/** The look the group draws: the owner's parts over the default. */
export function assistantsLookChoice(prefs: AssistantsGroupPrefs): Required<FolderLookChoice> {
  return { color: prefs.look?.color ?? ASSISTANTS_DEFAULT_LOOK.color, icon: prefs.look?.icon ?? ASSISTANTS_DEFAULT_LOOK.icon };
}

/**
 * The PA agents taken out of the groups (`agents`: their host keys), online and offline as their groups listed them, and
 * the groups without them. A PA coordination project (`projects`: host keys) left with no agent goes; one still holding
 * other agents stays, as any project. `compare`: lib/sidebar compareRows.
 */
export function splitAssistantRows(groups: readonly SidebarGroup[], agents: ReadonlySet<string> | ReadonlyMap<string, unknown>, projects: ReadonlySet<string>, focus: string, compare: (a: AgentRow, b: AgentRow) => number): { groups: readonly SidebarGroup[]; online: AgentRow[]; offline: AgentRow[] } {
  if (agents.size === 0 && projects.size === 0) return { groups, online: [], offline: [] };
  const paOnline: AgentRow[] = [], paOffline: AgentRow[] = [];
  const out: SidebarGroup[] = [];
  const isPa = (r: AgentRow) => agents.has(hostKey(r.hostId ?? focus, r.id));
  for (const g of groups) {
    // A coordination project is never a folder (owner 2026-12-03, project page v2): all its agents join the group.
    const coordination = g.kind === "project" && projects.has(hostKey(g.hostId ?? focus, g.id));
    const mine = (r: AgentRow) => coordination || isPa(r);
    const online = g.online.filter((r) => !mine(r)), offline = g.offline.filter((r) => !mine(r));
    paOnline.push(...g.online.filter(mine));
    paOffline.push(...g.offline.filter(mine));
    const changed = online.length !== g.online.length || offline.length !== g.offline.length;
    if (coordination || (online.length + offline.length === 0 && changed)) continue;
    out.push(changed ? { ...g, online, offline } : g);
  }
  return { groups: out, online: paOnline.sort(compare), offline: paOffline.sort(compare) };
}
