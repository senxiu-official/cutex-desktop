// cutex's agent identity event (r336 long-session cache: name / role / Profile moved out of the launch prompt into one
// authenticated tail event, cutex src/memory/identity_note.rs). Native and Claude runtimes receive it on a new agent's
// first turn and after a rename, a role change, a restart or a compaction. The desktop showed it as a note with raw JSON;
// it reads as one line, 「身份已更新 · 当前：名字 · 角色 · Profile」; opened, the fields (unknown ones, nested too, as
// written); the text as delivered behind 显示原文.
//
// What changed is not inferred (Director 2026-12-15, review of 4a51fcc6): a comparison with the event before it went
// wrong for earlier history loaded later, Claude forks and project renames. cutex's event carries only the identity now
// (no change fields), so the row says only that.
//
// Only cutex's own event, by the metadata cutex sets (the same rule as the system-input localization): the raw source
// (`service` / `cutex-agent-identity`, never a view's display sender), `type = agent_identity`, and delivery `passive` —
// or no delivery key at all (Native and Claude history projections leave it out); any other value, even null, is not it.
// An agent's message is `source.kind = agent` and stays its message. Older hosts never send it. Pure (tested).
import type { MessageKey } from "../i18n";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export const IDENTITY_SOURCE = "cutex-agent-identity";
export const IDENTITY_EVENT = "agent_identity";
const HEADER = "Current Cutex agent identity";

export interface AgentIdentity {
  sessionId: string | null;
  name: string | null;
  project: { id: string | null; name: string | null } | null;
  /** cutex's role words as sent (`Director of project X`, `operator of project X`, `member`, `independent agent`). */
  role: string | null;
  profile: { name: string | null; defaultModel: string | null; defaultReasoning: string | null } | null;
  /** Fields this desktop does not know yet, by path (`workspace`, `project.newKey`, `profile.future`), as sent. */
  extra: ReadonlyArray<readonly [string, unknown]>;
}

/** The metadata of an external input as cutex sent it (lib/timeline ExternalMessage). */
export interface IdentityMetadata {
  sourceKind: string | null;
  /** The body's own `source.id` (not a view's display sender). */
  sourceId?: string | null;
  eventType: string | null;
  /** The body's `delivery`: absent (no key), else the value as sent. */
  delivery?: unknown;
  hasDelivery?: boolean;
}

/** Is this external input cutex's identity event (by the metadata cutex sets, not the text)? */
export function isIdentityEvent(m: IdentityMetadata): boolean {
  return m.sourceKind === "service" && m.sourceId === IDENTITY_SOURCE && m.eventType === IDENTITY_EVENT
    && (!m.hasDelivery || m.delivery === "passive");
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const unknownOf = (o: Record<string, unknown>, known: readonly string[], prefix = ""): [string, unknown][] =>
  Object.entries(o).filter(([k]) => !known.includes(k)).map(([k, v]) => [prefix + k, v]);

/** The identity in the event's text (`Current Cutex agent identity` + one JSON line; guidance may follow), else null. */
export function parseIdentity(text: string): AgentIdentity | null {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines[0]?.trim() !== HEADER || !lines[1]) return null;
  let raw: unknown;
  try { raw = JSON.parse(lines[1]); } catch { return null; }
  const o = obj(raw);
  if (!o) return null;
  // New identity events use account. Older events and compact notices can use profile.
  const accountKey = o.account != null ? "account" : "profile";
  const project = obj(o.project), profile = obj(o[accountKey]);
  return {
    sessionId: str(o.sessionId),
    name: str(o.name),
    project: project ? { id: str(project.id), name: str(project.name) } : null,
    role: str(o.role),
    profile: profile ? { name: str(profile.name), defaultModel: str(profile.defaultModel), defaultReasoning: str(profile.defaultReasoning) } : null,
    extra: [
      ...unknownOf(o, ["sessionId", "name", "project", "role", "account", "profile"]),
      // A project or account that is not an object is shown as sent.
      ...(o.project != null && !project ? [["project", o.project] as [string, unknown]] : []),
      ...(o[accountKey] != null && !profile ? [[accountKey, o[accountKey]] as [string, unknown]] : []),
      ...(project ? unknownOf(project, ["id", "name"], "project.") : []),
      ...(profile ? unknownOf(profile, ["name", "defaultModel", "defaultReasoning"], accountKey + ".") : []),
    ],
  };
}

/** cutex's role words (memory/harness.rs role_from / current_identity); another one is kept as written. */
function roleText(t: T, role: string, project: string | null): string {
  const lead = /^Director of project (.+)$/.exec(role);
  if (lead) return t("agentIdentity.role.director", { project: lead[1]! });
  // cutex up to r363 writes "operator of project X"; a later one says "Deputy". Histories keep the old word: read both.
  const op = /^(?:operator|deputy(?: agent)?) of project (.+)$/i.exec(role);
  if (op) return t("agentIdentity.role.operator", { project: op[1]! });
  if (role === "member") return project ? t("agentIdentity.role.memberOf", { project }) : t("agentIdentity.role.member");
  if (role === "independent agent") return t("agentIdentity.role.independent");
  return role;
}

const raw = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v) ?? String(v));
const projectName = (i: AgentIdentity): string | null => i.project?.name ?? i.project?.id ?? null;

/** 「身份已更新 · 当前：Eva · cutex-desktop 的主管 · Profile Sol」. */
export function identityLine(t: T, id: AgentIdentity): string {
  const facts = [
    id.name,
    id.role ? roleText(t, id.role, projectName(id)) : projectName(id),
    id.profile?.name ? t("agentIdentity.profile", { name: id.profile.name }) : null,
  ].filter((s): s is string => !!s);
  return facts.length ? `${t("agentIdentity.kind")} · ${t("agentIdentity.now", { facts: facts.join(" · ") })}` : t("agentIdentity.kind");
}

/** The opened details: the identity now, field by field; unknown fields (nested too) by path, as written. */
export function identityDetails(t: T, id: AgentIdentity): string {
  return [
    id.name ? t("agentIdentity.detail.name", { value: id.name }) : null,
    id.role ? t("agentIdentity.detail.role", { value: roleText(t, id.role, projectName(id)) }) : null,
    projectName(id) ? t("agentIdentity.detail.project", { value: projectName(id)! }) : null,
    id.profile?.name ? t("agentIdentity.detail.profile", { value: [id.profile.name, id.profile.defaultModel, id.profile.defaultReasoning].filter(Boolean).join(" · ") }) : null,
    id.sessionId ? t("agentIdentity.detail.session", { value: id.sessionId }) : null,
    ...id.extra.map(([k, v]) => `${k}: ${raw(v)}`),
  ].filter(Boolean).join("\n");
}
