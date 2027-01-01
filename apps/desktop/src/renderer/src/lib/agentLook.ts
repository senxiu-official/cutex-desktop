// An agent avatar's look from its id alone (components/Avatar `seed`): which host and Profile it runs
// on — hence its Profile colour and 头像主题 (lib/avatarThemes) — and whether it counts as important
// for 默认头像 = 仅重要智能体 (lib/avatarDefault: Director, pinned, own avatar). Read from the sidebar
// snapshots the store already holds (focus host + other connected hosts), indexed once per snapshot
// set, plus the Profile lists (lib/profileLooks). An id the app does not know (not loaded yet, another
// host not followed) → null: callers keep the colour they were given / the hash colour and the full set.
import { useMemo } from "react";
import type { AvatarMode, HostSessionRow, ProjectSummary, SessionAvatar, SessionBadge, SessionResource } from "@cutex-desktop/protocol";
import type { SidebarSnapshot } from "../../../shared/ipc";
import { portraitKey, portraitRefOf } from "../../../shared/portraitPacks";
import { featuresOf, pinnedOn, useApp } from "../store";
import { distinctMarks } from "./projectMark";
import { isMinorAgent } from "./avatarDefault";
import { listInitials } from "./agentInitials";
import { avatarThemesOf, modelFamily, providerTint, type AvatarThemeId, type ModelFamily, type ProviderTint } from "./avatarThemes";
import { avatarThemesOverride, useUiPrefs } from "./prefs";
import { profileLookOf, useProfileLooksVersion, type ProfileLook } from "./profileLooks";
import { hostProfileColor, profileColor } from "./profileLook";
import { effectiveAvatarStyle, useAvatarStyleVersion, type AvatarStyle } from "./avatarStyle";

interface Entry {
  hostId: string;
  session: SessionResource;
  row: HostSessionRow | undefined;
  isDirector: boolean;
  isOperator?: boolean;
  pinned: boolean;
  /** The one project this agent directs (null: not a Director, or of several). */
  project?: DirectedProject | null;
  /** Its two-letter initials, distinct in its list (initialsOf). */
  initial?: string;
}

/** What the project mark (lib/projectMark) is made from. */
export interface DirectedProject {
  hostId: string;
  id: string;
  name: string;
  badge: string;
  color: string;
  /** The mark's text, distinct among the projects the index holds (lib/projectMark distinctMarks). */
  mark: string;
}

type Index = Map<string, Entry>;

function addSnapshot(index: Index, hostId: string, snapshot: SidebarSnapshot | null, pins: ReadonlySet<string>): void {
  if (!snapshot) return;
  const projects = snapshot.projects?.projects ?? [];
  const directors = new Set(projects.map((p) => p.director_cutex_session_id).filter((id): id is string => !!id));
  const initials = initialsOf(snapshot);
  for (const session of [...snapshot.active, ...snapshot.retired]) {
    const id = session.cutexSessionId;
    if (index.has(id)) continue;
    index.set(id, { hostId, session, row: snapshot.hostRows[id], isDirector: directors.has(id), isOperator: !directors.has(id) && !!snapshot.hostRows[id]?.projectId && snapshot.projectOperators?.[snapshot.hostRows[id]!.projectId!]?.includes(id) === true, pinned: pins.has(id), project: directedProject(projects, hostId, id), initial: initials.get(id) });
  }
}

/**
 * Two-letter initials of a host's agents (lib/agentInitials listInitials) over the lists the sidebar shows (lib/sidebar):
 * a project's agents (its slug / shared prefix skipped) and the independent ones, live and retired apart — so an agent
 * has the same letters in every place, not only where a caller passes the row's `initial` (owner 2026-11-01).
 */
function initialsOf(snapshot: SidebarSnapshot): Map<string, string> {
  const names = new Map((snapshot.projects?.projects ?? []).map((p) => [p.project_id, p.presentation?.display_name || p.project_id]));
  const out = new Map<string, string>();
  for (const sessions of [snapshot.active, snapshot.retired]) {
    const lists = new Map<string, SessionResource[]>();
    for (const s of sessions) {
      const projectId = snapshot.hostRows[s.cutexSessionId]?.projectId ?? "";
      const list = lists.get(projectId);
      if (list) list.push(s);
      else lists.set(projectId, [s]);
    }
    for (const [projectId, list] of lists) {
      const items = list.map((s) => ({ key: s.cutexSessionId, name: s.displayName, order: s.createdAt }));
      for (const [id, initial] of listInitials(items, projectId ? [projectId, names.get(projectId) ?? projectId] : [], !!projectId)) out.set(id, initial);
    }
  }
  return out;
}

/** The single project `id` directs, or null (not a Director / several projects). */
function directedProject(projects: readonly ProjectSummary[], hostId: string, id: string): DirectedProject | null {
  const mine = projects.filter((p) => p.director_cutex_session_id === id);
  const p = mine.length === 1 ? mine[0]! : null;
  return p ? { hostId, id: p.project_id, name: p.presentation?.display_name || p.project_id, badge: p.presentation?.badge_label ?? "", color: p.presentation?.color ?? "blue", mark: "" } : null;
}

let memo: { sidebar: unknown; byHost: unknown; pinned: unknown; focus: string; index: Index; scopes: Map<string, Index> } | null = null;
const EMPTY_INDEX: Index = new Map();

type IndexSource = { sidebar: SidebarSnapshot | null; byHost: Record<string, { sidebar: SidebarSnapshot | null }>; pinned: ReadonlySet<string>; hosts: { active?: string } | null };

/** seed → entry on the requested host, or over all snapshots with the focus host first. */
export function agentIndex(s: IndexSource, hostId?: string | null): Index {
  const focus = s.hosts?.active ?? "local";
  if (!memo || memo.sidebar !== s.sidebar || memo.byHost !== s.byHost || memo.pinned !== s.pinned || memo.focus !== focus) {
    const index: Index = new Map();
    const scopes = new Map<string, Index>();
    const projects = new Map<string, DirectedProject>();
    const add = (id: string, snapshot: SidebarSnapshot | null, pins: ReadonlySet<string>) => {
      const scoped: Index = new Map();
      addSnapshot(scoped, id, snapshot, pins);
      scopes.set(id, scoped);
      for (const [seed, entry] of scoped) {
        if (!index.has(seed)) index.set(seed, entry);
        if (entry.project) projects.set(`${id}/${entry.project.id}`, entry.project);
      }
    };
    add(focus, s.sidebar, s.pinned);
    for (const [id, slice] of Object.entries(s.byHost)) if (id !== focus) add(id, slice.sidebar, pinnedOn(id));
    const marks = distinctMarks(Array.from(projects, ([key, p]) => ({ key, name: p.name, badge: p.badge })));
    for (const [key, p] of projects) p.mark = marks.get(key) ?? "";
    memo = { sidebar: s.sidebar, byHost: s.byHost, pinned: s.pinned, focus, index, scopes };
  }
  return hostId ? memo.scopes.get(hostId) ?? EMPTY_INDEX : memo.index;
}

const projectKeyOf = (hostId: string, projectId: string | null | undefined) => `${hostId}\u0000${projectId ?? ""}`;
const NO_PORTRAITS: ReadonlySet<string> = new Set();
let worn: { index: Index; byProject: Map<string, Set<string>> } | null = null;

/**
 * The 拟人头像 pictures (`pack/theme/stem`) stored by the agents of a project (`projectId` null = no project) on a
 * host, over every snapshot the store holds. A new agent's pick skips them — when it is stored (the 新建 page,
 * 显示头像, lib/portraitSave) and when it is only drawn (components/Avatar), so both are the same picture.
 */
export function portraitsWornIn(index: Index, hostId: string, projectId: string | null | undefined): ReadonlySet<string> {
  if (projectId == null) return NO_PORTRAITS;
  if (worn?.index !== index) {
    const byProject = new Map<string, Set<string>>();
    for (const e of index.values()) {
      const ref = portraitRefOf(e.session.avatar);
      if (!ref) continue;
      const k = projectKeyOf(e.hostId, e.row?.projectId);
      let set = byProject.get(k);
      if (!set) byProject.set(k, (set = new Set()));
      set.add(portraitKey(ref));
    }
    worn = { index, byProject };
  }
  return worn.byProject.get(projectKeyOf(hostId, projectId)) ?? NO_PORTRAITS;
}

/**
 * Avatar: the pictures agent `seed`'s pick skips (portraitsWornIn of its project); empty for an agent with an avatar
 * of its own or one the app does not hold. Subscribed as a string, so a sidebar refresh that leaves them alone
 * re-renders nothing.
 */
export function useProjectPortraitsWorn(seed: string | null | undefined, ownAvatar: boolean): ReadonlySet<string> {
  const joined = useApp((s) => {
    if (!seed || ownAvatar) return "";
    const index = agentIndex(s);
    const entry = index.get(seed);
    return entry ? [...portraitsWornIn(index, entry.hostId, entry.row?.projectId)].sort().join("\n") : "";
  });
  return useMemo(() => (joined ? new Set(joined.split("\n")) : NO_PORTRAITS), [joined]);
}

// The same immutable index is read by every mounted avatar, even on unrelated store updates.
type StylePool = {
  owners: Map<string, string | null>;
  ordered: readonly string[];
  joined: string;
  withoutOwn: Map<string, string>;
};
const stylePools = new WeakMap<Index, Map<string, StylePool>>();

function styleKey(entry: Entry): string | null {
  const avatar = entry.session.avatar;
  const portrait = portraitRefOf(avatar);
  return portrait ? portraitKey(portrait) : avatar?.kind === "emoji" ? avatar.value : null;
}

export function projectStyleKeys(index: Index, seed: string): string {
  const entry = index.get(seed);
  if (entry?.row?.projectId == null) return "";
  let pools = stylePools.get(index);
  if (!pools) {
    pools = new Map();
    for (const [id, other] of index) {
      if (other.row?.projectId == null) continue;
      const key = styleKey(other);
      if (!key) continue;
      const project = projectKeyOf(other.hostId, other.row.projectId);
      let pool = pools.get(project);
      if (!pool) pools.set(project, (pool = { owners: new Map(), ordered: [], joined: "", withoutOwn: new Map() }));
      pool.owners.set(key, pool.owners.has(key) ? null : id);
    }
    for (const pool of pools.values()) {
      pool.ordered = [...pool.owners.keys()].sort();
      pool.joined = pool.ordered.join("\n");
    }
    stylePools.set(index, pools);
  }
  const pool = pools.get(projectKeyOf(entry.hostId, entry.row.projectId));
  if (!pool) return "";
  // A draft may replace the stored avatar. Exclude its key only for the sole wearer.
  const cached = pool.withoutOwn.get(seed);
  if (cached !== undefined) return cached;
  const own = styleKey(entry);
  if (!own || pool.owners.get(own) !== seed) return pool.joined;
  const withoutOwn = pool.ordered.filter(key => key !== own).join("\n");
  pool.withoutOwn.set(seed, withoutOwn);
  return withoutOwn;
}

/** Shared portrait/emoji pool for the style rendered before its first fixed save. */
export function useProjectStyleWorn(seed: string | null | undefined, ownAvatar: boolean, hostId?: string): ReadonlySet<string> {
  const select = useMemo(() => {
    let previous: Index | undefined;
    let keys = "";
    return (s: IndexSource) => {
      if (!seed || ownAvatar) return "";
      const index = agentIndex(s, hostId);
      if (index !== previous) {
        keys = projectStyleKeys(index, seed);
        previous = index;
      }
      return keys;
    };
  }, [hostId, seed, ownAvatar]);
  const joined = useApp(select);
  return useMemo(() => joined ? new Set(joined.split("\n")) : NO_PORTRAITS, [joined]);
}

/** The Profile an agent runs on (as the sidebar names it: launched, else configured). */
export const sessionProfileName = (session: SessionResource): string | null => session.launchedProfile ?? session.configuredProfile ?? session.profile ?? null;

/** Model / runtime of an agent whose Profile is not in a loaded list: what the session itself says. */
function sessionModelFacts(session: SessionResource): { model: string | null; cliKind: string | null } {
  const claude = !!session.runtime?.claudeRuntime || /claude/i.test(String(session.runtime?.backend ?? "")) || /claude/i.test(session.native?.schema?.protocol ?? "");
  const defaults = session.runtimeDefaults as { model?: unknown } | null;
  const model = session.effectiveNextLaunch?.model ?? (typeof defaults?.model === "string" ? defaults.model : null);
  return { model: model ?? null, cliKind: claude ? "claude" : null };
}

export interface AgentLook {
  hostId?: string;
  style?: AvatarStyle;
  avatarMode?: AvatarMode;
  fixedLetter?: boolean;
  /** Profile colour (its own / cutex's effective, else the Profile name's hash); null = Profile unknown. */
  color: string | null;
  /** The Profile's 头像主题 (lib/avatarThemes themedEmoji picks from their union). */
  themes: AvatarThemeId[];
  /** The Profile's model family: the provider colour of 头像底色 = 按模型 (components/Avatar). */
  family: ModelFamily;
  /** The provider colour of the avatar's outline (and 头像底色 = 按模型's backdrop): the family, or Qwen (lib/avatarThemes providerTint). */
  tint?: ProviderTint;
  isDirector: boolean;
  isOperator?: boolean;
  pinned: boolean;
  project: DirectedProject | null;
  /** Two-letter initials, distinct in the agent's list (lib/agentInitials listInitials): what its letter tile shows everywhere. */
  initial?: string;
  /** The owner's badge on the agent (cutex `badge`; null where its host lacks session-badge): drawn as the avatar's
   *  mark (lib/projectMark avatarMark). */
  badge?: SessionBadge | null;
}

/** Pure: the look of an indexed agent, given its Profile (null = not in a loaded list) and the owner's theme choice. */
export function lookOf(entry: Entry, profile: ProfileLook | null, override: readonly AvatarThemeId[] | null): AgentLook {
  const color = hostProfileColor(entry.row?.profileStyle) ?? (profile ? profileColor(profile) : null);
  // A Profile may carry no model of its own (agents created with a per-session model, e.g. MCP `agent_create` on
  // a shared Profile): the session's own model then fills the gap, so the agent does not read as family "other"
  // (owner 2026-10-28: Osprey / Kittiwake, Profile Shared without a model, drew GLM faces from the unknown pool).
  const sessionFacts = sessionModelFacts(entry.session);
  // The Profile's model wins when it names a known provider; a Profile model the app cannot place (an alias, a relay's
  // own id) does not hide the session's (owner 2026-12-09: a GPT member drew the grey "other" frame in a 委托 row).
  const fromProfile = profile ? { model: profile.model || sessionFacts.model, cliKind: profile.cliKind ?? sessionFacts.cliKind } : sessionFacts;
  const facts = profile && providerTint(fromProfile) === "other" && sessionFacts.model && providerTint(sessionFacts) !== "other" ? { ...fromProfile, model: sessionFacts.model } : fromProfile;
  return {
    hostId: entry.hostId,
    style: effectiveAvatarStyle(entry.hostId, profile?.id ?? null),
    avatarMode: entry.session.avatarMode ?? null,
    fixedLetter: entry.session.avatarMode === "fixed" && !entry.session.avatar,
    color,
    themes: avatarThemesOf(facts, override),
    family: modelFamily(facts),
    tint: providerTint(facts),
    isDirector: entry.isDirector,
    isOperator: entry.isOperator === true,
    pinned: entry.pinned,
    project: entry.project ?? null,
    badge: entry.session.badge ?? null,
    ...(entry.initial ? { initial: entry.initial } : {}),
  };
}

const lookKeys = new WeakMap<Entry, string>();

/** Everything `lookOf` (and `sessionProfileName`) reads of an entry, as one string; cached per entry. */
export function entryLookKey(entry: Entry): string {
  let key = lookKeys.get(entry);
  if (key === undefined) {
    const s = entry.session;
    const defaults = s.runtimeDefaults as { model?: unknown } | null;
    key = JSON.stringify([entry.hostId, entry.row?.profileStyle ?? null, s.launchedProfile ?? null, s.configuredProfile ?? null, s.profile ?? null, s.runtime?.claudeRuntime ?? null, s.runtime?.backend ?? null, s.native?.schema?.protocol ?? null, s.effectiveNextLaunch?.model ?? null, defaults?.model ?? null, s.avatarMode ?? null, !!s.avatar, s.badge ?? null, entry.isDirector, entry.isOperator === true, entry.pinned, entry.project ?? null, entry.initial ?? null]);
    lookKeys.set(entry, key);
  }
  return key;
}

/** The look of agent `seed` (its cutexSessionId), or null when the app does not hold it. */
export function useAgentLook(seed: string | null | undefined, hostId?: string): AgentLook | null {
  // Subscribed by what `lookOf` reads, not by entry: every sidebar snapshot rebuilds the index, and a new entry per
  // refresh re-rendered every avatar on screen (perf 2026-11-26).
  const key = useApp((s) => {
    const entry = seed ? agentIndex(s, hostId).get(seed) : undefined;
    return entry ? entryLookKey(entry) : null;
  });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the entry's looked-at fields
  const entry = useMemo(() => (seed && key !== null ? (agentIndex(useApp.getState(), hostId).get(seed) ?? null) : null), [seed, hostId, key]);
  const badges = useApp((s) => !!entry && featuresOf(s, entry.hostId).has("session-badge"));
  useProfileLooksVersion();
  useAvatarStyleVersion();
  useUiPrefs(); // theme overrides
  if (!entry) return null;
  const profile = profileLookOf(entry.hostId, sessionProfileName(entry.session));
  const override = profile ? avatarThemesOverride(entry.hostId, profile.id) : null;
  const look = lookOf(entry, profile, override);
  return badges ? look : { ...look, badge: null };
}

/** Outside React (menus): the 头像主题 agent `seed` draws its default emoji from now (null = unknown agent: the whole set, like Avatar). */
/** The agent's model family right now; null = not known here (the same facts as `useAgentLook`). */
export function agentFamilyNow(seed: string): ModelFamily | null {
  const entry = agentIndex(useApp.getState()).get(seed);
  if (!entry) return null;
  return lookOf(entry, profileLookOf(entry.hostId, sessionProfileName(entry.session)), null).family;
}

export function agentThemesNow(seed: string): AvatarThemeId[] | null {
  const entry = agentIndex(useApp.getState()).get(seed);
  if (!entry) return null;
  const profile = profileLookOf(entry.hostId, sessionProfileName(entry.session));
  return lookOf(entry, profile, profile ? avatarThemesOverride(entry.hostId, profile.id) : null).themes;
}

/**
 * 默认头像 = 仅重要智能体: whether agent `seed` shows its letter tile instead of a default avatar — in every place and
 * state alike (owner 2026-11-01, rule A: the sidebar, Rail, tray, header, messages, strips, peers and pickers draw the
 * same face; it used to be list rows only, so an idle small row showed the tile and a big row or the header a portrait).
 * Unknown agents keep the avatar.
 */
export function useMinorDot(seed: string | null | undefined, avatar: SessionAvatar | null | undefined, picture: string | null | undefined, hostId?: string): boolean {
  const { agentAvatarDefault } = useUiPrefs();
  const look = useAgentLook(agentAvatarDefault === "important" ? seed : null, hostId);
  if (!seed || !look) return false;
  return isMinorAgent(agentAvatarDefault, { isDirector: look.isDirector, pinned: look.pinned, avatar, picture });
}
