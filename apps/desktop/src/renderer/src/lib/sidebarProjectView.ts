// The sidebar project header's 「项目视图」 button (owner 2026-10-21, sidebar density) and the other former 项目视图
// entries (a project mention, 个人助理's project rows): since 2026-12-03 the project page in the focused conversation's
// Shelf (lib/projectFollow). Shown while the project page is offered.
import { useSlot } from "../modules/react";
import { openProjectInShelf, PROJECTS_PAGE } from "./projectFollow";

/** Whether the project page is offered (its module on). */
export function useProjectViewAvailable(): boolean {
  return useSlot("main.page").some((e) => e.item.id === PROJECTS_PAGE && e.mode === "show");
}

/** Opens the project page of `projectId` on `hostId` in the Shelf. */
export function openProjectViewPane(hostId: string, projectId: string): void {
  openProjectInShelf({ hostId, projectId });
}
