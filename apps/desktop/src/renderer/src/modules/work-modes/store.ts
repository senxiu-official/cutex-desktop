// 构筑's data on this desktop: per project on its host, the head and saved loadouts, the command history, single
// versions, and previews. The host decides everything; this only reads, sends intents and keeps what came back.
// - Reads run again on the host's `cutex/workModes/changed` cue ({scope, revision, seq}: a cue only, read with this
//   connection's rights), after every write, and on a conflict.
// - Every write carries the whole precondition captured when it was shown (fence.ts: never the latest head; none or a
//   partial one is refused before the bridge) and an action id made here. One write per project at a time: another is refused (`write_pending`) until the
//   first is answered. A reply that did not arrive (unreachable) leaves the write `uncertain` with what it was for: it
//   is replayed with the same action id and body — never with a new one — until the host answers (G §2: the host
//   returns the first receipt), and then finished as the original write would have been.
// - A conflict (revision / roster / Director changed) reads the project again; the caller keeps its draft.
import { useEffect } from "react";
import { create } from "zustand";
import { bridge } from "../../bridge";
import { hostApi } from "../../lib/hostLists";
import {
  WORK_MODES_CHANGED_EVENT, fenceBody, type Candidate, type Change, type Command, type Fence, type Head, type Policy, type PreviewResult, type Receipt,
  type Sample, type Saved, type WorkModesChangeResult, type WorkModesDetail, type WorkModesList,
} from "../../../../shared/workModes";
import type { JobResult } from "../../../../shared/ipc";
import { CONFLICT_CODES } from "./codes";
import { afterOwnWrite, fenceOf, sameFence } from "./fence";

/** A read: loading (no value yet), a value, or the host's refusal (its raw code kept; the earlier value stays). */
export type Read<T> = { status: "loading"; value?: T } | { status: "ok"; value: T } | { status: "error"; code: string; message: string; value?: T };
export interface HistoryValue { items: Receipt[]; nextBefore: number | null }
/** A write whose reply did not arrive: replay exactly this command; `intent` is what the page does once it is answered. */
export interface Uncertain { command: Command; at: number; intent?: unknown }
/** A write's options: the precondition captured when it was shown (fence.ts; never the latest head), and what it is for. */
export interface WriteOptions { fence: Fence; intent?: unknown }

const pkey = (hostId: string, projectId: string) => `${hostId}\n${projectId}`;

interface Store {
  lists: Record<string, Read<WorkModesList>>;
  histories: Record<string, Read<HistoryValue>>;
  details: Record<string, Read<WorkModesDetail>>;
  uncertain: Record<string, Uncertain>;
  /** Projects with a write waiting for its reply. */
  writing: Record<string, true>;
}
export const useWorkModesStore = create<Store>(() => ({ lists: {}, histories: {}, details: {}, uncertain: {}, writing: {} }));
const put = <K extends keyof Store>(field: K, key: string, value: Store[K][string] | undefined) =>
  useWorkModesStore.setState((s) => {
    const next = { ...s[field] } as Record<string, unknown>;
    if (value === undefined) delete next[key]; else next[key] = value;
    return { [field]: next } as Partial<Store>;
  });

const run = async <T,>(call: () => Promise<JobResult<T>>): Promise<JobResult<T>> => {
  try {
    return await call();
  } catch (e) {
    return { ok: false, code: "unreachable", message: e instanceof Error ? e.message : String(e) };
  }
};
const err = <T,>(r: Extract<JobResult<unknown>, { ok: false }>, value?: T): Read<T> => ({ status: "error", code: r.code, message: r.message, value });

/** A fresh action id (the host's text rules: ≤ 160 bytes, no control characters). */
export const newActionId = (): string => `desk-${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`}`;

export { fenceOf } from "./fence";

// ── Head and saved loadouts ──

const listSeq = new Map<string, number>();
const loaded = new Set<string>();

/** Read the project's head and the first page of saved loadouts; the latest read wins. */
export async function loadList(hostId: string, projectId: string): Promise<JobResult<WorkModesList>> {
  watch();
  const key = pkey(hostId, projectId);
  loaded.add(key);
  const prev = useWorkModesStore.getState().lists[key];
  if (!prev) put("lists", key, { status: "loading" });
  const mine = (listSeq.get(key) ?? 0) + 1;
  listSeq.set(key, mine);
  const r = await run(() => hostApi(hostId).workModesList(projectId));
  if (listSeq.get(key) === mine) put("lists", key, r.ok ? { status: "ok", value: r.value } : err(r, useWorkModesStore.getState().lists[key]?.value));
  return r;
}

/**
 * The next page of saved loadouts, appended (only onto the list it was asked from). A refused page leaves the list as it
 * was (the head is not made unknown by it) and is returned for the caller to say.
 */
export async function loadMoreModes(hostId: string, projectId: string): Promise<JobResult<unknown> | null> {
  const key = pkey(hostId, projectId);
  const cur = useWorkModesStore.getState().lists[key]?.value;
  if (!cur?.modes.nextCursor) return null;
  const seq = listSeq.get(key);
  const r = await run(() => hostApi(hostId).workModesList(projectId, { cursor: cur.modes.nextCursor }));
  if (listSeq.get(key) !== seq || useWorkModesStore.getState().lists[key]?.value !== cur) return null;
  if (!r.ok) return r;
  const seen = new Set(cur.modes.items.map((m) => m.id));
  put("lists", key, { status: "ok", value: { head: r.value.head, modes: { items: [...cur.modes.items, ...r.value.modes.items.filter((m) => !seen.has(m.id))], nextCursor: r.value.modes.nextCursor } } });
  return r;
}

/** The head and loadouts, read when first shown. `on` false: nothing is read (a host without the capability). */
export function useWorkModes(hostId: string, projectId: string, on = true): Read<WorkModesList> | undefined {
  const key = pkey(hostId, projectId);
  useEffect(() => {
    if (on) void loadList(hostId, projectId);
  }, [hostId, projectId, on]);
  return useWorkModesStore((s) => s.lists[key]);
}

export const headOf = (hostId: string, projectId: string): Head | null => useWorkModesStore.getState().lists[pkey(hostId, projectId)]?.value?.head ?? null;
/**
 * The head as last read successfully — after a write, the read that follows its answer (send awaits it). Null while the
 * latest read failed: the page then says only what the answer itself confirmed. What a page states as "now" after a
 * write comes from here, never from the answer's head (someone may have written between the answer and the read).
 */
export const confirmedHead = (hostId: string, projectId: string): Head | null => {
  const r = useWorkModesStore.getState().lists[pkey(hostId, projectId)];
  return r?.status === "ok" ? r.value.head : null;
};
/** The head as a hook (re-renders when it changes). */
export const useHead = (hostId: string, projectId: string): Head | null => useWorkModesStore((s) => s.lists[pkey(hostId, projectId)]?.value?.head ?? null);
export const savedOf = (hostId: string, projectId: string): Saved[] => useWorkModesStore.getState().lists[pkey(hostId, projectId)]?.value?.modes.items ?? [];

// ── History and versions ──

const historySeq = new Map<string, number>();

/** Receipts, newest first; `more` appends the page before the last one shown. */
export async function loadHistory(hostId: string, projectId: string, more = false): Promise<void> {
  const key = pkey(hostId, projectId);
  const cur = useWorkModesStore.getState().histories[key];
  if (more && cur?.value?.nextBefore == null) return;
  const mine = (historySeq.get(key) ?? 0) + 1;
  historySeq.set(key, mine);
  if (!cur) put("histories", key, { status: "loading" });
  const r = await run(() => hostApi(hostId).workModesHistory(projectId, more ? { before: cur!.value!.nextBefore } : {}));
  if (historySeq.get(key) !== mine) return;
  if (!r.ok) return put("histories", key, err(r, useWorkModesStore.getState().histories[key]?.value));
  const items = more && cur?.value ? [...cur.value.items, ...r.value.items.filter((i) => !cur.value!.items.some((c) => c.revision === i.revision))] : r.value.items;
  put("histories", key, { status: "ok", value: { items, nextBefore: r.value.nextBefore } });
}

export function useHistory(hostId: string, projectId: string, on = true): Read<HistoryValue> | undefined {
  const key = pkey(hostId, projectId);
  useEffect(() => {
    if (on) void loadHistory(hostId, projectId);
  }, [hostId, projectId, on]);
  return useWorkModesStore((s) => s.histories[key]);
}

/** One revision's receipt and command (immutable: read once, kept). */
export async function loadDetail(hostId: string, projectId: string, revision: number): Promise<JobResult<WorkModesDetail>> {
  const key = `${pkey(hostId, projectId)}\n${revision}`;
  const cur = useWorkModesStore.getState().details[key];
  if (cur?.status === "ok") return { ok: true, value: cur.value };
  if (!cur) put("details", key, { status: "loading" });
  const r = await run(() => hostApi(hostId).workModesDetail(projectId, revision));
  put("details", key, r.ok ? { status: "ok", value: r.value } : err(r));
  return r;
}

export function useDetail(hostId: string, projectId: string, revision: number | null): Read<WorkModesDetail> | undefined {
  const key = `${pkey(hostId, projectId)}\n${revision}`;
  useEffect(() => {
    if (revision !== null) void loadDetail(hostId, projectId, revision);
  }, [hostId, projectId, revision]);
  return useWorkModesStore((s) => (revision === null ? undefined : s.details[key]));
}

// ── Writes ──

/** Read what is shown again after a write or a conflict (head and loadouts; history when it was opened). */
async function refreshProject(hostId: string, projectId: string): Promise<void> {
  const key = pkey(hostId, projectId);
  await Promise.all([
    loaded.has(key) ? loadList(hostId, projectId) : Promise.resolve(),
    useWorkModesStore.getState().histories[key] ? loadHistory(hostId, projectId) : Promise.resolve(),
  ]);
}

async function send(hostId: string, projectId: string, command: Command, intent: unknown): Promise<JobResult<WorkModesChangeResult>> {
  const key = pkey(hostId, projectId);
  put("writing", key, true);
  let r: JobResult<WorkModesChangeResult>;
  try {
    r = await run(() => hostApi(hostId).workModesChange(projectId, command));
  } finally {
    put("writing", key, undefined);
  }
  if (!r.ok && r.code === "unreachable") {
    put("uncertain", key, { command, at: Date.now(), ...(intent === undefined ? {} : { intent }) });
    return r;
  }
  put("uncertain", key, undefined);
  if (r.ok) {
    const cur = useWorkModesStore.getState().lists[key]?.value;
    if (cur) put("lists", key, { status: "ok", value: { ...cur, head: r.value.head } });
  }
  // Success, conflict or refusal: show what the host now says before anything else is sent.
  if (r.ok || CONFLICT_CODES.has(r.code)) await refreshProject(hostId, projectId);
  return r;
}

/**
 * Save, activate or disable. Refused while another write of the project waits for its reply (`write_pending`) or an
 * earlier write's reply is still unknown (`uncertain_pending`: that one is replayed first, replayChange).
 */
export async function change(hostId: string, projectId: string, what: Change, opts: WriteOptions): Promise<JobResult<WorkModesChangeResult>> {
  const key = pkey(hostId, projectId);
  const state = useWorkModesStore.getState();
  if (state.writing[key]) return { ok: false, code: "write_pending", message: "another change of this project is waiting for its reply" };
  if (state.uncertain[key]) return { ok: false, code: "uncertain_pending", message: "an earlier change is not confirmed yet" };
  if (!headOf(hostId, projectId)) return { ok: false, code: "not_loaded", message: "not_loaded" };
  // Only the whole precondition it was shown with (fence.ts): a missing or partial one never reaches the bridge, and
  // nothing is filled in from the latest head.
  if (!fenceBody(opts?.fence)) return { ok: false, code: "fence_required", message: "a write carries the whole precondition it was shown with" };
  return send(hostId, projectId, { ...opts.fence, actionId: newActionId(), change: what }, opts.intent);
}

/** Send the unconfirmed write again: the same action id and body (the host answers the first receipt); with its intent. */
export async function replayChange(hostId: string, projectId: string): Promise<{ result: JobResult<WorkModesChangeResult>; intent: unknown } | null> {
  const key = pkey(hostId, projectId);
  const u = useWorkModesStore.getState().uncertain[key];
  if (!u || useWorkModesStore.getState().writing[key]) return null;
  return { result: await send(hostId, projectId, u.command, u.intent), intent: u.intent };
}

export const useUncertain = (hostId: string, projectId: string): Uncertain | undefined => useWorkModesStore((s) => s.uncertain[pkey(hostId, projectId)]);
export const useWriting = (hostId: string, projectId: string): boolean => useWorkModesStore((s) => !!s.writing[pkey(hostId, projectId)]);

export interface SaveAndActivate {
  saved: JobResult<WorkModesChangeResult>;
  activated: JobResult<WorkModesChangeResult> | null;
  /** The project changed between the save and the activation (someone else wrote): it stopped at the save. */
  moved: { from: Fence; to: Fence } | null;
}
/**
 * Save a draft fenced with `fence` (the head its effect was computed on), then activate the revision that save made,
 * fenced with the head that save alone leaves (afterOwnWrite). The save's own answer carries the latest head,
 * which may already include someone else's change, so neither it nor the read after it is trusted as the fence: when
 * either differs from what the save alone leaves, it stops at the save and says so — what is enabled must be what
 * was shown.
 */
export async function saveAndActivate(hostId: string, projectId: string, policy: Policy, opts: WriteOptions & { activateIntent?: (version: number, fence: Fence) => unknown }): Promise<SaveAndActivate> {
  const saved = await change(hostId, projectId, { save: policy }, { fence: opts.fence, intent: opts.intent });
  if (!saved.ok) return { saved, activated: null, moved: null };
  const expected = afterOwnWrite(opts.fence, saved.value.receipt);
  const now = headOf(hostId, projectId);
  for (const seen of [fenceOf(saved.value.head), ...(now ? [fenceOf(now)] : [])]) {
    if (!sameFence(seen, expected)) return { saved, activated: null, moved: { from: expected, to: seen } };
  }
  return { saved, activated: await change(hostId, projectId, { activate: { version: saved.value.receipt.revision } }, { fence: expected, intent: opts.activateIntent?.(saved.value.receipt.revision, expected) }), moved: null };
}

// ── Preview ──

/** Compute only (G §3): nothing is sent, started or reserved. Fenced with the latest head: its answer's head is what a write then captures. */
export async function preview(hostId: string, projectId: string, candidate: Candidate, samples: Sample[]): Promise<JobResult<PreviewResult>> {
  const head = headOf(hostId, projectId);
  if (!head) return { ok: false, code: "not_loaded", message: "not_loaded" };
  const r = await run(() => hostApi(hostId).workModesPreview(projectId, { ...fenceOf(head), candidate, samples }));
  if (!r.ok && CONFLICT_CODES.has(r.code)) await refreshProject(hostId, projectId);
  return r;
}

// ── Host cue ──

let unwatch: (() => void) | null = null;
function watch(): void {
  if (unwatch || typeof bridge.on !== "function") return;
  unwatch = bridge.on("hostEvent", ({ hostId, envelope }) => {
    if (envelope?.cutex?.method !== WORK_MODES_CHANGED_EVENT) return;
    const scope = (envelope.cutex.params as { scope?: { project?: unknown } } | undefined)?.scope;
    if (typeof scope?.project === "string") void refreshProject(hostId, scope.project);
  });
}
