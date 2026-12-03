// owner-attachment-history-read-v1: an owner image forwarded to a recipient agent, read by its reference through main
// (`receivedImage`: the owner's credential stays there). A 404 (unknown / not delivered here / no access) is null and
// the tile keeps its type + size. Results are kept per host authority, so a host switch or re-pair reads again.
import { attachmentUuid } from "@cutex-desktop/cutex-client/attachmentRefs";
import { hostApi } from "../store";
import { captureMediaAuthority, mediaAuthorityKey } from "./historyMedia";

const MAX_BYTES = 32 * 1024 * 1024;
const LIMIT = 64;
const cache = new Map<string, Promise<string | null>>();

function dataUrl(bytes: Uint8Array, mime: string): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(text)}`;
}

async function read(hostId: string, sessionId: string, ref: string): Promise<string | null> {
  const current = captureMediaAuthority(hostId);
  const media = await hostApi(hostId).receivedImage(sessionId, ref);
  if (!current()) throw Error("media_authority_changed");
  if (!media) return null;
  if ("dataUrl" in media) return /^data:image\/[a-z0-9.+-]+;base64,/.test(media.dataUrl) ? media.dataUrl : null;
  const bytes = media.bytes instanceof Uint8Array ? media.bytes : new Uint8Array(media.bytes);
  if (!/^image\/[a-z0-9.+-]+$/.test(media.mime) || bytes.byteLength !== media.size || !media.size || media.size > MAX_BYTES) return null;
  return dataUrl(bytes, media.mime);
}

/** The forwarded image as a data URL, or null (404, not an image, a ref that is not a canonical UUID). */
export function readReceivedImage(hostId: string, sessionId: string, ref: string): Promise<string | null> {
  if (!attachmentUuid(ref)) return Promise.resolve(null);
  const key = JSON.stringify([hostId, sessionId, ref, mediaAuthorityKey(hostId)]);
  const hit = cache.get(key);
  if (hit) return hit;
  const task = read(hostId, sessionId, ref).catch(() => { cache.delete(key); return null; });
  cache.set(key, task);
  while (cache.size > LIMIT) cache.delete(cache.keys().next().value!);
  return task;
}
