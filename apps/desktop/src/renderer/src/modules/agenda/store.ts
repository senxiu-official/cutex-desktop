// 项目议程's data on this desktop (contract docs/design/agenda-api.md v4): per project on its host — the switch
// (agenda-settings), the lists, an agenda's detail and history, and which agenda each delegation is filed under (one
// batched lookup per project, at most 100 per call: cards never read one by one). Reads run again on the host's
// `cutex/projectAgenda/changed` ({projectId, agendaId?, revision}: a cue only; records are read with this
// connection's rights). Write receipts carry only versions; what is shown is read again.
import { useEffect } from "react";
import { create } from "zustand";
import { bridge } from "../../bridge";
import { hostApi } from "../../lib/hostLists";
import { AGENDA_CHANGED_EVENT, AGENDA_LIMITS, readBindingConflict, type AgendaAction, type AgendaActionResult, type AgendaChoice, type AgendaDetail, type AgendaEvents, type AgendaList, type AgendaLookupItem, type AgendaSettings, type AgendaState } from "../../../../shared/agendas";
import type { JobResult } from "../../../../shared/ipc";

/** A read: loading (no value yet), a value, or the host's refusal (its raw code kept). */
export type Read<T> = { status: "loading"; value?: T } | { status: "ok"; value: T } | { status: "error"; code: string; message: string; value?: T };

export type ListFilter = AgendaState | "all";
const pkey = (hostId: string, projectId: string) => `${hostId}\n${projectId}`;
const lkey = (hostId: string, projectId: string, filter: ListFilter) => `${pkey(hostId, projectId)}\n${filter}`;
const akey = (hostId: string, projectId: string, agendaId: string) => `${pkey(hostId, projectId)}\n${agendaId}`;
const askKey = (hostId: string, askId: string) => `${hostId}\n${askId}`;

interface AgendaStore {
  settings: Record<string, Read<AgendaSettings>>;
  lists: Record<string, Read<AgendaList>>;
  details: Record<string, Read<AgendaDetail>>;
  /** An agenda's history (first page). */
  events: Record<string, Read<AgendaEvents>>;
  /** hostId + askId → its filing (agenda null: not filed), from the batched lookup. */
  filings: Record<string, Read<AgendaLookupItem>>;
}

export const useAgendaStore = create<AgendaStore>(() => ({ settings: {}, lists: {}, details: {}, events: {}, filings: {} }));

const set = <K extends keyof AgendaStore>(part: K, key: string, value: AgendaStore[K][string]) =>
  useAgendaStore.setState((s) => ({ [part]: { ...s[part], [key]: value } }) as Partial<AgendaStore>);

/** A result → a read; the earlier value stays under an error (the view keeps what it showed). */
function settle<T>(r: JobResult<T>, prev?: Read<T>): Read<T> {
  return r.ok ? { status: "ok", value: r.value } : { status: "error", code: r.code, message: r.message, value: prev?.value };
}
const failed = (e: unknown): JobResult<never> => ({ ok: false, code: "unreachable", message: e instanceof Error ? e.message : String(e) });
const run = async <T,>(call: () => Promise<JobResult<T>>): Promise<JobResult<T>> => { try { return await call(); } catch (e) { return failed(e); } };

// ── Reads ──

const seq = new Map<string, number>();
/** The latest read of `key` wins (a reload after a write can overlap an earlier one). */
async function latest<T>(key: string, call: () => Promise<JobResult<T>>, apply: (r: JobResult<T>) => void): Promise<void> {
  const mine = (seq.get(key) ?? 0) + 1;
  seq.set(key, mine);
  const r = await run(call);
  if (seq.get(key) === mine) apply(r);
}

export function loadSettings(hostId: string, projectId: string): Promise<void> {
  watch();
  const key = pkey(hostId, projectId);
  const prev = useAgendaStore.getState().settings[key];
  if (!prev) set("settings", key, { status: "loading" });
  return latest(`s:${key}`, () => hostApi(hostId).agendaSettings(projectId), (r) => set("settings", key, settle(r, useAgendaStore.getState().settings[key])));
}

export function loadList(hostId: string, projectId: string, filter: ListFilter = "open"): Promise<void> {
  watch();
  const key = lkey(hostId, projectId, filter);
  if (!useAgendaStore.getState().lists[key]) set("lists", key, { status: "loading" });
  return latest(`l:${key}`, () => hostApi(hostId).agendas(projectId, { state: filter, limit: AGENDA_LIMITS.pageMax }), (r) => {
    set("lists", key, settle(r, useAgendaStore.getState().lists[key]));
    if (r.ok && (r.value.projection !== "complete" || r.value.items.some((i) => i.projection !== "complete"))) recheck(hostId, projectId);
  });
}

/**
 * Counts that are still partial / catching up (only what the host verified so far) are read again until the host says
 * complete: the 「已核实」 mark then goes by itself, without waiting for a change event.
 */
export const RECHECK_MS = 20_000;
const rechecks = new Map<string, ReturnType<typeof setTimeout>>();
function recheck(hostId: string, projectId: string): void {
  const key = pkey(hostId, projectId);
  if (rechecks.has(key)) return;
  rechecks.set(key, setTimeout(() => { rechecks.delete(key); refreshProject(hostId, projectId); }, RECHECK_MS));
}

export function loadDetail(hostId: string, projectId: string, agendaId: string): Promise<void> {
  watch();
  const key = akey(hostId, projectId, agendaId);
  if (!useAgendaStore.getState().details[key]) set("details", key, { status: "loading" });
  return latest(`d:${key}`, () => hostApi(hostId).agenda(projectId, agendaId), (r) => set("details", key, settle(r, useAgendaStore.getState().details[key])));
}

export function loadEvents(hostId: string, projectId: string, agendaId: string): Promise<void> {
  watch();
  const key = akey(hostId, projectId, agendaId);
  if (!useAgendaStore.getState().events[key]) set("events", key, { status: "loading" });
  return latest(`e:${key}`, () => hostApi(hostId).agendaEvents(projectId, agendaId), (r) => set("events", key, settle(r, useAgendaStore.getState().events[key])));
}

/** The host's own name (askRefs on it carry it), from its agenda settings; read once when not known yet. */
async function hostNameOf(hostId: string, projectId: string): Promise<string | null> {
  const known = useAgendaStore.getState().settings[pkey(hostId, projectId)]?.value?.hostName;
  if (known) return known;
  await loadSettings(hostId, projectId);
  return useAgendaStore.getState().settings[pkey(hostId, projectId)]?.value?.hostName ?? null;
}

// ── Lookup: the cards of one project on one host read together. ──

const queued = new Map<string, Set<string>>();
let flushing: Promise<void> | null = null;

/** Queues `askId` (a delegation on this connection's host) for the next batched lookup of its project. */
export function lookupFiling(hostId: string, projectId: string, askId: string, force = false): void {
  watch();
  const key = askKey(hostId, askId);
  const known = useAgendaStore.getState().filings[key];
  if (known && !force) return;
  if (!known) set("filings", key, { status: "loading" });
  const p = pkey(hostId, projectId);
  const q = queued.get(p) ?? new Set<string>();
  q.add(askId);
  queued.set(p, q);
  flushing ??= Promise.resolve().then(flush);
}

async function flush(): Promise<void> {
  flushing = null;
  const batches = [...queued];
  queued.clear();
  await Promise.all(batches.map(async ([p, ids]) => {
    const [hostId, projectId] = p.split("\n") as [string, string];
    const askIds = [...ids];
    const hostName = await hostNameOf(hostId, projectId);
    for (let i = 0; i < askIds.length; i += AGENDA_LIMITS.lookupMax) {
      const part = askIds.slice(i, i + AGENDA_LIMITS.lookupMax);
      const r: JobResult<AgendaLookupItem[]> = hostName
        ? await run(() => hostApi(hostId).agendaLookup(projectId, part.map((askId) => ({ hostId: hostName, askId }))))
        : { ok: false, code: "host_name_unknown", message: "the host did not say its name" };
      useAgendaStore.setState((s) => {
        const filings = { ...s.filings };
        for (const askId of part) {
          const key = askKey(hostId, askId);
          const found = r.ok ? r.value.find((x) => x.askId === askId) : undefined;
          filings[key] = r.ok && found ? { status: "ok", value: found } : r.ok ? { status: "ok", value: { hostId: hostName ?? "", askId, agenda: null, source: "none", bindingRevision: 0 } } : { status: "error", code: r.code, message: r.message, value: s.filings[key]?.value };
        }
        return { filings };
      });
    }
  }));
}

// ── Writes ──

/**
 * One action (a fresh actionId per user action). A lost reply (unreachable) is sent once more with the same actionId
 * and body: the host answers with the first receipt.
 */
const REREAD_ON = new Set(["revision_conflict", "owner_reopen_required", "agenda_authority_changed", "not_found", "agenda_disabled"]);

export async function agendaAct(hostId: string, projectId: string, action: AgendaAction): Promise<JobResult<AgendaActionResult>> {
  let r = await run(() => hostApi(hostId).agendaAction(projectId, action));
  if (!r.ok && r.code === "unreachable") r = await run(() => hostApi(hostId).agendaAction(projectId, action));
  // Done, or refused because what was shown is out of date (a newer revision, the owner closed it, the actor's
  // authority changed): read the project again so the next attempt starts from the host's current state.
  if (r.ok || REREAD_ON.has(r.code)) refreshProject(hostId, projectId);
  return r;
}

/**
 * Files a delegation under `to` (null: takes it out of the agenda shown). Expects the filing shown; on a 409 whose
 * details say it is still where it was shown (only the revision moved, e.g. after an earlier detach), it is sent once
 * more with the host's revision. Anything else re-reads the filing and returns the refusal.
 */
export async function fileAsk(hostId: string, projectId: string, askId: string, to: string | null): Promise<JobResult<AgendaActionResult>> {
  const hostName = await hostNameOf(hostId, projectId);
  if (!hostName) return { ok: false, code: "host_name_unknown", message: "the host did not say its name" };
  const shown = useAgendaStore.getState().filings[askKey(hostId, askId)]?.value;
  const from = shown?.agenda?.agendaId ?? null;
  if (to === null && !from) return { ok: false, code: "not_filed", message: "not filed" };
  const askRef = { hostId: hostName, askId };
  const send = (revision: number) => agendaAct(hostId, projectId, to === null
    ? { op: "detach", actionId: newActionId(), agendaId: from!, askRef, expectedBindingRevision: revision }
    : { op: "attach", actionId: newActionId(), agendaId: to, askRef, expectedBindingRevision: revision });
  let r = await send(shown?.bindingRevision ?? 0);
  if (!r.ok && r.code === "revision_conflict") {
    const now = readBindingConflict(r.details);
    if (now && now.agendaId === from) r = await send(now.bindingRevision);
  }
  if (!r.ok) lookupFiling(hostId, projectId, askId, true);
  return r;
}

/** Undoes a filing change (its receipt: actionId and the binding revision it left). */
export function undoFiling(hostId: string, projectId: string, receipt: AgendaActionResult): Promise<JobResult<AgendaActionResult>> {
  return agendaAct(hostId, projectId, { op: "undo", actionId: newActionId(), undoActionId: receipt.actionId, expectedBindingRevision: receipt.bindingRevision ?? 0 });
}

export async function setChoice(hostId: string, projectId: string, choice: AgendaChoice): Promise<JobResult<AgendaSettings>> {
  const key = pkey(hostId, projectId);
  const now = useAgendaStore.getState().settings[key]?.value;
  const patch = { actionId: newActionId(), choice, expectedRevision: now?.revision ?? 0 };
  let r = await run(() => hostApi(hostId).setAgendaSettings(projectId, patch));
  if (!r.ok && r.code === "unreachable") r = await run(() => hostApi(hostId).setAgendaSettings(projectId, patch));
  if (r.ok) set("settings", key, { status: "ok", value: r.value });
  // A conflict or a lost reply: read the host's value again (render what the host returns).
  else void loadSettings(hostId, projectId);
  return r;
}

export const newActionId = (): string => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

// ── Change events ──

/** Re-reads what this desktop holds of one project (lists, open details and their history, filings). */
export function refreshProject(hostId: string, projectId: string, agendaId?: string | null): void {
  const s = useAgendaStore.getState();
  const p = pkey(hostId, projectId);
  for (const key of Object.keys(s.lists)) if (key.startsWith(`${p}\n`)) void loadList(hostId, projectId, key.slice(p.length + 1) as ListFilter);
  for (const key of Object.keys(s.details)) {
    if (!key.startsWith(`${p}\n`)) continue;
    const id = key.slice(p.length + 1);
    if (!agendaId || id === agendaId) { void loadDetail(hostId, projectId, id); if (s.events[key]) void loadEvents(hostId, projectId, id); }
  }
  // Filings are per delegation: a change elsewhere may move any of them; read the shown ones again.
  for (const key of Object.keys(s.filings)) {
    const [h, askId] = key.split("\n") as [string, string];
    if (h === hostId && s.filings[key]?.value !== undefined) lookupFiling(hostId, projectId, askId, true);
  }
}

let unwatch: (() => void) | null = null;
function watch(): void {
  if (unwatch || typeof bridge.on !== "function") return;
  unwatch = bridge.on("hostEvent", ({ hostId, envelope }) => {
    if (envelope?.cutex?.method !== AGENDA_CHANGED_EVENT) return;
    // {projectId, agendaId?, revision}: without an agendaId it may be the switch, the pin order or a filing.
    const params = (envelope.cutex.params ?? {}) as { projectId?: unknown; agendaId?: unknown };
    if (typeof params.projectId !== "string") return;
    if (typeof params.agendaId !== "string") void loadSettings(hostId, params.projectId);
    refreshProject(hostId, params.projectId, typeof params.agendaId === "string" ? params.agendaId : null);
  });
}

/**
 * Whether the project has 项目议程 on now (false while unknown; the first ask starts a read). For the 项目 page's tab
 * list (lib/projectTabsView setProjectTabVisibility): the 议程 tab exists only while the project has it on.
 */
export function agendaOnNow(hostId: string, projectId: string): boolean {
  const read = useAgendaStore.getState().settings[pkey(hostId, projectId)];
  if (!read) queueMicrotask(() => void loadSettings(hostId, projectId));
  return read?.value?.effectiveEnabled === true;
}

// ── Hooks ──

export function useAgendaSettings(hostId: string, projectId: string, enabled = true): Read<AgendaSettings> | undefined {
  const key = pkey(hostId, projectId);
  const read = useAgendaStore((s) => s.settings[key]);
  useEffect(() => { if (enabled) void loadSettings(hostId, projectId); }, [hostId, projectId, enabled]);
  return read;
}

/** The project has 项目议程 on (false while unknown: nothing mounts until the host says so). */
export function useAgendaOn(hostId: string, projectId: string, enabled = true): boolean {
  return useAgendaSettings(hostId, projectId, enabled && !!projectId)?.value?.effectiveEnabled === true;
}

export function useAgendaList(hostId: string, projectId: string, filter: ListFilter, enabled = true): Read<AgendaList> | undefined {
  const key = lkey(hostId, projectId, filter);
  const read = useAgendaStore((s) => s.lists[key]);
  useEffect(() => { if (enabled) void loadList(hostId, projectId, filter); }, [hostId, projectId, filter, enabled]);
  return read;
}

export function useAgendaDetail(hostId: string, projectId: string, agendaId: string | null): Read<AgendaDetail> | undefined {
  const key = agendaId ? akey(hostId, projectId, agendaId) : "";
  const read = useAgendaStore((s) => (key ? s.details[key] : undefined));
  useEffect(() => { if (agendaId) void loadDetail(hostId, projectId, agendaId); }, [hostId, projectId, agendaId]);
  return read;
}

export function useAgendaEvents(hostId: string, projectId: string, agendaId: string | null): Read<AgendaEvents> | undefined {
  const key = agendaId ? akey(hostId, projectId, agendaId) : "";
  const read = useAgendaStore((s) => (key ? s.events[key] : undefined));
  useEffect(() => { if (agendaId) void loadEvents(hostId, projectId, agendaId); }, [hostId, projectId, agendaId]);
  return read;
}

export function useFiling(hostId: string, projectId: string | null, askId: string, enabled: boolean): Read<AgendaLookupItem> | undefined {
  const read = useAgendaStore((s) => s.filings[askKey(hostId, askId)]);
  useEffect(() => { if (enabled && projectId && askId) lookupFiling(hostId, projectId, askId); }, [hostId, projectId, askId, enabled]);
  return read;
}

/** Test seam: forget everything (and the event subscription). */
export function resetAgendaStore(): void {
  unwatch?.();
  unwatch = null;
  queued.clear();
  flushing = null;
  seq.clear();
  for (const t of rechecks.values()) clearTimeout(t);
  rechecks.clear();
  useAgendaStore.setState({ settings: {}, lists: {}, details: {}, events: {}, filings: {} });
}

// ── Intent: a card or a delegation line opens the 议程 page on one agenda or on 新建 (read once by the page). ──

export type AgendaIntent = { kind: "new" } | { kind: "open"; agendaId: string };
let intent: { hostId: string; projectId: string; value: AgendaIntent } | null = null;
export function requestIntent(hostId: string, projectId: string, value: AgendaIntent): void {
  intent = { hostId, projectId, value };
}
export function takeIntent(hostId: string, projectId: string): AgendaIntent | null {
  if (!intent || intent.hostId !== hostId || intent.projectId !== projectId) return null;
  const v = intent.value;
  intent = null;
  return v;
}
