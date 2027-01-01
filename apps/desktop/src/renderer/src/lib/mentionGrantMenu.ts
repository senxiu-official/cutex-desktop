// Shared bits of the sharing badge / menu / notice (components/MentionGrantBadge, MentionGrantNotice): which chip's
// menu is open, the level / duration labels and the wording of a check or a refusal. Kept out of the component files.
import { create } from "zustand";
import type { MessageKey } from "../i18n";
import { chipAdds, levelOf, type ChipGrant, type GrantLevel, type GrantDuration } from "@cutex-desktop/cutex-client/mentions";
import { grantFallbackReason, INVALID_DETAIL_KEY, REASON_KEY } from "./mentionGrantReasons";

/** Which chip's menu is open (one at a time, across the window); `pending`: open it once its badge is on screen. */
export const useGrantMenu = create<{ open: { draft: string; key: string } | null; pending?: { draft: string; key: string } | null }>(() => ({ open: null, pending: null }));
export const openGrantMenu = (draft: string, key: string): void => useGrantMenu.setState({ open: { draft, key }, pending: null });
export const closeGrantMenu = (): void => useGrantMenu.setState({ open: null });
/** Open a chip's menu when its badge mounts (改权限 opens a conversation first: lib/mentionGrantLongTerm). */
export const requestGrantMenu = (draft: string, key: string): void => useGrantMenu.setState({ pending: { draft, key } });

const RANK: Record<GrantLevel, number> = { reference: 0, view: 1, message: 2, delegate: 3 };
export const levelRank = (level: GrantLevel): number => RANK[level];
/** What the recipient already has of a checked chip (its existing rights), or null before a check answers. */
export function currentLevel(chip: ChipGrant): GrantLevel | null {
  return chip.check.state === "ready" || chip.check.state === "sufficient" ? levelOf(chip.check.existing, chip.resource.kind) : null;
}
/** The level the menu shows checked: the chip's, or what the recipient already has when that is more (not 仅引用). */
export function shownLevel(chip: ChipGrant): GrantLevel {
  const current = currentLevel(chip);
  return chip.level !== "reference" && current && RANK[current] > RANK[chip.level] ? current : chip.level;
}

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
const FAILURE_CODES = new Set(["peerUnavailable", "featureUnsupported", "ownerRequired", "roleChanged", "peerPolicyDenied", "scopeEscalation", "resourceNotFound", "staleRevision", "receiptPending", "preparationExpired", "dispatchInterrupted", "persistenceUnavailable", "hostIdentityUnknown", "invalidIntent", "offline", "unsupported", "denied", "checking", "peerStoreUnavailable", "internal"]);
/**
 * Where an artifact chip's artifact lives (lib/artifactOrigins.artifactWhere), for refusals that name it: `remote` = on
 * another host than the recipient's; `located` false = no connected host had it.
 */
export interface ArtifactWhere { host: string; project: string | null; located: boolean; remote: boolean }
export const whereText = (t: T, where: ArtifactWhere): string => (where.project ? t("mention-grants.where.hostProject", { host: where.host, project: where.project }) : where.host);

/**
 * A refusal's text; for an artifact chip it says on which host / project and what can be done. `peerHost`: the other
 * host's name when the shared thing lives on another host than the recipient's (R3). `cause`: the host's underlying
 * code (cutex r323+ `details.cause`), shown where the words would otherwise hide it (R2). An older host answers an
 * unreachable peer with persistenceUnavailable and no cause: across hosts that reads as an unknown cause with the
 * code, never as a guess; on the same host it keeps the storage wording.
 */
export function failureText(t: T, code: string, where?: ArtifactWhere | null, reasonCode?: string, peerHost?: string | null, cause?: string | null): string {
  if (where) {
    if (code === "resourceNotFound") return where.located ? t("mention-grants.failure.artifactNotFound", { where: whereText(t, where) }) : t("mention-grants.failure.artifactNowhere");
    if (code === "denied" || code === "peerPolicyDenied" || code === "scopeEscalation") return t("mention-grants.failure.artifactDenied", { where: whereText(t, where) });
    if (where.remote && (code === "peerUnavailable" || code === "offline")) return t("mention-grants.failure.artifactHostOffline", { host: where.host });
  }
  if (code === "internal") return t("mention-grants.failure.internal", { code: cause && cause !== "internal" ? `internal: ${cause}` : "internal" });
  // The six reasons said apart (lib/mentionGrantReasons), also for a check that threw (its code is the error's text).
  const reason = grantFallbackReason(code);
  if (peerHost) {
    if (reason === "offline") return t("mention-grants.failure.peerUnreachable", { host: peerHost });
    if (code === "persistenceUnavailable" && !cause) return t("mention-grants.failure.peerIncomplete", { host: peerHost, code });
  }
  if (reason === "invalidIntent" && reasonCode && INVALID_DETAIL_KEY[reasonCode]) return t(INVALID_DETAIL_KEY[reasonCode]!);
  if (reason) return t(REASON_KEY[reason]);
  return FAILURE_CODES.has(code) ? t(`mention-grants.failure.${code}` as MessageKey) : t("mention-grants.failure.generic", { code: cause && cause !== code ? `${code}: ${cause}` : code });
}

/** The (i) beside a refusal: the host's code, its cause and HTTP statuses (R2: the raw codes stay reachable). */
export function failureCodeLine(error: { code: string; cause?: string; status?: number; remoteStatus?: number }): string {
  return [error.code, error.cause && error.cause !== error.code ? error.cause : null, error.status ? `HTTP ${error.status}` : null, error.remoteStatus ? `peer HTTP ${error.remoteStatus}` : null].filter(Boolean).join(" · ");
}

export function chipStatusText(t: T, chip: ChipGrant, recipient: string, where?: ArtifactWhere | null, peerHost?: string | null): string | null {
  if (chip.failure) return failureText(t, chip.failure.code, where, undefined, peerHost, chip.failure.cause);
  if (where && (chip.check.state === "offline" || chip.check.state === "denied")) return failureText(t, chip.check.state, where);
  switch (chip.check.state) {
    case "checking": return t("mention-grants.chip.checking", { recipient });
    case "sufficient": return t("mention-grants.chip.sufficient", { recipient });
    case "offline": return t("mention-grants.chip.offline");
    case "unsupported": return t("mention-grants.chip.unsupported");
    case "denied": return t("mention-grants.chip.denied");
    case "failed": return failureText(t, chip.check.code, where, chip.check.reasonCode, peerHost);
    default: return null;
  }
}
