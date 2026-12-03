// The public project summary a `project.page` / `project.overviewCard` component gets (v1.35, docs/desktop-modules.md
// §32; owner 2026-12-03). Plain data from what the page already has (the project snapshot, the sidebar's grouping),
// frozen: no daemon, no store, nothing to call back into the app but `openPage`.
import { useMemo, useRef } from "react";
import type { ProjectSummary } from "@cutex-desktop/protocol";
import { onlineCount, type AgentRow } from "../../../lib/sidebar";
import type { ProjectSlotProps, ProjectSummaryView } from "../../slots";
import { useProjectTeam } from "./data";

/** The summary itself (pure; the hook below feeds it). Members: the sidebar's online + offline rows, retired not counted. */
export function projectSummaryView(hostId: string, project: ProjectSummary, team: { online: AgentRow[]; offline: AgentRow[] }): ProjectSummaryView {
  const directorId = project.director_cutex_session_id ?? null;
  const director = directorId ? [...team.online, ...team.offline].find((r) => r.id === directorId) : undefined;
  return Object.freeze({
    hostId,
    projectId: project.project_id,
    name: project.presentation.display_name,
    badge: project.presentation.badge_label,
    color: project.presentation.color,
    memberCount: team.online.length + team.offline.length,
    online: onlineCount(team),
    directorName: director?.name ?? null,
  });
}

/** Hook: the props of every project slot component on this page (stable while nothing in them changes). */
export function useProjectSlotProps(hostId: string, project: ProjectSummary, narrow: boolean, open: (page: string) => void): ProjectSlotProps {
  const team = useProjectTeam(project.project_id);
  const summary = useMemo(() => projectSummaryView(hostId, project, team), [hostId, project, team]);
  // `open` is a new function each render of the page: the latest one is called, the prop stays the same.
  const latest = useRef(open);
  latest.current = open;
  return useMemo(() => Object.freeze({ ...summary, narrow, openPage: (page: string) => latest.current(page) }), [summary, narrow]);
}
