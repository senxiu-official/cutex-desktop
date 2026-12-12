// The host's bubble library and selections (cutex P3 contract docs/management/chat-bubbles.md, capability
// `chat-bubbles-v1`; plan §5.1, Alice's DESIGN §4). Every call goes through a structural client (CutexClient fits),
// and the readers accept only well-formed records, so a host answer that differs shows as "no bubble" rather than a
// broken page. `/v1` is the contract's canonical prefix and `/v2` its alias with the same authentication; these
// paths use `/v2`, the prefix the clients' Management transport (and the phone relay) already carries.
// The library is paged (`{ bubbles, nextCursor }`, `?after=`); a busy library (`503 bubble_library_busy`) is retried
// after its `retryAfterMs` with jitter. Changes arrive as the host event `cutex/chatBubbles/changed`
// (BUBBLE_CHANGED_EVENT): re-read the area it names. The manifest's `private` has no effect on the host (owner
// 2026-12-07: no device gating anywhere).
import { CutexApiError } from "../errors";
import { normalizeBubbleColor, type BubbleColorMode, type BubbleColors, type BubbleColorsPatch } from "./colors";

export const CHAT_BUBBLES_FEATURE = "chat-bubbles-v1";
export const CHAT_BUBBLE_COLORS_FEATURE = "chat-bubble-colors-v1";
/** Host event identifying the changed library, selection, or viewer's color preference. */
export const BUBBLE_CHANGED_EVENT = "cutex/chatBubbles/changed";
/** Most library rows per page (the host's cap and default). */
export const BUBBLE_PAGE_LIMIT = 128;

export const BUBBLE_PATHS = {
  library: "/v2/appearance/bubbles",
  pack: (sha256: string) => `/v2/appearance/bubbles/${encodeURIComponent(sha256)}`,
  myAppearance: "/v2/users/me/appearance",
  userAppearance: (userId: string) => `/v2/users/${encodeURIComponent(userId)}/appearance`,
  myColors: "/v2/users/me/bubble-colors",
  packColors: (sha256: string) => `/v2/users/me/bubble-colors/${encodeURIComponent(sha256)}`,
} as const;

/** What a selection points at: the pack's id (shown when its bytes are missing) and its sha256 (the identity). */
export interface BubbleRef { id: string; sha256: string }

export interface BubbleUse { kind: "user" | "personalAssistant"; id: string }

export interface BubbleLibraryEntry {
  id: string;
  sha256: string;
  name: string | Readonly<Record<string, string>>;
  version: string;
  animated: boolean;
  bytes: number;
  addedAt: string;
  usedBy: BubbleUse[];
  uploadedBy?: string;
  formatVersion?: number;
  /** A newer version of the same series this caller has not moved to (the uploader's own selections move on upload). */
  newerVersion?: { version: string; sha256: string };
}

/** What a `cutex/chatBubbles/changed` event asks the client to re-read. */
export type BubbleChange = { area: "library" } | { area: "user"; userId: string } | { area: "personalAssistant"; assistantId: string }
  | { area: "colors"; userId: string; publisherId: string; packId: string };

/** The event's params as a BubbleChange; null when malformed. */
export function readBubbleChange(params: unknown): BubbleChange | null {
  if (!isObj(params)) return null;
  if (params.area === "library") return { area: "library" };
  if (params.area === "user" && typeof params.userId === "string") return { area: "user", userId: params.userId };
  if (params.area === "personalAssistant" && typeof params.assistantId === "string") return { area: "personalAssistant", assistantId: params.assistantId };
  if (params.area === "colors" && typeof params.userId === "string" && params.userId
      && typeof params.publisherId === "string" && params.publisherId && typeof params.packId === "string" && PACK_ID.test(params.packId)) {
    return { area: "colors", userId: params.userId, publisherId: params.publisherId, packId: params.packId };
  }
  return null;
}

export interface UploadedBubble { id: string; version: string; sha256: string }

/** A user's appearance (`GET|PATCH …/appearance`, also projected into `/v2/users/me` and the owner's user list). */
export interface BubbleAppearance {
  chatBubble: BubbleRef | null;
  /** The owner's own switch (default on, every conversation); shared users are always true. */
  chatBubbleEnabled: boolean;
}

/** The calls these helpers need from a client (CutexClient has them). */
export interface BubbleHostClient {
  request<T>(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD", path: string, options?: { body?: unknown }): Promise<T>;
  url(path: string): string;
  headers(extra?: Record<string, string>): Record<string, string>;
  fetchRaw(url: string, init: RequestInit): Promise<Response>;
}

const SHA = /^[0-9a-f]{64}$/;
const PACK_ID = /^[a-z0-9][a-z0-9.-]{0,63}$/;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function readColorMode(value: unknown): BubbleColorMode | null {
  if (!isObj(value)) return null;
  const text = normalizeBubbleColor(value.text, "text");
  const fill = normalizeBubbleColor(value.fill, "fill");
  if ((text === null && value.text !== null) || (fill === null && value.fill !== null)) return null;
  return { text, fill };
}

export function readBubbleColors(value: unknown): BubbleColors | null {
  if (!isObj(value) || typeof value.publisherId !== "string" || !value.publisherId
      || typeof value.packId !== "string" || !PACK_ID.test(value.packId)
      || typeof value.revision !== "number" || !Number.isInteger(value.revision) || value.revision < 0 || value.revision > 0xffffffff) return null;
  const light = readColorMode(value.light);
  const dark = readColorMode(value.dark);
  return light && dark ? { publisherId: value.publisherId, packId: value.packId, revision: value.revision, light, dark } : null;
}

export function readBubbleColorsConflict(error: unknown): BubbleColors | null {
  return error instanceof CutexApiError && error.status === 409 && error.code === "bubble_colors_revision_conflict" && isObj(error.details)
    ? readBubbleColors(error.details.current) : null;
}

function requireColors(value: unknown): BubbleColors {
  const record = readBubbleColors(value);
  if (!record) throw new Error("bad bubble colors reply");
  return record;
}

type ColorClient = Pick<BubbleHostClient, "request">;

export async function listBubbleColors(client: ColorClient, after?: string): Promise<{ colors: BubbleColors[]; nextCursor: string | null }> {
  const path = after === undefined ? BUBBLE_PATHS.myColors : `${BUBBLE_PATHS.myColors}?after=${encodeURIComponent(after)}`;
  const value = await client.request<unknown>("GET", path);
  if (!isObj(value) || !Array.isArray(value.colors) || (value.nextCursor !== null && typeof value.nextCursor !== "string")) {
    throw new Error("bad bubble colors page");
  }
  return { colors: value.colors.map(requireColors), nextCursor: value.nextCursor };
}

export async function getBubbleColors(client: ColorClient, sha256: string): Promise<BubbleColors> {
  return requireColors(await client.request("GET", BUBBLE_PATHS.packColors(sha256)));
}

export async function patchBubbleColors(client: ColorClient, sha256: string, patch: BubbleColorsPatch): Promise<BubbleColors> {
  return requireColors(await client.request("PATCH", BUBBLE_PATHS.packColors(sha256), { body: patch }));
}

/** A selection as the host sent it; null for none or anything malformed. */
export function readBubbleRef(v: unknown): BubbleRef | null {
  if (!isObj(v) || typeof v.sha256 !== "string" || !SHA.test(v.sha256)) return null;
  return { id: typeof v.id === "string" && v.id ? v.id : v.sha256.slice(0, 8), sha256: v.sha256 };
}

function readUse(v: unknown): BubbleUse | null {
  if (!isObj(v) || typeof v.id !== "string" || (v.kind !== "user" && v.kind !== "personalAssistant")) return null;
  return { kind: v.kind, id: v.id };
}

export function readBubbleEntry(v: unknown): BubbleLibraryEntry | null {
  const ref = readBubbleRef(v);
  if (!ref || !isObj(v)) return null;
  const name = typeof v.name === "string" || isObj(v.name) ? (v.name as BubbleLibraryEntry["name"]) : ref.id;
  const e: BubbleLibraryEntry = {
    ...ref, name,
    version: typeof v.version === "string" ? v.version : "",
    animated: v.animated === true,
    bytes: typeof v.bytes === "number" && v.bytes >= 0 ? v.bytes : 0,
    addedAt: typeof v.addedAt === "string" ? v.addedAt : "",
    usedBy: Array.isArray(v.usedBy) ? v.usedBy.map(readUse).filter((u): u is BubbleUse => !!u) : [],
  };
  if (typeof v.uploadedBy === "string") e.uploadedBy = v.uploadedBy;
  if (typeof v.formatVersion === "number") e.formatVersion = v.formatVersion;
  if (isObj(v.newerVersion) && typeof v.newerVersion.sha256 === "string" && SHA.test(v.newerVersion.sha256)) {
    e.newerVersion = { version: typeof v.newerVersion.version === "string" ? v.newerVersion.version : "", sha256: v.newerVersion.sha256 };
  }
  return e;
}

/** The longest a library read follows `nextCursor` (128 × 64 rows: far past the host's 1 GiB). */
const MAX_PAGES = 64;

/** `GET /v2/appearance/bubbles` → `{ bubbles, nextCursor }`, every page: the library this caller may see. */
export async function listBubbles(client: BubbleHostClient): Promise<BubbleLibraryEntry[]> {
  const out = new Map<string, BubbleLibraryEntry>();
  const seen = new Set<string>();
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const query: string = after === null ? "" : `?after=${encodeURIComponent(after)}`;
    const reply: unknown = await busyRetry(() => client.request<unknown>("GET", BUBBLE_PATHS.library + query));
    const items = isObj(reply) && Array.isArray(reply.bubbles) ? reply.bubbles : [];
    for (const e of items.map(readBubbleEntry)) if (e && !out.has(e.sha256)) out.set(e.sha256, e);
    const next: string | null = isObj(reply) && typeof reply.nextCursor === "string" && reply.nextCursor ? reply.nextCursor : null;
    if (next === null || seen.has(next)) break;
    seen.add(next);
    after = next;
  }
  return [...out.values()];
}

/** `retryAfterMs` of a `503 bubble_library_busy`, else null. */
export function bubbleBusyDelay(e: unknown): number | null {
  if (!(e instanceof CutexApiError) || e.status !== 503 || e.code !== "bubble_library_busy") return null;
  const details = isObj(e.details) ? e.details : {};
  const ms = typeof details.retryAfterMs === "number" && details.retryAfterMs > 0 ? details.retryAfterMs : 250;
  return Math.min(ms, 5_000);
}

/** Tries of one request while the library stays busy. */
const BUSY_TRIES = 4;
/** The wait (tests shorten it). */
export const bubbleRetryTimer = { wait: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) };

/** Run `call`; on `bubble_library_busy` wait its `retryAfterMs` (doubling, plus jitter) and try again. */
export async function busyRetry<T>(call: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call();
    } catch (e) {
      const ms = bubbleBusyDelay(e);
      if (ms === null || attempt >= BUSY_TRIES) throw e;
      await bubbleRetryTimer.wait(ms * 2 ** (attempt - 1) + Math.floor(Math.random() * ms));
    }
  }
}

async function failure(r: Response): Promise<CutexApiError> {
  const text = await r.text().catch(() => "");
  let body: unknown = text;
  try { body = text ? JSON.parse(text) : undefined; } catch { /* raw */ }
  return CutexApiError.fromBody(r.status, body);
}

/** `HEAD …/{sha256}`: whether the host has the pack already (upload only when not). */
export async function hostHasBubble(client: BubbleHostClient, sha256: string): Promise<boolean> {
  return busyRetry(async () => {
    const r = await client.fetchRaw(client.url(BUBBLE_PATHS.pack(sha256)), { method: "HEAD", headers: client.headers() });
    if (r.status === 404) return false;
    // A HEAD has no body: a 503 is the library being busy.
    if (r.status === 503) throw CutexApiError.fromBody(503, { error: { code: "bubble_library_busy", details: { retryAfterMs: 250 } } });
    if (!r.ok) throw CutexApiError.fromBody(r.status, undefined);
    return true;
  });
}

/**
 * `POST /v2/appearance/bubbles[/{sha256}]` with the `.cutexbubble` bytes (201 new, 200 already there); the host checks
 * it again with the same cases. With `sha256` the host refuses other bytes (`bubble_sha_mismatch`).
 */
export async function uploadBubble(client: BubbleHostClient, bytes: Uint8Array, sha256?: string): Promise<UploadedBubble> {
  return busyRetry(async () => {
    const r = await client.fetchRaw(client.url(sha256 ? BUBBLE_PATHS.pack(sha256) : BUBBLE_PATHS.library), { method: "POST", headers: client.headers({ "Content-Type": "application/zip" }), body: bytes as Uint8Array<ArrayBuffer> });
    if (!r.ok) throw await failure(r);
    const text = await r.text();
    let body: unknown = text;
    try { body = text ? JSON.parse(text) : undefined; } catch { /* raw */ }
    const ref = readBubbleRef(body);
    if (!ref || !isObj(body)) throw new Error("bad upload reply");
    return { ...ref, version: typeof body.version === "string" ? body.version : "" };
  });
}

/** `GET …/{sha256}`: the pack's bytes. */
export async function bubbleBytes(client: BubbleHostClient, sha256: string): Promise<Uint8Array> {
  return busyRetry(async () => {
    const r = await client.fetchRaw(client.url(BUBBLE_PATHS.pack(sha256)), { headers: client.headers({ Accept: "application/zip, application/octet-stream" }) });
    if (!r.ok) throw await failure(r);
    return new Uint8Array(await r.arrayBuffer());
  });
}

/** `DELETE …/{sha256}` (owner or uploader); in use → `bubble_in_use` with `usedBy`. */
export const deleteBubble = (client: BubbleHostClient, sha256: string): Promise<unknown> => busyRetry(() => client.request("DELETE", BUBBLE_PATHS.pack(sha256)));

/** An appearance as the host sent it (`{ user: {…} }`, or a user record with the fields projected in). */
export function readAppearance(v: unknown): BubbleAppearance {
  const user = isObj(v) && isObj(v.user) ? v.user : v;
  return { chatBubble: isObj(user) ? readBubbleRef(user.chatBubble) : null, chatBubbleEnabled: !(isObj(user) && user.chatBubbleEnabled === false) };
}

/** `GET /v2/users/me/appearance` (or `…/users/{id}/appearance` for another user). */
export async function readUserAppearance(client: BubbleHostClient, userId: string | "me" = "me"): Promise<BubbleAppearance> {
  return readAppearance(await client.request<unknown>("GET", userId === "me" ? BUBBLE_PATHS.myAppearance : BUBBLE_PATHS.userAppearance(userId)));
}

/**
 * `PATCH …/appearance`: omitted fields keep their value. `chatBubbleEnabled` only for the owner's own record; the
 * owner may also patch a shared user (`userId`).
 */
export async function patchAppearance(client: BubbleHostClient, patch: Partial<BubbleAppearance>, userId: string | "me" = "me"): Promise<BubbleAppearance> {
  const body: Record<string, unknown> = {};
  if (patch.chatBubble !== undefined) body.chatBubble = patch.chatBubble;
  if (patch.chatBubbleEnabled !== undefined) body.chatBubbleEnabled = patch.chatBubbleEnabled;
  return readAppearance(await client.request<unknown>("PATCH", userId === "me" ? BUBBLE_PATHS.myAppearance : BUBBLE_PATHS.userAppearance(userId), { body }));
}

/** An assistant's selection (`config.chatBubble` in the PA list / detail). */
export const assistantBubble = (assistant: unknown): BubbleRef | null =>
  isObj(assistant) && isObj(assistant.config) ? readBubbleRef(assistant.config.chatBubble) : null;
