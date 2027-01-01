// The project page's pages with their components (project page v2, owner 2026-12-03). The list, the old-link
// landing and the tab order live in lib/projectPages (shared with the project menus); this adds each page's
// component. Adding a page: lib/projectPages (id + meta), a line here, its file in this folder.
import type { ComponentType } from "react";
import { CommunicationsPage } from "./Communications";
import { OverviewPage } from "./Overview";
import { DelegationsPage } from "./Delegations";
import type { ProjectPageId, ProjectPageProps } from "./types";

export { FOLDED_TABS, PROJECT_PAGE_META as PROJECT_PAGES, isProjectPageId, landing, projectPageTabs, tabId, tabTitleKey, type ProjectPageTab } from "../../../lib/projectPages";

/**
 * The pages drawn by their own file. 成果 / 服务 are their module's tab body; 成员, 记忆 and 设置 are still drawn by
 * the shell (ProjectsPage) until they move into this folder.
 */
export const PAGE_COMPONENTS: Partial<Record<ProjectPageId, ComponentType<ProjectPageProps>>> = {
  overview: OverviewPage,
  communications: CommunicationsPage,
  delegations: DelegationsPage,
};
