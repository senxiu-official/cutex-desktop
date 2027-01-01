// What this connection may answer on a host's cards (lib/interactions approvalReach): its device scope, whether it is
// the owner, and the host's chat-scope-session-approvals.
import { deviceScopeOf } from "../../../shared/users";
import { featuresOf, useApp } from "../store";
import { useHostAccess } from "./hostAccess";
import { approvalReach, CHAT_SCOPE_SESSION_APPROVALS_FEATURE, type ApprovalReach } from "./interactions";

const NEWER: ReadonlySet<string> = new Set([CHAT_SCOPE_SESSION_APPROVALS_FEATURE]);
const OLDER: ReadonlySet<string> = new Set();

/** `sideChat`: the cards of a side chat, which cutex lets only a full device answer. */
export function useApprovalReach(hostId: string | null | undefined, sideChat = false): ApprovalReach {
  const access = useHostAccess(hostId);
  const supported = useApp((s) => featuresOf(s, hostId).has(CHAT_SCOPE_SESSION_APPROVALS_FEATURE));
  return approvalReach({ scope: deviceScopeOf(access), isOwner: access.isOwner }, supported ? NEWER : OLDER, sideChat);
}
