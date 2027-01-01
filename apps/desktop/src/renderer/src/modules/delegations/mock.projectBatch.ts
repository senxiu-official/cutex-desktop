import type { MockCore } from "../../dev/mockTypes";
import type { UpgradePreviewApi } from "../../../../shared/delegationUpgradePreview";
import { PROJECT_PAUSE_BY } from "./mock.fixtures";

/** 项目 table batch (shared/projectBatchOutcome): the run control alone, and pause / resume answered with an outcome. */
export function withRunControl(api: UpgradePreviewApi) {
  return {
    ...api,
    async projectBatchRunControl(projectId: string) { return { projectId, requestedBy: null, requestedAt: null, interruptUnknown: false, ...(await api.delegationUpgradeSnapshot(projectId)).runControl! } as unknown as import("@cutex-desktop/protocol").ProjectRunControl; },
    async projectBatchControl(projectId: string, action: import("../../../../shared/projectBatchOutcome").RunControlWrite): Promise<import("../../../../shared/projectBatchOutcome").WriteOutcome> {
      try {
        const r = await api.delegationUpgradeAction(projectId, action);
        return r.effectState === "committed" ? { outcome: "done" } : r.effectState === "partial" ? { outcome: "settling" } : r.effectState === "unknown" ? { outcome: "unknown" } : { outcome: "refused", code: "not_effective" };
      } catch (e) {
        return { outcome: "refused", code: e instanceof Error ? e.message : String(e) };
      }
    },
  };
}

/**
 * `?projectpause`: the owner's pause of cutex-desktop (all, after the turn) is made through the run control itself,
 * and a resume that takes effect drops the project's entry from its members' `pauseReasons` (cutex's projection).
 */
export function withProjectPause(api: ReturnType<typeof withRunControl>, core: MockCore) {
  const PROJECT = "desktop";
  let paused: Promise<unknown> | null = null;
  const ready = () => (paused ??= api.projectBatchControl(PROJECT, { kind: "pause", actionId: "mock-project-pause", expectedEpoch: 1, mode: "afterTurn", scope: "all" }));
  return {
    ...api,
    async projectBatchRunControl(projectId: string) {
      await ready();
      const control = await api.projectBatchRunControl(projectId);
      // Who paused it (cutex's requestedBy): the Director Eva, or the owner with `?projectpause=owner`.
      if (projectId !== PROJECT || !control.pauseId) return control;
      const requestedBy = PROJECT_PAUSE_BY === "owner"
        ? { kind: "owner" as const, hostId: null, sessionId: null, name: null, redacted: false }
        : { kind: "agent" as const, hostId: "local", sessionId: "eva", name: "Eva", redacted: PROJECT_PAUSE_BY === "redacted" };
      return { ...control, requestedBy: requestedBy.redacted ? { ...requestedBy, hostId: null, sessionId: null, name: null } : requestedBy, requestedAt: control.requestedAt ?? new Date(Date.now() - 4 * 60_000).toISOString() };
    },
    async projectBatchControl(projectId: string, action: Parameters<typeof api.projectBatchControl>[1]) {
      await ready();
      const out = await api.projectBatchControl(projectId, action);
      // settling: the seeded remote member's receipt is pending; this host's members already go on.
      if (action.kind === "resume" && (out.outcome === "done" || out.outcome === "settling")) {
        for (const r of core.projectRecords().active) {
          const reasons = (r as { pauseReasons?: { kind?: string; projectId?: string }[] }).pauseReasons;
          if (!reasons?.some((x) => x.kind === "project" && x.projectId === projectId)) continue;
          Object.assign(r, { pauseReasons: reasons.filter((x) => !(x.kind === "project" && x.projectId === projectId)), revision: r.revision + 1 });
        }
      }
      return out;
    },
  };
}
