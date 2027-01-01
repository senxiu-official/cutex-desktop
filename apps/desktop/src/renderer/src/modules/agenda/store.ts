// 项目议程's data on this desktop (contract docs/design/agenda-api.md v4): per project on its host — the switch
// (agenda-settings), the lists, an agenda's detail and history, and which agenda each delegation is filed under (one
// batched lookup per project, at most 100 per call: cards never read one by one). Reads run again on the host's
// `cutex/projectAgenda/changed` ({projectId, agendaId?, revision}: a cue only; records are read with this
// connection's rights). Write receipts carry only versions (a pin receipt also the whole pin order, shown at once);
// what is shown is read again.
import { useEffect } from "react";
import { create } from "zustand";
import { bridge } from "../../bridge";
import { hostApi } from "../../lib/hostLists";
import { ARTIFACT_PUBLISHED_EVENT, ARTIFACT_UPDATED_EVENT } from "../../../../shared/artifactStore";
import { AGENDA_CHANGED_EVENT, AGENDA_LIMITS, readBindingConflict, type AgendaAction, type AgendaActionResult, type AgendaChoice, type AgendaDetail, type AgendaEvents, type AgendaList, type AgendaLookupItem, type AgendaSettings, type AgendaState } from "../../../../shared/agendas";
import type { JobResult } from "../../../../shared/ipc";
import { withPinned } from "./model";

/** A read: loading (no value yet), a value, or the host's refusal (its raw code kept). */
export type Read<T> = { status: "loading"; value?: T } | { status: "ok"; value: T } | { status: "error"; code: string; message: string; value?: T };

export type ListFilter = AgendaState | "all";
const pkey = (hostId: string, projectId: string) => `${hostId}\n${projectId}`;
const lkey = (hostId: string, projectId: string, filter: ListFilter) => `${pkey(hostId, projectId)}\n${filter}`;
const akey = (hostId: string, projectId: string, agendaId: string) => `${pkey(hostId, projectId)}\n${agendaId}`;
const askKey = (hostId: string, projectId: string, askId: string) => `${pkey(hostId, projectId)}\n${askId}`;

interface AgendaStore {
  settings: Record<string, Read<AgendaSettings>>;
  lists: Record<string, Read<AgendaList>>;
  details: Record<string, Read<AgendaDetail>>;
  /** An agenda's history (first page). */
  events: Record<string, Read<AgendaEvents>>;
  /** Host + project + ask → its filing. A missing row means unfiled only in the project queried. */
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

// Only mounted views follow project changes. A second consumer shares the first one's read.
// The first subscriber after a gap always reads again, including when a cached value exists.
interface View { count: number; read: () => void; agendaId?: string }
const views = new Map<string, Map<string, View>>();
function observe(project: string, key: string, read: () => void, agendaId?: string): () => void {
  const active = views.get(project) ?? new Map<string, View>();
  views.set(project, active);
  const view = active.get(key) ?? { count: 0, read, agendaId };
  active.set(key, view);
  if (++view.count === 1) read();
  return () => {
    if (--view.count || views.get(project) !== active) return;
    active.delete(key);
    if (!active.size) views.delete(project);
    cancelRecheck(key);
  };
}

// A cue during a read invalidates that reply. Combine further cues into one trailing read.
// Settings are also requested by every delegation row and tab visibility check, which can join.
interface Flight { again: boolean; done: Promise<void> }
const flights = new Map<string, Flight>();
function latest<T>(key: string, call: () => Promise<JobResult<T>>, apply: (r: JobResult<T>) => void, refresh = true): Promise<void> {
  const current = flights.get(key);
  if (current) {
    if (refresh) current.again = true;
    return current.done;
  }
  const flight: Flight = { again: false, done: Promise.resolve().then(async () => {
    while (flights.get(key) === flight) {
      flight.again = false;
      const r = await run(call);
      if (flights.get(key) !== flight) return;
      if (flight.again) continue;
      flights.delete(key);
      apply(r);
    }
  }) };
  flights.set(key, flight);
  return flight.done;
}

export function loadSettings(hostId: string, projectId: string, refresh = false): Promise<void> {
  watch();
  const key = pkey(hostId, projectId);
  const prev = useAgendaStore.getState().settings[key];
  if (!prev) set("settings", key, { status: "loading" });
  return latest(`s:${key}`, () => hostApi(hostId).agendaSettings(projectId), (r) => set("settings", key, settle(r, useAgendaStore.getState().settings[key])), refresh);
}

export function loadList(hostId: string, projectId: string, filter: ListFilter = "open"): Promise<void> {
  watch();
  const key = lkey(hostId, projectId, filter);
  if (!useAgendaStore.getState().lists[key]) set("lists", key, { status: "loading" });
  return latest(`l:${key}`, () => hostApi(hostId).agendas(projectId, { state: filter, limit: AGENDA_LIMITS.pageMax }), (r) => {
    if (r.ok) { pinGrant.set(pkey(hostId, projectId), r.value.allowedActions.includes("setPinOrder")); notePinRevision(pkey(hostId, projectId), r.value.orderRevision); }
    set("lists", key, settle(r.ok ? { ...r, value: { ...r.value, items: withPinned(r.value.items, r.value.pinned) } } : r, useAgendaStore.getState().lists[key]));
    const view = `l:${key}`;
    recheck(pkey(hostId, projectId), view, r.ok && (r.value.projection !== "complete" || r.value.items.some((i) => i.projection !== "complete")));
  });
}

/**
 * Counts that are still partial / catching up (only what the host verified so far) are read again until the host says
 * complete: the 「已核实」 mark then goes by itself, without waiting for a change event.
 */
export const RECHECK_MS = 20_000;
const rechecks = new Map<string, ReturnType<typeof setTimeout>>();
function cancelRecheck(key: string): void {
  clearTimeout(rechecks.get(key));
  rechecks.delete(key);
}
function recheck(project: string, key: string, partial: boolean): void {
  cancelRecheck(key);
  if (!partial || !views.get(project)?.has(key)) return;
  rechecks.set(key, setTimeout(() => {
    rechecks.delete(key);
    views.get(project)?.get(key)?.read();
  }, RECHECK_MS));
}

/** Whether the latest list read of the project lets this connection change its pins (undefined: none read yet). */
const pinGrant = new Map<string, boolean>();
/** The newest pin-order version shown for each project (list reads and pin receipts). */
const pinRevision = new Map<string, number>();
const notePinRevision = (project: string, revision: number) => { if (revision > (pinRevision.get(project) ?? -1)) pinRevision.set(project, revision); };
export const pinAllowedNow = (hostId: string, projectId: string): boolean | undefined => pinGrant.get(pkey(hostId, projectId));

/**
 * A pin / unpin / movePin receipt's whole order, shown at once over every list and detail of the project that is
 * older than it (a receipt older than what is shown never moves the view back); the re-read follows.
 */
function showPinned(hostId: string, projectId: string, r: AgendaActionResult): void {
  const { pinned, orderRevision } = r;
  if (!pinned || orderRevision === null) return;
  const p = `${pkey(hostId, projectId)}\n`;
  const s = useAgendaStore.getState();
  const lists = { ...s.lists };
  for (const [key, read] of Object.entries(s.lists)) {
    const v = read.value;
    if (key.startsWith(p) && v && v.orderRevision < orderRevision) lists[key] = { ...read, value: { ...v, pinned, orderRevision, items: withPinned(v.items, pinned) } } as Read<AgendaList>;
  }
  const details = { ...s.details };
  const rank = new Map(pinned.map((id, i) => [id, i]));
  // A detail carries no order version: the newest one this desktop has shown for the project decides, so a receipt
  // that arrives after a newer one leaves the details alone (review 7b4e0f9ce P3-2).
  const project = pkey(hostId, projectId), newest = pinRevision.get(project) ?? -1;
  notePinRevision(project, orderRevision);
  for (const [key, read] of orderRevision < newest ? [] : Object.entries(s.details)) {
    const v = read.value;
    if (key.startsWith(p) && v && (rank.get(v.agendaId) ?? null) !== v.pinOrder) details[key] = { ...read, value: { ...v, pinOrder: rank.get(v.agendaId) ?? null } } as Read<AgendaDetail>;
  }
  useAgendaStore.setState({ lists, details });
}
const PIN_OPS = new Set(["pin", "unpin", "movePin"]);

export function loadDetail(hostId: string, projectId: string, agendaId: string): Promise<void> {
  watch();
  const key = akey(hostId, projectId, agendaId);
  if (!useAgendaStore.getState().details[key]) set("details", key, { status: "loading" });
  return latest(`d:${key}`, () => hostApi(hostId).agenda(projectId, agendaId), (r) => {
    set("details", key, settle(r, useAgendaStore.getState().details[key]));
    recheck(pkey(hostId, projectId), `d:${key}`, r.ok && (r.value.projection === "partial" || r.value.projection === "catchingUp"));
  });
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

// A project drains its own queue, including any IDs requested again while their batch
// was in flight. Unsent IDs already in the queue need no extra round trip.
const queued = new Map<string, Set<string>>();
export function lookupFiling(hostId: string, projectId: string, askId: string, force = false): void {
  watch();
  const key = askKey(hostId, projectId, askId);
  const known = useAgendaStore.getState().filings[key];
  if (known && !force) return;
  if (!known) set("filings", key, { status: "loading" });
  const project = pkey(hostId, projectId);
  const pending = queued.get(project);
  if (pending) { pending.add(askId); return; }
  const ids = new Set([askId]);
  queued.set(project, ids);
  queueMicrotask(() => void flush(hostId, projectId, project, ids));
}

async function flush(hostId: string, projectId: string, project: string, ids: Set<string>): Promise<void> {
  if (queued.get(project) !== ids) return;
  const hostName = await hostNameOf(hostId, projectId);
  while (ids.size && queued.get(project) === ids) {
    const part: string[] = [];
    for (const id of ids) {
      ids.delete(id);
      part.push(id);
      if (part.length === AGENDA_LIMITS.lookupMax) break;
    }
    const r: JobResult<AgendaLookupItem[]> = hostName
      ? await run(() => hostApi(hostId).agendaLookup(projectId, part.map((askId) => ({ hostId: hostName, askId }))))
      : { ok: false, code: "host_name_unknown", message: "the host did not say its name" };
    if (queued.get(project) !== ids) return;
    const rows = new Map(r.ok ? r.value.map(item => [item.askId, item]) : []);
    useAgendaStore.setState((s) => {
      const filings = { ...s.filings };
      for (const askId of part) {
        if (ids.has(askId)) continue; // A newer cue superseded this answer, including an empty result.
        const key = askKey(hostId, projectId, askId);
        filings[key] = r.ok
          ? { status: "ok", value: rows.get(askId) ?? { hostId: hostName ?? "", askId, agenda: null, source: "none", bindingRevision: 0 } }
          : { status: "error", code: r.code, message: r.message, value: s.filings[key]?.value };
      }
      return { filings };
    });
  }
  if (queued.get(project) === ids) queued.delete(project);
}

// ── Writes ──

/**
 * One action (a fresh actionId per user action). A lost reply (unreachable) is sent once more with the same actionId
 * and body: the host answers with the first receipt.
 */
const REREAD_ON = new Set(["revision_conflict", "owner_reopen_required", "agenda_authority_changed", "not_found", "agenda_disabled", "agenda_artifact_unavailable",
  // The pin order or this connection's grant moved on elsewhere (project-agenda-pin-ops-v1).
  "forbidden", "agenda_already_pinned", "agenda_not_pinned", "agenda_pin_at_end", "agenda_pin_limit", "agenda_pin_order_incomplete"]);

export async function agendaAct(hostId: string, projectId: string, action: AgendaAction): Promise<JobResult<AgendaActionResult>> {
  let r = await run(() => hostApi(hostId).agendaAction(projectId, action));
  if (!r.ok && r.code === "unreachable") r = await run(() => hostApi(hostId).agendaAction(projectId, action));
  // Done, or refused because what was shown is out of date (a newer revision, the owner closed it, the actor's
  // authority changed): read the project again so the next attempt starts from the host's current state.
  if (r.ok && PIN_OPS.has(action.op)) showPinned(hostId, projectId, r.value);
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
  const shown = useAgendaStore.getState().filings[askKey(hostId, projectId, askId)]?.value;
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
  if (r.ok) {
    flights.delete(`s:${key}`);
    set("settings", key, { status: "ok", value: r.value });
  }
  // A conflict or a lost reply: read the host's value again (render what the host returns).
  else void loadSettings(hostId, projectId, true);
  return r;
}

export const newActionId = (): string => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

// ── Change events ──

/** Re-read the project's mounted lists and filings, and the affected detail and history. */
export function refreshProject(hostId: string, projectId: string, agendaId?: string | null): void {
  const active = views.get(pkey(hostId, projectId));
  if (!active) return;
  for (const view of active.values()) {
    if (!agendaId || !view.agendaId || view.agendaId === agendaId) view.read();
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
    // Settings also feed the tab visibility predicate outside React.
    if (typeof params.agendaId !== "string" && useAgendaStore.getState().settings[pkey(hostId, params.projectId)]) void loadSettings(hostId, params.projectId, true);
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
  useEffect(() => {
    if (enabled) return observe(pkey(hostId, projectId), `l:${key}`, () => void loadList(hostId, projectId, filter));
  }, [hostId, projectId, filter, enabled, key]);
  return read;
}

export function useAgendaDetail(hostId: string, projectId: string, agendaId: string | null): Read<AgendaDetail> | undefined {
  const key = agendaId ? akey(hostId, projectId, agendaId) : "";
  const read = useAgendaStore((s) => (key ? s.details[key] : undefined));
  useEffect(() => {
    if (agendaId) return observe(pkey(hostId, projectId), `d:${key}`, () => void loadDetail(hostId, projectId, agendaId), agendaId);
  }, [hostId, projectId, agendaId, key]);
  return read;
}

/** A new version or audience change need not bump the agenda revision. Refresh
 * just the open detail, including references hidden by the audience filter. */
export function useArtifactRefUpdates(hostId: string, projectId: string, agenda: AgendaDetail, enabled: boolean) {
  const { agendaId, refs } = agenda;
  useEffect(() => {
    if (!enabled || !refs.some(r => r.target.kind === "artifact")) return;
    return bridge.on("hostEvent", event => {
      if (event.hostId !== hostId) return;
      const method = event.envelope?.cutex?.method;
      if (method !== ARTIFACT_UPDATED_EVENT && method !== ARTIFACT_PUBLISHED_EVENT) return;
      const params = event.envelope.cutex?.params as { artifactId?: unknown } | undefined;
      if (refs.some(r => r.target.kind === "artifact" && r.target.artifactId === params?.artifactId))
        void loadDetail(hostId, projectId, agendaId);
    });
  }, [hostId, projectId, agendaId, refs, enabled]);
}

export function useAgendaEvents(hostId: string, projectId: string, agendaId: string | null): Read<AgendaEvents> | undefined {
  const key = agendaId ? akey(hostId, projectId, agendaId) : "";
  const read = useAgendaStore((s) => (key ? s.events[key] : undefined));
  useEffect(() => {
    if (agendaId) return observe(pkey(hostId, projectId), `e:${key}`, () => void loadEvents(hostId, projectId, agendaId), agendaId);
  }, [hostId, projectId, agendaId, key]);
  return read;
}

export function useFiling(hostId: string, projectId: string | null, askId: string, enabled: boolean): Read<AgendaLookupItem> | undefined {
  const key = projectId && askId ? askKey(hostId, projectId, askId) : null;
  const read = useAgendaStore((s) => key ? s.filings[key] : undefined);
  useEffect(() => {
    if (enabled && projectId && key) return observe(pkey(hostId, projectId), `f:${key}`, () => lookupFiling(hostId, projectId, askId, true));
  }, [hostId, projectId, askId, enabled, key]);
  return read;
}

/** Test seam: forget everything (and the event subscription). */
export function resetAgendaStore(): void {
  pinGrant.clear();
  pinRevision.clear();
  unwatch?.();
  unwatch = null;
  queued.clear();
  views.clear();
  flights.clear();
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
