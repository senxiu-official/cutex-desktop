// An agent on a paired host (cutex peers-v2) as 「<name> @ <peer label>」 with its exported face or a globe:
// never a link (remote ids are not local sessions) and never shown as the owner. Plus the claimed
// capabilities line of an incoming request, labelled as the peer's own claim (display only). With a receipt's peer
// instance id (cutex peer-delivery-receipts-v1, on a host that has it) the host part is the connected host's current
// name when the instance id matches, and the hover gives the full instance id when two hosts share a name.
import type { ReactNode } from "react";
import { Globe } from "lucide-react";
import type { PeerCaps } from "../../../shared/peers";
import { useI18n } from "../i18n";
import { PEER_RECEIPTS_FEATURE } from "../../../shared/crossHost";
import { featuresOf, useApp } from "../store";
import { usePeerHost } from "../lib/useCrossHost";
import { WhoHost } from "./Parties";
import { PeerAvatar } from "./PeerAvatar";

/** `instanceId` / `hostId`: the receipt's peer and the host that issued the record (both or neither). */
/** `face` overrides the directory face or globe. The `peerId` and `sessionId` address the directory entry. */
export function PeerParty({ text, label, size = 14, quiet = false, instanceId = null, hostId = null, face = null, peerId = null, sessionId = null }: { text: string; label: string; size?: number; quiet?: boolean; instanceId?: string | null; hostId?: string | null; face?: ReactNode; peerId?: string | null; sessionId?: string | null }) {
  const { t } = useI18n();
  const on = useApp((s) => !!instanceId && featuresOf(s, hostId).has(PEER_RECEIPTS_FEATURE));
  const peer = usePeerHost(on ? instanceId : null, label);
  const host = peer?.name ?? label;
  // 「name @ label」 (delegations) or cutex's 「name@label」 (notes): the host part becomes the current name.
  const shown = peer && label && host !== label && (text.endsWith(`@ ${label}`) || text.endsWith(`@${label}`)) ? `${text.slice(0, text.length - label.length)}${host}` : text;
  const at = host && (shown.endsWith(`@${host}`) || shown.endsWith(`@ ${host}`)) ? shown.lastIndexOf("@") : -1;
  const title = peer?.ambiguous ? t("crossHost.sameName", { name: host, id: peer.instanceId }) : t("delegation.peer.hostMark", { label: host });
  const globe = <span className="flex shrink-0 items-center justify-center rounded-full bg-surface-2 text-subtle" style={{ width: size, height: size }}>
    <Globe size={Math.max(9, size - 5)} strokeWidth={1.75} />
  </span>;
  return (
    <span className={`inline-flex min-w-0 items-center gap-1 ${quiet ? "" : "text-foreground"}`} title={title} data-testid="peer-party" data-cross-host-peer={peer?.instanceId}>
      {face ?? (hostId && peerId && sessionId ? <PeerAvatar hostId={hostId} peerId={peerId} sessionId={sessionId} name={shown} size={size} fallback={globe} /> : globe)}
      {/* The host part is the muted @host mark every interaction row uses (owner 2026-12-05). */}
      {at > 0 ? <><span className="truncate">{shown.slice(0, at).trimEnd()}</span><WhoHost host={host} /></> : <span className="truncate">{shown}</span>}
    </span>
  );
}

/** 「对端声称（仅展示）：沙箱 read-only · 不联网」 — the requester's self-reported caps. */
export function ClaimedCaps({ caps }: { caps: Partial<PeerCaps> | null | undefined }) {
  const { t } = useI18n();
  if (!caps) return null;
  const parts = [
    caps.sandbox ? t("delegation.peer.caps.sandbox", { v: caps.sandbox }) : null,
    caps.networkAccess === true ? t("delegation.peer.caps.network") : caps.networkAccess === false ? t("delegation.peer.caps.noNetwork") : null,
    caps.unrestrictedServices ? t("delegation.peer.caps.services") : null,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <span className="text-caption/[inherit] text-subtle" title={t("delegation.peer.claimedCapsHint")} data-testid="claimed-caps">
      {t("delegation.peer.claimedCapsLine", { label: t("delegation.peer.claimedCaps"), caps: parts.join(" · ") })}
    </span>
  );
}
