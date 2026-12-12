// The names a chat line or a cutex tool phrase gives its targets (lib/paChat StepNames): an agent by its sidebar name
// (a session id or a name the tool was given), a project by its display name, its id added when another project of
// the conversation's host has the same name.
import { useMemo } from "react";
import { useConvHost } from "./conversationScope";
import { rowsOf } from "./viewHost";
import { sidebarOf, useApp } from "../store";
import { resolveId, isShortId } from "./shortIds";
import type { StepNames } from "./paChat";

export function useStepNames(): StepNames {
  const hostId = useConvHost();
  const sidebar = useApp((s) => sidebarOf(s, hostId));
  return useMemo(() => {
    const rows = rowsOf(sidebar);
    const projects = sidebar?.projects?.projects ?? [];
    return {
      agent(ref) {
        const id = isShortId(ref) ? resolveId(ref, rows.map((r) => r.cutexSessionId)) : ref;
        return rows.find((r) => r.cutexSessionId === id)?.displayName ?? ref;
      },
      project(id) {
        const name = projects.find((p) => p.project_id === id)?.presentation.display_name;
        if (!name) return id;
        return projects.filter((p) => p.presentation.display_name === name).length > 1 ? `${name} (${id})` : name;
      },
    };
  }, [sidebar]);
}
