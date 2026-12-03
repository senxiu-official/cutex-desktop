// A Shelf's project page that follows the current conversation (owner 2026-12-03): the `follow: "1"` page param shows
// the selected conversation's project, else the last one remembered on this desktop (a conversation outside a project
// keeps it), else 全部项目. Only Shelf entries set the param; a page in the main window shows the project it was opened
// with. The last project keeps the key of the former 项目视图 so it survives the move.
import { useApp, sidebarOf } from "../store";
import { services } from "../modules/app";
import type { ItemId, Json, PageParams } from "../modules/types";
import type { SideOpen } from "../modules/slots";
import { hostKey } from "./hostKeys";
import { paHostKeys } from "./paNames";
import { pageKind } from "./paneLayout";
import { widenForPage } from "./pageShelfWidth";

type State = ReturnType<typeof useApp.getState>;
export interface FollowProject {
  hostId: string;
  projectId: string;
}

export const PROJECTS_PAGE = "projects.page";
const KEY = "cutex-desktop.project-view.last-project";
let last: FollowProject | null = null;

export const isFollowing = (params: PageParams): boolean => params.follow === "1";

/** The selected conversation's project (an assistant's coordination project is not one: it keeps the last). */
export function selectedProject(s: State): FollowProject | null {
  const hostId = s.selectedHost ?? s.hosts?.active ?? "local";
  const projectId = s.selectedId ? sidebarOf(s, hostId)?.hostRows[s.selectedId]?.projectId : null;
  if (!projectId || paHostKeys().projects.has(hostKey(hostId, projectId))) return null;
  return { hostId, projectId };
}

export function rememberProject(project: FollowProject): void {
  if (last?.hostId === project.hostId && last.projectId === project.projectId) return;
  last = project;
  try {
    localStorage.setItem(KEY, JSON.stringify(project));
  } catch {
    /* local preference only */
  }
}

/** Pure: the selected project, else the remembered one while its host still lists it. */
export function pickFollowed(selected: FollowProject | null, remembered: FollowProject | null, exists: (p: FollowProject) => boolean): FollowProject | null {
  if (selected) return selected;
  return remembered && exists(remembered) ? remembered : null;
}

/** The project a following page shows now. */
export function contextProject(s: State): FollowProject | null {
  return pickFollowed(selectedProject(s), last, (p) => !!sidebarOf(s, p.hostId)?.projects?.projects.some((x) => x.project_id === p.projectId));
}

/**
 * Pure: the params a page shows for `params` — while following, the followed project's (`project` + `host`, the tab and
 * part kept); nothing to follow: just `follow` (全部项目, not an older tab link's first project). Other params as given.
 */
export function followedParams(params: PageParams, followed: FollowProject | null): PageParams {
  if (!isFollowing(params)) return params;
  if (!followed) return { follow: "1" };
  const { project: _p, host: _h, ...rest } = params;
  return { ...rest, project: followed.projectId, host: followed.hostId };
}

/** followedParams for the store now (re-renders when the followed project changes). */
export function useFollowedParams(params: PageParams): PageParams {
  const following = isFollowing(params);
  const key = useApp((s) => {
    if (!following) return "";
    const p = contextProject(s);
    return p ? `${p.hostId}\n${p.projectId}` : "";
  });
  if (!following) return params;
  const [hostId, projectId] = key.split("\n");
  return followedParams(params, key ? { hostId: hostId!, projectId: projectId! } : null);
}

/** Remembers the selected conversation's project (a module's activate; returns the stop). */
export function startProjectFollow(): () => void {
  last = null;
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (typeof stored?.hostId === "string" && typeof stored?.projectId === "string") last = { hostId: stored.hostId, projectId: stored.projectId };
  } catch {
    /* unset or invalid preference */
  }
  const update = (s: State) => {
    const project = selectedProject(s);
    if (project) rememberProject(project);
  };
  update(useApp.getState());
  return useApp.subscribe(update);
}

/** The page params of a Shelf entry: a project (fixed), or none = follow. */
export function shelfProjectParams(project?: FollowProject | null, extra: PageParams = {}): PageParams {
  return project ? { ...extra, project: project.projectId, host: project.hostId } : { ...extra, follow: "1" };
}

/**
 * Opens the project page in the focused conversation's Shelf whatever 页面打开位置 says (the former 项目视图's entries:
 * the ＋ launcher, ⌘K, the sidebar's project button, tray pins …): `project`, or follow without one. `open`: a body's
 * own SideBodyProps.open (its page). Where no Shelf takes it, the page opens as any page does (never following).
 */
export function openProjectInShelf(project?: FollowProject | null, opts: { open?: SideOpen; extra?: PageParams } = {}): void {
  const params = shelfProjectParams(project, opts.extra);
  const r = (opts.open ?? services.side.open)(pageKind(PROJECTS_PAGE) as ItemId, params as Json, { focus: true, reveal: true });
  if (r.status === "opened") {
    if (!r.reused) widenForPage(r.instanceId);
    return;
  }
  const { follow: _f, ...fixed } = params;
  services.ui.openPage(PROJECTS_PAGE as ItemId, fixed);
}
