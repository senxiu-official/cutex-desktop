// The project page's pages (owner 2026-12-03, project page v2 / B1): one page per tab in the Shelf pane's title bar —
// 概览 · 成员 · 委托 · 成果 · 服务 · 记忆 · 设置 — plus a tab for any other module's `project.tab` item. Each page is
// one component in modules/projects/pages/<Page>.tsx (or a module's tab body) with the props below; the shell
// (ProjectsPage + ProjectHead) owns the title bar, the project and the page switch, and passes these props.
import type { ProjectSummary } from "@cutex-desktop/protocol";
import type { ProjectPageId } from "../../../lib/projectPages";

export { PROJECT_PAGE_IDS, type ProjectPageId, type ProjectPageMeta } from "../../../lib/projectPages";

export interface ProjectPageProps {
  /** The project's host (may differ from the focus host). */
  hostId: string;
  projectId: string;
  /** The project as the host snapshot has it now. */
  project: ProjectSummary;
  /** The page is narrow (its body < NARROW_PAGE_WIDTH px, e.g. a narrow Shelf): one column. */
  narrow: boolean;
  /**
   * A part of the page the link asks for (the `focus` param), e.g. 委托 "tree" / "requests", 设置 "collab" /
   * "users" / "approval-rules". null: the page's default. Pages ignore names they do not know.
   */
  focus: string | null;
  /** Opens another page of this project (and a part of it). */
  open(page: ProjectPageId | string, focus?: string): void;
  /** Shows an error line above the page (null clears it). */
  onError(message: string | null): void;
  /** The member / Director pickers (null: not allowed here, e.g. not the owner). */
  pick: { add: (() => void) | null; director: (() => void) | null };
}

/** Below this body width a page lays out in one column (the narrow Shelf). */
export const NARROW_PAGE_WIDTH = 720;
