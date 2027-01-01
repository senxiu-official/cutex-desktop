// 主人启动锁 (shared/ownerStartLock): the words of a refused lock write, and the write itself.
//
// cutex holds the lock; the switch shows cutex's value (the host's session resource in the store, read again when a
// panel opens), except while a write is on its way. A write lives here, per host + agent, not in the panel: closing and
// reopening 编辑信息 shows the same write still going (and cannot send a second one), and its outcome is never lost.
// After every write — answered, refused or unanswered — the host's sessions are read again and the store takes that
// value: a lost receipt of a write that did land is a success, and a write whose outcome cannot be read back says so
// instead of guessing. A failure while a panel for the agent is open shows under its switch; once no panel is open it
// is a window toast naming the agent (lib/shelves: seen on whatever page the owner is on; reported once, never carried
// into another agent's panel). An outcome that could not be read back stays unknown — reopening the panel shows the
// warning and no value, never the stale cached one — until a read of the host succeeds (review 0882669d9 P2-1).
import { useSyncExternalStore } from "react";
import type { SessionResource } from "@cutex-desktop/protocol";
import { translate, type MessageKey } from "../i18n";
import { OWNER_START_LOCK_METHOD } from "../../../shared/ownerStartLock";
import { hostApi, sidebarOf, useApp } from "../store";
import { errorCode, isTransientError, readIssue } from "./transientError";
import { shortError, withCode } from "./unknownCode";
import { showShelfToast } from "./shelves";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Refusals of the lock write the app has words for. */
const KNOWN: Readonly<Record<string, MessageKey>> = {
  cutex_method_denied: "agent-config.startLock.error.denied",
};

/** Why the lock did not change: known words; else 「没能修改启动锁（code）」, with cutex's short text when it sent no code. */
export function startLockErrorText(t: T, error: unknown): string {
  const code = errorCode(error);
  if (code && KNOWN[code]) return t(KNOWN[code]!);
  if (!code && isTransientError(error)) return t("agent-config.startLock.error.unreachable");
  const generic = t("agent-config.startLock.error.other");
  if (code) return withCode(t, generic, code);
  const detail = readIssue(error).detail.trim();
  return detail ? withCode(t, generic, shortError(detail)) : generic;
}

/**
 * A write on its way (`pending` = the value asked for), a failure the open panel has not shown away yet, and
 * `unknown`: the last write's outcome could not be read back (its warning is `error`; kept until a read succeeds).
 */
export interface StartLockWrite {
  pending?: boolean;
  error?: string;
  unknown?: boolean;
}

const NONE: StartLockWrite = {};
const writes = new Map<string, StartLockWrite>();
const panels = new Map<string, number>();
const listeners = new Set<() => void>();
const keyOf = (host: string, sessionId: string) => `${host}\u0000${sessionId}`;

function put(key: string, entry: StartLockWrite): void {
  if (entry.pending === undefined && entry.error === undefined && !entry.unknown) writes.delete(key);
  else writes.set(key, entry);
  for (const listener of listeners) listener();
}

/** The write of one agent's lock (none: `{}`). */
export function useStartLockWrite(host: string, sessionId: string): StartLockWrite {
  const key = keyOf(host, sessionId);
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => void listeners.delete(listener); }, () => writes.get(key) ?? NONE);
}

/** cutex's value as the store holds it (absent = off). */
export function liveStartLock(state: ReturnType<typeof useApp.getState>, host: string, sessionId: string): boolean {
  const sidebar = sidebarOf(state, host);
  const row = sidebar?.active.find((r) => r.cutexSessionId === sessionId) ?? sidebar?.retired.find((r) => r.cutexSessionId === sessionId);
  return row?.ownerStartLocked === true;
}

/**
 * A panel showing the switch: while one is open a failure shows under it; the last one to close forgets a shown
 * refusal (an unknown outcome stays). Opening one while the outcome is unknown reads the host again.
 */
export function openStartLockPanel(host: string, sessionId: string): () => void {
  const key = keyOf(host, sessionId);
  panels.set(key, (panels.get(key) ?? 0) + 1);
  if (writes.get(key)?.unknown) void recheck(host, sessionId);
  return () => {
    const left = (panels.get(key) ?? 1) - 1;
    if (left > 0) { panels.set(key, left); return; }
    panels.delete(key);
    const entry = writes.get(key);
    if (entry?.error !== undefined && !entry.unknown) put(key, { ...entry, error: undefined });
  };
}

/** An unknown outcome read again: once the host answers, the store takes its value and the warning goes. */
async function recheck(host: string, sessionId: string): Promise<void> {
  const key = keyOf(host, sessionId);
  const read = await readBack(host, sessionId);
  const entry = writes.get(key);
  if (read === undefined || !entry?.unknown || entry.pending !== undefined) return;
  useApp.getState().patchSessionResource(sessionId, host, { ownerStartLocked: read });
  put(key, {});
}

/** cutex's value read straight from the host (undefined: the read failed). */
async function readBack(host: string, sessionId: string): Promise<boolean | undefined> {
  try {
    const snapshot = await hostApi(host).sidebar();
    const row = [...snapshot.active, ...snapshot.retired].find((r: SessionResource) => r.cutexSessionId === sessionId);
    if (!row) return undefined;
    return row.ownerStartLocked === true;
  } catch {
    return undefined;
  }
}

/**
 * Sets the lock to `enabled` (no-op while a write for the agent is on its way). Resolves once the outcome is known
 * and shown; never rejects.
 */
export async function writeStartLock(host: string, sessionId: string, enabled: boolean, name: string, t: T = translate): Promise<void> {
  const key = keyOf(host, sessionId);
  if (writes.get(key)?.pending !== undefined) return;
  put(key, { pending: enabled });
  let failure: unknown = null;
  let answered: boolean | undefined;
  try {
    const result = (await useApp.getState().sessionAction(sessionId, OWNER_START_LOCK_METHOD, { enabled }, host)) as { ownerStartLocked?: unknown } | null | undefined;
    answered = typeof result?.ownerStartLocked === "boolean" ? result.ownerStartLocked : undefined;
  } catch (error) {
    failure = error;
  }
  // cutex decides: read it again whatever the answer was.
  const read = await readBack(host, sessionId);
  const actual = read ?? (failure === null ? answered : undefined);
  if (actual !== undefined) useApp.getState().patchSessionResource(sessionId, host, { ownerStartLocked: actual });
  const unknown = actual === undefined;
  const error = actual === enabled ? undefined
    : actual === undefined ? (failure === null || isTransientError(failure) ? t("agent-config.startLock.error.unconfirmed") : withCode(t, t("agent-config.startLock.error.unconfirmed"), errorCode(failure) ?? shortError(readIssue(failure).detail)))
    : failure !== null ? startLockErrorText(t, failure) : t("agent-config.startLock.error.other");
  if (error !== undefined && !panels.has(key)) {
    // No panel for it any more: a toast naming the agent, once, in the window the owner is in (not a notice of the
    // agent's conversation, which shows only there). An unknown outcome is still kept for the next panel.
    showShelfToast(t("agent-config.startLock.failedFor", { name, reason: error }));
    put(key, unknown ? { error, unknown } : {});
    return;
  }
  put(key, error === undefined ? {} : unknown ? { error, unknown } : { error });
}

/** Test seam: forget every write and panel. */
export function resetStartLockWrites(): void {
  writes.clear();
  panels.clear();
  for (const listener of listeners) listener();
}
