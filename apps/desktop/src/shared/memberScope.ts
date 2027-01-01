// A project member's 职责 / scope (cutex project-member-scope-v1, owner 2026-12-05): one line of at most 80 characters
// on a local membership (project + persistent session), shown to the project's Director for task routing. Owner-only
// Management API: GET /v2/agent-management/member-scopes lists the members that have one; POST sets or clears one
// (null / "" clears) and answers the updated row. Shared by main (request checks, reply parsing), the renderer store
// (lib/memberScopes) and the mock (dev/mockMemberScope).

export const MEMBER_SCOPE_FEATURE = "project-member-scope-v1";
/** Unicode characters (code points), as cutex counts them. */
export const MEMBER_SCOPE_MAX = 80;
export const MEMBER_SCOPES_PATH = "/v2/agent-management/member-scopes";

export interface MemberScopeRow {
  projectId: string;
  sessionId: string;
  /** null: no scope (a cleared row). */
  scope: string | null;
}

export interface MemberScopeList {
  members: MemberScopeRow[];
}

/** The index key of a row: project + persistent session. */
export const memberScopeKey = (projectId: string, sessionId: string): string => `${projectId}\n${sessionId}`;

/** What the owner typed, as it is sent: trimmed, "" → null (clear). */
export function normalizeMemberScope(text: string | null): string | null {
  const trimmed = (text ?? "").trim();
  return trimmed ? trimmed : null;
}

/** Why a scope is not sendable, else null: one line, at most MEMBER_SCOPE_MAX characters. */
export function memberScopeProblem(scope: string | null): "multiline" | "too_long" | null {
  if (scope === null) return null;
  if (/[\r\n\u2028\u2029]/.test(scope)) return "multiline";
  return [...scope].length > MEMBER_SCOPE_MAX ? "too_long" : null;
}

/** The POST body; throws on a request main must not send (bad ids, a multi-line or too long scope). */
export function memberScopeRequest(projectId: unknown, sessionId: unknown, scope: unknown): MemberScopeRow {
  if (typeof projectId !== "string" || !projectId || typeof sessionId !== "string" || !sessionId) throw new Error("bad member scope request");
  if (!(scope === null || typeof scope === "string")) throw new Error("bad member scope request");
  const value = normalizeMemberScope(scope);
  if (memberScopeProblem(value)) throw new Error("bad member scope request");
  return { projectId, sessionId, scope: value };
}

/** One row of a reply, or null when it is not one. */
export function parseMemberScopeRow(raw: unknown): MemberScopeRow | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.projectId !== "string" || !r.projectId || typeof r.sessionId !== "string" || !r.sessionId) return null;
  const scope = typeof r.scope === "string" && r.scope.trim() ? r.scope : null;
  return { projectId: r.projectId, sessionId: r.sessionId, scope };
}

/** The GET reply: its well-formed rows that carry a scope (anything else is dropped). */
export function parseMemberScopes(raw: unknown): MemberScopeList {
  const list = raw && typeof raw === "object" ? (raw as { members?: unknown }).members : null;
  if (!Array.isArray(list)) return { members: [] };
  return { members: list.map(parseMemberScopeRow).filter((r): r is MemberScopeRow => !!r && r.scope !== null) };
}
