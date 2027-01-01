// Under a new project's name (项目 › 新建项目, 新建智能体 › 新项目…): what this host already has under that name, said
// while typing instead of after a refused create (owner 2026-12-09: 「测试」 vs an archived 「测试」 →
// `conflict: conflict: project_id_already_used`). Archived: 恢复它, or go on (the new project takes another internal id,
// shown only in the (i)). Active: 打开它 / 选用它 (an empty one is reused by 新项目…, as before).
import { useState } from "react";
import type { ProjectsResponse } from "@cutex-desktop/protocol";
import { useI18n } from "../i18n";
import { freeProjectId, projectNameMatch, slugifyProjectId, type ProjectNameMatch } from "../lib/projectCreate";
import { projectLifecycleWrite, reportMemberChanges } from "../lib/projectArchive";
import { newProjectActionId } from "../../../shared/projectMutationAction";
import { useApp } from "../store";
import { InfoTip } from "./settings/Form";

export function projectNameState(collection: ProjectsResponse | null | undefined, name: string): { match: ProjectNameMatch; id: string; suffixed: boolean } {
  const match = projectNameMatch(collection, name);
  const id = name.trim() ? freeProjectId(collection, name) : "";
  return { match, id, suffixed: !!id && id !== slugifyProjectId(name) };
}

/**
 * `onOpen`: the active project (打开它 on 新建项目, 选用它 in 新项目…); `onRestored`: after 恢复它 (the project is active
 * again). `form`: which form (wording of the active cases).
 */
export function ProjectNameHint({ hostId, match, id, form, onOpen, onRestored, onError }: {
  hostId: string;
  match: ProjectNameMatch;
  id: string;
  form: "project" | "agent";
  onOpen(projectId: string): void;
  onRestored(projectId: string): void;
  onError(message: string): void;
}) {
  const { t } = useI18n();
  const [restoring, setRestoring] = useState(false);
  const link = "press ml-2 rounded-sm underline disabled:opacity-50";
  if (match.kind === "archived") {
    const p = match.project;
    const restore = async () => {
      setRestoring(true);
      try {
        const answer = await projectLifecycleWrite({ hostId, projectId: p.project_id, expected: { authorityEpoch: p.authority_epoch, projectRevision: p.project_revision ?? 0 }, operation: { kind: "restore" }, actionId: newProjectActionId(), t });
        await reportMemberChanges(hostId, answer, "restore", p.presentation.display_name || p.project_id, t);
        await useApp.getState().refreshHostSidebar(hostId);
        onRestored(p.project_id);
      } catch (e) {
        onError(t("projects.nameHint.restoreFailed", { error: e instanceof Error ? e.message : String(e) }));
      } finally {
        setRestoring(false);
      }
    };
    return (
      <p className="mt-1 flex flex-wrap items-center text-xs text-subtle" data-project-name-hint="archived">
        {t("projects.nameHint.archived")}
        <InfoTip>{t("projects.nameHint.archivedInfo", { id })}</InfoTip>
        <button type="button" className={link} disabled={restoring} onClick={() => void restore()}>{t("projects.nameHint.restore")}</button>
      </p>
    );
  }
  if (match.kind === "active") {
    const reuse = form === "agent" && match.reusable;
    return (
      <p className={`mt-1 flex flex-wrap items-center text-xs ${reuse ? "text-subtle" : "text-warn"}`} data-project-name-hint={reuse ? "reuse" : "active"}>
        {t(reuse ? "projects.nameHint.reuse" : "projects.nameHint.active")}
        {!reuse && <button type="button" className={link} onClick={() => onOpen(match.project.project_id)}>{t(form === "agent" ? "projects.nameHint.select" : "projects.nameHint.open")}</button>}
      </p>
    );
  }
  // Another name's project on the plain id: nothing to decide; the new project just takes the next free id.
  return null;
}
