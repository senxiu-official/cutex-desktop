// cutex `session-avatar-pictures` (r304, contract via r300-kit 2026-11-29; backend SHA not frozen): an agent's picture
// avatar is kept by cutex. The session resource / metadataUpdated / agent_list carry
// `{ kind: "picture", value: <sha256>, version: <sha256> }`; the owner uploads with
// `PUT /v2/sessions/{id}/avatar {expectedRevision, contentType, data}` and anyone with Management access reads
// `GET /v2/sessions/{id}/avatar?version=<sha256>` (raw bytes + MIME, If-None-Match).
import type { AvatarMode, SessionAvatar } from "@cutex-desktop/protocol";

export const SESSION_AVATAR_PICTURES_FEATURE = "session-avatar-pictures";
/** A peer agent's picture through this host (`GET /v2/peers/{peerId}/agents/{id}/avatar`); also `features.peerAgentAvatarPictures`. */
export const PEER_AGENT_AVATAR_PICTURES_FEATURE = "peer-agent-avatar-pictures";
/** Opt-in on direct session reads (contract after the r47 review, backend 445bf19e). */
export const SESSION_AVATAR_PICTURES_HEADER = "X-Cutex-Session-Avatar-Pictures";
/** Raw image limit (cutex: ≤ 64 KiB). */
export const SESSION_AVATAR_MAX_BYTES = 64 * 1024;
/** Square, 16 to 128 px. */
export const SESSION_AVATAR_MIN_PX = 16;
export const SESSION_AVATAR_MAX_PX = 128;
export const SESSION_AVATAR_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type SessionAvatarContentType = (typeof SESSION_AVATAR_TYPES)[number];
export const PICTURE_VERSION = /^[0-9a-f]{64}$/;
/** An image read answered 304 (the caller's If-None-Match matched). */
export const NOT_MODIFIED: unique symbol = Symbol("not-modified");

export interface SessionAvatarUpload {
  expectedRevision: number;
  contentType: SessionAvatarContentType;
  /** base64 of the raw image */
  data: string;
}
export interface SessionAvatarUploadResult {
  cutexSessionId: string;
  revision: number;
  avatarMode: AvatarMode;
  avatar: SessionAvatar;
}

/**
 * The avatar to draw from a record of any shape: shared events, metadata RPC results, Agent List, Peer directory and PA
 * settings keep the legacy value in `avatar` and the picture in `avatarPicture` (it wins); an opted-in direct read has
 * the picture in `avatar` and the legacy one in `avatarFallback`. The picture carries its fallback (`fallback`) for
 * when its image cannot be read. `undefined`: the record says nothing about the avatar.
 */
export function effectiveAvatar(record: { avatar?: SessionAvatar | null; avatarPicture?: SessionAvatar | null; avatarFallback?: SessionAvatar | null }): SessionAvatar | null | undefined {
  if (record.avatarPicture && pictureVersionOf(record.avatarPicture)) return { ...record.avatarPicture, fallback: record.avatar ?? null };
  // Without avatarFallback the picture keeps the fallback it already carries (an already normalised record).
  if (record.avatar && record.avatar.kind === "picture") return { ...record.avatar, fallback: "avatarFallback" in record ? (record.avatarFallback ?? null) : (record.avatar.fallback ?? null) };
  return record.avatar;
}

/** A cutex picture avatar's version (its SHA-256), or null for any other avatar. */
export function pictureVersionOf(avatar: SessionAvatar | null | undefined): string | null {
  if (avatar?.kind !== "picture") return null;
  const v = avatar.version ?? avatar.value;
  return PICTURE_VERSION.test(v) ? v : null;
}

/** The upload body, checked before it leaves (cutex refuses anything else with 400). */
export function sessionAvatarBody(upload: SessionAvatarUpload): SessionAvatarUpload {
  if (!Number.isSafeInteger(upload.expectedRevision) || upload.expectedRevision < 0) throw new Error("bad expectedRevision");
  if (!SESSION_AVATAR_TYPES.includes(upload.contentType)) throw new Error("bad avatar content type");
  if (typeof upload.data !== "string" || !/^[A-Za-z0-9+/]+=*$/.test(upload.data)) throw new Error("bad avatar data");
  const raw = Math.floor((upload.data.length * 3) / 4) - (upload.data.endsWith("==") ? 2 : upload.data.endsWith("=") ? 1 : 0);
  if (raw <= 0 || raw > SESSION_AVATAR_MAX_BYTES) throw new Error("avatar too large");
  return { expectedRevision: upload.expectedRevision, contentType: upload.contentType, data: upload.data };
}

/** The PUT reply, validated (a picture avatar with a matching version). */
export function sessionAvatarResult(body: unknown): SessionAvatarUploadResult {
  const r = body as Partial<SessionAvatarUploadResult> | null;
  if (!r || typeof r.cutexSessionId !== "string" || !Number.isSafeInteger(r.revision) || !r.avatar || !pictureVersionOf(r.avatar)) throw new Error("bad session avatar reply");
  return { cutexSessionId: r.cutexSessionId, revision: r.revision!, avatarMode: r.avatarMode ?? "fixed", avatar: r.avatar };
}
