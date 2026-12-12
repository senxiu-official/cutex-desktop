// What the module knows per host (cutex chat-bubbles-v1): the bubble library, this connection's own appearance (the
// owner's switch included) and other users' appearance as their messages need it. Assistants' choices are read from
// the 个人助理 records (config.chatBubble) the PA store already keeps. Packs are cached by sha256 across hosts: their
// bytes come from a host that has them, are opened and checked again here (the shared check), and their pictures
// become blob: URLs (the CSP allows blob: images; nothing loads from the network). The host announces every committed
// change as `cutex/chatBubbles/changed` (library / user / personalAssistant): a host this module has read is read again
// then, so a second device follows without polling.
// Viewer colours (chat-bubble-colors-v1, owner 2026-12-09): the caller's own text / fill per pack and mode, read by
// sha256 per host as packs are drawn; a colour event (no values) re-reads the records of that publisher and pack id.
import { create } from "zustand";
import { bridge } from "../../bridge";
import { hostApi } from "../../lib/hostLists";
import { refreshAssistant, usePa } from "../../lib/personalAssistantStore";
import { BUBBLE_CHANGED_EVENT, readBubbleChange, readBubbleRef, type BubbleColorMode, type BubbleColors, type BubbleFileImport, type BubbleLibraryEntry, type BubbleQuota, type BubbleRef, type UserAppearance, type UserAppearancePatch } from "../../../../shared/chatBubbles";
import { bubbleErrorCode, bubblePaths, openBubbleZip, type BubblePack } from "@cutex-desktop/cutex-client/bubble";
import type { JobResult } from "../../../../shared/ipc";

export interface HostBubbles {
  library: BubbleLibraryEntry[] | null;
  libraryError: string | null;
  /** This connection's own appearance (null until read / on an error). */
  me: UserAppearance | null;
  meError: string | null;
  /** Other users' appearance by user id (read when one of their messages is drawn). */
  users: Record<string, UserAppearance | "loading" | "error">;
  /** The last import's refusal (shown inline where 从文件导入… is; cleared by the next import). */
  importError?: ImportRefusal | null;
  /** The 气泡库's batch import: its progress, then the summary until the owner closes it. */
  batch?: BubbleBatch | null;
}

/** One picked file's result; `followed`: the host moved earlier selections to this newer version (chat-bubbles-v1). */
export type BubbleBatchItem = { name: string; followed?: boolean } & BubbleFileImport;
export interface BubbleBatch { total: number; items: BubbleBatchItem[]; current: string | null; finished: boolean }

export type PackState =
  | { state: "loading" }
  | { state: "ready"; pack: BubblePack; urls: ReadonlyMap<string, string>; bytes: number }
  | { state: "error"; code: string };

export type ColorsState = { state: "loading" } | { state: "ready"; value: BubbleColors } | { state: "error"; code: string };

interface State {
  hosts: Record<string, HostBubbles>;
  packs: Record<string, PackState>;
  /** The viewer's colours by colorsKey(host, sha256). */
  colors: Record<string, ColorsState>;
}

export const useBubbles = create<State>(() => ({ hosts: {}, packs: {}, colors: {} }));

export const colorsKey = (hostId: string, sha256: string) => `${hostId}\0${sha256}`;

const emptyHost = (): HostBubbles => ({ library: null, libraryError: null, me: null, meError: null, users: {} });

function patchHost(hostId: string, patch: (h: HostBubbles) => Partial<HostBubbles>): void {
  useBubbles.setState((s) => {
    const h = s.hosts[hostId] ?? emptyHost();
    return { hosts: { ...s.hosts, [hostId]: { ...h, ...patch(h) } } };
  });
}

function unwrap<T>(r: JobResult<T>): T {
  if (!r.ok) throw Object.assign(new Error(r.message || r.code), { code: r.code });
  return r.value;
}
export const errorCode = (e: unknown): string => (e && typeof e === "object" && typeof (e as { code?: unknown }).code === "string" ? (e as { code: string }).code : e instanceof Error ? e.message : String(e));

// Reads overlap (every committed change announces itself, and busy retries stretch a read): only the newest read of
// each thing is kept, so an older reply arriving late never replaces a newer one.
const reads = new Map<string, number>();
function latest(key: string): () => boolean {
  const n = (reads.get(key) ?? 0) + 1;
  reads.set(key, n);
  return () => reads.get(key) === n;
}

/** Reads the library and this connection's appearance again. */
export async function refreshHost(hostId: string): Promise<void> {
  await Promise.all([refreshLibrary(hostId), readMe(hostId)]);
}

const inflight = new Set<string>();
/** Reads the library once per host (the first card / bubble that needs it). */
export function ensureHost(hostId: string): void {
  watchChanges();
  const h = useBubbles.getState().hosts[hostId];
  if (h || inflight.has(hostId)) return;
  inflight.add(hostId);
  void refreshHost(hostId).catch(() => {}).finally(() => inflight.delete(hostId));
}

/** Another user's appearance (their messages carry their bubble); read once. */
export function ensureUser(hostId: string, userId: string): void {
  const h = useBubbles.getState().hosts[hostId];
  if (h?.users[userId]) return;
  patchHost(hostId, (x) => ({ users: { ...x.users, [userId]: "loading" } }));
  void readUser(hostId, userId);
}

async function readUser(hostId: string, userId: string): Promise<void> {
  const current = latest(`${hostId}\0user\0${userId}`);
  const r = await hostApi(hostId).userAppearance({ userId });
  if (!current()) return;
  patchHost(hostId, (x) => ({ users: { ...x.users, [userId]: r.ok ? r.value : "error" } }));
}

async function readMe(hostId: string): Promise<void> {
  const current = latest(`${hostId}\0me`);
  const r = await hostApi(hostId).userAppearance("me");
  if (!current()) return;
  patchHost(hostId, () => ({ me: r.ok ? r.value : null, meError: r.ok ? null : r.code }));
}

/**
 * `cutex/chatBubbles/changed` on a host already read: the library (its 使用中 lists change with every selection too),
 * and the selection the event names. An unknown payload re-reads everything this module holds for the host.
 */
export function onBubblesChanged(hostId: string, params: unknown): void {
  const change = readBubbleChange(params);
  if (change?.area === "colors") {
    // Only this viewer's records of that pack (any version) are read again; nothing else changed.
    for (const [key, c] of Object.entries(useBubbles.getState().colors)) {
      if (!key.startsWith(`${hostId}\0`)) continue;
      if (c.state !== "ready" || (c.value.publisherId === change.publisherId && c.value.packId === change.packId)) void readColors(hostId, key.slice(hostId.length + 1));
    }
    return;
  }
  const h = useBubbles.getState().hosts[hostId];
  if (!h) return;
  void refreshLibrary(hostId).catch(() => {});
  if (!change) {
    void readMe(hostId).catch(() => {});
    for (const id of Object.keys(h.users)) void readUser(hostId, id).catch(() => {});
    return;
  }
  if (change.area === "user") {
    if (!h.me || change.userId === h.me.id) void readMe(hostId).catch(() => {});
    if (h.users[change.userId]) void readUser(hostId, change.userId).catch(() => {});
  } else if (change.area === "personalAssistant" && usePa.getState().byHost[hostId]) {
    void refreshAssistant(hostId, change.assistantId).catch(() => {});
  }
}

let unwatch: (() => void) | null = null;
function watchChanges(): void {
  if (unwatch || typeof bridge?.on !== "function") return;
  unwatch = bridge.on("hostEvent", ({ hostId, envelope }) => {
    if (envelope?.cutex?.method === BUBBLE_CHANGED_EVENT) onBubblesChanged(hostId, envelope.cutex.params);
  });
}

/** Sets this connection's own bubble / switch (`user` = another user's record: the owner setting a shared user's). */
export async function setAppearance(hostId: string, patch: UserAppearancePatch, userId: string | null = null): Promise<void> {
  const value = unwrap(await hostApi(hostId).setUserAppearance(userId ? { userId } : "me", patch));
  latest(userId ? `${hostId}\0user\0${userId}` : `${hostId}\0me`);
  patchHost(hostId, (h) => (userId ? { users: { ...h.users, [userId]: value } } : { me: value }));
  void refreshLibrary(hostId);
}

export async function refreshLibrary(hostId: string): Promise<void> {
  const current = latest(`${hostId}\0library`);
  const r = await hostApi(hostId).chatBubbles();
  if (!current()) return;
  patchHost(hostId, () => ({ library: r.ok ? r.value : null, libraryError: r.ok ? null : r.code }));
}

/** main's open dialog → check → upload; resolves the uploaded ref, or null when the owner cancelled. */
export async function importPack(hostId: string): Promise<BubbleRef | null> {
  const r = await hostApi(hostId).importChatBubble();
  if (!r.ok && r.code === "cancelled") return null;
  // A quota refusal carries the host's figures (limit / usage) for the words.
  if (!r.ok) throw Object.assign(new Error(r.message || r.code), { code: r.code, ...(r.quota && { quota: r.quota }) });
  const value = r.value;
  await refreshLibrary(hostId);
  return { id: value.id, sha256: value.sha256 };
}

/**
 * 气泡库 › 从文件导入… with several files (owner 2026-12-09): main's dialog, then each file in turn — main checks it,
 * skips it when the host has the same sha256, else uploads it (busy retries in main). One at a time: the host contract
 * asks bulk uploads to go serially. A refused file does not stop the rest. Nothing here changes a selection; the host
 * moves earlier selections to a newer version of the same series itself, and the summary says where it did.
 * Resolves false when the owner cancelled the dialog.
 */
export async function importPacks(hostId: string): Promise<boolean> {
  setImportError(hostId, null);
  const picked = await hostApi(hostId).pickChatBubbleFiles();
  if (!picked.ok && picked.code === "cancelled") return false;
  if (!picked.ok) {
    setImportError(hostId, { code: picked.code });
    return true;
  }
  const files = picked.value;
  const items: BubbleBatchItem[] = [];
  const show = (current: string | null, finished = false) => patchHost(hostId, () => ({ batch: { total: files.length, items: [...items], current, finished } }));
  for (const file of files) {
    show(file.name);
    let r: BubbleFileImport;
    try {
      r = await hostApi(hostId).importChatBubbleFile(file.token);
    } catch (e) {
      r = { outcome: "refused", code: errorCode(e), message: e instanceof Error ? e.message : String(e) };
    }
    items.push({ name: file.name, ...r });
  }
  await refreshLibrary(hostId).catch(() => {});
  const library = useBubbles.getState().hosts[hostId]?.library ?? [];
  for (const item of items) {
    // A pack just added that someone already uses: the host moved their selection from an earlier version to it.
    if (item.outcome === "imported" && (library.find((e) => e.sha256 === item.value.sha256)?.usedBy.length ?? 0) > 0) item.followed = true;
  }
  show(null, true);
  return true;
}

/** Closes the batch summary. */
export function closeBatch(hostId: string): void {
  patchHost(hostId, () => ({ batch: null }));
}

export async function deletePack(hostId: string, sha256: string): Promise<void> {
  // bubble_in_use (another device chose it meanwhile): the re-read shows who, and the button turns off.
  try {
    unwrap(await hostApi(hostId).deleteChatBubble(sha256));
  } finally {
    await refreshLibrary(hostId).catch(() => {});
  }
}

// Pack downloads: a few at a time (a library of 100+ packs would otherwise ask for all at once). main retries a busy
// host (cutex-client busyRetry, the host's `retryAfterMs`); a pack still busy after that is asked again on next use.
export const PACK_FETCHES = 4;
let fetching = 0;
const waiting: (() => void)[] = [];
async function slot<T>(run: () => Promise<T>): Promise<T> {
  if (fetching >= PACK_FETCHES) await new Promise<void>((r) => waiting.push(r));
  fetching++;
  try {
    return await run();
  } finally {
    fetching--;
    waiting.shift()?.();
  }
}
async function packBytes(hostId: string, sha256: string): Promise<Uint8Array> {
  return unwrap(await slot(() => hostApi(hostId).chatBubbleBytes(sha256)));
}

/** A pack's pictures as blob: URLs, opened from `hostId`'s bytes once per sha256 (the light and dark ones). */
export function ensurePack(hostId: string, sha256: string): void {
  const known = useBubbles.getState().packs[sha256];
  // Still busy after the retries: the next bubble that needs it asks again.
  if (known && !(known.state === "error" && known.code === "bubble_library_busy")) return;
  const set = (p: PackState) => useBubbles.setState((s) => ({ packs: { ...s.packs, [sha256]: p } }));
  set({ state: "loading" });
  void (async () => {
    try {
      const bytes = await packBytes(hostId, sha256);
      const opened = await openBubbleZip(bytes);
      if (opened.sha256 !== sha256) throw Object.assign(new Error("sha256 mismatch"), { code: "bubble_sha_mismatch" });
      const urls = new Map<string, string>();
      const paths = new Set([...bubblePaths(opened.pack, "light"), ...bubblePaths(opened.pack, "dark"), ...(opened.pack.manifest.preview ? [opened.pack.manifest.preview] : [])]);
      for (const path of paths) {
        const file = opened.pack.files.get(path);
        if (file) urls.set(path, URL.createObjectURL(new Blob([file.bytes as Uint8Array<ArrayBuffer>], { type: file.type })));
      }
      set({ state: "ready", pack: opened.pack, urls, bytes: opened.bytes });
    } catch (e) {
      set({ state: "error", code: e instanceof Error && "code" in e ? errorCode(e) : bubbleErrorCode(e) });
    }
  })();
}

/** The viewer's colours for a pack, read once per host (call only where the host has chat-bubble-colors-v1). */
export function ensureColors(hostId: string, sha256: string): void {
  watchChanges();
  const known = useBubbles.getState().colors[colorsKey(hostId, sha256)];
  if (known && !(known.state === "error" && known.code === "bubble_library_busy")) return;
  void readColors(hostId, sha256);
}

function setColors(hostId: string, sha256: string, c: ColorsState): void {
  useBubbles.setState((s) => ({ colors: { ...s.colors, [colorsKey(hostId, sha256)]: c } }));
}

export async function readColors(hostId: string, sha256: string): Promise<void> {
  const key = colorsKey(hostId, sha256);
  const current = latest(`colors\0${key}`);
  if (!useBubbles.getState().colors[key]) setColors(hostId, sha256, { state: "loading" });
  const r = await hostApi(hostId).bubbleColors(sha256);
  if (!current()) return;
  setColors(hostId, sha256, r.ok ? { state: "ready", value: r.value } : { state: "error", code: r.code });
}

/**
 * Saves part of the viewer's colours (null clears a field back to the pack's text / a transparent fill) against the
 * revision last read. "conflict": another device changed them first; the host's current record is shown instead
 * and nothing of this write is applied.
 */
export async function saveColors(hostId: string, sha256: string, change: { light?: Partial<BubbleColorMode>; dark?: Partial<BubbleColorMode> }): Promise<"saved" | "conflict"> {
  const key = colorsKey(hostId, sha256);
  const now = useBubbles.getState().colors[key];
  if (now?.state !== "ready") throw Object.assign(new Error("colors not loaded"), { code: "not_loaded" });
  latest(`colors\0${key}`);
  const r = await hostApi(hostId).setBubbleColors(sha256, { expectedRevision: now.value.revision, ...change });
  if (r.ok) {
    setColors(hostId, sha256, { state: "ready", value: r.value });
    return "saved";
  }
  if (r.code === "bubble_colors_revision_conflict") {
    if (r.current) setColors(hostId, sha256, { state: "ready", value: r.current });
    else await readColors(hostId, sha256);
    return "conflict";
  }
  throw Object.assign(new Error(r.message || r.code), { code: r.code });
}

/** An assistant's selection as its record carries it (config.chatBubble; absent on older hosts). */
export function assistantBubble(config: unknown): BubbleRef | null {
  return config && typeof config === "object" ? readBubbleRef((config as { chatBubble?: unknown }).chatBubble) : null;
}

/** An import refusal: its code and, for a quota, the host's limit and usage. */
export interface ImportRefusal { code: string; quota?: BubbleQuota }
export function setImportError(hostId: string, refusal: ImportRefusal | null): void {
  patchHost(hostId, () => ({ importError: refusal }));
}
/** The host's quota figures an import error carries (none for other errors / an older host). */
export const errorQuota = (e: unknown): BubbleQuota | undefined => (e && typeof e === "object" && "quota" in e ? (e as { quota?: BubbleQuota }).quota : undefined);

/** Tests: forget everything (blob URLs revoked). */
export function resetBubbles(): void {
  reads.clear();
  unwatch?.();
  unwatch = null;
  for (const p of Object.values(useBubbles.getState().packs)) if (p.state === "ready") for (const u of p.urls.values()) URL.revokeObjectURL(u);
  useBubbles.setState({ hosts: {}, packs: {}, colors: {} });
}
