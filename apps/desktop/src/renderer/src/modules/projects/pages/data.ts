// Data the project pages share (each page loads what it shows; the hooks keep the latest read).
import { useMemo } from "react";
import { useSidebarModel } from "../../../lib/sidebarView";
import type { AgentRow } from "../../../lib/sidebar";

export { useProjectMemory } from "../../../lib/projectMemoryData";

/** The project's agents as the sidebar groups them (online / offline), and who waits for the owner. */
export function useProjectTeam(projectId: string): { online: AgentRow[]; offline: AgentRow[]; waiting: AgentRow[] } {
  const model = useSidebarModel();
  return useMemo(() => {
    const group = model.groups.find((g) => g.kind === "project" && g.id === projectId);
    const online = group?.online ?? [];
    return { online, offline: group?.offline ?? [], waiting: online.filter((r) => r.status === "needsInput") };
  }, [model, projectId]);
}
