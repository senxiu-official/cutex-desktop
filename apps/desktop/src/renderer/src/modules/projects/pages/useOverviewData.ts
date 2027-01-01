// 概览 v2's data (owner 2026-12-03): what the page shows of one project, from what the app already keeps (sidebar rows,
// the host's services, delegations, project memory; the shared page hooks in data.ts). Read inside the page's
// TargetHostContext (the project page and the Shelf's project view provide it). No business rule here (overviewModel.ts).
import { useEffect, useMemo } from "react";
import type { AskSummary, ProjectMemoryView, ServiceView } from "../../../../../shared/ipc";
import { useHostData } from "../../../lib/useHostScope";
import { useTargetIsFocus } from "../../../lib/targetHost";
import { delegationBucket } from "../../../lib/delegations";
import { loadClosedDelegations, useHostDelegations } from "../../../lib/delegationStore";
import { useDelegationContext } from "../../../lib/delegationsView";
import { useClock } from "../../../lib/time";
import type { AgentRow } from "../../../lib/sidebar";
import { recentClosed } from "../overviewModel";
import { useProjectMemory, useProjectTeam } from "./data";

export interface OverviewData {
  team: { online: AgentRow[]; offline: AgentRow[] };
  /** Agents waiting for the owner (approval / question). */
  waiting: AgentRow[];
  services: ServiceView[];
  /** The host's service list has been read (before that `services` is empty). */
  servicesLoaded: boolean;
  /** undefined: loading; null: could not be read. */
  memory: ProjectMemoryView | null | undefined;
  /** Delegations that need the owner, newest first. */
  needs: AskSummary[];
  /** Delegations in progress, newest activity first. */
  active: AskSummary[];
  closed: ReturnType<typeof recentClosed>;
}

const byUpdate = (a: AskSummary, b: AskSummary) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);

export function useOverviewData(hostId: string, projectId: string): OverviewData {
  const isFocus = useTargetIsFocus();
  const team = useProjectTeam(projectId);
  const { memory } = useProjectMemory(projectId);
  const allServices = useHostData(hostId)?.services;
  const services = useMemo(() => (allServices ?? []).filter((s) => s.projectId === projectId), [allServices, projectId]);
  const now = useClock();
  const byId = useHostDelegations(hostId);
  const ctxOf = useDelegationContext();
  // Closed delegations load on demand, for the focus host (lib/delegationStore).
  useEffect(() => { if (isFocus) void loadClosedDelegations(); }, [isFocus]);
  const delegations = useMemo(() => {
    const rows = Object.values(byId).filter((d) => d.projectId === projectId);
    const of = (b: string) => rows.filter((d) => delegationBucket(d, ctxOf(d)) === b).sort(byUpdate);
    return { needs: of("needsYou"), active: of("active"), closed: recentClosed(rows, projectId, now) };
  }, [byId, ctxOf, projectId, now]);
  return { team: { online: team.online, offline: team.offline }, waiting: team.waiting, services, servicesLoaded: allServices != null, memory, ...delegations };
}
