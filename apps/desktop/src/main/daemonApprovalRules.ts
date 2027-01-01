import type { CutexClient } from "@cutex-desktop/cutex-client";
import type { ApprovalRuleAuditPage, ApprovalRuleDraft, ApprovalRuleMutation, ApprovalRulesView } from "../shared/ipc";

// Resolve the current client at the original request site, after any argument checks.
type RequireClient = () => Pick<CutexClient, "request">;

const APPROVAL_RULE_KINDS = new Set(["managed_service", "service_lifetime", "static_root", "agent_profile", "ask_delivery", "browser_claim", "browser_open", "workflow_run"]);
function approvalRuleBody(input: ApprovalRuleDraft): ApprovalRuleDraft {
  if (!input || input.subject?.type !== "agent" || typeof input.subject.cutexSessionId !== "string" || !input.subject.cutexSessionId.startsWith("cutex.") || input.subject.cutexSessionId.length > 160) throw new Error("bad approval rule subject");
  const kinds = Array.isArray(input.kinds) ? [...new Set(input.kinds)] : [];
  const high = Array.isArray(input.highRiskKindsExplicit) ? [...new Set(input.highRiskKindsExplicit)] : [];
  if (!kinds.length || kinds.some((kind) => !APPROVAL_RULE_KINDS.has(kind)) || high.some((kind) => !kinds.includes(kind))) throw new Error("bad approval rule kinds");
  const mode = input.expiry?.mode;
  if (!(["turn", "hour", "today", "revoked"] as const).includes(mode)) throw new Error("bad approval rule expiry");
  const turn = input.expiry.turn;
  if (mode === "turn" && (!turn || !Number.isSafeInteger(turn.runtimeGeneration) || turn.runtimeGeneration < 1 || typeof turn.turnId !== "string" || !turn.turnId || turn.turnId.length > 200)) throw new Error("bad approval rule turn");
  const profiles = input.constraints?.profileIds ?? [];
  if (!Array.isArray(profiles) || profiles.length > 100 || profiles.some((id) => typeof id !== "string" || !id || id.length > 160)) throw new Error("bad approval rule profiles");
  const workflow = input.constraints?.workflow;
  for (const value of [workflow?.maxAgents, workflow?.maxTokens]) if (value !== undefined && (!Number.isSafeInteger(value) || value! < 1)) throw new Error("bad approval rule workflow limit");
  const projectId = input.projectId == null ? undefined : input.projectId;
  if (projectId !== undefined && (typeof projectId !== "string" || !projectId || projectId.length > 160)) throw new Error("bad approval rule project");
  return {
    enabled: input.enabled === true,
    subject: { type: "agent", cutexSessionId: input.subject.cutexSessionId, ...(typeof input.subject.displayName === "string" ? { displayName: input.subject.displayName.slice(0, 200) } : {}) },
    ...(projectId ? { projectId } : {}), kinds, constraints: { ...(profiles.length ? { profileIds: profiles } : {}), ...(workflow ? { workflow: { ...(workflow.maxAgents ? { maxAgents: workflow.maxAgents } : {}), ...(workflow.maxTokens ? { maxTokens: workflow.maxTokens } : {}) } } : {}) },
    expiry: { mode, ...(mode === "turn" ? { turn: { runtimeGeneration: turn!.runtimeGeneration, turnId: turn!.turnId } } : {}) },
    highRiskKindsExplicit: high,
  };
}

function approvalRuleId(id: string): string {
  if (!/^aar-[A-Za-z0-9-]{1,60}$/.test(id)) throw new Error("bad approval rule id");
  return id;
}

export function read(requireClient: RequireClient): Promise<ApprovalRulesView> {
  return requireClient().request<ApprovalRulesView>("GET", "/v2/approval-rules");
}

export function confirm(requireClient: RequireClient, rule: ApprovalRuleDraft, typedPhrase: string): Promise<{ confirmationToken: string; requiredPhrase: string; expiresInSeconds: number }> {
  if (typeof typedPhrase !== "string" || typedPhrase.length > 500) throw new Error("bad approval rule confirmation");
  return requireClient().request("POST", "/v2/approval-rules/confirm", { body: { rule: approvalRuleBody(rule), typedPhrase } });
}

export function create(requireClient: RequireClient, expectedRevision: number, rule: ApprovalRuleDraft, confirmationToken?: string): Promise<ApprovalRuleMutation> {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new Error("bad approval rule revision");
  return requireClient().request("POST", "/v2/approval-rules", { body: { expectedRevision, rule: approvalRuleBody(rule), ...(confirmationToken ? { confirmationToken } : {}) } });
}

export function patch(requireClient: RequireClient, ruleId: string, expectedRevision: number, rule: ApprovalRuleDraft, confirmationToken?: string): Promise<ApprovalRuleMutation> {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new Error("bad approval rule revision");
  return requireClient().request("PATCH", `/v2/approval-rules/${encodeURIComponent(approvalRuleId(ruleId))}`, { body: { expectedRevision, rule: approvalRuleBody(rule), ...(confirmationToken ? { confirmationToken } : {}) } });
}

export function remove(requireClient: RequireClient, ruleId: string, expectedRevision: number): Promise<ApprovalRuleMutation> {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new Error("bad approval rule revision");
  return requireClient().request("DELETE", `/v2/approval-rules/${encodeURIComponent(approvalRuleId(ruleId))}`, { body: { expectedRevision } });
}

export function audit(requireClient: RequireClient, cursor: number, limit: number): Promise<ApprovalRuleAuditPage> {
  if (!Number.isSafeInteger(cursor) || cursor < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 200) throw new Error("bad approval rule audit query");
  return requireClient().request("GET", "/v2/approval-rules/audit", { query: { cursor, limit } });
}
