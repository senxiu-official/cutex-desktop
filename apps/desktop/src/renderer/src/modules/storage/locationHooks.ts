// Settings → 存储: the host's default directories and Native archive (shared/storageLocations.ts). Each read and write
// is bound to the host it started on; a reply for a host the page left is dropped.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ArchiveJob, ArchiveJobRow, ArchiveLocation, ArchivePreview, DefaultDirectories, DefaultDirectoryChanges, StorageLocationRefusal, StorageLocationResult } from "../../../../shared/storageLocations";
import { apiFor } from "../../bridge";

const thrown = (error: unknown): StorageLocationRefusal => ({ code: "unreachable", message: error instanceof Error ? error.message : String(error) });

/** A call that yields a refusal value; a thrown error (offline, IPC) becomes `unreachable`. */
async function settle<T>(run: () => Promise<StorageLocationResult<T>>): Promise<StorageLocationResult<T>> {
  try { return await run(); } catch (error) { return { ok: false, error: thrown(error) }; }
}

/** Keeps a callback from writing state after the host changed or the page closed. */
function useLive(hostId: string) {
  const epoch = useRef(0);
  useEffect(() => { const mine = ++epoch.current; return () => { if (epoch.current === mine) epoch.current++; }; }, [hostId]);
  return useCallback(() => { const mine = epoch.current; return () => mine === epoch.current; }, []);
}

export function useDefaultDirectories(hostId: string, enabled: boolean) {
  const [data, setData] = useState<DefaultDirectories | null>(null);
  const [error, setError] = useState<StorageLocationRefusal | null>(null);
  /** The last save was refused because the settings changed elsewhere: the values shown are fresh now. */
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const live = useLive(hostId);
  const load = useCallback(async () => {
    const current = live();
    const r = await settle(() => apiFor(hostId).storageDefaultDirectories());
    if (!current()) return;
    if (r.ok) { setData(r.value); setError(null); } else setError(r.error);
  }, [hostId, live]);
  useEffect(() => { setData(null); setError(null); setConflict(false); if (enabled) void load(); }, [enabled, load]);
  /** Saves one change at once (no confirm: it only affects new sessions). A stale revision reloads and says so. */
  const save = useCallback(async (changes: DefaultDirectoryChanges): Promise<StorageLocationRefusal | null> => {
    if (!data) return null;
    const current = live();
    setBusy(true); setConflict(false);
    const r = await settle(() => apiFor(hostId).setStorageDefaultDirectories(data.revision, changes));
    if (!current()) return null;
    setBusy(false);
    if (r.ok) { setData(r.value); return null; }
    if ((r.error.reasonCode ?? r.error.code) === "directory_settings_conflict") { setConflict(true); await load(); return null; }
    return r.error;
  }, [data, hostId, live, load]);
  /** A settings view another call returned (重新绑定 answers with it). */
  const adopt = useCallback((value: DefaultDirectories) => setData(value), []);
  return { data, error, conflict, busy, load, save, adopt };
}

export function useColdArchive(hostId: string, enabled: boolean) {
  const [location, setLocation] = useState<ArchiveLocation | null>(null);
  const [error, setError] = useState<StorageLocationRefusal | null>(null);
  const [jobs, setJobs] = useState<ArchiveJobRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<ArchivePreview | null>(null);
  const [job, setJob] = useState<ArchiveJob | null>(null);
  const [actionError, setActionError] = useState<StorageLocationRefusal | null>(null);
  const live = useLive(hostId);
  const loadJobs = useCallback(async () => {
    const current = live();
    const r = await settle(() => apiFor(hostId).archiveJobs());
    if (!current() || !r.ok) return;
    setJobs(r.value.jobs);
  }, [hostId, live]);
  const load = useCallback(async () => {
    const current = live();
    const r = await settle(() => apiFor(hostId).archiveLocation());
    if (!current()) return;
    if (r.ok) { setLocation(r.value); setError(null); void loadJobs(); } else setError(r.error);
  }, [hostId, live, loadJobs]);
  useEffect(() => {
    setLocation(null); setError(null); setJobs(null); setPreview(null); setJob(null); setActionError(null);
    if (enabled) void load();
  }, [enabled, load]);
  const run = useCallback(async <T,>(call: () => Promise<StorageLocationResult<T>>, done: (value: T) => void) => {
    const current = live();
    setBusy(true); setActionError(null);
    const r = await settle(call);
    if (!current()) return false;
    setBusy(false);
    if (r.ok) done(r.value); else setActionError(r.error);
    return r.ok;
  }, [live]);
  /** A location change (no confirm: nothing moves until a run, and existing archives keep their recorded place). */
  const setPlace = (input: { path?: string | null; automatic?: boolean }) => run(() => apiFor(hostId).setArchiveLocation(input), (value) => { setLocation(value); setPreview(null); });
  const startPreview = (sessionIds: string[]) => run(() => apiFor(hostId).archivePreview(sessionIds), setPreview);
  const confirm = async () => {
    const id = preview?.previewId;
    if (!id) return;
    if (await run(() => apiFor(hostId).archiveStart(id), (value) => { setJob(value); setPreview(null); })) void loadJobs();
  };
  // The started run: read again every 2 s until it finishes.
  useEffect(() => {
    if (!job || job.state === "finished") return;
    const current = live();
    const timer = window.setInterval(() => {
      void settle(() => apiFor(hostId).archiveJob(job.id)).then((r) => {
        if (!current() || !r.ok) return;
        setJob(r.value);
        if (r.value.state === "finished") void loadJobs();
      });
    }, 2000);
    return () => window.clearInterval(timer);
  }, [job, hostId, live, loadJobs]);
  return { location, error, jobs, busy, preview, job, actionError, load, setPlace, startPreview, confirm, cancelPreview: () => setPreview(null), closeJob: () => setJob(null) };
}
