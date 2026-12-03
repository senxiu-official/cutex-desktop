// Opening 项目视图 (owner 2026-12-03): the project page in the Shelf (lib/projectFollow) — a project, or following the
// current conversation without one.
import { openProjectInShelf, type FollowProject } from "../../lib/projectFollow";
import { getUiPrefs, setUiPref } from "../../lib/prefs";
import { SHELF_ACTION_PREFIX } from "../../lib/shelfActions";
import { renameLauncherPin } from "../../lib/sideLaunchers";
import { KIND } from "./model";

/** ＋ / ⌘K / pins / the project board: the project page of `project` in the Shelf; none = follow. */
export function openProjectView(project?: FollowProject | null): void {
  openProjectInShelf(project ?? null);
}

/** The Shelf ＋ tile's id: since 2026-12-03 a Shelf action, before that the pane kind's own launcher. */
export const OPEN_ACTION = "project-view.open";

/** One-time (owner 2026-12-03): a title-bar pin of the former pane-kind launcher moves to the action's launcher. */
export function movePinnedLauncher(): void {
  const pins = getUiPrefs().sideLauncherPins;
  const next = renameLauncherPin(pins, KIND, SHELF_ACTION_PREFIX + OPEN_ACTION);
  if (next !== pins) setUiPref("sideLauncherPins", next);
}
