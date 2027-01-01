// r296 `resumeContinuationBlockedReason` → words (cutex docs/continuation-approval.md); an unknown code keeps the caller's
// fallback. Shared by the card's 继续 / 允许继续 (components/DelegationContinuationAllow) and the compact 继续 of 接下来 and
// the handler's composer line (components/DelegationStallResume).
import type { MessageKey } from "../i18n";

export const CONTINUATION_BLOCKED: Record<string, { text: MessageKey; hint?: MessageKey }> = {
  notPending: { text: "delegation.cont.blockedNotPending", hint: "delegation.cont.blockedNotPendingHint" },
  handlerUnavailable: { text: "delegation.cont.blockedUnavailable", hint: "delegation.cont.blockedUnavailableHint" },
  generationMismatch: { text: "delegation.cont.blockedGeneration" },
  handlerOffline: { text: "delegation.cont.needOnline", hint: "delegation.cont.offlineHint" },
  handlerBusy: { text: "delegation.cont.working" },
  leaseHeld: { text: "delegation.cont.blockedLease" },
  projectPaused: { text: "delegation.cont.projectPaused" },
  admissionBlocked: { text: "delegation.cont.blockedAdmission", hint: "delegation.cont.blockedAdmissionHint" },
  noApprovalAuthority: { text: "delegation.cont.blockedNoAuthority" },
};
