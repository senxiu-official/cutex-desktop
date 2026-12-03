// The personal assistants that help one project (owner 2026-12-02; cutex r311 owner view
// `GET /v2/projects/{id}/assisting-personal-assistants`): who they are, where they run, their role in the project
// (协调 / 代你确认) and what the project's Director may ask of them — a request or a note, never a delegation (a PA plans
// its own time). Read-only for the owner. Pure reader; anything malformed in a row leaves that row out.

export type ProjectAssistantRole = "coordinate" | "confirmForYou";
export type ProjectAssistantAction = "sendRequest" | "leaveNote";

export interface ProjectAssistant {
  projectId: string;
  sessionId: string;
  displayName: string;
  hostId: string;
  /** null: cutex does not know right now. */
  online: boolean | null;
  projectRole: ProjectAssistantRole;
  requestableActions: ProjectAssistantAction[];
}

export const PROJECT_ASSISTANTS_MAX = 64;
const ROLES: readonly ProjectAssistantRole[] = ["coordinate", "confirmForYou"];
const ACTIONS: readonly ProjectAssistantAction[] = ["sendRequest", "leaveNote"];

export const projectAssistantsPath = (projectId: string) => `/v2/projects/${encodeURIComponent(projectId)}/assisting-personal-assistants`;

const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() && v.length <= max ? v : null);

export function readProjectAssistants(v: unknown): ProjectAssistant[] {
  const items = v && typeof v === "object" ? (v as { items?: unknown }).items : undefined;
  if (!Array.isArray(items)) throw new Error("bad assisting-personal-assistants response");
  return items.slice(0, PROJECT_ASSISTANTS_MAX).flatMap((raw): ProjectAssistant[] => {
    if (!raw || typeof raw !== "object") return [];
    const r = raw as Record<string, unknown>;
    const projectId = text(r.projectId, 200), sessionId = text(r.sessionId, 200), hostId = text(r.hostId, 200);
    const role = ROLES.find((x) => x === r.projectRole);
    if (!projectId || !sessionId || !hostId || !role) return [];
    const actions = Array.isArray(r.requestableActions) ? ACTIONS.filter((a) => (r.requestableActions as unknown[]).includes(a)) : [];
    return [{
      projectId, sessionId, hostId, projectRole: role, requestableActions: actions,
      displayName: text(r.displayName, 200) ?? sessionId,
      online: typeof r.online === "boolean" ? r.online : null,
    }];
  });
}
