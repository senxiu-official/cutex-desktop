export type ApprovalKind = "managed_service" | "service_lifetime" | "static_root" | "agent_profile" | "ask_delivery" | "browser_claim" | "browser_open" | "workflow_run" | "personal_assistant_write";
export type ApprovalRuleExpiryMode = "turn" | "hour" | "today" | "revoked";
export interface ApprovalRuleDraft {
  enabled: boolean;
  subject: { type: "agent"; cutexSessionId: string; displayName?: string | null };
  projectId?: string | null;
  kinds: ApprovalKind[];
  constraints: { profileIds?: string[]; workflow?: { maxAgents?: number; maxTokens?: number } };
  expiry: { mode: ApprovalRuleExpiryMode; expiresAt?: string | null; turn?: { runtimeGeneration: number; turnId: string } | null };
  highRiskKindsExplicit: ApprovalKind[];
}
export interface ApprovalRule extends ApprovalRuleDraft {
  ruleId: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  source?: "role" | null;
  grantedBy?: "role:director" | null;
  lastMatchedAt?: string | null;
  expired: boolean;
}
