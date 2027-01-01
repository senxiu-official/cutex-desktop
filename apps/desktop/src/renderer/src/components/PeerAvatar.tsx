import type { ReactNode } from "react";
import { PEER_AGENT_AVATAR_FEATURE, readPeerAgentPresentation, type PeerAgentPresentation, type PeerRemoteAgent } from "../../../shared/peers";
import { featuresOf, useApp } from "../store";
import { useI18n } from "../i18n";
import { pictureVersionOf, usePeerAgentPicture } from "../lib/agentPictureRemote";
import { usePeerDirectory } from "../lib/peerDirectory";
import { effectiveAvatar } from "../lib/sessionAvatarShape";
import { Avatar } from "./Avatar";

export function useVisiblePeerAgent(hostId: string, peerId?: string | null, sessionId?: string | null): PeerRemoteAgent | null {
  const rows = usePeerDirectory(hostId, sessionId ? peerId : null);
  const matches = sessionId ? rows.filter(row => row.cutexSessionId === sessionId) : [];
  return matches.length === 1 ? matches[0]! : null;
}

/** A peer label is for display. Only the receiving host and the two durable IDs can select a face. */
export function PeerAvatar({ hostId, peerId, sessionId, name, size = 16, fallback }: {
  hostId: string;
  peerId?: string | null;
  sessionId?: string | null;
  name: string;
  size?: number;
  fallback?: ReactNode;
}) {
  const agent = useVisiblePeerAgent(hostId, peerId, sessionId);
  return <PeerDirectoryAvatar hostId={hostId} peerId={peerId} agent={agent} name={name} size={size} fallback={fallback} />;
}

/** Draw an agent from the receiving host's already authorized directory. */
export function PeerDirectoryAvatar({ hostId, peerId, agent, name, size = 16, fallback }: {
  hostId: string;
  peerId?: string | null;
  agent: PeerRemoteAgent | null;
  name: string;
  size?: number;
  fallback?: ReactNode;
}) {
  const { t } = useI18n();
  const avatar = agent ? effectiveAvatar(agent) : null;
  const pictures = useApp(s => featuresOf(s, hostId).has(PEER_AGENT_AVATAR_FEATURE));
  const version = pictures ? pictureVersionOf(avatar) : null;
  const picture = usePeerAgentPicture(hostId, peerId ?? null, agent?.cutexSessionId ?? null, version);
  if (!agent && fallback) return fallback;
  const presentation = readPeerAgentPresentation(agent?.presentation);
  const provider = presentation?.providerCategory;
  const tint = provider === "codex" ? "openai" : provider === "zai" ? "glm" : provider === "other" ? null : provider;
  const face = <Avatar name={name} avatar={avatar?.kind === "picture" ? avatar.fallback ?? null : avatar ?? null}
    picture={picture} seed={null} size={size} agent={{ tint }} />;
  const title = presentation?.accountDisplayName ?? (presentation?.badgeColor ? t("info.badgeTint") : tint ? t("autoPick.provider") : null);
  if (!title) return face;
  return <span className="relative inline-flex shrink-0" title={title} data-peer-presentation="">
    {face}
    {presentation?.badgeColor && <span className="pointer-events-none absolute bottom-0 left-0 size-1.5 rounded-full ring-1 ring-surface"
      style={{ backgroundColor: presentation.badgeColor }} data-peer-badge-color={presentation.badgeColor} aria-hidden />}
  </span>;
}

/** The directory may share an account label without exposing a local Profile reference. */
export function PeerAccountChip({ name, badgeColor }: { name: string; badgeColor?: PeerAgentPresentation["badgeColor"] }) {
  return <span className="inline-flex h-4 min-w-0 max-w-full shrink items-center gap-1 rounded border border-border bg-surface-2 px-1 text-caption/[inherit] text-muted"
    title={name} data-peer-account-chip="">
    {badgeColor && <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: badgeColor }} />}
    <span className="min-w-0 truncate">{name}</span>
  </span>;
}
