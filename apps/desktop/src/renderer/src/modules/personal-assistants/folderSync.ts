// 项目范围 folder rules stay live (Alice 2026-11-28, delegation-8ab6f4; owner accepted folder ids and member refs in
// cutex as the authority): a folder rule names the folder by id and cutex covers whatever its catalog lists as members,
// so this app keeps the catalog in step with the owner's sidebar folders by itself. Without that a folder rule would be
// a snapshot of the day it was saved.
//
// Which folders: every folder the host's catalog already has (cutex got it because a rule named it: the scope card
// writes the folders a rule names before saving the rule, ./ProjectScopeCard) plus the ones a save asks for. Not every
// sidebar folder: a host whose assistants name no folder gets no catalog writes, and none of these reads need each
// assistant's scope (one GET of the catalog per host and change). A folder deleted from the sidebar stays in the
// catalog with no members: its rules then cover nothing, and the scope stays ready (cutex fails a scope closed on a
// folder it does not know).
//
// When: on hosts announcing PA_PROJECT_SCOPE_FEATURE, once when the host comes online (edits made while away) and after
// sidebar folder edits (debounced). A write whose outcome is unknown (no reply, host gone) stays pending and is retried
// with the same action id when the host is back (or after RETRY_MS while it stays online); a revision conflict reads
// the catalog again and merges. The nav badge keeps it running (./useAssistantsBadge).
import { create } from "zustand";
import { getUiPrefs, subscribeUiPrefs } from "../../lib/prefs";
import { paErrorCode, STALE_CODES } from "../../lib/personalAssistants";
import type { SidebarSection } from "../../lib/sidebarSections";
import { phase1 } from "./phase1Api";
import type { PaProjectFolder, PaProjectFolders } from "./phase1Contract";
import { retryId, type RetryId } from "./retryId";
import { folderMembers, mergedFolders } from "./scopeRules";

export type FolderSyncState = "synced" | "syncing" | "pending" | "failed";
export interface FolderSyncStatus {
  state: FolderSyncState;
  /** When cutex last confirmed the catalog matches the sidebar (ms). */
  at: number | null;
  /** The last failure, as the host said it. */
  error: unknown;
}
export const useFolderSync = create<{ byHost: Record<string, FolderSyncStatus> }>(() => ({ byHost: {} }));

export const FOLDER_SYNC_DEBOUNCE_MS = 800;
export const FOLDER_SYNC_RETRY_MS = 30_000;
const CONFLICT_TRIES = 3;

interface HostLink {
  /** Online and announcing the project-scope feature. */
  live: boolean;
  instanceId: string | null;
}
const hosts = new Map<string, HostLink>();
/** Folder ids a save asked for (on top of those the catalog has). */
const asked = new Map<string, Set<string>>();
/** Hosts with an edit not yet in cutex (or not yet checked since they came online). */
const dirty = new Set<string>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const retries = new Map<string, RetryId>();
const running = new Map<string, Promise<PaProjectFolders | null>>();
let lastSections: readonly SidebarSection[] | null = null;
let unsubscribe: (() => void) | null = null;

const setStatus = (hostId: string, patch: Partial<FolderSyncStatus>) =>
  useFolderSync.setState((s) => ({ byHost: { ...s.byHost, [hostId]: { state: "synced", at: null, error: null, ...s.byHost[hostId], ...patch } } }));

/** A sidebar folder as cutex's catalog holds it (members of every host: cutex uses its own active ones). */
export function catalogFolder(section: Pick<SidebarSection, "id" | "name" | "members">, instanceOf: (hostId: string) => string | null): PaProjectFolder {
  return { id: section.id, name: section.name, members: folderMembers(section.members, instanceOf) };
}

/** The folders to write for `ids`: the sidebar's version, or (deleted from the sidebar) the catalog's with no members. */
export function wantedFolders(ids: Iterable<string>, catalog: readonly PaProjectFolder[], sections: readonly SidebarSection[], instanceOf: (hostId: string) => string | null): PaProjectFolder[] {
  const out: PaProjectFolder[] = [];
  for (const id of new Set(ids)) {
    const s = sections.find((x) => x.id === id);
    if (s) out.push(catalogFolder(s, instanceOf));
    else {
      const old = catalog.find((f) => f.id === id);
      if (old) out.push({ id, name: old.name, members: [] });
    }
  }
  return out;
}

const instanceOf = (hostId: string) => hosts.get(hostId)?.instanceId ?? null;
const retryOf = (hostId: string) => {
  let r = retries.get(hostId);
  if (!r) retries.set(hostId, (r = retryId("project-folders")));
  return r;
};

/** One pass for `hostId`: read the catalog, write the folders that differ. Null when there was nothing to keep. */
async function syncOnce(hostId: string): Promise<PaProjectFolders | null> {
  const retry = retryOf(hostId);
  for (let i = 0; ; i++) {
    const cur = await phase1.projectFolders(hostId);
    const ids = [...cur.folders.map((f) => f.id), ...(asked.get(hostId) ?? [])];
    const next = ids.length ? mergedFolders(cur.folders, wantedFolders(ids, cur.folders, getUiPrefs().sidebarSections, instanceOf)) : null;
    if (!next) return cur;
    const input = { expectedRevision: cur.revision, folders: next };
    try {
      const out = await phase1.saveProjectFolders(hostId, { actionId: retry.next(input), ...input });
      retry.settle();
      return out;
    } catch (e) {
      retry.settle(e);
      if (!STALE_CODES.has(paErrorCode(e) ?? "") || i + 1 >= CONFLICT_TRIES) throw e;
    }
  }
}

/** Runs a pass now (joining one under way); the catalog cutex holds after it. */
function run(hostId: string): Promise<PaProjectFolders | null> {
  const busy = running.get(hostId);
  if (busy) return busy.catch(() => null).then(() => run(hostId));
  clearTimeout(timers.get(hostId));
  timers.delete(hostId);
  setStatus(hostId, { state: "syncing" });
  const p = syncOnce(hostId).then(
    (cat) => {
      dirty.delete(hostId);
      setStatus(hostId, { state: "synced", at: Date.now(), error: null });
      return cat;
    },
    (e: unknown) => {
      dirty.add(hostId);
      // No code: no answer (offline, lost reply) → pending, retried with the same id; a refusal → failed until the next edit.
      const pending = !paErrorCode(e);
      setStatus(hostId, { state: pending ? "pending" : "failed", error: e });
      if (pending && hosts.get(hostId)?.live) schedule(hostId, FOLDER_SYNC_RETRY_MS);
      throw e;
    },
  ).finally(() => running.delete(hostId));
  running.set(hostId, p);
  return p;
}

function schedule(hostId: string, ms = FOLDER_SYNC_DEBOUNCE_MS): void {
  dirty.add(hostId);
  if (!hosts.get(hostId)?.live) {
    setStatus(hostId, { state: "pending" });
    return;
  }
  clearTimeout(timers.get(hostId));
  timers.set(hostId, setTimeout(() => void run(hostId).catch(() => {}), ms));
}

/** The paired hosts as the module sees them; a host that becomes live is checked (and written) right away. */
export function setFolderSyncHosts(list: readonly { hostId: string; live: boolean; instanceId: string | null }[]): void {
  ensureSubscribed();
  const seen = new Set<string>();
  for (const h of list) {
    seen.add(h.hostId);
    const before = hosts.get(h.hostId);
    hosts.set(h.hostId, { live: h.live, instanceId: h.instanceId });
    if (h.live && !before?.live) {
      dirty.add(h.hostId);
      schedule(h.hostId, 0);
    }
    if (!h.live) {
      clearTimeout(timers.get(h.hostId));
      timers.delete(h.hostId);
      if (dirty.has(h.hostId)) setStatus(h.hostId, { state: "pending" });
    }
  }
  for (const id of [...hosts.keys()]) if (!seen.has(id)) hosts.delete(id);
}

/**
 * The scope card's save: the folders its rules name go into the catalog now (and are kept in step from then on).
 * Rejects like the write (the card says why); the catalog cutex holds otherwise.
 */
export function syncFoldersNow(hostId: string, ids: readonly string[]): Promise<PaProjectFolders | null> {
  ensureSubscribed();
  if (ids.length) {
    const set = asked.get(hostId) ?? new Set<string>();
    for (const id of ids) set.add(id);
    asked.set(hostId, set);
  }
  dirty.add(hostId);
  return run(hostId);
}

/** Sidebar folders changed: every live host checks its catalog after the debounce. */
function onPrefs(): void {
  const sections = getUiPrefs().sidebarSections;
  if (sections === lastSections) return;
  const before = lastSections;
  lastSections = sections;
  if (before && JSON.stringify(before.map(({ id, name, members }) => [id, name, members])) === JSON.stringify(sections.map(({ id, name, members }) => [id, name, members]))) return;
  for (const [hostId] of hosts) schedule(hostId);
}

function ensureSubscribed(): void {
  if (unsubscribe) return;
  lastSections = getUiPrefs().sidebarSections;
  unsubscribe = subscribeUiPrefs(onPrefs);
}

/** Tests: forget everything. */
export function resetFolderSync(): void {
  unsubscribe?.();
  unsubscribe = null;
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  hosts.clear();
  asked.clear();
  dirty.clear();
  retries.clear();
  running.clear();
  lastSections = null;
  useFolderSync.setState({ byHost: {} });
}
