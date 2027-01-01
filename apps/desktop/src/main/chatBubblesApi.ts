// 聊天气泡 (cutex `chat-bubbles-v1`, shared/chatBubbles.ts; contract docs/management/chat-bubbles.md in cutex: the
// host serves /v1 and the /v2 alias; the Management transport uses /v2). The host calls are cutex-client's
// (`listBubbles` follows `nextCursor`; every call retries `503 bubble_library_busy` after its `retryAfterMs`), so the
// phone and the desktop read the library the same way. Every call runs here with the connection's credentials; the
// renderer gets parsed records and pack bytes. The import is main's: the owner picks a `.cutexbubble` in main's open
// dialog, main reads and checks it (the shared check), then uploads the raw zip; the renderer learns only the result
// (with the host's quota figures on a quota refusal), never the path or the file.
import { APP_NAME } from "../shared/brand";
import { randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { basename } from "node:path";
import { BrowserWindow, dialog } from "electron";
import { CutexApiError, type CutexClient } from "@cutex-desktop/cutex-client";
import { BUBBLE_LIMITS, BUBBLE_PATHS, bubbleBytes, bubbleErrorCode, busyRetry, deleteBubble, getBubbleColors, hostHasBubble, listBubbles, openBubbleZip, patchBubbleColors, readBubbleColorsConflict, uploadBubble, type BubbleColorsPatch } from "@cutex-desktop/cutex-client/bubble";
import { appWindows } from "./appWindows";
import type { DaemonApi, JobResult } from "../shared/ipc";
import { isBubbleSha, normalizeBubbleColor, readBubbleQuota, readUserAppearance, type AppearanceUser, type BubbleColorsWrite, type BubbleFileImport, type BubbleImportResult, type BubblePickedFile, type UserAppearancePatch } from "../shared/chatBubbles";

const appearancePath = (user: AppearanceUser) => (user === "me" ? BUBBLE_PATHS.myAppearance : BUBBLE_PATHS.userAppearance(user.userId));

const fail = <T>(code: string, message = code): JobResult<T> => ({ ok: false, code, message });

/** An error → a refusal: the host's code (a route an older host lacks = `unsupported`), a local check's code, else `unreachable`. */
function refusal(error: unknown): { ok: false; code: string; message: string } {
  if (error instanceof CutexApiError) {
    const missing = (error.status === 404 || error.status === 405) && !error.code.startsWith("bubble");
    return { ok: false, code: missing ? "unsupported" : error.code, message: error.message };
  }
  return { ok: false, code: error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : "unreachable", message: String((error as Error)?.message ?? error) };
}

async function call<T>(run: () => Promise<T>): Promise<JobResult<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    return refusal(error);
  }
}

/** Picked files of a batch import (owner 2026-12-09: 16 packs at once): token → path, each used once. */
const picked = new Map<string, string>();
/** At most this many files in one pick (a pick replaces the tokens of an earlier one still unused). */
export const BUBBLE_PICK_MAX = 64;
const DIALOG = { filters: [{ name: `${APP_NAME} bubble`, extensions: ["cutexbubble", "zip"] }] };

/** Reads and checks `path` (the shared check, before anything leaves this computer; the host checks again). */
async function readPack(path: string): Promise<{ bytes: Uint8Array; sha256: string }> {
  if ((await stat(path)).size > BUBBLE_LIMITS.packBytes) throw Object.assign(new Error("too_big"), { code: "too_big" });
  const bytes = new Uint8Array(await readFile(path));
  return { bytes, sha256: (await openBubbleZip(bytes)).sha256 };
}

const invalid = () => Promise.reject(Object.assign(new Error("invalid reply"), { code: "invalid_reply" }));

export function chatBubblesApi(client: CutexClient): Pick<DaemonApi, "chatBubbles" | "chatBubbleBytes" | "importChatBubble" | "pickChatBubbleFiles" | "importChatBubbleFile" | "deleteChatBubble" | "userAppearance" | "setUserAppearance" | "bubbleColors" | "setBubbleColors"> {
  return {
    chatBubbles() {
      return call(() => listBubbles(client));
    },
    async chatBubbleBytes(sha256) {
      if (!isBubbleSha(sha256)) return fail("bad_request");
      const r = await call(() => bubbleBytes(client, sha256));
      return r.ok && r.value.length > BUBBLE_LIMITS.packBytes ? fail("too_big") : r;
    },
    async importChatBubble(): Promise<BubbleImportResult> {
      const win = BrowserWindow.getFocusedWindow() ?? appWindows()[0];
      const options = { properties: ["openFile" as const], filters: [{ name: `${APP_NAME} bubble`, extensions: ["cutexbubble", "zip"] }] };
      const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
      const path = picked.filePaths[0];
      if (picked.canceled || !path) return fail("cancelled", "");
      let opened;
      let bytes: Uint8Array;
      try {
        if ((await stat(path)).size > BUBBLE_LIMITS.packBytes) return fail("too_big");
        bytes = new Uint8Array(await readFile(path));
        // The shared check before anything leaves this computer (the host checks again).
        opened = await openBubbleZip(bytes);
      } catch (error) {
        const code = bubbleErrorCode(error);
        return fail(code, error instanceof Error ? error.message : code);
      }
      try {
        return { ok: true, value: await uploadBubble(client, bytes, opened.sha256) };
      } catch (error) {
        const r = refusal(error);
        const quota = error instanceof CutexApiError ? readBubbleQuota(error.details) : null;
        return quota ? { ...r, quota } : r;
      }
    },
    async pickChatBubbleFiles(): Promise<JobResult<BubblePickedFile[]>> {
      const win = BrowserWindow.getFocusedWindow() ?? appWindows()[0];
      const options = { ...DIALOG, properties: ["openFile" as const, "multiSelections" as const] };
      const choice = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
      if (choice.canceled || choice.filePaths.length === 0) return fail("cancelled", "");
      if (choice.filePaths.length > BUBBLE_PICK_MAX) return fail("too_many_files");
      picked.clear();
      return { ok: true, value: choice.filePaths.map((path) => { const token = randomUUID(); picked.set(token, path); return { token, name: basename(path) }; }) };
    },
    async importChatBubbleFile(token: string): Promise<BubbleFileImport> {
      const path = typeof token === "string" ? picked.get(token) : undefined;
      if (!path) return { outcome: "refused", code: "bad_request", message: "unknown file token" };
      picked.delete(token);
      let pack: { bytes: Uint8Array; sha256: string };
      try {
        pack = await readPack(path);
      } catch (error) {
        const code = bubbleErrorCode(error);
        return { outcome: "refused", code, message: error instanceof Error ? error.message : code };
      }
      try {
        // Already there (same bytes): nothing to upload, nothing changes on the host.
        if (await hostHasBubble(client, pack.sha256)) return { outcome: "present", value: { sha256: pack.sha256 } };
        return { outcome: "imported", value: await uploadBubble(client, pack.bytes, pack.sha256) };
      } catch (error) {
        const r = refusal(error);
        const quota = error instanceof CutexApiError ? readBubbleQuota(error.details) : null;
        return { outcome: "refused", code: r.code, message: r.message, ...(quota && { quota }) };
      }
    },
    deleteChatBubble(sha256) {
      if (!isBubbleSha(sha256)) return Promise.resolve(fail("bad_request"));
      return call(async () => {
        await deleteBubble(client, sha256);
        return { deleted: true as const };
      });
    },
    userAppearance(user: AppearanceUser) {
      return call(async () => readUserAppearance(await busyRetry(() => client.request("GET", appearancePath(user)))) ?? invalid());
    },
    // The viewer's own colours for a pack (chat-bubble-colors-v1): they change only what this user sees.
    bubbleColors(sha256: string) {
      if (!isBubbleSha(sha256)) return Promise.resolve(fail("bad_request"));
      return call(() => busyRetry(() => getBubbleColors(client, sha256)));
    },
    async setBubbleColors(sha256: string, patch: BubbleColorsPatch): Promise<BubbleColorsWrite> {
      if (!isBubbleSha(sha256) || !Number.isInteger(patch?.expectedRevision)) return fail("bad_request");
      // Only the fields the renderer named, each a canonical hex or null (clears the override).
      const mode = (m: unknown) => {
        if (!m || typeof m !== "object") return undefined;
        const out: { text?: string | null; fill?: string | null } = {};
        for (const field of ["text", "fill"] as const) {
          const v = (m as Record<string, unknown>)[field];
          if (v === null) out[field] = null;
          else if (v !== undefined) { const c = normalizeBubbleColor(v, field); if (!c) throw Object.assign(new Error("invalid_bubble_color"), { code: "invalid_bubble_color" }); out[field] = c; }
        }
        return out;
      };
      try {
        const body: BubbleColorsPatch = { expectedRevision: patch.expectedRevision, ...(patch.light && { light: mode(patch.light) }), ...(patch.dark && { dark: mode(patch.dark) }) };
        return { ok: true, value: await patchBubbleColors(client, sha256, body) };
      } catch (error) {
        const current = readBubbleColorsConflict(error);
        return { ...refusal(error), ...(current && { current }) };
      }
    },
    setUserAppearance(user: AppearanceUser, patch: UserAppearancePatch) {
      const body: UserAppearancePatch = {};
      if (patch.chatBubble !== undefined) body.chatBubble = patch.chatBubble && { id: patch.chatBubble.id, sha256: patch.chatBubble.sha256 };
      if (typeof patch.chatBubbleEnabled === "boolean") body.chatBubbleEnabled = patch.chatBubbleEnabled;
      return call(async () => readUserAppearance(await busyRetry(() => client.request("PATCH", appearancePath(user), { body }))) ?? invalid());
    },
  };
}
