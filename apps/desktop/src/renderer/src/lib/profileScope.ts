// 项目可用 Profile (cutex `project-profile-scope-v1`, owner 2026-12-15; @cutex-desktop/cutex-client/profileScope): each
// project's Profile list (empty: no limit), its default and the members outside it, read per project on its host. The
// settings editor (module profile-scope) writes the whole setting, revision-checked; a conflict reads it again. The tags
// (项目成员, 新建智能体, 换 Profile) read the same value. A host without the capability: no value, nothing shows.
// Read again: when the editor or the members page opens, after a save, and when a shown read's roster has a member on
// another Profile or joining / leaving it (one read per project per tick; a switch after the turn lands later). Owner
// only (shared/users OWNER_ONLY_CAPABILITIES): a host that stops advertising the capability (an older cutex, another
// identity) drops its reads and is never asked again.
import { useEffect, useState } from "react";
import { create } from "zustand";
import { PROJECT_PROFILE_SCOPE_FEATURE, PROFILE_SCOPE_CONFLICT_CODE, type ProjectProfileScope, type ProjectProfileScopeWrite } from "@cutex-desktop/cutex-client/profileScope";
import type { JobResult, ProfileItem } from "../../../shared/ipc";
import { hostApi } from "./hostLists";
import { cachedProfileList, loadProfileList, onProfileListChange } from "./profileSnapshot";
import { featuresOf, sidebarOf, useApp } from "../store";
import { errorCode } from "./transientError";
import { onHostReset } from "./hostSwitch";

/** A read: loading (no value yet), a value, or the host's refusal (its raw code kept; the earlier value stays). */
export type ScopeRead = { status: "loading"; value?: ProjectProfileScope } | { status: "ok"; value: ProjectProfileScope } | { status: "error"; code: string; message: string; value?: ProjectProfileScope };

const key = (hostId: string, projectId: string) => `${hostId}\n${projectId}`;

export const useProfileScopes = create<{ reads: Record<string, ScopeRead> }>(() => ({ reads: {} }));
const put = (k: string, read: ScopeRead) => useProfileScopes.setState((s) => ({ reads: { ...s.reads, [k]: read } }));

const seq = new Map<string, number>();
/** Bumped when a host drops its reads: a read or a save sent before is not taken back in. */
const hostEpoch = new Map<string, number>();
/** The roster signature (rosterSig) each project's last read was sent with: a different roster reads it again. */
const rosterAt = new Map<string, string>();

const run = async <T,>(call: () => Promise<JobResult<T>>): Promise<JobResult<T>> => {
  try {
    return await call();
  } catch (e) {
    return { ok: false, code: "unreachable", message: e instanceof Error ? e.message : String(e) };
  }
};

const scopeOn = (hostId: string) => featuresOf(useApp.getState(), hostId).has(PROJECT_PROFILE_SCOPE_FEATURE);

// A host's reads go when its connection is replaced (onHostReset) or it stops advertising the capability, also while no
// page shows them: a New Agent page opened later reads the project again instead of picking an old default.
const cachedHosts = new Set<string>();
let stopWatching: (() => void) | undefined;
function trackHost(hostId: string): void {
  cachedHosts.add(hostId);
  stopWatching ??= useApp.subscribe((s, old) => {
    if (s.features === old.features && s.byHost === old.byHost && s.hosts === old.hosts) return;
    for (const h of cachedHosts) if (!scopeOn(h)) dropHost(h);
  });
}

/** Take in a value unless a newer revision is already shown (a late save reply or read never steps back). */
function accept(k: string, value: ProjectProfileScope): void {
  const shown = useProfileScopes.getState().reads[k]?.value;
  if (shown && value.revision < shown.revision) return;
  put(k, { status: "ok", value });
}

/** Read a project's setting again (the latest read wins). Not asked of a host without the capability. */
export async function loadProfileScope(hostId: string, projectId: string): Promise<void> {
  if (!scopeOn(hostId)) return;
  const k = key(hostId, projectId);
  const prev = useProfileScopes.getState().reads[k];
  if (!prev) put(k, { status: "loading" });
  const mine = (seq.get(k) ?? 0) + 1;
  seq.set(k, mine);
  const epoch = hostEpoch.get(hostId) ?? 0;
  trackHost(hostId);
  rosterAt.set(k, rosterSig(useApp.getState(), hostId, projectId));
  const r = await run(() => hostApi(hostId).projectProfileScope(projectId));
  if (seq.get(k) !== mine || (hostEpoch.get(hostId) ?? 0) !== epoch || !scopeOn(hostId)) return;
  if (r.ok) accept(k, r.value);
  else put(k, { status: "error", code: r.code, message: r.message, value: useProfileScopes.getState().reads[k]?.value });
}

/** Forget a host's reads (it stopped advertising the capability: an older cutex, another identity). */
function dropHost(hostId: string): void {
  cachedHosts.delete(hostId);
  hostEpoch.set(hostId, (hostEpoch.get(hostId) ?? 0) + 1);
  const reads = useProfileScopes.getState().reads;
  const gone = Object.keys(reads).filter((k) => k.startsWith(`${hostId}\n`));
  for (const k of gone) rosterAt.delete(k);
  if (!gone.length) return;
  useProfileScopes.setState({ reads: Object.fromEntries(Object.entries(reads).filter(([k]) => !gone.includes(k))) });
}

type RosterRow = { cutexSessionId: string; profile?: string | null };
type Sidebar = ReturnType<typeof sidebarOf>;
/**
 * Per roster snapshot: each project's members with their Profile ("session:profile", sorted), built in one pass and
 * shared by every tag (built again only when the rows or the lists are other objects).
 */
type RosterIndex = { rows: unknown; active: unknown; retired: unknown; index: Map<string, string> };
const rosterIndex = new WeakMap<NonNullable<Sidebar>, RosterIndex>();
function indexOf(sidebar: NonNullable<Sidebar>): Map<string, string> {
  const held = rosterIndex.get(sidebar);
  if (held && held.rows === sidebar.hostRows && held.active === sidebar.active && held.retired === sidebar.retired) return held.index;
  const listed = new Map<string, RosterRow>();
  for (const r of [...((sidebar.active ?? []) as RosterRow[]), ...((sidebar.retired ?? []) as RosterRow[])]) listed.set(r.cutexSessionId, r);
  const byProject = new Map<string, string[]>();
  for (const [sid, r] of Object.entries(sidebar.hostRows ?? {})) {
    const p = r?.projectId;
    if (!p) continue;
    const list = byProject.get(p) ?? [];
    list.push(`${sid}:${r.profile ?? listed.get(sid)?.profile ?? ""}`);
    byProject.set(p, list);
  }
  const index = new Map([...byProject].map(([p, list]) => [p, list.sort().join("|")]));
  rosterIndex.set(sidebar, { rows: sidebar.hostRows, active: sidebar.active, retired: sidebar.retired, index });
  return index;
}
/** The project's members on the roster with their Profile: a change reads the project again. */
function rosterSig(s: Parameters<typeof sidebarOf>[0], hostId: string, projectId: string): string {
  const sidebar = sidebarOf(s, hostId);
  return sidebar ? indexOf(sidebar).get(projectId) ?? "" : "";
}

/** One read per project for the changes seen in the same tick (every tag of the project sees the same change). */
const queued = new Set<string>();
function reloadSoon(hostId: string, projectId: string): void {
  const k = key(hostId, projectId);
  if (queued.has(k)) return;
  queued.add(k);
  queueMicrotask(() => {
    queued.delete(k);
    void loadProfileScope(hostId, projectId);
  });
}

/**
 * Save the whole setting. Its result is taken in unless a newer revision is shown already (a read that crossed it) or the
 * host dropped its reads meanwhile; a read in flight is kept. A revision conflict reads the current setting again.
 */
export async function saveProfileScope(hostId: string, projectId: string, write: ProjectProfileScopeWrite): Promise<JobResult<ProjectProfileScope>> {
  const k = key(hostId, projectId);
  const epoch = hostEpoch.get(hostId) ?? 0;
  const sentWith = rosterSig(useApp.getState(), hostId, projectId);
  const r = await run(() => hostApi(hostId).setProjectProfileScope(projectId, write));
  const current = (hostEpoch.get(hostId) ?? 0) === epoch && scopeOn(hostId);
  if (r.ok && current) {
    // The revision is the policy's: at the same revision, a read made with a newer roster (its members outside) stays.
    const shown = useProfileScopes.getState().reads[k]?.value;
    if (!(shown && shown.revision === r.value.revision && rosterAt.get(k) !== sentWith)) {
      accept(k, r.value);
      rosterAt.set(k, sentWith);
    }
  }
  else if (!r.ok && r.code === PROFILE_SCOPE_CONFLICT_CODE && current) void loadProfileScope(hostId, projectId);
  return r;
}

/** The host advertises project-profile-scope-v1. */
export function useProfileScopeOn(hostId: string | null | undefined): boolean {
  return useApp((s) => !!hostId && featuresOf(s, hostId).has(PROJECT_PROFILE_SCOPE_FEATURE));
}

/**
 * A project's read (read once when first asked for here); null without the capability or without a project. `fresh`:
 * read again on mount (the editor, the members page). Whenever the roster differs from the one the last read was sent
 * with (a member on another Profile, joining or leaving, also while nothing showed it), the project is read again.
 */
export function useProfileScope(hostId: string | null | undefined, projectId: string | null | undefined, fresh = false): ScopeRead | null {
  const on = useProfileScopeOn(hostId);
  const k = on && hostId && projectId ? key(hostId, projectId) : null;
  const read = useProfileScopes((s) => (k ? s.reads[k] ?? null : null));
  const sig = useApp((s) => (k && hostId && projectId ? rosterSig(s, hostId, projectId) : ""));
  useEffect(() => {
    if (hostId && !on) dropHost(hostId);
  }, [hostId, on]);
  useEffect(() => {
    if (!k || !hostId || !projectId) return;
    if (fresh || !useProfileScopes.getState().reads[k]) void loadProfileScope(hostId, projectId);
  }, [k, hostId, projectId, fresh]);
  useEffect(() => {
    if (!k || !hostId || !projectId || !read || read.status === "loading") return;
    if (rosterAt.has(k) && rosterAt.get(k) !== sig) reloadSoon(hostId, projectId);
  }, [k, sig, read, hostId, projectId]);
  return k ? read ?? { status: "loading" } : null;
}

/** The value of a read, when the list limits anything (an empty list: no limit, no tags). */
export function limitingScope(read: ScopeRead | null): ProjectProfileScope | null {
  const v = read?.value;
  return v && v.allowedProfileIds.length > 0 ? v : null;
}

/** The host's Profiles and the last read's failure (its raw code), with a retry. */
export type HostProfilesRead = { list: ProfileItem[] | null; error: { code: string; message: string } | null; retry: () => void };

/** The host's Profiles (cached list first; read in the background). Another host's list or a late read never shows. */
export function useHostProfilesRead(hostId: string | null | undefined): HostProfilesRead {
  const [state, setState] = useState<{ host: string | null; list: ProfileItem[] | null; error: HostProfilesRead["error"] }>(() => ({ host: hostId ?? null, list: hostId ? cachedProfileList(hostId)?.profiles ?? null : null, error: null }));
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!hostId) return;
    let live = true;
    const cached = () => cachedProfileList(hostId)?.profiles ?? null;
    setState((s) => ({ host: hostId, list: cached(), error: s.host === hostId ? s.error : null }));
    loadProfileList(hostId).then(
      (r) => live && setState({ host: hostId, list: r?.profiles ?? cached(), error: r ? null : { code: "unavailable", message: "" } }),
      (e) => live && setState({ host: hostId, list: cached(), error: { code: errorCode(e) ?? "unreachable", message: e instanceof Error ? e.message : String(e) } }),
    );
    const off = onProfileListChange(() => live && setState((s) => ({ ...s, host: hostId, list: cached() ?? s.list })));
    return () => {
      live = false;
      off();
    };
  }, [hostId, tick]);
  const mine = state.host === (hostId ?? null) ? state : { list: hostId ? cachedProfileList(hostId)?.profiles ?? null : null, error: null };
  return { list: mine.list, error: mine.error, retry: () => setTick((n) => n + 1) };
}

/** The host's Profiles (useHostProfilesRead without its failure). */
export function useHostProfiles(hostId: string | null | undefined): ProfileItem[] | null {
  return useHostProfilesRead(hostId).list;
}

onHostReset(dropHost);
