// Opens 项目 › 议程 of a project on its host, on one agenda (a delegation line's jump) or on 新建.
import { services } from "../app";
import { useApp } from "../../store";
import { AGENDA_TAB } from "./ids";
import { requestIntent, type AgendaIntent } from "./store";

export function openAgendaPage(hostId: string, projectId: string, intent: AgendaIntent | null): void {
  if (intent) requestIntent(hostId, projectId, intent);
  const focus = useApp.getState().hosts?.active ?? "local";
  services.ui.openPage("projects.page", { project: projectId, tab: AGENDA_TAB, ...(hostId === focus ? {} : { host: hostId }) });
}
