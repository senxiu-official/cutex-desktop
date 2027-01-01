// Creating a cutex project (DESIGN §4.18). cutex with `project-optional-director` creates a project
// with an optional Director and its directory in one `create_project` mutation; older cutex needs a
// Director (an agent outside every project) and a separate `set_workspace_root`.
import type { ProjectSummary, ProjectsResponse } from "@cutex-desktop/protocol";
import { clipToWidth } from "./badgeWidth";
import type { DesktopApi, SidebarSnapshot } from "../../../shared/ipc";

/** cutex feature: projects exist without a Director (create_project / assign_director / clear_director). */
export const OPTIONAL_DIRECTOR_FEATURE = "project-optional-director";
/** cutex feature: create_project {create_workspace_root: true} creates a missing directory on the host. */
export const CREATE_ROOT_FEATURE = "project-create-workspace-root";

export const PROJECT_PALETTE = ["cyan", "blue", "green", "magenta", "yellow", "red"] as const;

/**
 * cutex project ids: lowercase ascii, digits and dashes. Letters outside ASCII (Chinese, accents…)
 * cannot be kept, so a name with any of them gets a short hash of the whole name: 「ABC中文一」 and
 * 「ABC中文二」 no longer both become `abc`. Deterministic, so the same name maps to the same id on every
 * host (sameProjectElsewhere); pure-ASCII names keep their plain slug.
 */
export function slugifyProjectId(name: string): string {
  const full = name.trim().normalize("NFC").toLowerCase();
  const slug = full.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  if (!/[^\x00-\x7f]/.test(full)) return slug || `project-${nameHash(full)}`;
  return `${slug || "project"}-${nameHash(full)}`;
}

/** FNV-1a (32 bit) of the name's UTF-16 code units, base 36. */
function nameHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** Badge shown when the user typed none: the name's first characters, at most BADGE_MAX_WIDTH columns (one CJK character or two letters). */
export function autoBadge(name: string, max = 2): string {
  return clipToWidth(name.trim().toUpperCase(), max);
}

/** Agents that can become a Director: active, managed, and in no project. */
export function independentAgents(sidebar: SidebarSnapshot | null): { value: string; label: string }[] {
  const managed = sidebar?.projects?.available_agents;
  const free = (id: string) => !sidebar?.hostRows[id]?.projectId;
  return (sidebar?.active ?? [])
    .filter((s) => s.lifecycle !== "retired" && free(s.cutexSessionId))
    .filter((s) => !managed || managed.some((a) => a.cutex_session_id === s.cutexSessionId && !a.current_project_id))
    .map((s) => ({ value: s.cutexSessionId, label: s.displayName }));
}

/** Agents a Director can be assigned from: this project's members, or agents in no project. */
export function directorCandidates(sidebar: SidebarSnapshot | null, projectId: string): { id: string; name: string; joins: boolean }[] {
  return (sidebar?.active ?? [])
    .filter((s) => s.lifecycle !== "retired")
    .map((s) => ({ s, project: sidebar?.hostRows[s.cutexSessionId]?.projectId ?? null }))
    .filter(({ project }) => project === null || project === projectId)
    .map(({ s, project }) => ({ id: s.cutexSessionId, name: s.displayName, joins: project === null }))
    // Members first, then agents that would join.
    .sort((a, b) => Number(a.joins) - Number(b.joins));
}

export interface NewProjectSpec {
  id: string;
  presentation: { display_name: string; badge_label: string; color: string };
  /** Absolute directory, or null. */
  workspaceRoot: string | null;
  /** An agent in no project, or null (only with the optional-Director feature). */
  director: string | null;
  /** cutex creates a missing `workspaceRoot` (CREATE_ROOT_FEATURE; ignored without a directory). */
  createDirectory?: boolean;
}

/** The project exists, but its directory could not be set (older cutex: a second mutation). */
export class ProjectDirectoryError extends Error {
  constructor(readonly projectId: string, cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
  }
}

/** Creates the project; on older cutex (no `optionalDirector`) a Director is required. */
export async function createProject(api: Pick<DesktopApi, "projectMutation">, spec: NewProjectSpec, optionalDirector: boolean): Promise<void> {
  const fresh = { authorityEpoch: 0, projectRevision: 0 };
  if (optionalDirector) {
    const create = spec.createDirectory && spec.workspaceRoot ? { create_workspace_root: true } : {};
    await api.projectMutation(spec.id, fresh, { kind: "create_project", presentation: spec.presentation, workspace_root: spec.workspaceRoot, director_cutex_session_id: spec.director, ...create });
    return;
  }
  if (!spec.director) throw new Error("director_required");
  await api.projectMutation(spec.id, fresh, { kind: "create", director_cutex_session_id: spec.director, presentation: spec.presentation });
  if (!spec.workspaceRoot) return;
  try {
    // A fresh project: authority epoch 1, revision 1.
    await api.projectMutation(spec.id, { authorityEpoch: 1, projectRevision: 1 }, { kind: "set_workspace_root", workspace_root: spec.workspaceRoot });
  } catch (e) {
    throw new ProjectDirectoryError(spec.id, e);
  }
}

// ---------- 「新项目…」 in the new-agent form: reuse / refuse an existing id, single flight ----------

/** cutex `create_project` refusal for an id that exists (also a removed project's tombstone): 409 `conflict` whose message
 *  is already "conflict: project_id_already_used"; cutex-client's CutexApiError puts the code in front once more, hence
 *  the raw `conflict: conflict: project_id_already_used` the owner saw (2026-12-09). Shown with projectCreateErrorText. */
export function isProjectIdTakenError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("project_id_already_used");
}

// ---------- the name a new project gets on this host (owner 2026-12-09: 「测试」 collided with an archived 「测试」) ----------

/** How many suffixed ids (`<id>-2` …) are tried before giving up. */
const MAX_ID_SUFFIX = 99;
/** How many times a create refused with project_id_already_used (another create got there first) moves to the next id. */
const CREATE_ATTEMPTS = 4;

/** A project of the same display name on this host (as typed: trimmed, case-insensitive). */
export type ProjectNameMatch =
  | { kind: "none" }
  /** Active: reusable when it is empty (no members, no Director) — 「新项目…」 then selects it instead. */
  | { kind: "active"; project: ProjectSummary; reusable: boolean }
  /** Archived: it can be restored, or a new project is made next to it under another internal id. */
  | { kind: "archived"; project: ProjectSummary };

export function projectNameMatch(collection: ProjectsResponse | null | undefined, name: string): ProjectNameMatch {
  if (!name.trim()) return { kind: "none" };
  const active = collection?.projects.filter((p) => sameName(p.presentation.display_name, name) && (p.lifecycle ?? "active") !== "archived") ?? [];
  // The empty one first (the one 「新项目…」 would reuse), else any.
  const hit = active.find(isEmptyProject) ?? active[0];
  if (hit) return { kind: "active", project: hit, reusable: isEmptyProject(hit) };
  const archived = [...(collection?.archived_projects ?? []), ...(collection?.projects.filter((p) => p.lifecycle === "archived") ?? [])].find((p) => sameName(p.presentation.display_name, name));
  return archived ? { kind: "archived", project: archived } : { kind: "none" };
}

function isEmptyProject(p: ProjectSummary): boolean {
  return p.active_member_count === 0 && !p.director_cutex_session_id && (p.lifecycle ?? "active") === "active";
}

/**
 * The id a new project named `name` gets on this host: slugifyProjectId's, or, when a project on this host (active or
 * archived) already uses that, the first free `<id>-2`, `<id>-3` …. Only the id changes, never the name. Other
 * hosts still find the project by its name (sameProjectElsewhere matches the name or the unsuffixed id), and a suffixed
 * id is never taken for another name's plain id there: sameProjectElsewhere only ever computes unsuffixed ids.
 * `avoid`: ids cutex refused although the list did not show them (a removed project's tombstone, a race).
 */
export function freeProjectId(collection: ProjectsResponse | null | undefined, name: string, avoid: ReadonlySet<string> = new Set()): string {
  const base = slugifyProjectId(name);
  const used = new Set([...(collection?.projects ?? []), ...(collection?.archived_projects ?? [])].map((p) => p.project_id));
  const free = (id: string) => !used.has(id) && !avoid.has(id);
  if (free(base)) return base;
  // Room for the suffix within cutex's id length (slug part ≤ 40 + hash).
  for (let n = 2; n <= MAX_ID_SUFFIX; n++) if (free(`${base}-${n}`)) return `${base}-${n}`;
  return `${base}-${Date.now().toString(36)}`;
}

/** What to do with a new project's id on this host (`collection` = its project list). */
export type ExistingProjectChoice =
  | { kind: "create" }
  /** An empty project (no members, no Director) with the same display name: select it instead. */
  | { kind: "reuse"; projectId: string }
  /** The id is used by something else (members, another name, archived): ask for another name. */
  | { kind: "taken"; projectId: string };

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

export function existingProjectChoice(collection: ProjectsResponse | null | undefined, projectId: string, displayName: string): ExistingProjectChoice {
  const active = collection?.projects.find((p) => p.project_id === projectId);
  if (active) {
    const empty = active.active_member_count === 0 && !active.director_cutex_session_id && (active.lifecycle ?? "active") === "active";
    return empty && sameName(active.presentation.display_name, displayName) ? { kind: "reuse", projectId } : { kind: "taken", projectId };
  }
  if (collection?.archived_projects?.some((p) => p.project_id === projectId)) return { kind: "taken", projectId };
  return { kind: "create" };
}

/** The id is used on this host; `message` is cutex's text when it refused the create. */
export class ProjectNameTakenError extends Error {
  constructor(readonly projectId: string) {
    super(`project_id_already_used: ${projectId}`);
    this.name = "ProjectNameTakenError";
  }
}

export interface EnsureProjectDeps {
  /** The host's project list, freshly read (null: unknown / unsupported). */
  listProjects(): Promise<ProjectsResponse | null>;
  /** cutex `create_project`. */
  create(spec: NewProjectSpec): Promise<void>;
}

/** `created`: this call made it; `reused`: an empty project of the same name was already there. */
export interface EnsuredProject {
  projectId: string;
  outcome: "created" | "reused";
}

const inFlight = new Map<string, Promise<EnsuredProject>>();

/**
 * The project of 「新项目…」: reuses an empty same-name project, refuses an id used by another one,
 * else creates it. One call per host + id at a time: a second submit while the first is still
 * running (another form, a double submit) waits for the first instead of creating again. After a
 * failed or ambiguous create (duplicate, 503, transport error) the list is read again: a project that
 * did land is used, not created twice.
 */
export function ensureNewProject(deps: EnsureProjectDeps, hostId: string, spec: NewProjectSpec): Promise<EnsuredProject> {
  const key = `${hostId}\u0000${spec.id}`;
  const running = inFlight.get(key);
  if (running) return running;
  const run = (async (): Promise<EnsuredProject> => {
    const name = spec.presentation.display_name;
    const before = projectNameMatch(await deps.listProjects(), name);
    if (before.kind === "active" && before.reusable) return { projectId: before.project.project_id, outcome: "reused" };
    if (before.kind === "active") throw new ProjectNameTakenError(before.project.project_id);
    // An archived project of this name, or another name's project on the plain id: a new project under a free id.
    const { projectId, outcome } = await createWithFreeId(deps, spec, (list) => {
      const now = projectNameMatch(list, name);
      if (now.kind === "active" && now.reusable) return { projectId: now.project.project_id, outcome: "reused" as const };
      if (now.kind === "active") throw new ProjectNameTakenError(now.project.project_id);
      return null;
    });
    return { projectId, outcome };
  })();
  inFlight.set(key, run);
  void run.then(() => inFlight.delete(key), () => inFlight.delete(key));
  return run;
}

/**
 * Create `spec` (its id is only the starting point) under the first id this host does not use. A create refused with
 * project_id_already_used (another submit, a removed project's tombstone) reads the list again and moves to the next id,
 * at most CREATE_ATTEMPTS times. After a failed or ambiguous create, `landed` looks at the fresh list: a project of
 * this name that is there now is used (it may be this create's), not created twice. Returns the id it ended up with.
 */
export async function createWithFreeId(
  deps: EnsureProjectDeps,
  spec: NewProjectSpec,
  landed: (list: ProjectsResponse | null) => EnsuredProject | null = () => null,
): Promise<EnsuredProject> {
  const name = spec.presentation.display_name;
  const refused = new Set<string>();
  let list = await deps.listProjects().catch(() => null);
  for (let attempt = 1; ; attempt++) {
    const id = freeProjectId(list, name, refused);
    try {
      await deps.create({ ...spec, id });
      return { projectId: id, outcome: "created" };
    } catch (error) {
      // The project exists; only its directory failed (older cutex's second write): the caller says so.
      if (error instanceof ProjectDirectoryError) throw error;
      list = await deps.listProjects().catch(() => null);
      const there = list?.projects.find((p) => p.project_id === id && sameName(p.presentation.display_name, name));
      const other = landed(list);
      if (other) return other.projectId === id && !isProjectIdTakenError(error) ? { projectId: id, outcome: "created" } : other;
      // The reply was lost but the project is there (a create that answered an error).
      if (there && !isProjectIdTakenError(error)) return { projectId: id, outcome: "created" };
      if (!isProjectIdTakenError(error) || attempt >= CREATE_ATTEMPTS) throw isProjectIdTakenError(error) ? new ProjectIdUnavailableError(id, error) : error;
      refused.add(id);
    }
  }
}

/** cutex kept refusing the ids tried (project_id_already_used each time). */
export class ProjectIdUnavailableError extends Error {
  readonly code = "project_id_already_used";
  constructor(readonly projectId: string, cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = "ProjectIdUnavailableError";
  }
}

/** `<slug of its own name>-<n>`: an id freeProjectId suffixed because the plain one was taken on its host. */
function suffixedOwnId(p: ProjectSummary): boolean {
  const base = slugifyProjectId(p.presentation.display_name);
  const m = /^(.*)-(\d+)$/.exec(p.project_id);
  return !!base && !!m && m[1] === base && Number(m[2]) >= 2;
}

/** A project of the same name (or id) on another connected host: offer to switch there. */
export function sameProjectElsewhere(hosts: readonly { hostId: string; projects: ProjectsResponse | null | undefined }[], targetHost: string, name: string): { hostId: string; projectId: string; displayName: string } | null {
  if (!name.trim()) return null;
  const id = slugifyProjectId(name);
  for (const host of hosts) {
    if (host.hostId === targetHost) continue;
    // By id only for an id the project did not get from a suffix of its own name (freeProjectId): `reader-2` of a
    // 「Reader」 is not the 「Reader 2」 typed here.
    const hit = host.projects?.projects.find((p) => sameName(p.presentation.display_name, name) || (p.project_id === id && !suffixedOwnId(p)));
    if (hit) return { hostId: host.hostId, projectId: hit.project_id, displayName: hit.presentation.display_name || hit.project_id };
  }
  return null;
}

/**
 * A new project's suggested folder (owner 2026-12-09: the field was empty with a fake example path):
 * `<host home>/cutex-projects/<name>`, with the host's own separator (a Windows home has `\`). Characters no file
 * system takes become `-`; null while the home is unknown or the name gives no folder name.
 */
export function suggestedProjectDir(home: string | null | undefined, name: string): string | null {
  const base = home?.trim().replace(/[\\/]+$/, "");
  // eslint-disable-next-line no-control-regex -- control characters are not allowed in folder names
  const folder = name.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").replace(/[. ]+$/, "").trim();
  if (!base || !folder || /^\.+$/.test(folder)) return null;
  const sep = base.includes("\\") && !base.includes("/") ? "\\" : "/";
  return `${base}${sep}cutex-projects${sep}${folder}`;
}
