// Links inside the 项目 page (other code opens it with services.ui.openPage("projects.page", …)).
import { useApp } from "../../store";
import { services } from "../app";

/**
 * Selects a project (or "__new__" = the 新建 form) and optionally a page (pages/registry: a page id, an older tab
 * name, or another module's `project.tab` name) and a part of it (`part` → the `focus` param, e.g. 设置 "collab"). `hostId`: the project's host
 * (multi-host P1: the page lists every host of the scope; the focus host needs no param).
 */
export function openProject(project: string | null, tab?: string, hostId?: string, part?: string) {
  const focusHost = useApp.getState().hosts?.active ?? "local";
  services.ui.openPage("projects.page", { ...(project ? { project } : {}), ...(tab ? { tab } : {}), ...(part ? { focus: part } : {}), ...(hostId && hostId !== focusHost ? { host: hostId } : {}) });
}

/** A page that follows the current conversation (lib/projectFollow): another page of it, still following. */
export function openProjectFollow(tab?: string, part?: string) {
  services.ui.openPage("projects.page", { follow: "1", ...(tab ? { tab } : {}), ...(part ? { focus: part } : {}) });
}
