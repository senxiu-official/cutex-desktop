import type { SessionResource } from "@cutex-desktop/protocol";
import { useApp } from "../store";
import { agentIndex } from "../lib/agentLook";
import { pictureVersionOf, useRemotePicture } from "../lib/agentPictureRemote";
import { effectiveAvatar } from "../lib/sessionAvatarShape";
import type { AvatarStatus } from "../lib/avatarStatus";
import { Avatar } from "./Avatar";

export function MentionAgentAvatar({ hostId, session, name, size, status }: {
  hostId: string; session: SessionResource; name: string; size: number; status: AvatarStatus;
}) {
  const id = session.cutexSessionId;
  const seed = useApp(s => agentIndex(s).get(id)?.hostId === hostId ? id : null);
  const avatar = effectiveAvatar(session);
  const picture = useRemotePicture(!seed ? hostId : null, id, pictureVersionOf(avatar));
  if (seed) return <Avatar seed={seed} name={name} avatar={avatar} avatarMode={session.avatarMode} size={size} status={status} />;
  return <Avatar seed={null} name={name} avatar={avatar?.kind === "picture" ? avatar.fallback ?? null : avatar ?? null}
    picture={picture} avatarMode={session.avatarMode} size={size} status={status} agent={{ hostId, profile: session.profile }} />;
}
