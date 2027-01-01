// 主人变量's data on this desktop: per host, the whole store as cutex answers it (GET when a view is first shown and each
// time one is entered again; the contract's first version has no change cue). Every write carries the revision last read
// and answers with the whole store. A reply (read or write) older than the revision shown is never taken back in, and a
// host whose connection is replaced (onHostReset), that stops advertising the capability (an older cutex, another
// identity) or refuses this connection drops everything held for it: values, reminders, shared reads; replies sent before
// are ignored (per-host epoch, as lib/profileScope). A stale revision (`owner_variable_revision_conflict`) reads the store
// again and says so; only an undo is tried once more, and only after that read succeeded on the same connection and the
// record it undoes is still the one it wrote. Per agent, the reminders queued for it (GET …/notices), merged with the
// host's `cutex/ownerVariable/notice` cue by id, also while the first read is out.
import { useEffect } from "react";
import { create } from "zustand";
import { bridge } from "../../bridge";
import { hostApi } from "../../lib/hostLists";
import { onHostReset } from "../../lib/hostSwitch";
import { featuresOf, useApp } from "../../store";
import {
  OWNER_VARIABLE_NOTICE_EVENT, OWNER_VARIABLES_FEATURE, readOwnerVariableNotice, sameOwnerVariableScope,
  type OwnerVariableDefine, type OwnerVariableEdit, type OwnerVariableNotice, type OwnerVariableRecord, type OwnerVariableScope, type OwnerVariablesView, type OwnerVariableWrite,
} from "@cutex-desktop/cutex-client/ownerVariables";
import type { JobResult } from "../../../../shared/ipc";
import { restoreWrite } from "./model";

/** A read: loading (no value yet), a value, or the host's refusal (its raw code kept; the earlier value stays unless the
 *  refusal says this connection may not see the store). */
export type Read<T> = { status: "loading"; value?: T } | { status: "ok"; value: T } | { status: "error"; code: string; message: string; value?: T };

export const CONFLICT = "owner_variable_revision_conflict";
/** Desktop-side: an undo whose record was changed since (another device, another write here); nothing was sent. */
export const CHANGED_SINCE = "owner_variable_changed_since";
/** Desktop-side: the host's connection was replaced while the request was out; its reply is not used. */
export const HOST_RESET = "host_reset";
/** Desktop-side: a stale revision whose read-again failed (message: that read's code); the store shown may be old. */
export const CONFLICT_UNREAD = "owner_variable_conflict_unread";
/** Refusals meaning this connection may not see the store: what was read before is not shown any more. */
const DENIED = new Set(["forbidden", "permission_denied", "owner_local_only", "owner_person_local_only", "device_scope_denied", "unsupported_operation"]);

const nkey = (hostId: string, sessionId: string) => `${hostId}\n${sessionId}`;

interface Store {
  views: Record<string, Read<OwnerVariablesView>>;
  notices: Record<string, Read<OwnerVariableNotice[]>>;
}
export const useOwnerVariablesStore = create<Store>(() => ({ views: {}, notices: {} }));
const setView = (hostId: string, value: Read<OwnerVariablesView>) => useOwnerVariablesStore.setState((s) => ({ views: { ...s.views, [hostId]: value } }));
const setNotices = (key: string, value: Read<OwnerVariableNotice[]>) => useOwnerVariablesStore.setState((s) => ({ notices: { ...s.notices, [key]: value } }));
const viewOf = (hostId: string) => useOwnerVariablesStore.getState().views[hostId]?.value;

const run = async <T,>(call: () => Promise<JobResult<T>>): Promise<JobResult<T>> => {
  try {
    return await call();
  } catch (e) {
    return { ok: false, code: "unreachable", message: e instanceof Error ? e.message : String(e) };
  }
};

// ── per-host lifetime ──

const epochs = new Map<string, number>();
const epochOf = (hostId: string) => epochs.get(hostId) ?? 0;
/** The host advertises the capability on this connection (owner only: shared/users OWNER_ONLY_CAPABILITIES). */
export const ownerVariablesOnHost = (hostId: string): boolean => featuresOf(useApp.getState(), hostId).has(OWNER_VARIABLES_FEATURE);

const cachedHosts = new Set<string>();
let stopWatching: (() => void) | undefined;
function trackHost(hostId: string): void {
  cachedHosts.add(hostId);
  stopWatching ??= useApp.subscribe((s, old) => {
    if (s.features === old.features && s.byHost === old.byHost && s.hosts === old.hosts) return;
    for (const h of [...cachedHosts]) if (!ownerVariablesOnHost(h)) dropOwnerVariablesHost(h);
  });
}

/** Forget everything held for a host; replies to requests sent before are ignored. */
export function dropOwnerVariablesHost(hostId: string): void {
  cachedHosts.delete(hostId);
  epochs.set(hostId, epochOf(hostId) + 1);
  for (const k of [...lastRead.keys()]) if (k === hostId || k.startsWith(`notices:${hostId}\n`)) lastRead.delete(k);
  const { views, notices } = useOwnerVariablesStore.getState();
  if (!(hostId in views) && !Object.keys(notices).some((k) => k.startsWith(`${hostId}\n`))) return;
  const { [hostId]: _gone, ...rest } = views;
  useOwnerVariablesStore.setState({ views: rest, notices: Object.fromEntries(Object.entries(notices).filter(([k]) => !k.startsWith(`${hostId}\n`))) });
}
onHostReset(dropOwnerVariablesHost);

/**
 * A refusal saying this connection may not see the store (a read, a write or a reminder read): as a reset — every
 * value, reminder and shared read for the host goes and replies to requests out now are ignored — but the refusal
 * stays shown with its code (and 重试).
 */
function deny(hostId: string, r: { code: string; message: string }): void {
  dropOwnerVariablesHost(hostId);
  trackHost(hostId);
  setView(hostId, { status: "error", code: r.code, message: r.message });
}
const denied = (r: JobResult<unknown>): boolean => !r.ok && DENIED.has(r.code);

/** The host's current epoch: an undo made under one does nothing under the next (HOST_RESET). */
export const ownerVariablesEpoch = (hostId: string): number => epochOf(hostId);

/** Several views mounting together (the button, its list, each turn's reminders) read once: a read started this
 *  recently is not started again. */
const SHARED_MS = 2000;
const lastRead = new Map<string, number>();
const fresh = (key: string): boolean => {
  const at = lastRead.get(key);
  if (at !== undefined && Date.now() - at < SHARED_MS) return true;
  lastRead.set(key, Date.now());
  return false;
};

// ── the store ──

/** Take in a store unless a newer revision is shown already (a late read or write reply never steps back). */
function accept(hostId: string, value: OwnerVariablesView): void {
  const shown = viewOf(hostId);
  if (shown && value.revision < shown.revision) return;
  setView(hostId, { status: "ok", value });
}

const readSeq = new Map<string, number>();
const reset = (): JobResult<never> => ({ ok: false, code: HOST_RESET, message: HOST_RESET });

/** Read the host's store again. Answers what the read gave (a reply from before a reset: HOST_RESET). */
export async function loadOwnerVariables(hostId: string): Promise<JobResult<OwnerVariablesView>> {
  if (!ownerVariablesOnHost(hostId)) {
    dropOwnerVariablesHost(hostId);
    return { ok: false, code: "unsupported_operation", message: "unsupported_operation" };
  }
  trackHost(hostId);
  if (!useOwnerVariablesStore.getState().views[hostId]) setView(hostId, { status: "loading" });
  const mine = (readSeq.get(hostId) ?? 0) + 1;
  readSeq.set(hostId, mine);
  const epoch = epochOf(hostId);
  const r = await run(() => hostApi(hostId).ownerVariables());
  if (epochOf(hostId) !== epoch || !ownerVariablesOnHost(hostId)) return reset();
  if (r.ok) accept(hostId, r.value);
  else if (denied(r)) deny(hostId, r);
  else if (readSeq.get(hostId) === mine) setView(hostId, { status: "error", code: r.code, message: r.message, value: viewOf(hostId) });
  return r;
}

/** The host's store, read when a view using it is shown (each mount reads it again). `on` false: nothing is read. */
export function useOwnerVariables(hostId: string, on = true): Read<OwnerVariablesView> | undefined {
  useEffect(() => {
    if (on && !fresh(hostId)) void loadOwnerVariables(hostId);
  }, [hostId, on]);
  return useOwnerVariablesStore((s) => s.views[hostId]);
}

/** Read again now (a 重试 after a failed read). */
export function retryOwnerVariables(hostId: string): void {
  lastRead.delete(hostId);
  void loadOwnerVariables(hostId);
}

/**
 * One write with the revision of the store shown. `check` may refuse it first against that store (nothing is sent). A
 * success's store is taken in unless a newer one is shown; a stale revision reads the store again (`reload`).
 */
async function write(hostId: string, call: (view: OwnerVariablesView) => Promise<JobResult<OwnerVariablesView>>, opts: { reload?: boolean; check?: (view: OwnerVariablesView) => JobResult<never> | null } = {}): Promise<JobResult<OwnerVariablesView>> {
  const current = viewOf(hostId);
  if (!current) return { ok: false, code: "not_loaded", message: "not_loaded" };
  const refused = opts.check?.(current);
  if (refused) return refused;
  const epoch = epochOf(hostId);
  const r = await run(() => call(current));
  // A reply from before a reset (or a refusal since) is not used, a stale revision included: no retry on another connection.
  if (epochOf(hostId) !== epoch) return reset();
  if (r.ok) accept(hostId, r.value);
  else if (denied(r)) deny(hostId, r);
  else if (r.code === CONFLICT && opts.reload !== false) {
    const read = await loadOwnerVariables(hostId);
    if (!read.ok) return { ok: false, code: CONFLICT_UNREAD, message: read.code };
  }
  return r;
}

export const setOwnerVariablesEnabled = (hostId: string, enabled: boolean, projectId?: string) =>
  write(hostId, (v) => hostApi(hostId).ownerVariablesSettings(projectId === undefined ? { expectedRevision: v.revision, enabled } : { expectedRevision: v.revision, enabled, projectId }));

export const defineOwnerVariable = (hostId: string, def: Omit<OwnerVariableDefine, "expectedRevision">) =>
  write(hostId, (v) => hostApi(hostId).ownerVariableDefine({ ...def, expectedRevision: v.revision }));

/** Edit only the fields the owner changed (the editor works out which against what it opened with). */
export const editOwnerVariable = (hostId: string, key: string, edit: Omit<OwnerVariableEdit, "expectedRevision">) =>
  write(hostId, (v) => hostApi(hostId).ownerVariableEdit(key, { ...edit, expectedRevision: v.revision }));

/** Delete a variable; the answer's revision undoes it (restoreOwnerVariable). */
export const deleteOwnerVariable = (hostId: string, key: string) =>
  write(hostId, (v) => hostApi(hostId).ownerVariableDelete(key, v.revision));

/**
 * Undo a deletion, with the revision shown (the deletion's own when nothing came after). Another device wrote meanwhile:
 * the store is read again and, only when that read succeeded on the same connection, it is tried once more with the
 * same deletedRevision; a failed read answers with its own code (never a second try with the old revision).
 */
export async function restoreOwnerVariable(hostId: string, key: string, deletedRevision: number, epoch = epochOf(hostId)): Promise<JobResult<OwnerVariablesView>> {
  if (epochOf(hostId) !== epoch) return reset();
  const call = (v: OwnerVariablesView) => hostApi(hostId).ownerVariableRestore(key, { expectedRevision: v.revision, deletedRevision });
  const first = await write(hostId, call, { reload: false });
  if (first.ok || first.code !== CONFLICT) return first;
  const read = await loadOwnerVariables(hostId);
  if (!read.ok) return read;
  if (epochOf(hostId) !== epoch) return reset();
  return write(hostId, call);
}

export type WriteBody = OwnerVariableWrite extends infer W ? (W extends unknown ? Omit<W, "expectedRevision"> : never) : never;

const recordAt = (view: OwnerVariablesView | undefined, key: string, scope: OwnerVariableScope): OwnerVariableRecord | null =>
  view?.values.find((r) => r.key === key && sameOwnerVariableScope(r.scope, scope)) ?? null;
/** The same record: both absent, or the same revision of it. */
const sameRecord = (a: OwnerVariableRecord | null, b: OwnerVariableRecord | null) => (a === null || b === null ? a === b : a.revision === b.revision);

/** Set / clear / inherit at one scope (no undo). */
export const writeOwnerVariable = (hostId: string, w: WriteBody) =>
  write(hostId, (v) => hostApi(hostId).ownerVariableWrite({ ...w, expectedRevision: v.revision } as OwnerVariableWrite));

/**
 * What a guarded write expects when it is sent: that scope's record (absent: null) passes or not; `view` the whole store
 * then (the editor also checks where an inherited value comes from, review 2026-12-18 r3 P2).
 */
export type RecordGuard = (record: OwnerVariableRecord | null, view: OwnerVariablesView) => boolean;
/** The guard for "still exactly this record" (both absent, or the same revision). */
export const isRecord = (expect: OwnerVariableRecord | null): RecordGuard => (r) => sameRecord(r, expect);

/**
 * A write at one scope only while that scope's record passes `guard`, checked against the store each time it is sent
 * (CHANGED_SINCE, nothing sent, when it does not). A stale store revision reads the store again and, on a good read on
 * the same connection, checks and tries once more. Answers the record it replaced (for an undo).
 */
async function checkedWrite(hostId: string, body: WriteBody, guard: RecordGuard, epoch = epochOf(hostId)): Promise<{ result: JobResult<OwnerVariablesView>; before: OwnerVariableRecord | null }> {
  let before: OwnerVariableRecord | null = null;
  const check = (v: OwnerVariablesView) => {
    before = recordAt(v, body.key, body.scope);
    return guard(before, v) ? null : { ok: false as const, code: CHANGED_SINCE, message: CHANGED_SINCE };
  };
  const send = (v: OwnerVariablesView) => hostApi(hostId).ownerVariableWrite({ ...body, expectedRevision: v.revision } as OwnerVariableWrite);
  if (epochOf(hostId) !== epoch) return { result: reset(), before };
  const first = await write(hostId, send, { reload: false, check });
  if (first.ok || first.code !== CONFLICT) return { result: first, before };
  const read = await loadOwnerVariables(hostId);
  if (!read.ok) return { result: read, before };
  if (epochOf(hostId) !== epoch) return { result: reset(), before };
  return { result: await write(hostId, send, { check }), before };
}

/**
 * A write with its undo: the undo puts the scope back as it was before, and only while the scope still holds the record
 * this write made (another device's change since stops it: CHANGED_SINCE, nothing sent).
 */
export async function writeWithUndo(hostId: string, body: WriteBody, guard?: RecordGuard): Promise<{ result: JobResult<OwnerVariablesView>; undo?: () => Promise<JobResult<OwnerVariablesView>> }> {
  const epoch = epochOf(hostId);
  let before = recordAt(viewOf(hostId), body.key, body.scope);
  let result: JobResult<OwnerVariablesView>;
  if (guard) ({ result, before } = await checkedWrite(hostId, body, guard, epoch));
  else result = await writeOwnerVariable(hostId, body);
  if (!result.ok) return { result };
  const after = recordAt(result.value, body.key, body.scope);
  // Bound to this connection: after a reset (or a refusal) the undo does nothing.
  return { result, undo: async () => (await checkedWrite(hostId, restoreWrite(body.key, body.scope, before, Date.now()), isRecord(after), epoch)).result };
}

// ── reminders queued for one agent ──

const noticeSeq = new Map<string, number>();

export async function loadNotices(hostId: string, sessionId: string): Promise<void> {
  if (!ownerVariablesOnHost(hostId)) return;
  watch();
  trackHost(hostId);
  const key = nkey(hostId, sessionId);
  if (!useOwnerVariablesStore.getState().notices[key]) setNotices(key, { status: "loading" });
  const mine = (noticeSeq.get(key) ?? 0) + 1;
  noticeSeq.set(key, mine);
  const epoch = epochOf(hostId);
  const r = await run(() => hostApi(hostId).ownerVariableNotices(sessionId));
  if (noticeSeq.get(key) !== mine || epochOf(hostId) !== epoch) return;
  if (!r.ok && DENIED.has(r.code)) {
    deny(hostId, r);
    return setNotices(key, { status: "error", code: r.code, message: r.message });
  }
  const cur = useOwnerVariablesStore.getState().notices[key]?.value;
  // A cue that came while this read was out stays (merged by id).
  setNotices(key, r.ok ? { status: "ok", value: merge(r.value.items, cur ?? []) } : { status: "error", code: r.code, message: r.message, value: cur });
}

/** Read one agent's reminders again now (重试). */
export function retryNotices(hostId: string, sessionId: string): void {
  lastRead.delete("notices:" + nkey(hostId, sessionId));
  void loadNotices(hostId, sessionId);
}

/** Newest first, one per id. */
function merge(a: readonly OwnerVariableNotice[], b: readonly OwnerVariableNotice[]): OwnerVariableNotice[] {
  const byId = new Map<string, OwnerVariableNotice>();
  for (const n of [...a, ...b]) if (!byId.has(n.id)) byId.set(n.id, n);
  return [...byId.values()].sort((x, y) => y.at.localeCompare(x.at));
}

let unwatch: (() => void) | null = null;
function watch(): void {
  if (unwatch || typeof bridge.on !== "function") return;
  unwatch = bridge.on("hostEvent", ({ hostId, envelope }) => {
    if (envelope?.cutex?.method !== OWNER_VARIABLE_NOTICE_EVENT || !ownerVariablesOnHost(hostId)) return;
    const notice = readOwnerVariableNotice(envelope.cutex.params);
    if (!notice) return;
    const key = nkey(hostId, notice.sessionId);
    const cur = useOwnerVariablesStore.getState().notices[key];
    // Only an agent whose reminders are shown or being read (the read merges it in); another reads them when it is.
    if (cur) setNotices(key, { ...cur, value: merge([notice], cur.value ?? []) } as Read<OwnerVariableNotice[]>);
  });
}

/** One agent's queued reminders, read when shown. */
export function useOwnerVariableNotices(hostId: string, sessionId: string, on = true): Read<OwnerVariableNotice[]> | undefined {
  useEffect(() => {
    if (on && !fresh("notices:" + nkey(hostId, sessionId))) void loadNotices(hostId, sessionId);
  }, [hostId, sessionId, on]);
  return useOwnerVariablesStore((s) => s.notices[nkey(hostId, sessionId)]);
}
