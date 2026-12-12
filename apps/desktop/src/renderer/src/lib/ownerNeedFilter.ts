// The 需要你 list's filter of host needs (lib/needItems ownerNeed): a delegation's routing review that its project's
// Director decides is the Director's, not the owner's (owner 2026-12-05, lib/approvalTier). Needs whose delegation this
// desktop has not read stay the owner's.
import { useCallback } from "react";
import type { AttentionNeed } from "../../../shared/attention";
import { sidebarOf, useApp } from "../store";
import { delegationOn, useDelegations } from "./delegationStore";
import { directorHandlesReview, directorProjects } from "./approvalTier";

export function useOwnerNeed(): (hostId: string, need: AttentionNeed) => boolean {
  const byKey = useDelegations((s) => s.byKey);
  const hosts = useApp((s) => s.hosts);
  const sidebar = useApp((s) => s.sidebar);
  const byHost = useApp((s) => s.byHost);
  const features = useApp((s) => s.features);
  return useCallback((hostId, need) => {
    if (need.kind !== "review" || !need.id) return true;
    const d = delegationOn(byKey, hostId, need.id);
    return !d || !directorHandlesReview(d, directorProjects(sidebarOf({ hosts, sidebar, byHost, features }, hostId)));
  }, [byKey, hosts, sidebar, byHost, features]);
}
