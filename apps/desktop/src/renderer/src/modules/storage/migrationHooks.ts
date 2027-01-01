// Settings → 存储 → 迁移已有工作区 (cutex storage-workspace-migrations-v1) and the directory recovery placeholder.
// Reads and writes are bound to the host they started on; a reply after the host changed is dropped.
import { useCallback, useEffect, useRef, useState } from "react";
import { WORKSPACE_PREVIEW_LIMIT, type DefaultDirectories, type DirectoryRootStatus, type TempRootRecovery, type StorageLocationRefusal, type StorageLocationResult, type WorkspaceMigrationItem, type WorkspaceMigrationJob, type WorkspaceMigrationPreviewItem } from "../../../../shared/storageLocations";
import { apiFor } from "../../bridge";

async function settle<T>(run: () => Promise<StorageLocationResult<T>>): Promise<StorageLocationResult<T>> {
  try { return await run(); } catch (error) { return { ok: false, error: { code: "unreachable", message: error instanceof Error ? error.message : String(error) } }; }
}
function useLive(hostId: string) {
  const epoch = useRef(0);
  useEffect(() => { const mine = ++epoch.current; return () => { if (epoch.current === mine) epoch.current++; }; }, [hostId]);
  return useCallback(() => { const mine = epoch.current; return () => mine === epoch.current; }, []);
}

/** Terminal stages: nothing more happens to the item. */
export const isTerminal = (item: WorkspaceMigrationItem) => item.stage === "complete" || item.stage === "failed";
/** Not started yet: the job's 取消未开始的项 still applies to it. */
export const isUnstarted = (item: WorkspaceMigrationItem) => item.stage === "waitingForIdle";
/** Restored to the old directory and retrying its start (up to six attempts): cancelling ends the retries. */
export const isRetryingRestart = (item: WorkspaceMigrationItem) => item.reasonCode === "workspace_rollback_restart_retry" && !isTerminal(item);

export function useWorkspaceMigrations(hostId: string, enabled: boolean) {
  const [preview, setPreview] = useState<WorkspaceMigrationPreviewItem[] | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [jobs, setJobs] = useState<WorkspaceMigrationJob[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<StorageLocationRefusal | null>(null);
  const live = useLive(hostId);
  useEffect(() => { setPreview(null); setSelected(new Set()); setJobs([]); setError(null); }, [hostId, enabled]);
  /** Every session of the host, 100 per request (cutex's limit). */
  const runPreview = useCallback(async (sessionIds: string[]) => {
    const current = live();
    setBusy(true); setError(null);
    const items: WorkspaceMigrationPreviewItem[] = [];
    for (let at = 0; at < sessionIds.length; at += WORKSPACE_PREVIEW_LIMIT) {
      const r = await settle(() => apiFor(hostId).workspaceMigrationPreview(sessionIds.slice(at, at + WORKSPACE_PREVIEW_LIMIT)));
      if (!current()) return;
      if (!r.ok) { setBusy(false); setError(r.error); return; }
      items.push(...r.value.items);
    }
    setBusy(false);
    setPreview(items);
    setSelected(new Set(items.filter((item) => item.eligible && item.confirmation).map((item) => item.sessionId)));
  }, [hostId, live]);
  const toggle = (sessionId: string, on: boolean) => setSelected((before) => { const next = new Set(before); if (on) next.add(sessionId); else next.delete(sessionId); return next; });
  /** Starts the chosen items (no confirm: the job waits for the turn to end and the original directory stays). */
  const start = useCallback(async (sessionIds: readonly string[]) => {
    if (!preview) return;
    const sessions = preview.filter((item) => sessionIds.includes(item.sessionId) && item.eligible && item.confirmation).map((item) => ({ sessionId: item.sessionId, confirmation: item.confirmation! }));
    if (!sessions.length) return;
    const current = live();
    setBusy(true); setError(null);
    const r = await settle(() => apiFor(hostId).workspaceMigrationStart(crypto.randomUUID(), sessions));
    if (!current()) return;
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setJobs((before) => [r.value, ...before.filter((job) => job.jobId !== r.value.jobId)]);
    // Started items leave the preview; it can be read again later.
    const started = new Set(sessions.map((s) => s.sessionId));
    // Nothing left to start: the preview closes (it can be read again with 检查).
    setPreview((before) => { const rest = before?.filter((item) => !started.has(item.sessionId)) ?? null; return rest?.some((item) => item.eligible && item.confirmation) ? rest : null; });
    setSelected((before) => new Set([...before].filter((id) => !started.has(id))));
  }, [preview, hostId, live]);
  const cancel = useCallback(async (jobId: string) => {
    const current = live();
    const r = await settle(() => apiFor(hostId).workspaceMigrationCancel(jobId));
    if (!current()) return;
    if (r.ok) setJobs((before) => before.map((job) => (job.jobId === jobId ? r.value : job)));
    else setError(r.error);
  }, [hostId, live]);
  const dismiss = (jobId: string) => setJobs((before) => before.filter((job) => job.jobId !== jobId));
  // Running jobs: read again every 2 s until complete.
  const running = jobs.filter((job) => !job.complete).map((job) => job.jobId).join(",");
  useEffect(() => {
    if (!running) return;
    const current = live();
    const timer = window.setInterval(() => {
      for (const jobId of running.split(",")) {
        void settle(() => apiFor(hostId).workspaceMigrationJob(jobId)).then((r) => {
          if (current() && r.ok) setJobs((before) => before.map((job) => (job.jobId === jobId ? r.value : job)));
        });
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [running, hostId, live]);
  return { preview, selected, jobs, busy, error, runPreview, toggle, start, cancel, dismiss, closePreview: () => setPreview(null) };
}

/** One unavailable temporary root: its affected sessions (every page), 重新绑定 and 改回默认临时目录. */
/** A quick-chat or temporary-project root (storage-directory-root-recovery-v1): its status and 重新绑定. */
export function useDirectoryRootRecovery(hostId: string, rootId: string | null) {
  const [data, setData] = useState<DirectoryRootStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<StorageLocationRefusal | null>(null);
  const live = useLive(hostId);
  const load = useCallback(async () => {
    if (!rootId) return;
    const current = live();
    const r = await settle(() => apiFor(hostId).storageDirectoryRoot(rootId));
    if (!current()) return;
    if (!r.ok) { setError(r.error); return; }
    setData(r.value); setError(null);
  }, [hostId, rootId, live]);
  useEffect(() => { setData(null); setError(null); void load(); }, [load]);
  const rebind = async (expectedRevision: number): Promise<DefaultDirectories | null> => {
    if (!rootId) return null;
    const current = live();
    setBusy(true); setError(null);
    const r = await settle(() => apiFor(hostId).storageDirectoryRootRebind(rootId, expectedRevision));
    if (!current()) return null;
    setBusy(false);
    if (!r.ok) { setError(r.error); return null; }
    void load();
    return r.value;
  };
  return { data, busy, error, rebind };
}

export function useTempRootRecovery(hostId: string, rootId: string | null) {
  const [data, setData] = useState<TempRootRecovery | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<StorageLocationRefusal | null>(null);
  const [updated, setUpdated] = useState<number | null>(null);
  const live = useLive(hostId);
  const load = useCallback(async () => {
    if (!rootId) return;
    const current = live();
    let after: string | undefined;
    let first: TempRootRecovery | null = null;
    // At most 10 pages (1000 sessions); the count says if there are more.
    for (let page = 0; page < 10; page++) {
      const r = await settle(() => apiFor(hostId).storageTempRoot(rootId, after));
      if (!current()) return;
      if (!r.ok) { setError(r.error); return; }
      first = first ? { ...r.value, sessions: [...first.sessions, ...r.value.sessions] } : r.value;
      if (!r.value.next) break;
      after = r.value.next;
    }
    setData(first); setError(null);
  }, [hostId, rootId, live]);
  useEffect(() => { setData(null); setError(null); setUpdated(null); void load(); }, [load]);
  const rebind = async (expectedRevision: number): Promise<DefaultDirectories | null> => {
    if (!rootId) return null;
    const current = live();
    setBusy(true); setError(null);
    const r = await settle(() => apiFor(hostId).storageTempRootRebind(rootId, expectedRevision));
    if (!current()) return null;
    setBusy(false);
    if (!r.ok) { setError(r.error); return null; }
    void load();
    return r.value;
  };
  /** The stopped sessions only (cutex refuses running ones), 100 per request. */
  const resetStopped = async () => {
    if (!rootId || !data) return;
    const current = live();
    const stopped = data.sessions.filter((s) => s.resettable).map((s) => ({ sessionId: s.sessionId, expectedRuntimeGeneration: s.runtimeGeneration }));
    setBusy(true); setError(null); setUpdated(null);
    let total = 0;
    let refused: StorageLocationRefusal | null = null;
    for (let at = 0; at < stopped.length; at += WORKSPACE_PREVIEW_LIMIT) {
      const r = await settle(() => apiFor(hostId).storageTempRootResetSessions(rootId, stopped.slice(at, at + WORKSPACE_PREVIEW_LIMIT)));
      if (!current()) return;
      if (!r.ok) { refused = r.error; break; }
      total += r.value.updated;
    }
    // The list is read again; a refusal (e.g. a session in a workspace migration) stays shown after it.
    await load();
    if (!current()) return;
    setBusy(false);
    if (total > 0 || !refused) setUpdated(total);
    if (refused) setError(refused);
  };
  return { data, busy, error, updated, load, rebind, resetStopped };
}
