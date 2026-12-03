// Uploading an agent's picture avatar to cutex (`session-avatar-pictures`, r304). The cropper makes 128 px squares
// (lib/agentPicture); cutex takes a square PNG / JPEG / WebP of 16–128 px and at most 64 KiB raw, so a picture that
// already fits goes up as it is and anything else is re-encoded (WebP, then PNG) on a 128 px square. The request
// itself goes through main (bridge `putAgentAvatar`): the renderer never holds the host's credential.
// Older hosts keep today's device-local picture (lib/agentPicture); a device-local picture on a host that can keep
// it is uploaded the next time the owner saves 编辑信息 on the device that holds it (the migration).
import type { SessionAvatar } from "@cutex-desktop/protocol";
import { agentPictureOf, pictureSize } from "./agentPicture";
import { apiFor } from "../bridge";

/** The cutex capability (cutex-client SESSION_AVATAR_PICTURES_FEATURE; kept here so the renderer does not load the client). */
export const SESSION_AVATAR_FEATURE = "session-avatar-pictures";
/** cutex's limits (cutex-client SESSION_AVATAR_*; the client checks the body again in main). */
const SESSION_AVATAR_LIMITS = { minPx: 16, maxPx: 128, maxBytes: 64 * 1024 };

export interface PictureUploadBody {
  contentType: "image/png" | "image/jpeg" | "image/webp";
  data: string;
}

const DATA_URL = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+=*)$/;
const rawBytes = (b64: string) => Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);

/**
 * The device-local picture to upload when 编辑信息 is saved with `avatar`: on a host with session-avatar-pictures, the
 * picture this device holds for it (new, or the old one kept: the migration); null on older hosts (today's local
 * behaviour), for cutex pictures already uploaded, and for every other avatar.
 */
export function pictureToUpload(features: ReadonlySet<string>, avatar: SessionAvatar | null | undefined): string | null {
  return features.has(SESSION_AVATAR_FEATURE) && avatar ? agentPictureOf(avatar) : null;
}

/** The picture as an upload body when it already meets cutex's limits; null when it must be re-encoded. */
export function pictureUploadBody(dataUrl: string): PictureUploadBody | null {
  const m = DATA_URL.exec(dataUrl);
  if (!m) return null;
  const size = pictureSize(dataUrl);
  if (!size || size.width !== size.height || size.width < SESSION_AVATAR_LIMITS.minPx || size.width > SESSION_AVATAR_LIMITS.maxPx) return null;
  if (rawBytes(m[2]!) > SESSION_AVATAR_LIMITS.maxBytes) return null;
  return { contentType: m[1] as PictureUploadBody["contentType"], data: m[2]! };
}

/** Re-encodes on a 128 px square (centre crop): WebP at falling quality, then PNG; null if nothing fits. */
async function reencode(dataUrl: string, doc: Document = document): Promise<PictureUploadBody | null> {
  const img = doc.createElement("img");
  img.src = dataUrl;
  await img.decode();
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  const px = Math.max(SESSION_AVATAR_LIMITS.minPx, Math.min(SESSION_AVATAR_LIMITS.maxPx, side));
  const canvas = doc.createElement("canvas");
  canvas.width = canvas.height = px;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, px, px);
  for (const q of [0.92, 0.8, 0.65, 0.5]) {
    const body = pictureUploadBody(canvas.toDataURL("image/webp", q));
    if (body) return body;
  }
  return pictureUploadBody(canvas.toDataURL("image/png"));
}

/** The upload body for a picture: as it is when it fits, else re-encoded. */
export async function uploadBodyFor(dataUrl: string): Promise<PictureUploadBody | null> {
  return pictureUploadBody(dataUrl) ?? (await reencode(dataUrl).catch(() => null));
}

/** Uploads `dataUrl` as agent `sessionId`'s avatar on `host`; the new avatar and revision (cutex sets avatarMode fixed). */
export async function uploadAgentPicture(host: string, sessionId: string, expectedRevision: number, dataUrl: string): Promise<{ avatar: SessionAvatar; revision: number }> {
  const body = await uploadBodyFor(dataUrl);
  if (!body) throw new Error("picture does not fit the avatar limits");
  const r = await apiFor(host).putAgentAvatar(sessionId, { expectedRevision, ...body });
  return { avatar: r.avatar, revision: r.revision };
}
