// 为项目选择目录 (owner 2026-12-09): a project without a 项目目录 blocks new members, so wherever it shows (新建智能体,
// 项目概览, the sidebar project menu) the folder is set in place: the host's folder picker, else a typed path, sent as
// the CAS'd `set_workspace_root` (cutex needs an existing directory there; the local picker can make a new folder).
import type { ProjectSummary } from "@cutex-desktop/protocol";
import type { MessageKey } from "../i18n";
import { hostApi, useApp } from "../store";
import { workspaceRootErrorKey } from "./projectRoot";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Set `root` as the project's 项目目录 and read the host's list again (the form unblocks at once). */
export async function setProjectRoot(hostId: string, project: Pick<ProjectSummary, "project_id" | "authority_epoch" | "project_revision">, root: string): Promise<void> {
  await hostApi(hostId).projectMutation(project.project_id, { authorityEpoch: project.authority_epoch, projectRevision: project.project_revision ?? 0 }, { kind: "set_workspace_root", workspace_root: root });
  await useApp.getState().refreshHostSidebar(hostId);
}

/** A refused root in words (cutex's code kept for the unknown ones). */
export function projectRootErrorText(error: unknown, t: T): string {
  const key = workspaceRootErrorKey(error);
  return key ? t(key) : error instanceof Error ? error.message : String(error);
}
