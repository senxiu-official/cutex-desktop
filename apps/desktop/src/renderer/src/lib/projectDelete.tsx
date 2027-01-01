// 永久删除项目 (cutex project-permanent-delete-v1, owner 2026-12-09; memory project-delete-projects,
// feedback-explain-lifecycle-actions): the dialog's state. Opened from an archived project's menu, the 项目 page's danger
// zone and the archived-projects list; mounted once (components/ProjectDeleteDialog via Overlays).
//
// Preview first (what goes, what stays, what blocks it); each blocker's remediation runs in main from the kept preview
// by index, then the preview is read again. One confirmation deletes. The delete request (action id + preview digest)
// is kept here: a lost reply or a 503 cutex marks as "retry the original" continues with exactly that request, never a
// new one; a stale preview is read again and needs a new look before a new request.
import { create } from "zustand";
import { Icon } from "@cutex-desktop/ui-icons";
import type { MenuAction } from "./contextMenu";
import { actionRequest, PROJECT_DELETE_FEATURE, type ProjectDeleteFailure, type ProjectDeletePreview, type ProjectDeleteReceipt, type ProjectDeleteRequest } from "../../../shared/projectDelete";
import { isOwnerFeatures } from "../../../shared/users";
import { translate } from "../i18n";
import { featuresOf, hostApi, useApp } from "../store";
import { showShelfToast } from "./shelves";

export interface ProjectDeleteTarget {
  hostId: string;
  projectId: string;
  /** Display name (the id when it has none). */
  name: string;
  /** Its badge and colour when the dialog opened: the title keeps showing this project after it is gone (never a namesake's). */
  badge?: string;
  color?: string;
}

export type ProjectDeletePhase = "loading" | "error" | "review" | "deleting" | "done";

interface ProjectDeleteState {
  target: ProjectDeleteTarget | null;
  phase: ProjectDeletePhase;
  preview: ProjectDeletePreview | null;
  /** Why the preview could not be read (phase "error"). */
  loadError: ProjectDeleteFailure | null;
  /** A remediation running: `${blocker}:${action}`. */
  acting: string | null;
  /** A remediation that failed, by blocker index. */
  rowErrors: Record<number, ProjectDeleteFailure>;
  /** The delete request sent (or to be continued): kept until it ends, for an exact retry. */
  request: ProjectDeleteRequest | null;
  /** The last delete attempt's failure (phase "review"). */
  failure: ProjectDeleteFailure | null;
  /** Shown above the preview: it was read again because the project changed. */
  stale: boolean;
  receipt: ProjectDeleteReceipt | null;
  /** cutex says the project is already gone (410 project_deleted). */
  gone: boolean;
}

const CLOSED: ProjectDeleteState = { target: null, phase: "loading", preview: null, loadError: null, acting: null, rowErrors: {}, request: null, failure: null, stale: false, receipt: null, gone: false };

export const useProjectDelete = create<ProjectDeleteState>(() => ({ ...CLOSED }));

const offered = (features: ReadonlySet<string>) => features.has(PROJECT_DELETE_FEATURE) && isOwnerFeatures(features);

/** Whether `hostId` offers permanent project deletion and this connection may use it (the owner); older cutex: no entry. */
export function projectDeleteAvailable(hostId: string): boolean {
  return offered(featuresOf(useApp.getState(), hostId));
}

/** projectDeleteAvailable for a component (re-renders when the host's features change). */
export function useProjectDeleteAvailable(hostId: string): boolean {
  return useApp((s) => offered(featuresOf(s, hostId)));
}

/** 「永久删除…」 for a project's menu, or nothing where the host does not offer it. */
export function projectDeleteMenuEntry(target: ProjectDeleteTarget): MenuAction | null {
  if (!projectDeleteAvailable(target.hostId)) return null;
  return { label: translate("projectDelete.menu"), icon: <Icon name="delete" />, danger: true, info: translate("projectDelete.menuInfo"), onSelect: () => openProjectDelete(target) };
}

/** A newer open replaces nothing that is still being deleted. */
export function openProjectDelete(target: ProjectDeleteTarget): void {
  const s = useProjectDelete.getState();
  if (s.target && s.phase === "deleting") return;
  useProjectDelete.setState({ ...CLOSED, target });
  void loadProjectDeletePreview();
}

export function closeProjectDelete(): void {
  const s = useProjectDelete.getState();
  if (s.phase === "deleting" || s.acting) return;
  useProjectDelete.setState({ ...CLOSED });
}

const same = (target: ProjectDeleteTarget) => useProjectDelete.getState().target === target;

/** Read (or read again) the preview; `stale`: say why it changed. */
export async function loadProjectDeletePreview(opts: { stale?: boolean } = {}): Promise<void> {
  const target = useProjectDelete.getState().target;
  if (!target) return;
  useProjectDelete.setState((s) => ({ phase: s.preview ? s.phase : "loading", loadError: null }));
  let result: Awaited<ReturnType<ReturnType<typeof hostApi>["projectDeletePreview"]>>;
  try {
    result = await hostApi(target.hostId).projectDeletePreview(target.projectId);
  } catch (error) {
    result = { ok: false, error: { code: "outcome_unknown", message: error instanceof Error ? error.message : String(error), status: null, uncertain: true } };
  }
  if (!same(target)) return;
  if (result.ok) {
    useProjectDelete.setState((s) => ({ phase: s.phase === "deleting" ? s.phase : "review", preview: result.preview, rowErrors: {}, stale: opts.stale ?? false }));
    return;
  }
  if (result.error.code === "project_deleted") {
    useProjectDelete.setState({ phase: "done", gone: true });
    void useApp.getState().refreshHostSidebar(target.hostId);
    return;
  }
  useProjectDelete.setState({ phase: "error", loadError: result.error, preview: null });
}

/** Blocker `blocker`'s remediation `action` (the preview's own request), then a fresh preview. */
export async function runProjectDeleteAction(blocker: number, action: number): Promise<void> {
  const s = useProjectDelete.getState();
  const { target, preview } = s;
  const chosen = preview?.blockers[blocker]?.actions[action];
  if (!target || !preview || !chosen || s.acting || s.phase === "deleting") return;
  // Continuing a started deletion is the delete itself: it ends in the receipt, not in another preview.
  const request = actionRequest(chosen, target.projectId, "");
  if (request?.kind === "resume") {
    await deleteWith(target, request.request);
    return;
  }
  const { [blocker]: _cleared, ...rowErrors } = s.rowErrors;
  useProjectDelete.setState({ acting: `${blocker}:${action}`, rowErrors });
  let result: Awaited<ReturnType<ReturnType<typeof hostApi>["projectDeleteAction"]>>;
  try {
    result = await hostApi(target.hostId).projectDeleteAction(target.projectId, preview.previewDigest, blocker, action);
  } catch (error) {
    result = { ok: false, error: { code: "outcome_unknown", message: error instanceof Error ? error.message : String(error), status: null, uncertain: true } };
  }
  if (!same(target)) return;
  useProjectDelete.setState({ acting: null });
  if (!result.ok) {
    useProjectDelete.setState((now) => ({ rowErrors: { ...now.rowErrors, [blocker]: result.error } }));
    // A preview main no longer holds: read it again (the row error says why the click did nothing).
    if (result.error.code === "project_delete_preview_stale") await loadProjectDeletePreview({ stale: true });
    return;
  }
  void useApp.getState().refreshHostSidebar(target.hostId);
  await loadProjectDeletePreview();
}

/** 永久删除 (or 继续删除: the kept request again). */
export async function confirmProjectDelete(): Promise<void> {
  const s = useProjectDelete.getState();
  const { target, preview } = s;
  if (!target || !preview || s.phase !== "review" || s.acting) return;
  if (!s.request && preview.blockers.length > 0) return;
  await deleteWith(target, s.request ?? { actionId: crypto.randomUUID(), previewDigest: preview.previewDigest });
}

async function deleteWith(target: ProjectDeleteTarget, request: ProjectDeleteRequest): Promise<void> {
  useProjectDelete.setState({ phase: "deleting", request, failure: null, stale: false });
  let result: Awaited<ReturnType<ReturnType<typeof hostApi>["projectDelete"]>>;
  try {
    result = await hostApi(target.hostId).projectDelete(target.projectId, request);
  } catch (error) {
    result = { ok: false, error: { code: "outcome_unknown", message: error instanceof Error ? error.message : String(error), status: null, uncertain: true, resume: request } };
  }
  if (!same(target)) return;
  if (result.ok) {
    useProjectDelete.setState({ phase: "done", receipt: result.receipt, request: null });
    showShelfToast(translate("projectDelete.deleted", { name: target.name }));
    void useApp.getState().refreshHostSidebar(target.hostId);
    return;
  }
  const failure = result.error;
  switch (failure.code) {
    case "project_deleted":
      useProjectDelete.setState({ phase: "done", gone: true, request: null });
      void useApp.getState().refreshHostSidebar(target.hostId);
      return;
    case "project_delete_preview_stale":
    case "project_delete_blocked":
    case "action_id_payload_conflict":
      // Nothing was deleted: a new look at the project, then (if the owner still wants it) a new request.
      useProjectDelete.setState({ phase: "review", request: null, failure: failure.code === "project_delete_preview_stale" ? null : failure });
      await loadProjectDeletePreview({ stale: failure.code === "project_delete_preview_stale" });
      return;
    default:
      // Uncertain, or cutex names the deletion in progress: only that request may follow (继续删除).
      useProjectDelete.setState({ phase: "review", failure, request: failure.resume ?? (failure.uncertain ? request : null) });
  }
}
