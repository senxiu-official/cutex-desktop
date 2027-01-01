/** Owner-only cleanup. The host owns selection, ordering, locking and execution. */
export const ACCOUNT_CLEANUP_FEATURE = "profile-account-cleanup";
export const ACCOUNT_CLEANUP_TIMEOUT_MS = 120_000;
export type CleanupRequest =
  | { action: "preview"; profileId: string }
  | { action: "execute"; profileId: string; requestId: string; planToken: string; confirmation: string }
  | { action: "receipt" | "cancel"; requestId: string };

export interface CleanupMember {
  sessionId: string;
  name: string;
  state: string;
  visible: boolean;
  actions: string[];
  activeSideChats: string[];
  blocker: string | null;
}
export interface CleanupPlan {
  profileId: string;
  profileName: string;
  members: CleanupMember[];
  projectGrants: { projectId: string; removesDefault: boolean; removesExplicitAccess: boolean; accessAfterRemoval: string; unrestrictedAfterRemoval: boolean }[];
  assistantGrants: { assistantId: string; name: string }[];
  delegations: { askId: string; title: string; targetSessionId: string; requesterSessionId: string | null; action: string; execution: string }[];
  resetCreditSchedule: object | null;
  settings: {
    clearDefaultProfile: boolean; clearQuickChatDefault: boolean; removeNewSessionDefaults: boolean;
    clearLastQuickRunProfile: boolean; clearQuickRunDirectories: string[];
    clearsActiveAccount: boolean; activeAccountFallbackId: string | null;
  };
}
export interface CleanupError { code: string; message?: string; outcomeUnknown?: boolean }
export interface CleanupPreview {
  kind: "preview";
  plan: CleanupPlan;
  ready: boolean;
  planToken: string | null;
  confirmation: string;
  previewError?: CleanupError;
}
export interface CleanupTarget { sessionId?: string; assistantId?: string; projectId?: string }
export interface CleanupStep extends CleanupTarget {
  action: string; outcome?: string; errorCode?: string | null;
  delegationDeliveryResumed?: boolean; inputQueueResumed?: boolean;
}
export interface CleanupReceipt {
  kind: "receipt";
  requestId: string;
  profileId?: string;
  status: string;
  currentStep?: (CleanupTarget & { kind: string }) | null;
  steps: CleanupStep[];
  error?: CleanupError;
}
export type CleanupReply = CleanupPreview | CleanupReceipt | { kind: "cancelledRequest" } | { kind: "error"; error: CleanupError };
