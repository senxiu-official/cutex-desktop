// 项目 (DESIGN §4.18): the projects page (overview, agents, tasks, memory, settings tabs) and its
// sidebar entry (step 3). Project groups in the sidebar stay core (they come with the snapshot).
// 轮换主管 (cutex `owner-rotation`): the dialog lives on the page; its default handoff wait is a
// section in Settings → 协作.
import { OWNER_ROTATION_FEATURE } from "../../../../shared/directorRotation";
import { ICONS } from "@cutex-desktop/ui-icons";
import { defineModule } from "../slots";
import type { PageParams } from "../types";
import { useProjectsTitle } from "./useProjectsTitle";
import { lazyPage } from "../../lib/lazyPage";
import { registerPageHead } from "../../lib/pageHeads";
import { startProjectFollow } from "../../lib/projectFollow";
import { startBoardRetiredNotice } from "../../lib/boardRetired";
import { setProjectPicker } from "../../lib/projectPickerSlot";
import { MemoryEditRow } from "./MemoryEditRow";
import { memoryEditsOf, memoryGatherKey } from "./memoryEdits";
import { MemoryReadRow } from "./MemoryReadRow";
import { memoryReadGatherKey, memoryReadOf } from "./memoryReads";

// Loaded on first open (lib/lazyPage).
const RotationSettingsSection = lazyPage(() => import("./RotationSettings").then((m) => m.RotationSettingsSection));

const PROJECT_PAGE_NAV = ["project", "host", "tab", "focus", "follow"] as const;
const projectPageRefParams = (params: PageParams): PageParams =>
  Object.fromEntries(PROJECT_PAGE_NAV.flatMap((k) => (params[k] ? [[k, params[k]!]] : [])));

const ProjectsPage = lazyPage(() => import("./ProjectsPage").then((m) => m.ProjectsPage));
// The page's title bar (project page v2): breadcrumb, project picker and page tabs in the bar it is shown in.
registerPageHead("projects.page", lazyPage(() => import("./ProjectHead").then((m) => m.ProjectHead)), { band: true });

// The picker, for the 个人助理 page's head (lib/projectPickerSlot; stage 4).
setProjectPicker(lazyPage(() => import("./ProjectHead").then((m) => m.ProjectPicker)));

export default defineModule({
  id: "projects",
  // Locked on (module-dependencies-20261126, owner 2026-11-26): turning it off removed the way to handle work that goes on.
  required: true,
  titleKey: "projects.title",
  descriptionKey: "projects.description",
  contributes: {
    "nav.primary": [{ id: "projects.nav", order: 300, icon: ICONS.project, titleKey: "projects.nav", target: { page: "projects.page" } }],
    // refParams: the navigation params (project, host, page, part, follow); one-shot asks (pick, rotate) are dropped. It also
    // keeps a Shelf's project page across restarts (lib/paneKinds; owner 2026-12-03).
    "main.page": [{ id: "projects.page", Page: ProjectsPage, useTitle: useProjectsTitle, refParams: projectPageRefParams }],
    // 「更新项目记忆 · …」 (owner 2026-11-28): an agent's file edits inside a project memory directory, every one of a turn
    // in one row outside the work group. After safety-grants (400: a refused edit keeps its 已拦截 row), before the
    // standard file change row (460).
    "timeline.tool": [
      { id: "projects.memoryEdit", order: 420, match: (item) => memoryEditsOf(item) !== null, Row: MemoryEditRow, standalone: () => true, gather: memoryGatherKey },
      // 「查看项目记忆」 / 「搜索项目记忆」 (owner 2026-12-06): reads and searches of a project memory directory, display only,
      // gathered per turn apart from the edits. Before the standard read / search rows (450).
      { id: "projects.memoryRead", order: 421, match: (item) => memoryReadOf(item) !== null, Row: MemoryReadRow, standalone: () => true, gather: memoryReadGatherKey },
    ],
    "settings.section": [
      {
        id: "projects.rotation.settings",
        page: "collab",
        order: 200,
        requires: { capabilities: [OWNER_ROTATION_FEATURE] },
        titleKey: "projects.rotation.settings",
        keywords: ["projects.rotation.settingsHandoff", "projects.rotation.settingsHandoffHint"],
        Section: RotationSettingsSection,
      },
    ],
  },
  activate: (ctx) => {
    // A Shelf project page following the current conversation (lib/projectFollow): the last project it showed.
    const stop = startProjectFollow();
    ctx.signal.addEventListener("abort", stop, { once: true });
    // 项目看板 retired: a device that used the old window hears once that its projects are under 全部项目 (lib/boardRetired).
    startBoardRetiredNotice(() => void ctx.services.ui.openPage("projects.page", {}));
  },
});
