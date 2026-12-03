// cutex `peer-agent-avatar-pictures`: a peer agent's picture in the peer's agent directory, read through this host's
// proxy (main caches it per peer + version and checks the SHA-256). The directory keeps the legacy `avatar` and the
// picture in `avatarPicture`; until the image is read, and when it cannot be (404 / 403 / 502), the face is the letter
// (or the legacy avatar). Hosts without the capability, and agents without a picture, keep the globe mark.
import type { PeerRemoteAgent } from "../../../../shared/peers";
import { Avatar } from "../../components/Avatar";
import { pictureVersionOf, usePeerAgentPicture } from "../../lib/agentPictureRemote";
import { effectiveAvatar } from "../../lib/sessionAvatarShape";

export const PEER_AGENT_AVATAR_FEATURE = "peer-agent-avatar-pictures";

/** The picture version to draw for `agent` on a host with `features`; null: the globe mark (no capability, no picture). */
export function peerAgentPictureVersion(features: ReadonlySet<string>, agent: PeerRemoteAgent): string | null {
  return features.has(PEER_AGENT_AVATAR_FEATURE) ? pictureVersionOf(effectiveAvatar(agent)) : null;
}

/** The face of an agent that has a picture (callers check peerAgentPictureVersion first). */
export function PeerAgentFace({ host, version, peerId, agent, size }: { host: string; version: string; peerId: string; agent: PeerRemoteAgent; size: number }) {
  const avatar = effectiveAvatar(agent);
  const url = usePeerAgentPicture(host, peerId, agent.cutexSessionId, version);
  const name = agent.name || agent.short || agent.cutexSessionId;
  return <Avatar name={name} avatar={avatar?.fallback ?? null} picture={url} seed={null} size={size} />;
}
