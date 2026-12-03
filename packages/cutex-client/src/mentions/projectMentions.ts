/**
 * 项目 in the @ list (owner 2026-11-29): a plain-text project reference, written and sent as is, like a profile reference
 * (profileMentions): `[project: "<id>", name: "<name>", director: "<Director's name>"]`, `director: none` without a
 * Director, and `host: "<label>"` after the name for a project on another host than the conversation's. JSON strings keep
 * punctuation unambiguous. It is a reference only: it grants nothing (a 个人助理 can pass the id to pa_request_prepare).
 * Candidates come only from the owner's host snapshots; a 个人助理's coordination project is internal and never offered.
 */
import type { MentionSidebar, NameCompare } from "./agentCandidates";
import { plainNameCompare, realAgentName } from "./names";

export interface ProjectMentionToken { kind: "project"; project: string; name: string | null; host: string | null; director: string | null; raw: string; start: number; end: number }

/** Longest name written into a reference (the id stays the reference). */
export const PROJECT_MENTION_NAME_MAX = 64;
const clean = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const chars = [...value.replace(/\s+/g, " ").trim()];
  const out = chars.length > PROJECT_MENTION_NAME_MAX ? `${chars.slice(0, PROJECT_MENTION_NAME_MAX - 1).join("")}…` : chars.join("");
  return out || null;
};

export function projectMentionText(p: { id: string; name?: string | null; host?: string | null; director?: string | null }): string {
  if (!p.id.trim()) throw new Error("empty_project_mention");
  const name = clean(p.name), host = clean(p.host), director = clean(p.director);
  return `[${[`project: ${JSON.stringify(p.id)}`, name ? `name: ${JSON.stringify(name)}` : "", host ? `host: ${JSON.stringify(host)}` : "",
    `director: ${director ? JSON.stringify(director) : "none"}`].filter(Boolean).join(", ")}]`;
}

const STR = String.raw`("(?:[^"\\\r\n]|\\.)*")`;
const TOKENS = new RegExp(String.raw`\[project: ${STR}(?:, name: ${STR})?(?:, host: ${STR})?, director: (?:${STR}|none)\]`, "g");
export function projectMentionTokens(text: string): ProjectMentionToken[] {
  const result: ProjectMentionToken[] = [];
  for (const match of text.matchAll(TOKENS)) {
    let slashes = 0; for (let i = match.index - 1; i >= 0 && text[i] === "\\"; i--) slashes++;
    if (slashes % 2) continue;
    try {
      const [project, name, host, director] = [1, 2, 3, 4].map((i) => (match[i] ? JSON.parse(match[i]!) as string : null));
      if (!project?.trim()) continue;
      result.push({ kind: "project", project, name: name?.trim() ? name : null, host: host?.trim() ? host : null, director: director?.trim() ? director : null, raw: match[0], start: match.index, end: match.index + match[0].length });
    } catch { /* Invalid JSON is ordinary text, never a chip. */ }
  }
  return result;
}

export interface ProjectMentionHost { id: string; label: string; sidebar: MentionSidebar | null }
export interface ProjectMentionCandidate { id: string; name: string; hostId: string; hostLabel: string; director: string | null; current: boolean }

/** The recent-pick key of a project (lib/agentPickerOptions recent memory, context PROJECT_RECENT_CONTEXT, host "*"). */
export const PROJECT_RECENT_CONTEXT = "mention-project";
export const projectRecentKey = (hostId: string, id: string): string => `${hostId}\n${id}`;

/**
 * Projects of the owner's host snapshots, without PA coordination projects (`excluded`: true for those). Order: the
 * current agent's project, then recent picks (`recent`: projectRecentKey values, newest first), then by name. The
 * query matches the name, the id and the Director's name.
 */
export function projectMentionCandidates(hosts: readonly ProjectMentionHost[], currentHost: string, currentAgent: string, query: string,
  recent: readonly string[] = [], excluded: (hostId: string, projectId: string) => boolean = () => false, limit = 100, compare: NameCompare = plainNameCompare): ProjectMentionCandidate[] {
  const recentRank = new Map(recent.map((key, i) => [key, i]));
  const currentProject = hosts.find((h) => h.id === currentHost)?.sidebar?.hostRows?.[currentAgent]?.projectId ?? null;
  const needle = query.toLocaleLowerCase();
  const out: ProjectMentionCandidate[] = [];
  for (const host of hosts) for (const p of host.sidebar?.projects?.projects ?? []) {
    if (excluded(host.id, p.project_id)) continue;
    const name = p.presentation.display_name || p.project_id;
    const directorSession = p.director_cutex_session_id ? host.sidebar?.active?.find((s) => s.cutexSessionId === p.director_cutex_session_id) : undefined;
    const director = p.director_cutex_session_id ? (directorSession && (realAgentName(directorSession) || directorSession.displayName)) || p.director_name || null : null;
    if (needle && ![name, p.project_id, director].some((v) => v?.toLocaleLowerCase().includes(needle))) continue;
    out.push({ id: p.project_id, name, hostId: host.id, hostLabel: host.label, director, current: host.id === currentHost && p.project_id === currentProject });
  }
  const rank = (c: ProjectMentionCandidate) => recentRank.get(projectRecentKey(c.hostId, c.id)) ?? Infinity;
  return out.sort((a, b) => Number(b.current) - Number(a.current) || rank(a) - rank(b) || compare(a.name, b.name) || a.hostId.localeCompare(b.hostId))
    .slice(0, Math.max(0, Math.min(100, limit)));
}

/** What picking a project inserts (`hostId`: the conversation's host). */
export function projectMentionInsert(p: ProjectMentionCandidate, hostId: string): string {
  return projectMentionText({ id: p.id, name: p.name, host: p.hostId === hostId ? null : p.hostLabel, director: p.director });
}
