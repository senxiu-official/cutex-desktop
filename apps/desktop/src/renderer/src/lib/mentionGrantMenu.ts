// Shared bits of the sharing badge / menu / notice (components/MentionGrantBadge, MentionGrantNotice): which chip's
// menu is open, the level / duration labels and the wording of a check or a refusal. Kept out of the component files.
import { create } from "zustand";
import type { MessageKey } from "../i18n";
import { chipAdds, type ChipGrant, type GrantLevel, type GrantDuration } from "@cutex-desktop/cutex-client/mentions";
import { grantFallbackReason, INVALID_DETAIL_KEY, REASON_KEY } from "./mentionGrantReasons";

/** Which chip's menu is open (one at a time, across the window). */
export const useGrantMenu = create<{ open: { draft: string; key: string } | null }>(() => ({ open: null }));
export const openGrantMenu = (draft: string, key: string): void => useGrantMenu.setState({ open: { draft, key } });
export const closeGrantMenu = (): void => useGrantMenu.setState({ open: null });

export const LEVEL_KEY: Record<GrantLevel, MessageKey> = {
  reference: "mention-grants.level.reference", view: "mention-grants.level.view", message: "mention-grants.level.message", delegate: "mention-grants.level.delegate",
};
export const DURATION_KEY: Record<GrantDuration, MessageKey> = {
  "24h": "mention-grants.duration.24h", "7d": "mention-grants.duration.7d", "30d": "mention-grants.duration.30d", untilRevoked: "mention-grants.duration.untilRevoked",
};

/** Whether the chip needs attention (a check that did not come back ready, or the last send's refusal). */
export function chipTrouble(chip: ChipGrant): boolean {
  if (chip.failure) return true;
  if (!chipAdds(chip)) return false;
  return chip.check.state === "offline" || chip.check.state === "unsupported" || chip.check.state === "denied" || chip.check.state === "failed";
}

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;
const FAILURE_CODES = new Set(["peerUnavailable", "featureUnsupported", "ownerRequired", "roleChanged", "peerPolicyDenied", "scopeEscalation", "resourceNotFound", "staleRevision", "receiptPending", "preparationExpired", "dispatchInterrupted", "persistenceUnavailable", "hostIdentityUnknown", "invalidIntent", "offline", "unsupported", "denied", "checking"]);
/**
 * Where an artifact chip's artifact lives (lib/artifactOrigins.artifactWhere), for refusals that name it: `remote` = on
 * another host than the recipient's; `located` false = no connected host had it.
 */
export interface ArtifactWhere { host: string; project: string | null; located: boolean; remote: boolean }
export const whereText = (t: T, where: ArtifactWhere): string => (where.project ? t("mention-grants.where.hostProject", { host: where.host, project: where.project }) : where.host);

/** A refusal's text; for an artifact chip it says on which host / project and what can be done. */
export function failureText(t: T, code: string, where?: ArtifactWhere | null, reasonCode?: string): string {
  if (where) {
    if (code === "resourceNotFound") return where.located ? t("mention-grants.failure.artifactNotFound", { where: whereText(t, where) }) : t("mention-grants.failure.artifactNowhere");
    if (code === "denied" || code === "peerPolicyDenied" || code === "scopeEscalation") return t("mention-grants.failure.artifactDenied", { where: whereText(t, where) });
    if (where.remote && (code === "peerUnavailable" || code === "offline")) return t("mention-grants.failure.artifactHostOffline", { host: where.host });
  }
  // The six reasons said apart (lib/mentionGrantReasons), also for a check that threw (its code is the error's text).
  const reason = grantFallbackReason(code);
  if (reason === "invalidIntent" && reasonCode && INVALID_DETAIL_KEY[reasonCode]) return t(INVALID_DETAIL_KEY[reasonCode]!);
  if (reason) return t(REASON_KEY[reason]);
  return FAILURE_CODES.has(code) ? t(`mention-grants.failure.${code}` as MessageKey) : t("mention-grants.failure.generic", { code });
}

export function chipStatusText(t: T, chip: ChipGrant, recipient: string, where?: ArtifactWhere | null): string | null {
  if (chip.failure) return failureText(t, chip.failure.code, where);
  if (where && (chip.check.state === "offline" || chip.check.state === "denied")) return failureText(t, chip.check.state, where);
  switch (chip.check.state) {
    case "checking": return t("mention-grants.chip.checking", { recipient });
    case "sufficient": return t("mention-grants.chip.sufficient", { recipient });
    case "offline": return t("mention-grants.chip.offline");
    case "unsupported": return t("mention-grants.chip.unsupported");
    case "denied": return t("mention-grants.chip.denied");
    case "failed": return failureText(t, chip.check.code, where, chip.check.reasonCode);
    default: return null;
  }
}
