// memory-revert-v1 decisions shared by the revert panel (modules/conversation/RevertMemory) and the memory page
// (components/projectMemory/MemoryVersions): which memories stay ticked, what to compare, whose name to show, and the toast's
// 撤销 of an undo or a delete. Kept out of the component files (Fast Refresh). Tested in test/memoryRevert.test.ts.
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { memoryActionOutcome, type MemoryActionOutcome, type MemoryItem, type MemoryPreview } from "../../../shared/memoryRevert";
import type { MessageKey } from "../i18n";
import { memoryActionCheckBlockedText, memoryActionLostText, memoryActionRefusedText, memoryActionText } from "./memoryRevertText";
import type { DesktopApi } from "../../../shared/ipc";
import type { MemorySide } from "../components/MemoryCompare";
import { sidebarOf, useApp } from "../store";
import type { NameOf } from "./memoryRevertText";

/** The ticked memories as the panel keeps them: per plan digest, so a new plan starts unticked again. */
export interface MemoryPick { digest: string | null; ids: ReadonlySet<string> }

/** The ticks still valid for `memory`: same digest, and only verified, selectable items. */
export function pickedMemoryIds(picked: MemoryPick, memory: MemoryPreview | null): Set<string> {
  if (!memory || picked.digest !== memory.planDigest) return new Set();
  return new Set([...picked.ids].filter((id) => memory.items.some((i) => i.id === id && i.selectable && i.source === "verified")));
}

/** Tick or untick one memory (a fresh pick on a new digest). */
export function toggleMemoryPick(picked: MemoryPick, memory: MemoryPreview | null, id: string): MemoryPick {
  const ids = pickedMemoryIds(picked, memory);
  if (ids.has(id)) ids.delete(id);
  else ids.add(id);
  return { digest: memory?.planDigest ?? null, ids };
}

/** The confirmRevert fields for the ticks (both or neither, as cutex requires). */
export function memoryConfirmFields(memory: MemoryPreview | null, ids: ReadonlySet<string>): { restoreMemoryIds?: string[]; memoryPlanDigest?: string } {
  return memory && ids.size ? { restoreMemoryIds: [...ids], memoryPlanDigest: memory.planDigest } : {};
}

/**
 * What to compare for an item, as [from, to]: with both versions linked, now (the current version's after) → after
 * restoring (the first version's before); with one, that version's own change; with none, nothing (cutex could not link
 * a version: only the evidence there is is shown).
 */
export function itemSides(item: Pick<MemoryItem, "currentVersionId" | "firstVersionId">): { from: MemorySide; to: MemorySide; restore: boolean } | null {
  if (item.firstVersionId && item.currentVersionId) return { from: { versionId: item.currentVersionId, side: "after" }, to: { versionId: item.firstVersionId, side: "before" }, restore: true };
  const one = item.currentVersionId ?? item.firstVersionId;
  return one ? { from: { versionId: one, side: "before" }, to: { versionId: one, side: "after" }, restore: false } : null;
}

/** Display names of the host's sessions (authors of memory writes); null when unknown here (the id is shown then). */
export function useNameOf(host: string): NameOf {
  const active = useApp((s) => sidebarOf(s, host)?.active);
  return (id) => active?.find((a) => a.cutexSessionId === id)?.displayName ?? null;
}

type VersionApi = Pick<DesktopApi, "projectMemoryVersions" | "projectMemoryVersionAction">;

/** `file`'s head version id now, or null (none recorded, or the read failed). */
export async function headVersionId(api: Pick<VersionApi, "projectMemoryVersions">, projectId: string, file: string): Promise<string | null> {
  try {
    return (await api.projectMemoryVersions(projectId, { file, limit: 1 })).items[0]?.versionId ?? null;
  } catch {
    return null;
  }
}

/**
 * The version a change just made, so the toast's 撤销 acts on that version and nothing else. `created`: the version id
 * cutex reported for this change (`createdVersionId`), used as is. `reported`: the host has memory-created-version-v1,
 * so a missing id means the change recorded no version: nothing is bound (no 撤销), never inferred. An older host doesn't
 * report it; then it is inferred:
 * cutex lists a memory's versions in the order it recorded them, newest first, one at a time under its write lock, and
 * `before` is the head the change was made on (an undo: the version undone, which cutex checked was the head; a delete:
 * the head read just before). The version recorded right after `before`, of the kind just made and recorded by the
 * owner's own action (`source` restore / management, never an outside change cutex observed), is this change's. When
 * that link can't be shown (another write came in between, the read failed), nothing is bound and no 撤销 is offered:
 * it never falls back to whatever is newest. At the click cutex still checks that the bound version is the head.
 */
export async function bindUndo(api: Pick<VersionApi, "projectMemoryVersions">, projectId: string, file: string, before: string | null, made: "restore" | "delete", created?: string | null, reported = false): Promise<string | null> {
  if (created) return created;
  if (reported || !before) return null;
  try {
    const [mine, prev] = (await api.projectMemoryVersions(projectId, { file, limit: 2 })).items;
    const own = made === "restore" ? mine?.source === "restore" : mine?.source === "management";
    return mine && prev && prev.versionId === before && mine.operation === made && mine.file === file && own ? mine.versionId : null;
  } catch {
    return null;
  }
}

// ---------- what a forget did to the text shown ----------

/** A memory of a host's project, as the page shows it in several places (rows, version lists, comparisons, snapshots). */
export interface ForgottenMemory { hostId: string; projectId: string; file: string }
/**
 * forgotten: cutex's receipt confirms it (the text is gone for good); hidden: a forget whose outcome is not settled yet
 * (the text is kept out of sight until it is); kept: no forget of it is unsettled any more and none happened (show and
 * reread it again); changed: a settled undo wrote a new version (reread its text and versions).
 */
export type ForgetChange = "forgotten" | "hidden" | "kept" | "changed";
const keyOfMemory = (m: ForgottenMemory) => `${m.hostId}\n${m.projectId}\n${m.file}`;
// Each memory's read generation: bumped by every change, so a read started before it is dropped when it lands.
const readEpochs = new Map<string, number>();
const forgetListeners = new Set<(m: ForgottenMemory, change: ForgetChange) => void>();
const holdListeners = new Set<() => void>();
/** Tells the page a memory changed (see ForgetChange). Whether its text is hidden follows its unsettled forgets. */
export function announceForgotten(m: ForgottenMemory, change: ForgetChange = "forgotten"): void {
  const key = keyOfMemory(m);
  readEpochs.set(key, (readEpochs.get(key) ?? 0) + 1);
  for (const l of [...forgetListeners]) l(m, change);
  for (const l of [...holdListeners]) l();
}
/** The read generation of a memory: take it before a read, compare after it (a change means drop the result). */
export const memoryReadEpoch = (m: ForgottenMemory): number => readEpochs.get(keyOfMemory(m)) ?? 0;
/**
 * A forget of this memory is not settled: keep its text out of sight and don't read it again. Counted per request
 * (memory revert review 94267e596): another request for the same memory settling never shows the text while one is
 * still unsettled.
 */
export const isMemoryHidden = (m: ForgottenMemory): boolean => {
  const key = keyOfMemory(m);
  for (const e of actionEntries.values()) if (e.state === "unsettled" && e.action === "forget" && keyOfMemory(e) === key) return true;
  return false;
};
/** Whether any undo / forget of this memory is not settled (its 重试 checks it first; a new one waits). */
export const hasUnsettledAction = (m: ForgottenMemory): boolean => {
  const key = keyOfMemory(m);
  for (const e of actionEntries.values()) if (e.state === "unsettled" && keyOfMemory(e) === key) return true;
  return false;
};
/** The memory's hold as a React value: whether its text is hidden, and its read generation (rerender on change). */
export function useMemoryHold(hostId: string, projectId: string, file: string): { hidden: boolean; epoch: number } {
  const m = { hostId, projectId, file };
  const snap = useSyncExternalStore((cb) => { holdListeners.add(cb); return () => { holdListeners.delete(cb); }; }, () => `${memoryReadEpoch(m)}:${isMemoryHidden(m) ? 1 : 0}`);
  const [epoch, hidden] = snap.split(":");
  return { hidden: hidden === "1", epoch: Number(epoch) };
}
/** Calls `onChange(file, change)` when a forget of a memory of this host's project changes anywhere on the page. */
export function useForgotten(hostId: string, projectId: string, onChange: (file: string, change: ForgetChange) => void): void {
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    const l = (m: ForgottenMemory, change: ForgetChange) => { if (m.hostId === hostId && m.projectId === projectId) latest.current(m.file, change); };
    forgetListeners.add(l);
    return () => { forgetListeners.delete(l); };
  }, [hostId, projectId]);
}

// ---------- undo / forget, and the ones not settled yet ----------

/** One undo / forget as sent: retried only with all of it the same (cutex replays the same actionId). */
export interface MemoryActionRequest { hostId: string; projectId: string; file: string; versionId: string; action: "undo" | "forget"; actionId: string }
/** An undo / forget kept for the owner on the project's memory page: not settled (重试), or failed with its reason. */
export interface MemoryActionEntry extends MemoryActionRequest { state: "unsettled" | "failed"; text: string }
const actionEntries = new Map<string, MemoryActionEntry>();
let actionsVersion = 0;
const actionListeners = new Set<() => void>();
const changedActions = () => { actionsVersion++; for (const l of [...actionListeners]) l(); };
/** Runs a change to the kept entries and tells the page when a memory's text became hidden or shown by it. */
function withHold(m: ForgottenMemory, change: () => void): void {
  const was = isMemoryHidden(m);
  change();
  changedActions();
  const now = isMemoryHidden(m);
  if (was !== now) announceForgotten(m, now ? "hidden" : "kept");
}
/** Keeps an undo / forget on the project's memory page (a retry that failed keeps its reason there). */
export function keepMemoryAction(req: MemoryActionRequest, state: MemoryActionEntry["state"], text: string): void {
  const { hostId, projectId, file, versionId, action, actionId } = req;
  withHold(req, () => actionEntries.set(actionId, { hostId, projectId, file, versionId, action, actionId, state, text }));
}
/** Drops every kept entry and hold (a fresh page state; tests). */
export function clearMemoryActions(): void {
  actionEntries.clear();
  changedActions();
  for (const l of [...holdListeners]) l();
}
/** Drops an entry: settled, or dismissed by the owner (a failure read). */
export function dismissMemoryAction(actionId: string): void {
  const e = actionEntries.get(actionId);
  if (e) withHold(e, () => actionEntries.delete(actionId));
}
/** Whether this request is kept as not settled (a send of it now is a 重试 of the same actionId). */
export const isUnsettledAction = (actionId: string): boolean => actionEntries.get(actionId)?.state === "unsettled";
/** The kept undo / forget operations of a host's project, oldest first. */
export function useMemoryActions(hostId: string, projectId: string): MemoryActionEntry[] {
  const version = useSyncExternalStore((cb) => { actionListeners.add(cb); return () => { actionListeners.delete(cb); }; }, () => actionsVersion);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the store's version is the dependency
  return useMemo(() => [...actionEntries.values()].filter((e) => e.hostId === hostId && e.projectId === projectId), [hostId, projectId, version]);
}

export type MemoryActionResult =
  | { kind: "done"; text: string; tone: "info" | "warn"; outcome: MemoryActionOutcome }
  | { kind: "failed"; text: string; code: string | null }
  | { kind: "unsettled"; text: string };

type Words = (key: MessageKey, vars?: Record<string, string | number>) => string;
/**
 * Sends one undo / forget (or retries one: same request, same actionId) and settles what the page shows: a written
 * change is done (a forget's text goes for good); a pending, unknown or unanswered one is kept on the project's memory
 * page with 重试 (it survives the row or list it came from; a forget's text stays hidden meanwhile); a failure is said
 * and a hidden forget's text comes back.
 */
export async function performMemoryAction(api: Pick<VersionApi, "projectMemoryVersionAction">, req: MemoryActionRequest, t: Words, errorText: (e: unknown) => string): Promise<MemoryActionResult> {
  const m = { hostId: req.hostId, projectId: req.projectId, file: req.file };
  const keep = (text: string) => keepMemoryAction(req, "unsettled", text);
  const settle = () => dismissMemoryAction(req.actionId);
  // A 重试 of a request kept as not settled: the first send may have run, so only a refusal that proves it did not
  // settles it (see retryRefusalSettles).
  const retrying = isUnsettledAction(req.actionId);
  let r: Awaited<ReturnType<VersionApi["projectMemoryVersionAction"]>>;
  try {
    r = await api.projectMemoryVersionAction(req.projectId, req.versionId, req.action, req.actionId);
  } catch (e) {
    const text = memoryActionLostText(t, req.action, req.file, errorText(e));
    keep(text);
    return { kind: "unsettled", text };
  }
  if (!r.ok) {
    if (retrying && !retryRefusalSettles(r.code)) {
      const text = memoryActionCheckBlockedText(t, req.action, req.file, r.code, r.message);
      keep(text);
      return { kind: "unsettled", text };
    }
    settle();
    return { kind: "failed", text: memoryActionRefusedText(t, req.action, req.file, r.code, r.message), code: r.code };
  }
  const outcome = memoryActionOutcome(r.receipt);
  const said = memoryActionText(t, req.action, req.file, outcome);
  if (said.done) {
    settle();
    // The text and versions shown of it are stale now: a forget's text goes for good, an undo's is reread.
    announceForgotten(m, req.action === "forget" ? "forgotten" : "changed");
    return { kind: "done", text: said.text, tone: said.tone === "warn" ? "warn" : "info", outcome };
  }
  if (said.retry) {
    keep(said.text);
    return { kind: "unsettled", text: said.text };
  }
  settle();
  return { kind: "failed", text: said.text, code: outcome.code };
}

/**
 * Refusals that prove a request kept as not settled never ran: the version checks cutex makes only after finding no
 * stored result for the same actionId (MEMORY-REVERT-V1 「Owner action replay」, cutex d00b9b06: an identical replay
 * reads its final receipt first; unable to tell, 503 memory_history_unavailable). Anything else on a 重试 says nothing
 * about the first send: the write protection of a rewind (fabf4c7d checked it before the replay), the history
 * unavailable, memory_action_conflict (the actionId is bound to another payload; not that this one never ran),
 * invalid_request, an unknown code. It stays not settled, its text hidden, 重试 offered with the reason; never resent
 * under a new actionId.
 */
const RETRY_SETTLING_REFUSALS = new Set(["memory_conflict", "memory_version_not_found", "memory_not_selectable", "memory_redacted"]);
export const retryRefusalSettles = (code: string): boolean => RETRY_SETTLING_REFUSALS.has(code);

/**
 * The toast's 撤销 of a bound change: undo exactly `versionId` (an actionId made here, kept with the request if the
 * result is not settled, so the memory page's 重试 can check it even after the row is gone). cutex refuses
 * (memory_conflict) when it is no longer the head: someone changed the memory since, and nothing is undone. Resolves
 * with what to say; throws what went wrong (the toast says 撤销失败 with it).
 */
export async function undoBound(api: Pick<VersionApi, "projectMemoryVersionAction">, req: Omit<MemoryActionRequest, "action" | "actionId">, t: Words, errorText: (e: unknown) => string): Promise<string> {
  const r = await performMemoryAction(api, { ...req, action: "undo", actionId: crypto.randomUUID() }, t, errorText);
  if (r.kind === "done") return r.text;
  if (r.kind === "unsettled") return t("memoryRevert.unsettled.toast");
  throw new Error(r.code === "memory_conflict" ? t("memoryRevert.undoStale") : r.text);
}
