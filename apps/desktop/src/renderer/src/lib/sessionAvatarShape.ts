// One avatar shape in the renderer store (cutex `session-avatar-pictures`): records that keep the legacy avatar and the
// picture apart (metadata RPC results, events, Agent List, Peer, PA settings: `avatarPicture` wins) or an opted-in
// direct read (`avatar` is the picture, `avatarFallback` the legacy one) become `avatar` = the picture with its legacy
// `fallback` (drawn when the image cannot be read). main/agentAvatarPictures does the same for the sidebar lists.
import type { SessionAvatar, SessionResource } from "@cutex-desktop/protocol";
import { pictureVersionOf } from "./agentPictureRemote";

/** cutex-client effectiveAvatar, here so the renderer does not load the client. */
export function effectiveAvatar(record: { avatar?: SessionAvatar | null; avatarPicture?: SessionAvatar | null; avatarFallback?: SessionAvatar | null }): SessionAvatar | null | undefined {
  if (record.avatarPicture && pictureVersionOf(record.avatarPicture)) return { ...record.avatarPicture, fallback: record.avatar ?? null };
  // Without avatarFallback the picture keeps the fallback it already carries (an already normalised record).
  if (record.avatar && record.avatar.kind === "picture") return { ...record.avatar, fallback: "avatarFallback" in record ? (record.avatarFallback ?? null) : (record.avatar.fallback ?? null) };
  return record.avatar;
}

export function withEffectiveAvatar<T extends Partial<SessionResource>>(fields: T): T {
  // Already in shape (or saying nothing about the avatar): the same object.
  if (!("avatarPicture" in fields) && !("avatarFallback" in fields)) return fields;
  const { avatarPicture: _p, avatarFallback: _f, ...rest } = fields;
  // An explicit null avatarPicture clears the picture: the legacy avatar stands.
  return { ...rest, avatar: effectiveAvatar(fields) ?? null } as T;
}
