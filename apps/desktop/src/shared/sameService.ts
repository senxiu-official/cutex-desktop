import type { JobResult } from "./ipcJobs";

export const SAME_SERVICE_FEATURE = "same-service-profile-switch-v1";
export interface SwitchGroup { id: string; name: string; profileIds: string[] }
export interface SwitchGroups { revision: number; groups: SwitchGroup[] }
export interface SwitchGroupWrite {
  actionId: string;
  expectedRevision: number;
  operation: ({ kind: "create" } & Omit<SwitchGroup, "id">) | ({ kind: "update" } & SwitchGroup) | { kind: "delete"; id: string };
}
export function validSwitchGroupName(value: string): boolean {
  return !!value.trim() && [...value.trim()].length <= 128 && !/\p{Cc}/u.test(value);
}

export interface SwitchIssue { code: string; message: string }
export interface SwitchCandidates {
  sessionRevision: number;
  sourceProfileId: string | null;
  groupRevision: number;
  targets: { profileId: string; eligible: boolean; reason: SwitchIssue | null }[];
  reason?: SwitchIssue | null;
  activeActionId?: string | null;
}
export interface SwitchPreview {
  previewId: string;
  expiresAt: string;
  sourceProfileId: string;
  targetProfileId: string;
  targetEndpoint: string | null;
  targetModel: string;
  sessionRevision: number;
  when: "now" | "afterTurn";
  boundary: { throughTurnId: string | null; waitingForTurnId: string | null };
  context: { coverage: "complete" | "truncated" | "unknown"; estimatedTokens?: number | null; cache: "cold" };
}
export interface SwitchReceipt {
  actionId: string;
  status: "scheduled" | "running" | "switched" | "failed";
  sourceProfileId: string;
  targetProfileId: string;
  effectiveProfileId: string | null;
  cutexSessionId: string;
  nativeThreadId: string | null;
  throughTurnId: string | null;
  /** `cause`: the switch failure (a code) that started an unconfirmed recovery; `detail`: why the latest recovery
   *  attempt could not be confirmed (host text). Both absent on older hosts and on other failures. */
  failure: (SwitchIssue & { recovery: "sourceRetained" | "sourceRestored" | "unconfirmed"; cause?: string | null; detail?: string | null }) | null;
}
export interface SameServiceApi {
  profileSwitchGroups(): Promise<JobResult<SwitchGroups>>;
  changeProfileSwitchGroup(write: SwitchGroupWrite): Promise<JobResult<SwitchGroups>>;
  sameServiceTargets(sessionId: string): Promise<JobResult<SwitchCandidates>>;
  previewSameServiceSwitch(sessionId: string, targetProfileId: string, expectedRevision: number): Promise<JobResult<SwitchPreview>>;
  submitSameServiceSwitch(sessionId: string, actionId: string, previewId: string): Promise<JobResult<SwitchReceipt>>;
  sameServiceReceipt(sessionId: string, actionId: string): Promise<JobResult<SwitchReceipt>>;
}
