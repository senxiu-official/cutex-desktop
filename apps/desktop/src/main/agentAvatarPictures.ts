// cutex `session-avatar-pictures` (r304) in main: an agent's picture avatar read through the disk image cache
// (main/imageCache) under this host's scope and the version. The version is the image's SHA-256, so the cache checks
// the bytes against it on write and on every read, a version is downloaded once per host, and a new version is a new
// key. Credentials never leave main; the renderer gets a data: URL.
import { createHash } from "node:crypto";
import { effectiveAvatar, PICTURE_VERSION, SESSION_AVATAR_TYPES } from "@cutex-desktop/cutex-client";
import type { SessionResource } from "@cutex-desktop/protocol";
import type { CachedImage, ImageCache } from "./imageCache";

/** `key`: what names the picture under the host scope (an own agent's, or a peer agent's per peer). */
export async function readAgentPicture(cache: ImageCache | undefined, scope: string, version: string, load: () => Promise<CachedImage | null>, key: readonly string[] = ["agent-avatar"]): Promise<{ dataUrl: string } | null> {
  if (!PICTURE_VERSION.test(version)) return null;
  let image: CachedImage | null;
  if (cache) image = await cache.read([scope, ...key, version], load, version);
  else {
    image = await load();
    if (image && createHash("sha256").update(image.bytes).digest("hex") !== version) throw new Error("image sha256 mismatch");
  }
  return image && (SESSION_AVATAR_TYPES as readonly string[]).includes(image.mime) ? { dataUrl: `data:${image.mime};base64,${Buffer.from(image.bytes).toString("base64")}` } : null;
}

/** One session resource in the renderer's avatar shape (below); the same object when there is nothing to change. */
export function withPictureAvatar<T extends SessionResource | null | undefined>(s: T): T {
  // Already in shape (no avatarPicture / avatarFallback fields): the same object, so the lists keep their identity.
  if (!s || (!("avatarPicture" in s) && !("avatarFallback" in s))) return s;
  const { avatarPicture: _p, avatarFallback: _f, ...rest } = s;
  return { ...rest, avatar: effectiveAvatar(s) ?? null } as T;
}

/**
 * The renderer's one avatar shape (cutex-client effectiveAvatar): a picture selection, whether an opted-in read put it
 * in `avatar` (with `avatarFallback`) or a shared record in `avatarPicture`, becomes `avatar` with its legacy
 * `fallback`; everything else is unchanged (same objects).
 */
export function withPictureAvatars<T extends { active: readonly SessionResource[]; retired: readonly SessionResource[] }>(snapshot: T): T {
  const fix = (list: readonly SessionResource[]) => {
    if (!Array.isArray(list)) return list;
    let changed = false;
    const out = list.map((s) => {
      const next = withPictureAvatar(s);
      if (next !== s) changed = true;
      return next;
    });
    return changed ? out : list;
  };
  const active = fix(snapshot.active), retired = fix(snapshot.retired);
  return active === snapshot.active && retired === snapshot.retired ? snapshot : { ...snapshot, active, retired };
}
