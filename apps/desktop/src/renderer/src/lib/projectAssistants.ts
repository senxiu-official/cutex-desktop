// 协助本项目的助理 (owner 2026-12-02): the personal assistants authorised to manage / help a project, as cutex's owner
// view lists them (`GET /v2/projects/{id}/assisting-personal-assistants`, cutex-client projectAssistants). The project's
// Director can send them a request or leave a note, never a delegation (a PA plans its own time); the owner's view is
// read-only. Hosts without personal assistants, or without the route (404 → null), show nothing; any other failure keeps
// a retryable note (never an empty list).
import { useCallback, useEffect } from "react";
import { create } from "zustand";
import { PERSONAL_ASSISTANTS_FEATURE, type ProjectAssistant } from "@cutex-desktop/cutex-client";
import { featuresOf, hostApi, useApp } from "../store";

export type ProjectAssistantsView =
  | { state: "absent" }
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ok"; items: ProjectAssistant[] };

export const useProjectAssistantsStore = create<{ byKey: Readonly<Record<string, ProjectAssistantsView>> }>(() => ({ byKey: {} }));
const keyOf = (hostId: string, projectId: string) => `${hostId}\n${projectId}`;
const reading = new Set<string>();

/** Reads (again) the project's assistants; the last answer stays shown while it reads. */
export async function readProjectAssistants(hostId: string, projectId: string): Promise<void> {
  const key = keyOf(hostId, projectId);
  if (reading.has(key)) return;
  reading.add(key);
  const put = (v: ProjectAssistantsView) => useProjectAssistantsStore.setState((s) => ({ byKey: { ...s.byKey, [key]: v } }));
  const known = useProjectAssistantsStore.getState().byKey[key];
  if (!known || known.state === "error") put({ state: "loading" });
  try {
    const items = await hostApi(hostId).projectAssistingAssistants(projectId);
    put(items ? { state: "ok", items } : { state: "absent" });
  } catch (e) {
    put({ state: "error", message: e instanceof Error ? e.message : String(e) });
  } finally {
    reading.delete(key);
  }
}

/** The project's assistants (read when first shown; `retry` reads again). */
export function useProjectAssistants(hostId: string | null | undefined, projectId: string | null | undefined): { view: ProjectAssistantsView; retry(): void } {
  const supported = useApp((s) => !!hostId && featuresOf(s, hostId).has(PERSONAL_ASSISTANTS_FEATURE));
  const key = hostId && projectId ? keyOf(hostId, projectId) : "";
  const view = useProjectAssistantsStore((s) => (key ? s.byKey[key] : undefined));
  useEffect(() => {
    if (supported && hostId && projectId) void readProjectAssistants(hostId, projectId);
  }, [supported, hostId, projectId]);
  const retry = useCallback(() => {
    if (hostId && projectId) void readProjectAssistants(hostId, projectId);
  }, [hostId, projectId]);
  if (!supported || !key) return { view: { state: "absent" }, retry };
  return { view: view ?? { state: "loading" }, retry };
}

/** The connected host whose daemon calls itself `hostId` (cutex names hosts by identity), for its label; else null. */
export function hostLabelByIdentity(s: ReturnType<typeof useApp.getState>, hostId: string): string | null {
  const view = s.hosts?.hosts.find((h) => h.conn?.daemon?.kind === "connected" && h.conn.daemon.hostId === hostId);
  if (view) return view.label;
  return s.daemon.kind === "connected" && s.daemon.hostId === hostId ? (s.hosts?.hosts.find((h) => h.id === (s.hosts?.active ?? "local"))?.label ?? hostId) : null;
}
