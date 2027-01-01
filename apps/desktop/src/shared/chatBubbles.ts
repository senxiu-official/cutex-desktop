// 聊天气泡 (owner 2026-12-07): the host's bubble library and the selections, as cutex `chat-bubbles-v1` serves them
// (contract docs/management/chat-bubbles.md in cutex). Types, readers, paging, busy retry and the change event are
// cutex-client's (`./bubble`); this file adds what main, the preload list and the renderer module `chat-bubbles` share on
// top: the appearance record with its user id, the patch, the `me` / user address and the quota figures of a refusal.
import { readBubbleRef, type BubbleLibraryEntry, type BubbleRef, type UploadedBubble } from "@cutex-desktop/cutex-client/bubble";

export { BUBBLE_CHANGED_EVENT, CHAT_BUBBLE_COLORS_FEATURE, CHAT_BUBBLES_FEATURE, normalizeBubbleColor, readBubbleChange, readBubbleColors, readBubbleEntry, readBubbleRef } from "@cutex-desktop/cutex-client/bubble";
export type { BubbleChange, BubbleColorFallback, BubbleColorMode, BubbleColors, BubbleColorsPatch, BubbleLibraryEntry, BubbleRef, BubbleUse, UploadedBubble } from "@cutex-desktop/cutex-client/bubble";

/** A later version of the same series a selection could move to (`newerVersion` of a library entry). */
export type BubbleNewer = NonNullable<BubbleLibraryEntry["newerVersion"]>;

/** Storage refusals: not retryable (the same upload fails again until something is deleted). */
export const BUBBLE_STORAGE_CODES = ["bubble_uploader_quota_exceeded", "bubble_host_quota_exceeded", "bubble_disk_full", "bubble_storage_conflict"] as const;

/**
 * A quota refusal's `error.details` (P3: `limit: {packs, bytes}`, `usage: {packs, bytes}` after the rejected upload
 * rolled back; the host's `limit.packs` is null — bytes only).
 */
export interface BubbleQuota {
  limit: { packs: number | null; bytes: number };
  usage: { packs: number; bytes: number };
}

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
/** `error.details` → the quota figures; null when the host sent none (an older P3) or they are malformed. */
export function readBubbleQuota(details: unknown): BubbleQuota | null {
  if (!isObj(details) || !isObj(details.limit) || !isObj(details.usage)) return null;
  const { limit, usage } = details;
  if (!num(limit.bytes) || !(limit.packs === null || num(limit.packs)) || !num(usage.packs) || !num(usage.bytes)) return null;
  return { limit: { packs: limit.packs as number | null, bytes: limit.bytes }, usage: { packs: usage.packs, bytes: usage.bytes } };
}

/** main's import result: an upload, or a refusal (with the host's quota figures when it gave them). */
/** Files the owner picked for a batch import: main keeps the paths; the renderer gets a one-use token and the file name. */
export interface BubblePickedFile { token: string; name: string }
/** One file of a batch import: added, already on the host (same sha256; not uploaded again), or refused with its code. */
export type BubbleFileImport =
  | { outcome: "imported"; value: UploadedBubble }
  | { outcome: "present"; value: { sha256: string } }
  | { outcome: "refused"; code: string; message: string; quota?: BubbleQuota };
/**
 * A viewer-colour write (chat-bubble-colors-v1): the saved record, or a refusal; a stale write
 * (`bubble_colors_revision_conflict`, 409) carries the host's current record.
 */
export type BubbleColorsWrite = { ok: true; value: import("@cutex-desktop/cutex-client/bubble").BubbleColors } | { ok: false; code: string; message: string; current?: import("@cutex-desktop/cutex-client/bubble").BubbleColors };
export type BubbleImportResult = { ok: true; value: UploadedBubble } | { ok: false; code: string; message: string; quota?: BubbleQuota };

/** A user's appearance: the bubble, and (the owner's own record only) whether it is used at all. */
export interface UserAppearance {
  id: string;
  chatBubble: BubbleRef | null;
  /** The owner's switch (default true; off keeps the chosen pack). Shared users: always true. */
  chatBubbleEnabled: boolean;
}

export interface UserAppearancePatch {
  chatBubble?: BubbleRef | null;
  chatBubbleEnabled?: boolean;
}

/** `me` = the caller's own record; otherwise a user id (the owner setting a shared user's bubble). */
export type AppearanceUser = "me" | { userId: string };

const SHA = /^[0-9a-f]{64}$/;
function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

export const isBubbleSha = (v: unknown): v is string => typeof v === "string" && SHA.test(v);

/** `{ user: { id, chatBubble, chatBubbleEnabled } }` → the appearance; null when malformed. */
export function readUserAppearance(v: unknown): UserAppearance | null {
  const u = isObj(v) && isObj(v.user) ? v.user : null;
  if (!u || typeof u.id !== "string") return null;
  return { id: u.id, chatBubble: readBubbleRef(u.chatBubble), chatBubbleEnabled: u.chatBubbleEnabled !== false };
}

/** A pack's display name in `locale` (a localized name falls back to zh-CN, en, then the first). */
export function bubbleEntryName(name: BubbleLibraryEntry["name"], locale: string): string {
  if (typeof name === "string") return name;
  return name[locale] ?? name[locale.split("-")[0]!] ?? name["zh-CN"] ?? name.en ?? Object.values(name)[0] ?? "";
}
