// The Cutex rules panel's inputs for one agent: the composer's 「规则」 chip and the agent page's 权限 tab (owner 2026-12-21
// 方向 A) build them here, so the two never differ — the facts components/CutexRulesChip needs (its host's features, the agent's project,
// whether it is that project's Director or an Operator, its declared tools). null: the host keeps no auto-approval rules.
import { useMemo } from "react";
import { isQuickChat } from "@cutex-desktop/cutex-client/mentions";
import type { CutexRulesPanelProps } from "../components/CutexRulesChip";
import { services } from "../modules/app";
import { featuresOf, hostApi, sidebarOf, useApp, viewOf } from "../store";
import { APPROVAL_AUTO_RULES_FEATURE } from "./approvals";
import { approvalIdentityRole, declaredAgentCreate, declaredCutexTools } from "./approvalRuleKinds";
import { hostPageParam } from "./targetHost";

/** `known`: what the caller already knows better (the composer: its header's name and Profile, its live turn). */
export function useAgentCutexRules(hostId: string, sessionId: string, known: { displayName?: string; profile?: string | null; turnId?: string | null } = {}): CutexRulesPanelProps | null {
  const features = useApp((s) => featuresOf(s, hostId));
  const on = features.has(APPROVAL_AUTO_RULES_FEATURE);
  const session = useApp((s) => [...(sidebarOf(s, hostId)?.active ?? []), ...(sidebarOf(s, hostId)?.retired ?? [])].find((r) => r.cutexSessionId === sessionId));
  const hostRow = useApp((s) => sidebarOf(s, hostId)?.hostRows[sessionId]);
  const projectSummary = useApp((s) => (hostRow?.projectId ? sidebarOf(s, hostId)?.projects?.projects.find((p) => p.project_id === hostRow.projectId) : undefined));
  // Older snapshots omit the Operator projection; the identity then stays unknown (as in the composer).
  const projectOperatorIds = useApp((s) => (hostRow?.projectId ? sidebarOf(s, hostId)?.projectOperators?.[hostRow.projectId] : undefined));
  const runtimeGeneration = useApp((s) => viewOf(s, hostId, sessionId)?.runtimeGeneration ?? 0);
  const storedTurn = useApp((s) => viewOf(s, hostId, sessionId)?.timeline?.activeTurnId ?? null);
  const turnId = known.turnId !== undefined ? known.turnId : storedTurn;
  const projectId = hostRow?.projectId ?? null;
  const isDirector = projectSummary ? projectSummary.director_cutex_session_id === sessionId : projectId ? null : false;
  const identityRole = approvalIdentityRole(isDirector, projectOperatorIds, sessionId);
  const capabilityFacts = useMemo(() => ({
    formalAgent: session ? !isQuickChat(session, hostRow) : null,
    hostFeatures: features,
    isDirector,
    declaredTools: declaredCutexTools(session?.native.schema),
    agentCreate: declaredAgentCreate(session?.native.schema),
  }), [session, hostRow, features, isDirector]);
  const displayName = known.displayName ?? (session?.displayName || sessionId);
  const profile = known.profile !== undefined ? known.profile : session ? (session.launchedProfile ?? session.configuredProfile ?? null) : null;
  return useMemo(() => on ? {
    hostId,
    api: hostApi(hostId),
    sessionId,
    displayName,
    profile,
    projectId,
    runtimeGeneration,
    turnId,
    capabilityFacts,
    identityRole,
    onOpenProject: projectId ? () => services.ui.openPage("projects.page", { project: projectId, ...hostPageParam(hostId) }) : undefined,
  } : null, [on, hostId, sessionId, displayName, profile, projectId, runtimeGeneration, turnId, capabilityFacts, identityRole]);
}
