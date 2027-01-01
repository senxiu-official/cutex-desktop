// 个人助理 data per host (model lib/personalAssistants.ts). Every read is a GET; writes happen only from the owner's
// explicit buttons (create / save / grants / enable / confirm / cancel; 定期任务 and the calendar write in their cards).
//
// cutex r295: no change events, so the page reads again when it opens, while it is open (POLL_MS), when the window
// regains focus and when a host reconnects; each host read lists the assistants, reads each one's detail and all of its
// requests (oldest first, to the end, bounded so a broken cursor cannot loop).
// cutex r296 owner views: the list rows carry availability and the current Profile, so a host read is the list plus,
// per assistant, every request waiting for the owner and the newest page (newest first); the detail (overlaps, exact
// capabilities) is read when an assistant is opened. Committed changes arrive as `cutex/personalAssistant/changed`
// (`onPaChanged`): only the named assistant and areas are read again, and `ticks` tells open cards (今日, notes, history,
// 定期任务) to read theirs. No polling on those hosts.
import { create } from "zustand";
import type { PaAssistant, PaCancelInput, PaChange, PaConfig, PaConfirmInput, PaCreateInput, PaList, PaPermissionMode, PaRequest, PaView } from "../../../shared/personalAssistants";
import { hostApi, hostDataNow } from "./hostLists";
import { PA_PROJECT_SCOPE_FEATURE } from "../../../shared/personalAssistantsPhase1";
import { capabilitiesOf, newActionId, paFeatures, type PaHostFeatures } from "./personalAssistants";
import { forgetPaAgents, setPaAgents } from "./paNames";

/** Pages read at most per list (100 rows each). */
const MAX_PAGES = 20;
export const POLL_MS = 30_000;
/** Newest requests read per assistant on an owner-views host (all the ones waiting for the owner come on their own). */
export const RECENT_REQUESTS = 100;

/** What a change event names (cutex: assistant / notes / calendar / requests, plus audit; later r296: templates; phase 1: brief). */
/** `agenda`: r299 reminders written elsewhere (store.rs remindersCreate announces [agenda, audit]). */
export type PaArea = "assistant" | "notes" | "calendar" | "requests" | "audit" | "templates" | "brief" | "agenda" | "projectScope" | "lifecycle" | "projectActions";

export interface HostPa {
  /** The host's instance id as its list reports it (`homeInstanceId`). */
  instanceId: string | null;
  assistants: PaAssistant[];
  views: Record<string, PaView>;
  /** r295: oldest first, read to the end. r296: the waiting ones and the newest page, newest first. */
  requests: Record<string, PaRequest[]>;
  /** r296: older requests than those read exist (the 请求 tab pages them). */
  moreRequests: Record<string, boolean>;
  /** Per assistant and area: bumped by each change event (open cards read again when theirs moves). */
  ticks: Record<string, Partial<Record<PaArea, number>>>;
  /** The host has announced a 定期任务 change (area `templates`): its 定期任务 tab stops polling. */
  sendsTemplates: boolean;
  loadedAt: number | null;
  loading: boolean;
  error: string | null;
}

interface State {
  byHost: Record<string, HostPa>;
}

export const usePa = create<State>(() => ({ byHost: {} }));

/** `sessionId` on `hostId` is a 个人助理's agent (as last read; the nav badge keeps every supported host read). */
export function isAssistantSession(s: State, hostId: string | null | undefined, sessionId: string | null | undefined): boolean {
  if (!hostId || !sessionId) return false;
  return s.byHost[hostId]?.assistants.some((a) => a.sessionId === sessionId) === true;
}

const emptyHost = (): HostPa => ({ instanceId: null, assistants: [], views: {}, requests: {}, moreRequests: {}, ticks: {}, sendsTemplates: false, loadedAt: null, loading: false, error: null });
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function patchHost(hostId: string, patch: (h: HostPa) => Partial<HostPa>): void {
  const before = usePa.getState().byHost[hostId]?.assistants;
  usePa.setState((s) => {
    const h = s.byHost[hostId] ?? emptyHost();
    return { byHost: { ...s.byHost, [hostId]: { ...h, ...patch(h) } } };
  });
  const after = usePa.getState().byHost[hostId]?.assistants;
  if (after && after !== before) syncPaAgents(hostId, after);
}

/** The PAs' names and projects for the sidebar and every place a session's name shows (lib/paNames; store.ts applies them). */
function syncPaAgents(hostId: string, assistants: readonly PaAssistant[]): void {
  setPaAgents(hostId, assistants.map((a) => ({ sessionId: a.sessionId, assistantId: a.id, coordinationProjectId: a.coordinationProjectId, name: a.config.name, ...(a.lifecycle !== undefined && { lifecycle: a.lifecycle }) })));
}

/** The host's assistant features as its connection reports them now. */
export function hostPaFeatures(hostId: string): PaHostFeatures {
  return paFeatures(hostDataNow(hostId)?.features);
}

/** r295: every request, oldest first. */
async function readAllRequests(hostId: string, id: string): Promise<PaRequest[]> {
  const api = hostApi(hostId);
  const out: PaRequest[] = [];
  let cursor: number | null = null;
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await api.paRequests(id, { cursor, limit: 100 });
    out.push(...page.items);
    if (page.nextCursor === null || page.items.length < 100 || page.nextCursor === cursor) break;
    cursor = page.nextCursor;
  }
  return out;
}

/** r296: the ones waiting for the owner (cutex caps them at 50 per assistant) and the newest page, newest first. */
async function readRecentRequests(hostId: string, id: string): Promise<{ items: PaRequest[]; more: boolean }> {
  const api = hostApi(hostId);
  const [waiting, recent] = await Promise.all([api.paRequests(id, { state: "awaitingOwner", limit: 100 }), api.paRequests(id, { limit: RECENT_REQUESTS })]);
  const seen = new Set(recent.items.map((r) => r.id));
  const items = [...recent.items, ...waiting.items.filter((r) => !seen.has(r.id))].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { items, more: recent.nextCursor !== null };
}

/** The view of an r296 list row (kept detailed when the detail was read before). */
function rowView(a: PaAssistant, list: PaList, prior: PaView | undefined, f: PaHostFeatures): PaView {
  const status = list.status?.[a.id] ?? { availability: "provisioning", activeProfile: null };
  // r299 rows carry the evaluated capability details too (absent on older hosts: unknown, kept as they were).
  const details = status.capabilityDetails !== undefined ? { capabilityDetails: status.capabilityDetails } : {};
  const reason = { availabilityReason: status.availabilityReason ?? null };
  if (prior && !prior.fromList) return { ...prior, assistant: a, availability: status.availability, ...reason, activeProfile: status.activeProfile, ...details };
  return { assistant: a, overlaps: [], moreOverlaps: false, availability: status.availability, ...reason, activeProfile: status.activeProfile, capabilities: capabilitiesOf(f), fromList: true, ...details };
}

/** A read may finish after a write or another read for the same assistant. */
function latestView(incoming: PaView, current: PaView | undefined): PaView {
  return current && current.assistant.config.homeInstanceId === incoming.assistant.config.homeInstanceId &&
    current.assistant.revision > incoming.assistant.revision ? current : incoming;
}

const inFlight = new Map<string, Promise<void>>();

/** Reads one host's assistants, their state and requests (one read at a time per host). */
export function refreshHost(hostId: string): Promise<void> {
  const running = inFlight.get(hostId);
  if (running) return running;
  const run = (async () => {
    patchHost(hostId, () => ({ loading: true }));
    try {
      const api = hostApi(hostId);
      const f = hostPaFeatures(hostId);
      const assistants: PaAssistant[] = [];
      let instanceId: string | null = null;
      let status: PaList["status"] = null;
      let cursor: string | null = null;
      for (let i = 0; i < MAX_PAGES; i++) {
        const page = await api.paList({ cursor, limit: 100 });
        instanceId = page.homeInstanceId || instanceId;
        assistants.push(...page.items);
        if (page.status) status = { ...(status ?? {}), ...page.status };
        if (!page.nextCursor || page.items.length < 100 || page.nextCursor === cursor) break;
        cursor = page.nextCursor;
      }
      const views: Record<string, PaView> = {};
      const requests: Record<string, PaRequest[]> = {};
      const moreRequests: Record<string, boolean> = {};
      const prior = usePa.getState().byHost[hostId]?.views ?? {};
      if (f.ownerViews && status) {
        const list: PaList = { homeInstanceId: instanceId ?? "", items: assistants, status, nextCursor: null };
        for (const a of assistants) {
          views[a.id] = rowView(a, list, prior[a.id], f);
          const r = await readRecentRequests(hostId, a.id);
          requests[a.id] = r.items;
          moreRequests[a.id] = r.more;
        }
      } else {
        for (const a of assistants) {
          views[a.id] = await api.paGet(a.id);
          requests[a.id] = await readAllRequests(hostId, a.id);
        }
      }
      patchHost(hostId, (h) => {
        const currentAssistants = assistants.map(({ id }) => {
          const view = latestView(views[id]!, h.views[id]);
          views[id] = view;
          return view.assistant;
        });
        return { instanceId, assistants: currentAssistants, views, requests, moreRequests, loadedAt: Date.now(), loading: false, error: null };
      });
    } catch (e) {
      patchHost(hostId, () => ({ loading: false, error: errorText(e) }));
    } finally {
      inFlight.delete(hostId);
    }
  })();
  inFlight.set(hostId, run);
  return run;
}

async function readRequestsOf(hostId: string, id: string): Promise<{ items: PaRequest[]; more: boolean }> {
  return hostPaFeatures(hostId).ownerViews ? readRecentRequests(hostId, id) : { items: await readAllRequests(hostId, id), more: false };
}

/** One assistant again: its detail and requests (after a write, or while a confirmation card is open). */
export async function refreshAssistant(hostId: string, id: string): Promise<void> {
  const api = hostApi(hostId);
  const view = await api.paGet(id);
  const requests = await readRequestsOf(hostId, id);
  takeView(hostId, view, requests);
}

/** Reads the detail of an assistant shown from its list row (overlaps, exact capabilities); once per open. */
export async function ensureDetail(hostId: string, id: string): Promise<void> {
  const v = usePa.getState().byHost[hostId]?.views[id];
  if (v && !v.fromList) return;
  takeView(hostId, await hostApi(hostId).paGet(id));
}

/** One assistant's requests again. */
export async function refreshRequests(hostId: string, id: string): Promise<void> {
  const r = await readRequestsOf(hostId, id);
  patchHost(hostId, (h) => ({ requests: { ...h.requests, [id]: r.items }, moreRequests: { ...h.moreRequests, [id]: r.more } }));
}

function takeView(hostId: string, view: PaView, requests?: { items: PaRequest[]; more: boolean }): void {
  patchHost(hostId, (h) => {
    const id = view.assistant.id;
    const has = h.assistants.some((a) => a.id === id);
    const latest = latestView(view, h.views[id]);
    return {
      ...(latest === view ? {
        assistants: has ? h.assistants.map((a) => (a.id === id ? view.assistant : a)) : [...h.assistants, view.assistant],
        views: { ...h.views, [id]: view },
      } : {}),
      ...(requests ? { requests: { ...h.requests, [id]: requests.items }, moreRequests: { ...h.moreRequests, [id]: requests.more } } : {}),
    };
  });
}

// ---- change events (r296) ----

const AREAS: ReadonlySet<string> = new Set<PaArea>(["assistant", "notes", "calendar", "requests", "audit", "templates", "brief", "agenda", "projectScope", "lifecycle", "projectActions"]);
/** The fields of a `cutex/personalAssistant/changed` event this app uses; null when malformed. */
export function readChange(params: unknown): { assistantId: string; areas: PaArea[]; requestId: string | null } | null {
  const p = params as { assistantId?: unknown; areas?: unknown; requestId?: unknown } | null;
  if (!p || typeof p.assistantId !== "string" || !p.assistantId) return null;
  const areas = Array.isArray(p.areas) ? (p.areas.filter((a) => typeof a === "string" && AREAS.has(a)) as PaArea[]) : [];
  return { assistantId: p.assistantId, areas, requestId: typeof p.requestId === "string" ? p.requestId : null };
}

/** Events of one assistant within this window are read together. */
const CHANGE_DEBOUNCE_MS = 250;
const pending = new Map<string, { areas: Set<PaArea>; timer: ReturnType<typeof setTimeout> }>();

/**
 * A change event of `hostId`: bump the named areas' ticks now (open cards read again), then read the assistant's
 * detail (area assistant) and requests (area requests) once per burst. An assistant this app has not read yet (made
 * elsewhere) reads the whole host. Hosts never read here (no page or badge yet) are left alone.
 */
/**
 * r301 `cutex/personalAssistant/projectFolders/changed`: the folder catalog moved, so every assistant's project scope
 * (folder rules) may cover other projects now: their `projectScope` areas tick (the 项目范围 card reads again).
 */
/** `cutex/schedules/changed`: every assistant's agenda on that host ticks (not only the event's target session). */
export function onSchedulesChanged(hostId: string): void {
  tickAll(hostId, "agenda");
}

function tickAll(hostId: string, area: PaArea): void {
  const host = usePa.getState().byHost[hostId];
  if (!host || host.loadedAt == null || host.assistants.length === 0) return;
  patchHost(hostId, (h) => ({
    ticks: { ...h.ticks, ...Object.fromEntries(h.assistants.map((a) => [a.id, { ...h.ticks[a.id], [area]: (h.ticks[a.id]?.[area] ?? 0) + 1 }])) },
  }));
}

export function onPaFoldersChanged(hostId: string): void {
  const host = usePa.getState().byHost[hostId];
  if (!host || host.loadedAt == null || host.assistants.length === 0) return;
  patchHost(hostId, (h) => ({
    ticks: { ...h.ticks, ...Object.fromEntries(h.assistants.map((a) => [a.id, { ...h.ticks[a.id], projectScope: (h.ticks[a.id]?.projectScope ?? 0) + 1 }])) },
  }));
}

export function onPaChanged(hostId: string, params: unknown): void {
  const change = readChange(params);
  const host = usePa.getState().byHost[hostId];
  if (!change || !host || host.loadedAt == null) return;
  const { assistantId, areas } = change;
  patchHost(hostId, (h) => {
    const cur = { ...h.ticks[assistantId] };
    for (const a of areas) cur[a] = (cur[a] ?? 0) + 1;
    return { ticks: { ...h.ticks, [assistantId]: cur }, ...(areas.includes("templates") ? { sendsTemplates: true } : {}) };
  });
  if (!host.assistants.some((a) => a.id === assistantId)) {
    void refreshHost(hostId);
    return;
  }
  const key = `${hostId}\n${assistantId}`;
  const entry = pending.get(key);
  if (entry) {
    for (const a of areas) entry.areas.add(a);
    return;
  }
  const next = { areas: new Set(areas), timer: setTimeout(() => {
    pending.delete(key);
    void flush(hostId, assistantId, next.areas);
  }, CHANGE_DEBOUNCE_MS) };
  pending.set(key, next);
}

async function flush(hostId: string, id: string, areas: ReadonlySet<PaArea>): Promise<void> {
  try {
    if (areas.has("assistant")) await refreshAssistant(hostId, id);
    else if (areas.has("requests")) await refreshRequests(hostId, id);
  } catch {
    // The next event, focus or open reads again; the last good data stays shown.
  }
}

/**
 * Creates an assistant. `actionId` is the caller's, kept until the outcome is known (a lost reply is retried with the
 * same id and the same config: cutex returns the same binding, never a second assistant).
 */
export async function createAssistant(hostId: string, actionId: string, config: PaConfig, permissionMode?: PaPermissionMode, approvalRules?: PaCreateInput["approvalRules"], projectCreation?: PaCreateInput["projectCreation"]): Promise<PaView> {
  // r299 `personal-assistants-agent-v1`: the permission mode the agent starts in (omitted: the host's default).
  // r303: the default rules the owner changed (omitted: the host's defaults).
  // project-workspace-root: the project creation policy, set in the same request (omitted: cutex's default policy).
  const view = await hostApi(hostId).paCreate({ actionId, config, ...(permissionMode ? { permissionMode } : {}), ...(approvalRules && Object.keys(approvalRules).length ? { approvalRules } : {}), ...(projectCreation ? { projectCreation } : {}) });
  takeView(hostId, view, { items: [], more: false });
  return view;
}

/** One settings / grants / enabled change at the revision the owner saw. */
/**
 * r301 归档 / 恢复 of the whole assistant (record, agent and project together; `a.lifecycle` present = the host can).
 * Archiving the default assistant of this desktop (same host) clears the default when cutex says so; then the host is
 * read again. `actionId`: kept by the caller across a retry after a lost reply.
 */
export async function setAssistantArchived(hostId: string, a: Pick<PaAssistant, "id" | "revision">, archived: boolean, actionId = newActionId(archived ? "archive" : "restore")): Promise<void> {
  const api = hostApi(hostId);
  const receipt = await (archived ? api.paArchive : api.paRestore).call(api, a.id, { actionId, expectedRevision: a.revision });
  if (receipt.defaultInvalidationReason === "assistantArchived") {
    const { getDefaultAssistant, setDefaultAssistant } = await import("../modules/personal-assistants/defaultAssistant");
    const d = getDefaultAssistant();
    if (d && d.hostId === hostId && d.assistantId === a.id) setDefaultAssistant(null);
  }
  await refreshHost(hostId);
}

export async function updateAssistant(hostId: string, a: Pick<PaAssistant, "id" | "revision">, change: PaChange, actionId = newActionId(change.kind)): Promise<PaView> {
  const view = await hostApi(hostId).paUpdate(a.id, { actionId, expectedRevision: a.revision, change });
  takeView(hostId, view);
  return view;
}

/**
 * Renames the PA whose agent is `sessionId` (its record's name; the caller has renamed the session). Keeps its projects
 * as they are (`scopedSettings` on hosts with qualified refs, else `settings`). No PA, or the same name: nothing.
 */
export async function renameAssistantOfSession(hostId: string, sessionId: string, name: string): Promise<void> {
  const a = usePa.getState().byHost[hostId]?.assistants.find((x) => x.sessionId === sessionId);
  const next = name.trim();
  if (!a || !next || next === a.config.name) return;
  await renameAssistant(hostId, a, next);
}

/** The PA record's name: r301 `name` (lifecycle present); r299 `settings` / `scopedSettings`, projects unchanged. */
export async function renameAssistant(hostId: string, a: PaAssistant, name: string): Promise<PaView> {
  if (a.lifecycle !== undefined || hostDataNow(hostId)?.features.has(PA_PROJECT_SCOPE_FEATURE)) return updateAssistant(hostId, a, { kind: "name", name });
  const refs = a.config.projectRefs ?? a.config.projectIds.map((projectId) => ({ instanceId: a.config.homeInstanceId, projectId }));
  const change: PaChange = hostPaFeatures(hostId).qualifiedRefs ? { kind: "scopedSettings", name, projectRefs: refs } : { kind: "settings", name, projectIds: a.config.projectIds };
  return updateAssistant(hostId, a, change);
}

export async function confirmRequest(hostId: string, assistantId: string, requestId: string, input: Omit<PaConfirmInput, "actionId">, actionId = newActionId("confirm")): Promise<PaRequest> {
  const r = await hostApi(hostId).paConfirm(assistantId, requestId, { actionId, ...input });
  takeRequest(hostId, r);
  return r;
}

export async function cancelRequest(hostId: string, assistantId: string, requestId: string, input: Omit<PaCancelInput, "actionId">, actionId = newActionId("cancel")): Promise<PaRequest> {
  const r = await hostApi(hostId).paCancel(assistantId, requestId, { actionId, ...input });
  takeRequest(hostId, r);
  return r;
}

function takeRequest(hostId: string, r: PaRequest): void {
  patchHost(hostId, (h) => {
    const list = h.requests[r.assistantId] ?? [];
    return { requests: { ...h.requests, [r.assistantId]: list.some((x) => x.id === r.id) ? list.map((x) => (x.id === r.id ? r : x)) : [...list, r] } };
  });
}

/** A host left the view or its connection was replaced: forget what was read there. */
export function forgetHost(hostId: string): void {
  forgetPaAgents(hostId);
  usePa.setState((s) => {
    if (!s.byHost[hostId]) return s;
    const { [hostId]: _gone, ...rest } = s.byHost;
    return { byHost: rest };
  });
}

/** Tests. */
export function resetPaStore(): void {
  inFlight.clear();
  for (const p of pending.values()) clearTimeout(p.timer);
  pending.clear();
  forgetPaAgents();
  usePa.setState({ byHost: {} });
}
