// Archived project workspaces (cutex archived-workspace-stats, owner 2026-12-06): per host, the archived projects whose
// folder is still on disk, with size, a breakdown and simple git warnings, so the owner can decide what to delete
// themselves. The desktop never says 「可以删」 and offers no delete. Owner-only on the host (every route needs an owner
// credential), so the hook stays idle for anyone else. One store per host: the Storage page and the archived rows of
// 全部项目 share a list read; it polls while a scan is queued or running (cutex has no event for it).
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { apiFor } from "../bridge";
import type { MessageKey } from "../i18n";
import {
  ARCHIVED_WORKSPACE_FEATURE, scanRunning,
  type ArchivedWorkspaceRow, type ArchivedWorkspaceSnapshot,
} from "../../../shared/archivedWorkspaces";
import { knownOr } from "./unknownCode";
import { featuresOf, useApp } from "../store";
import { useHostData } from "./useHostScope";
import { useHostAccess } from "./hostAccess";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export interface ArchivedDetail { snapshot: ArchivedWorkspaceSnapshot | null; loading: boolean; error: string | null }
export interface ArchivedWorkspacesState {
  rows: ArchivedWorkspaceRow[] | null;
  loading: boolean;
  error: string | null;
  /** Expanded rows' details by project ID. */
  details: Readonly<Record<string, ArchivedDetail>>;
  /** A scan / cancel request on its way, by project ID. */
  busy: Readonly<Record<string, "scan" | "cancel">>;
  /** The last scan / cancel refusal, by project ID (cutex's message, its code in it). */
  actionError: Readonly<Record<string, string>>;
}

const EMPTY: ArchivedWorkspacesState = { rows: null, loading: false, error: null, details: {}, busy: {}, actionError: {} };
const states = new Map<string, ArchivedWorkspacesState>();
const listeners = new Map<string, Set<() => void>>();
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

function get(hostId: string): ArchivedWorkspacesState {
  return states.get(hostId) ?? EMPTY;
}
function set(hostId: string, patch: Partial<ArchivedWorkspacesState>): void {
  states.set(hostId, { ...get(hostId), ...patch });
  for (const fn of listeners.get(hostId) ?? []) fn();
}
function subscribe(hostId: string, fn: () => void): () => void {
  const fns = listeners.get(hostId) ?? new Set();
  fns.add(fn);
  listeners.set(hostId, fns);
  return () => fns.delete(fn);
}

/** Every page of the list (ordered by project ID; at most 2,000 projects). */
export async function loadArchivedWorkspaces(hostId: string): Promise<void> {
  if (get(hostId).loading) return;
  set(hostId, { loading: true });
  try {
    const rows: ArchivedWorkspaceRow[] = [];
    let after: string | undefined;
    for (let page = 0; page < 10; page++) {
      const res = await apiFor(hostId).archivedWorkspaces({ limit: 200, ...(after ? { after } : {}) });
      rows.push(...(res.projects ?? []));
      if (!res.nextAfter) break;
      after = res.nextAfter;
    }
    set(hostId, { rows, loading: false, error: null });
  } catch (error) {
    set(hostId, { loading: false, error: message(error) });
  }
}

export async function openArchivedDetail(hostId: string, projectId: string): Promise<void> {
  const before = get(hostId).details[projectId];
  set(hostId, { details: { ...get(hostId).details, [projectId]: { snapshot: before?.snapshot ?? null, loading: true, error: null } } });
  try {
    const res = await apiFor(hostId).archivedWorkspace(projectId);
    const rows = get(hostId).rows?.map((r) => (r.projectId === projectId ? res.project : r)) ?? null;
    set(hostId, { rows, details: { ...get(hostId).details, [projectId]: { snapshot: res.snapshot, loading: false, error: null } } });
  } catch (error) {
    set(hostId, { details: { ...get(hostId).details, [projectId]: { snapshot: before?.snapshot ?? null, loading: false, error: message(error) } } });
  }
}

export function closeArchivedDetail(hostId: string, projectId: string): void {
  const { [projectId]: _gone, ...rest } = get(hostId).details;
  set(hostId, { details: rest });
}

async function act(hostId: string, projectId: string, kind: "scan" | "cancel", run: () => Promise<unknown>): Promise<void> {
  if (get(hostId).busy[projectId]) return;
  const { [projectId]: _old, ...errors } = get(hostId).actionError;
  set(hostId, { busy: { ...get(hostId).busy, [projectId]: kind }, actionError: errors });
  try {
    await run();
  } catch (error) {
    set(hostId, { actionError: { ...get(hostId).actionError, [projectId]: message(error) } });
  } finally {
    const { [projectId]: _done, ...busy } = get(hostId).busy;
    set(hostId, { busy });
    await loadArchivedWorkspaces(hostId);
  }
}

/** 重新扫描 (owner): starts or joins the current scan. */
export function scanArchivedWorkspace(hostId: string, projectId: string): Promise<void> {
  return act(hostId, projectId, "scan", () => apiFor(hostId).archivedWorkspaceScan(projectId));
}
/** Cancels that exact scan; deletes nothing. */
export function cancelArchivedScan(hostId: string, projectId: string, scanId: string): Promise<void> {
  return act(hostId, projectId, "cancel", () => apiFor(hostId).archivedWorkspaceCancelScan(projectId, scanId));
}

interface WorkspaceIndex {
  byProject: ReadonlyMap<string, ArchivedWorkspaceRow>;
  scanning: ReadonlySet<string>;
}

// List and detail reads publish fresh arrays. All project rows on a host share that snapshot,
// including while only a busy flag, error or expanded detail changes.
const indexes = new WeakMap<readonly ArchivedWorkspaceRow[], WorkspaceIndex>();
const noRows: WorkspaceIndex = { byProject: new Map(), scanning: new Set() };
export function archivedWorkspaceIndex(rows: readonly ArchivedWorkspaceRow[] | null): WorkspaceIndex {
  if (!rows) return noRows;
  const previous = indexes.get(rows);
  if (previous) return previous;
  const byProject = new Map<string, ArchivedWorkspaceRow>();
  const scanning = new Set<string>();
  for (const row of rows) {
    const id = row.projectId;
    if (!byProject.has(id)) byProject.set(id, row); // keep the first match across pages
    if (scanRunning(row)) scanning.add(id);
  }
  const index = { byProject, scanning };
  indexes.set(rows, index);
  return index;
}

/** One 2 s poll per host however many rows want it (the Storage page and each archived row of 全部项目). */
const pollers = new Map<string, { users: number; timer: number }>();
function poll(hostId: string): () => void {
  let entry = pollers.get(hostId);
  if (!entry) {
    const timer = window.setInterval(() => {
      void loadArchivedWorkspaces(hostId);
      // Open details of a running scan follow it; others keep what they show.
      const live = archivedWorkspaceIndex(get(hostId).rows).scanning;
      for (const id of Object.keys(get(hostId).details)) if (live.has(id)) void openArchivedDetail(hostId, id);
    }, 2000);
    entry = { users: 0, timer };
    pollers.set(hostId, entry);
  }
  entry.users++;
  return () => {
    const e = pollers.get(hostId);
    if (!e || --e.users > 0) return;
    window.clearInterval(e.timer);
    pollers.delete(hostId);
  };
}

/** The host's archived workspaces; idle unless `enabled` (capability, connected, owner). Polls while a scan runs. */
export function useArchivedWorkspaces(hostId: string, enabled: boolean): ArchivedWorkspacesState {
  const sub = useCallback((fn: () => void) => subscribe(hostId, fn), [hostId]);
  const state = useSyncExternalStore(sub, () => get(hostId), () => get(hostId));
  useEffect(() => {
    if (enabled) void loadArchivedWorkspaces(hostId);
  }, [hostId, enabled]);
  const running = enabled && archivedWorkspaceIndex(state.rows).scanning.size > 0;
  useEffect(() => (enabled && running ? poll(hostId) : undefined), [hostId, enabled, running]);
  return state;
}

/** The capability on this host and its owner: the routes are owner-only. */
export function useArchivedWorkspacesEnabled(hostId: string): boolean {
  const feature = useApp((s) => featuresOf(s, hostId).has(ARCHIVED_WORKSPACE_FEATURE));
  const connected = useHostData(hostId)?.daemon.kind === "connected";
  const access = useHostAccess(hostId);
  return archivedWorkspacesEnabled(feature, connected, access.known !== false && access.isOwner);
}

export function archivedWorkspacesEnabled(feature: boolean, connected: boolean, isOwner: boolean): boolean {
  return connected && isOwner && feature;
}

// ---------- words ----------

export function formatArchivedBytes(bytes: number, locale = "en"): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
  const index = bytes > 0 ? Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024))) : 0;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: index ? 1 : 0 }).format(bytes / 1024 ** index)} ${units[index]}`;
}

/** 「git 有未提交改动」 …; a warning a later host adds: 「其他提示（code）」. */
export function warningWords(t: T, code: string): string {
  return knownOr(t, "archivedWs.warning", code, "archivedWs.warning.other");
}
/** The outcome when it says something (complete says nothing), with the root reason when there is one; unknown codes keep the code. */
export function outcomeWords(t: T, outcome: string | null | undefined, reason?: string | null): string | null {
  if (!outcome || outcome === "complete") return null;
  const words = knownOr(t, "archivedWs.outcome", outcome, "archivedWs.outcome.other");
  return reason ? t("archivedWs.outcomeWithReason", { outcome: words, reason: reasonWords(t, reason) }) : words;
}
/** notFound · parentLink · rootLink · notDirectory · permissionDenied · invalidPath · ioError; unknown: with its code. */
export function reasonWords(t: T, reason: string): string {
  return knownOr(t, "archivedWs.reason", reason, "archivedWs.reason.other");
}
/** The scan job: queued · running · cancelling · publishing; unknown: with its code. */
export function scanStatusWords(t: T, status: string): string {
  return knownOr(t, "archivedWs.scanStatus", status, "archivedWs.scanStatus.other");
}
/** The row state when it says something (ready says nothing). */
export function stateWords(t: T, state: string): string | null {
  if (state === "ready") return null;
  return knownOr(t, "archivedWs.state", state, "archivedWs.state.other");
}
export function phaseWords(t: T, phase: string): string {
  return knownOr(t, "archivedWs.phase", phase, "archivedWs.phase.other");
}
