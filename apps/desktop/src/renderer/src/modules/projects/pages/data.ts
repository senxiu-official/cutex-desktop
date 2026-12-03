// Data the project pages share (each page loads what it shows; the hooks keep the latest read).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ProjectMemoryView } from "../../../../../shared/ipc";
import { useSidebarModel } from "../../../lib/sidebarView";
import { useTargetApi } from "../../../lib/targetHost";
import type { AgentRow } from "../../../lib/sidebar";

/** The project's memory view (undefined: loading, null: unavailable) and a reload (after an edit). */
export function useProjectMemory(projectId: string): { memory: ProjectMemoryView | null | undefined; reload(): void } {
  const api = useTargetApi();
  const [memory, setMemory] = useState<ProjectMemoryView | null | undefined>(undefined);
  // The latest read wins (a reload after an edit can overlap an earlier one).
  const n = useRef(0);
  const reload = useCallback(() => {
    const mine = ++n.current;
    api.projectMemory(projectId).then((m) => mine === n.current && setMemory(m), () => mine === n.current && setMemory(null));
  }, [api, projectId]);
  useEffect(reload, [reload]);
  return { memory, reload };
}

/** The project-layer MCP servers (undefined: loading, null: unavailable). */
export function useProjectMcp(projectId: string): { servers: Record<string, unknown> } | null | undefined {
  const api = useTargetApi();
  const [mcp, setMcp] = useState<{ servers: Record<string, unknown> } | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setMcp(undefined);
    api.projectMcp(projectId).then((v) => live && setMcp(v), () => live && setMcp(null));
    return () => { live = false; };
  }, [api, projectId]);
  return mcp;
}

/** The project's agents as the sidebar groups them (online / offline), and who waits for the owner. */
export function useProjectTeam(projectId: string): { online: AgentRow[]; offline: AgentRow[]; waiting: AgentRow[] } {
  const model = useSidebarModel();
  return useMemo(() => {
    const group = model.groups.find((g) => g.kind === "project" && g.id === projectId);
    const online = group?.online ?? [];
    return { online, offline: group?.offline ?? [], waiting: online.filter((r) => r.status === "needsInput") };
  }, [model, projectId]);
}
