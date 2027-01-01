// 成员请示's data on this desktop: per project on its host, the open requests and all recent ones (each read carries the
// project's trial switch and current Director). Reads run again on the host's `cutex/projectMemberRequest/changed`
// ({projectId}: a cue only; records are read with this connection's rights), on `cutex/project/directorChanged` (the list
// names the current Director) and when the connection comes back. The switch write is revision-checked; its result is
// used at once and what is shown is read again before the switch can be changed again.
import { useEffect } from "react";
import { create } from "zustand";
import { bridge } from "../../bridge";
import { hostApi } from "../../lib/hostLists";
import { MEMBER_REQUEST_CHANGED_EVENT, type MemberRequest, type MemberRequestPage, type MemberRequestSettings } from "@cutex-desktop/cutex-client/memberRequests";
import type { JobResult } from "../../../../shared/ipc";
import { DIRECTOR_CHANGED_EVENT } from "../../lib/projectServices";

export type Filter = "pending" | "all";
/** A read: loading (no value yet), a value, or the host's refusal (its raw code kept; the earlier value stays). */
export type Read<T> = { status: "loading"; value?: T } | { status: "ok"; value: T } | { status: "error"; code: string; message: string; value?: T };
/** A list read: the first page and any pages loaded after it, merged. */
export interface ListValue extends Omit<MemberRequestPage, "items"> {
  items: MemberRequest[];
}

const pkey = (hostId: string, projectId: string) => `${hostId}\n${projectId}`;
const lkey = (hostId: string, projectId: string, filter: Filter) => `${pkey(hostId, projectId)}\n${filter}`;

interface Store {
  lists: Record<string, Read<ListValue>>;
}
export const useMemberRequestsStore = create<Store>(() => ({ lists: {} }));
const setList = (key: string, value: Read<ListValue>) => useMemberRequestsStore.setState((s) => ({ lists: { ...s.lists, [key]: value } }));

const failed = (e: unknown): JobResult<never> => ({ ok: false, code: "unreachable", message: e instanceof Error ? e.message : String(e) });
const run = async <T,>(call: () => Promise<JobResult<T>>): Promise<JobResult<T>> => {
  try {
    return await call();
  } catch (e) {
    return failed(e);
  }
};

/** The first page's reads: the latest wins; a newer one also drops any next page asked for from the older list. */
const listSeq = new Map<string, number>();
/** First-page reads still out (no next page is asked for meanwhile: its cursor would come from the list being replaced). */
const refreshing = new Map<string, number>();
const moreSeq = new Map<string, number>();
const loaded = new Set<string>();

/** Read a project's list (the first page) again; the latest read wins and a next page asked for before it is dropped. */
export async function loadList(hostId: string, projectId: string, filter: Filter): Promise<void> {
  watch();
  const key = lkey(hostId, projectId, filter);
  loaded.add(key);
  const prev = useMemberRequestsStore.getState().lists[key];
  if (!prev) setList(key, { status: "loading" });
  const mine = (listSeq.get(key) ?? 0) + 1;
  listSeq.set(key, mine);
  refreshing.set(key, (refreshing.get(key) ?? 0) + 1);
  try {
    const r = await run(() => hostApi(hostId).memberRequests(projectId, { state: filter }));
    if (listSeq.get(key) !== mine) return;
    setList(key, r.ok ? { status: "ok", value: r.value } : { status: "error", code: r.code, message: r.message, value: useMemberRequestsStore.getState().lists[key]?.value ?? prev?.value });
  } finally {
    refreshing.set(key, (refreshing.get(key) ?? 1) - 1);
  }
}

/** Whether the list is being read again (「加载更多」 waits for it). */
export const isRefreshing = (hostId: string, projectId: string, filter: Filter): boolean => (refreshing.get(lkey(hostId, projectId, filter)) ?? 0) > 0;

/**
 * The next page after what is shown (nextCursor), appended. Only onto the list it was asked from: a first-page read that
 * started meanwhile wins, and none is asked for while one is out.
 */
export async function loadMore(hostId: string, projectId: string, filter: Filter): Promise<boolean> {
  const key = lkey(hostId, projectId, filter);
  const cur = useMemberRequestsStore.getState().lists[key]?.value;
  if (!cur?.nextCursor || isRefreshing(hostId, projectId, filter)) return false;
  const list = listSeq.get(key) ?? 0;
  const mine = (moreSeq.get(key) ?? 0) + 1;
  moreSeq.set(key, mine);
  const r = await run(() => hostApi(hostId).memberRequests(projectId, { state: filter, cursor: cur.nextCursor }));
  if (moreSeq.get(key) !== mine || listSeq.get(key) !== list || useMemberRequestsStore.getState().lists[key]?.value !== cur) return false;
  if (!r.ok) { setList(key, { status: "error", code: r.code, message: r.message, value: cur }); return false; }
  const seen = new Set(cur.items.map((i) => i.requestId));
  const added = r.value.items.filter((i) => !seen.has(i.requestId));
  setList(key, { status: "ok", value: { ...cur, nextCursor: r.value.nextCursor, items: [...cur.items, ...added] } });
  return added.length > 0;
}

function refreshProject(hostId: string, projectId: string): Promise<void> {
  return Promise.all((["pending", "all"] as const).filter((f) => loaded.has(lkey(hostId, projectId, f))).map((f) => loadList(hostId, projectId, f))).then(() => {});
}

let unwatch: (() => void) | null = null;
function watch(): void {
  if (unwatch || typeof bridge.on !== "function") return;
  // A request changed, or the project's Director did (the list names the current one): read the shown lists again.
  unwatch = bridge.on("hostEvent", ({ hostId, envelope }) => {
    const method = envelope?.cutex?.method;
    if (method !== MEMBER_REQUEST_CHANGED_EVENT && method !== DIRECTOR_CHANGED_EVENT) return;
    const projectId = (envelope!.cutex!.params as { projectId?: unknown } | undefined)?.projectId;
    if (typeof projectId === "string") void refreshProject(hostId, projectId);
  });
}

/** A project's list, read when first shown (and again on the host's change cue). `on` false: nothing is read. */
export function useMemberRequests(hostId: string, projectId: string, filter: Filter, on = true): Read<ListValue> | undefined {
  const key = lkey(hostId, projectId, filter);
  useEffect(() => {
    if (on) void loadList(hostId, projectId, filter);
  }, [hostId, projectId, filter, on]);
  return useMemberRequestsStore((s) => s.lists[key]);
}

/** The project's trial switch as the latest read says (either list carries it). */
export function settingsOf(hostId: string, projectId: string): MemberRequestSettings | null {
  const s = useMemberRequestsStore.getState().lists;
  return s[lkey(hostId, projectId, "pending")]?.value?.settings ?? s[lkey(hostId, projectId, "all")]?.value?.settings ?? null;
}

/** The read settings, replaced by what the host now says (both lists of the project). */
function adoptSettings(hostId: string, projectId: string, settings: MemberRequestSettings): void {
  for (const filter of ["pending", "all"] as const) {
    const key = lkey(hostId, projectId, filter);
    const cur = useMemberRequestsStore.getState().lists[key];
    if (cur?.value) setList(key, { ...cur, value: { ...cur.value, settings } } as Read<ListValue>);
  }
}

/**
 * Turn the trial on / off (owner only on the host; revision-checked). A success's settings are used at once; either way
 * the lists are read again before this returns, so a second change uses the current revision.
 */
export async function setEnabled(hostId: string, projectId: string, enabled: boolean): Promise<JobResult<MemberRequestSettings>> {
  const current = settingsOf(hostId, projectId);
  if (!current) return { ok: false, code: "not_loaded", message: "not_loaded" };
  const r = await run(() => hostApi(hostId).setMemberRequestsEnabled(projectId, { enabled, expectedRevision: current.revision }));
  if (r.ok) adoptSettings(hostId, projectId, r.value);
  await refreshProject(hostId, projectId);
  return r;
}
