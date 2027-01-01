// 侧栏视图 actions (lib/sidebarViews): open the editor, the project menu's 「加入视图 ›」 / 「从当前视图移除」.
// The editor lists the projects the sidebar has (every host of the view scope); Sidebar publishes them here.
import { Icon } from "@cutex-desktop/ui-icons";
import type { MessageKey } from "../i18n";
import { sidebarViewDialog, type MenuEntry } from "./contextMenu";
import { getUiPrefs, showSidebarView, updateViews } from "./prefs";
import { activeView, deleteView, mergeSeenNames, parseSeenNames, putView, setViewProject, viewDraft, type SeenName, type SidebarView, type ViewProjectOption } from "./sidebarViews";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

let options: readonly ViewProjectOption[] = [];
// The name and host last seen of each project a view holds (this device only), so the editor can still name a project
// it cannot list now (archived, its host not reached). Only the views' projects are kept. Every window of the app
// writes it: each read takes the stored value afresh, so one window never puts back what another just replaced.
const NAMES_KEY = "cutex-desktop.sidebarViewNames";
function seenNames(): Record<string, SeenName> {
  try {
    return parseSeenNames(JSON.parse(localStorage.getItem(NAMES_KEY) ?? "{}"));
  } catch {
    return {};
  }
}
/** Sidebar: the projects it lists now (what the editor offers); the views' projects among them update the names seen. */
export function publishViewProjects(next: readonly ViewProjectOption[]): void {
  options = next;
  const names = seenNames();
  const out = mergeSeenNames(names, getUiPrefs().sidebarViews.flatMap((v) => v.projects), next);
  if (JSON.stringify(out) === JSON.stringify(names)) return;
  try {
    localStorage.setItem(NAMES_KEY, JSON.stringify(out));
  } catch {
    // not kept
  }
}
/** What the editor offers for `view`: the listed projects, then its other projects under the names last seen. */
export function editorProjects(view: Pick<SidebarView, "projects">): ViewProjectOption[] {
  const listed = new Set(options.map((o) => o.key));
  const names = seenNames();
  const gone = view.projects.filter((k) => !listed.has(k) && names[k]).map((k) => ({ key: k, name: names[k]!.name, host: names[k]!.host, gone: true }));
  return [...options, ...gone];
}

/** The editor for `view` (null = a new view holding `seed`). A new view is shown at once; deleting the shown one goes to 全部. */
export async function editSidebarView(view: SidebarView | null, seed: readonly string[] = []): Promise<void> {
  const initial = view ?? { ...viewDraft(), projects: [...seed] };
  const result = await sidebarViewDialog(initial, !view, editorProjects(initial));
  if (!result) return;
  if ("remove" in result) {
    updateViews((list) => deleteView(list, initial.id));
    return;
  }
  updateViews((list) => putView(list, result.view));
  if (!view) showSidebarView(result.view.id);
}

/** The project menu's view entries for the project with member key `key` (lib/sidebarSections memberKey). */
export function viewMenuEntries(key: string, t: T): MenuEntry[] {
  const prefs = getUiPrefs();
  const views = prefs.sidebarViews;
  const current = activeView(views, prefs.sidebarView);
  return [
    {
      label: t("sidebarViews.addTo"),
      icon: <Icon name="filter" size="sm" />,
      onSelect: () => {},
      submenu: [
        ...views.map((v) => {
          const has = v.projects.includes(key);
          return { label: v.name, icon: has ? <Icon name="checked" /> : undefined, onSelect: () => updateViews((list) => setViewProject(list, v.id, key, !has)) };
        }),
        views.length > 0 && "separator",
        { label: t("sidebarViews.new"), icon: <Icon name="add" size="sm" />, onSelect: () => editSidebarView(null, [key]) },
      ],
    },
    current?.projects.includes(key) && {
      label: t("sidebarViews.removeFromCurrent", { name: current.name }),
      icon: <Icon name="hide" size="sm" />,
      onSelect: () => updateViews((list) => setViewProject(list, current.id, key, false)),
    },
  ];
}

/** A project the owner just created while a view is shown joins that view (it would otherwise vanish from the sidebar). */
export function joinShownView(key: string): void {
  const prefs = getUiPrefs();
  const current = activeView(prefs.sidebarViews, prefs.sidebarView);
  if (current && !current.projects.includes(key)) updateViews((list) => setViewProject(list, current.id, key, true));
}
