// 项目视图 (owner 2026-10-20) is the project page since 2026-12-03 (「每个入口都进新项目页」): the Shelf's ＋ tile, the
// ⌘K / 更多 entry and the tray pins open the project page in the Shelf (lib/projectFollow) — a project, or following
// the current conversation. The pane kind stays registered only so a saved 项目视图 pane opens the project page in its
// place (ProjectView.tsx). 钉到托盘 (pin.tsx): a home pin of kind `page` (`project-view:<projectId>`) on hosts with cutex
// `user-home-page-pins`, from the sidebar project menu.
import { LayoutDashboard } from "lucide-react";
import { useI18n } from "../../i18n";
import { defineModule } from "../slots";
import type { Json } from "../types";
import { dedupeKey, initState, KIND, parseParams, restoreState, type ViewParams, type ViewState } from "./model";
import { movePinnedLauncher, OPEN_ACTION, openProjectView } from "./open";
import { startPins } from "./pin";
import { lazyPage } from "../../lib/lazyPage";
import { registerShelfAction } from "../../lib/shelfActions";
import { openProjectInShelf } from "../../lib/projectFollow";

const ProjectViewBody = lazyPage(() => import("./ProjectView").then((m) => m.ProjectViewBody));

function useViewTitle(): { title: string } {
  const { t } = useI18n();
  return { title: t("project-view.title") };
}

export default defineModule({
  id: "project-view",
  titleKey: "project-view.title",
  descriptionKey: "project-view.description",
  contributes: {
    "pane.kind": [
      {
        id: KIND,
        titleKey: "project-view.title",
        icon: LayoutDashboard,
        instances: "multi",
        binding: "none",
        parseParams: (raw: Json): ViewParams | null => parseParams(raw),
        dedupeKey,
        init: (p: ViewParams, previous: ViewState | null): ViewState => initState(p, previous),
        restore: (raw: Json): ViewState | null => restoreState(raw),
        useTitle: useViewTitle,
        Body: ProjectViewBody,
        minSize: { w: 320, h: 360 },
      },
    ],
    // ⌘K lists the sidebar's pages (`nav.primary`): this entry sits under 更多 until pinned.
    "nav.primary": [{ id: "project-view.nav", order: 310, icon: LayoutDashboard, titleKey: "project-view.title", target: { run: () => openProjectView() } }],
  },
  activate: (ctx) => {
    // The Shelf's ＋ tile (was the pane kind's launcher): the project page following the current conversation.
    const offTile = registerShelfAction({ id: OPEN_ACTION, titleKey: "project-view.title", Icon: LayoutDashboard, category: "tool", order: 450, run: (side) => openProjectInShelf(null, { open: side.open }) });
    ctx.signal.addEventListener("abort", offTile, { once: true });
    movePinnedLauncher();
    // 钉到托盘: the pinned page's look / opener and the project menu row (pin.tsx).
    const stop = startPins();
    ctx.signal.addEventListener("abort", stop, { once: true });
  },
});
