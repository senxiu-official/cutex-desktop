// The project's Director as a tool target (owner 2026-12-13: an alarm_set to `director` read 「给 [Di] director 设闹钟」).
// alarm_set / agent_tell / agent_delegate accept the keyword `director` (and agent_tell / agent_delegate a
// `targetRef: { kind: "projectDirector", projectId }`); cutex resolves it to the project's current Director when it
// delivers, and its alarm views carry the same targetRef. A timeline row names the agent its receipt says it went to,
// else the role 「本项目主管」 (never the keyword as an agent name, never today's Director: a row is history). The 闹钟 list
// names the Director cutex resolved, or the project's current one for an alarm still waiting. Non-component file.
import type { SidebarSnapshot } from "../../../shared/ipc";

/** cutex's placeholder target of a Director alarm nobody resolved yet (agent_bus/alarms.rs DIRECTOR_ALARM_PLACEHOLDER). */
export const DIRECTOR_ALARM_PLACEHOLDER = "cutex.00000000-0000-0000-0000-000000000000";

/** A target that means 「the project's Director」, resolved later; `projectId` when the call or its receipt names it. */
export interface DirectorTarget { projectId: string | null }

type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj | null => (value && typeof value === "object" && !Array.isArray(value) ? (value as Obj) : null);
const str = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

/** The `director` keyword (cutex matches it case-insensitively; `director@host` is not one). */
export function isDirectorKeyword(ref: unknown): boolean {
  return typeof ref === "string" && ref.trim().toLowerCase() === "director";
}

/** A `targetRef: { kind: "projectDirector", projectId }`, or null. */
export function directorRefOf(value: unknown): DirectorTarget | null {
  const ref = obj(value);
  return ref?.kind === "projectDirector" ? { projectId: str(ref.projectId) } : null;
}

/**
 * Whether a call's target is the project's Director: the keyword in `ref` (a call's `to` / `target`) or a
 * projectDirector targetRef in the call or its result. The project comes from either targetRef.
 */
export function directorTargetOf(ref: unknown, args: Obj | null, result: Obj | null): DirectorTarget | null {
  const fromArgs = directorRefOf(args?.targetRef), fromResult = directorRefOf(result?.targetRef);
  if (!fromArgs && !fromResult && !isDirectorKeyword(ref)) return null;
  return { projectId: fromResult?.projectId ?? fromArgs?.projectId ?? null };
}

/** A real session id, not the unresolved Director placeholder. */
export function resolvedTarget(id: string | null | undefined): string | null {
  return id && id !== DIRECTOR_ALARM_PLACEHOLDER ? id : null;
}

/**
 * The Director `target` names on this host: its project's (`projectId`, else the project of `fallbackSession`, the
 * agent that made the call) current Director, or null when the sidebar does not know one.
 */
export function directorSessionOf(snapshot: SidebarSnapshot | null, target: DirectorTarget | null, fallbackSession: string | null): string | null {
  if (!snapshot || !target) return null;
  const projectId = target.projectId ?? (fallbackSession ? (snapshot.hostRows[fallbackSession]?.projectId ?? null) : null);
  if (!projectId) return null;
  return snapshot.projects?.projects.find((p) => p.project_id === projectId)?.director_cutex_session_id ?? null;
}
