// A project pause on a member (shared/projectPause): what the sidebar row, the conversation header and the queue card
// show, and the one action that lifts it — 恢复项目 (the project's run control; every member goes on). The agent's own
// 继续 and the queue's 继续发送 / 恢复 cannot lift it (cutex ignores them while the project holds the member), so those
// buttons say 「项目已暂停」 instead of failing silently (store resumePaused / resumeAsks, components).
//
// Who paused the project (owner 2026-12-02 「看不出是项目级暂停在起作用」): cutex's run control says so (`requestedBy`:
// the owner, or the Director by name); the member's pauseReasons do not carry it, so the run control is read once per
// pause (keyed by its pauseId) and kept here. The project header shows the pause from its members' reasons.
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import type { ProjectRunControl } from "@cutex-desktop/protocol";
import { projectPauseReasons, turnRunning, type ProjectPauseReason } from "../../../shared/projectPause";
import { translate } from "../i18n";
import { featuresOf, hostApi, sidebarOf, useApp } from "../store";

export const RUN_CONTROL_FEATURE = "project-run-control-v1";

export interface ProjectPauseView extends ProjectPauseReason {
  /** The project's display name. */
  name: string;
  /** A turn is still running (the pause takes effect when it ends: 本回合后暂停). */
  pausing: boolean;
  /** More paused projects hold this member. */
  more: number;
}

type Source = Parameters<typeof sidebarOf>[0];

/** The member's project pause (the first paused project), or null (pure; tests, store). */
export function projectPauseOf(s: Source, hostId: string | null | undefined, sessionId: string | null | undefined): ProjectPauseView | null {
  if (!hostId || !sessionId) return null;
  const snapshot = sidebarOf(s, hostId);
  const resource = snapshot?.active?.find((r) => r.cutexSessionId === sessionId);
  const reasons = projectPauseReasons(resource);
  const first = reasons[0];
  if (!first) return null;
  const project = (snapshot?.projects?.projects ?? []).find((p) => p.project_id === first.projectId);
  return { ...first, name: project?.presentation?.display_name || first.projectId, pausing: turnRunning(resource), more: reasons.length - 1 };
}

/** The member's project pause, live (subscribed by value: a sidebar refresh rebuilds every resource). */
export function useProjectPause(hostId: string | null | undefined, sessionId: string | null | undefined): ProjectPauseView | null {
  const key = useApp((s) => {
    const v = projectPauseOf(s, hostId, sessionId);
    return v ? JSON.stringify(v) : "";
  });
  return useMemo(() => (key ? (JSON.parse(key) as ProjectPauseView) : null), [key]);
}

/** Why a queue / agent resume cannot help now (the project holds the member), else null. */
export function projectPauseBlock(s: Source, hostId: string | null | undefined, sessionId: string | null | undefined): string | null {
  const v = projectPauseOf(s, hostId, sessionId);
  return v ? translate("projectPause.blocked", { project: v.name }) : null;
}

export function useProjectPauseBlock(hostId: string | null | undefined, sessionId: string | null | undefined): string | null {
  const v = useProjectPause(hostId, sessionId);
  return v ? translate("projectPause.blocked", { project: v.name }) : null;
}

export type ProjectResumeResult = "done" | "settling" | "notPaused" | "changed" | "notAllowed" | "refused" | "unknown";

/**
 * 恢复项目: reads the project's run control (its current pauseId and epoch) and resumes that pause — every member goes
 * on; agent-level pauses and other projects' pauses stay. Says what happened (never silent); refreshes the sidebar.
 * `seenPauseId`: the pause the owner saw when choosing it (a menu row); another pause made since (another window lifted
 * that one and paused again) is not lifted by it — nothing is sent, the sidebar is read again (`changed`).
 */
export async function resumeProject(hostId: string, projectId: string, name: string, seenPauseId?: string): Promise<ProjectResumeResult> {
  const app = useApp.getState();
  const say = (key: Parameters<typeof translate>[0], tone: "info" | "error") => app.notify(translate(key, { project: name }), tone);
  const api = hostApi(hostId);
  let result: ProjectResumeResult;
  try {
    const control = await api.projectBatchRunControl(projectId);
    if (!control.pauseId || control.phase === "running") result = "notPaused";
    else if (seenPauseId && control.pauseId !== seenPauseId) result = "changed";
    else if (!control.allowedActions.resume) result = "notAllowed";
    else {
      const outcome = await api.projectBatchControl(projectId, { kind: "resume", actionId: crypto.randomUUID(), pauseId: control.pauseId, expectedEpoch: control.epoch });
      result = outcome.outcome;
    }
  } catch {
    result = "unknown";
  }
  if (result === "notAllowed") say("projectPause.resumeNotAllowed", "error");
  else if (result === "refused") say("projectPause.resumeRefused", "error");
  else if (result === "unknown") say("projectPause.resumeUnknown", "error");
  else if (result === "changed") say("projectRun.changed", "error");
  else say("projectPause.resumed", "info");
  await app.refreshHostSidebar(hostId).catch(() => {});
  return result;
}

export type ProjectPauseResult = "done" | "settling" | "alreadyPaused" | "notAllowed" | "refused" | "unknown";

/**
 * 运行 › 暂停成员 / 暂停全部 / 中断并暂停 (the project menu): reads the run control again just before the write (its epoch
 * and allowedActions, never the menu's cached view) and sends one pause of `scope` in `mode`. A project already
 * paused is not widened or replaced (cutex allows one project pause at a time): it says so and sends nothing.
 */
export async function pauseProject(hostId: string, projectId: string, name: string, mode: "afterTurn" | "interrupt", scope: "members" | "all"): Promise<ProjectPauseResult> {
  const app = useApp.getState();
  const say = (key: Parameters<typeof translate>[0], tone: "info" | "error") => app.notify(translate(key, { project: name }), tone);
  const api = hostApi(hostId);
  let result: ProjectPauseResult;
  try {
    const control = await api.projectBatchRunControl(projectId);
    if (control.pauseId && control.phase !== "running") result = "alreadyPaused";
    else if (!(scope === "all" ? control.allowedActions.pauseAll : control.allowedActions.pause)) result = "notAllowed";
    else {
      const outcome = await api.projectBatchControl(projectId, { kind: "pause", actionId: crypto.randomUUID(), mode, scope, expectedEpoch: control.epoch });
      result = outcome.outcome;
    }
  } catch {
    result = "unknown";
  }
  if (result === "alreadyPaused") say("projectRun.alreadyPaused", "error");
  else if (result === "notAllowed") say("projectRun.notAllowed", "error");
  else if (result === "refused") say("projectRun.refused", "error");
  else if (result === "unknown") say("projectRun.unknown", "error");
  else if (result === "settling") say("projectRun.settling", "info");
  else say("projectRun.paused", "info");
  await app.refreshHostSidebar(hostId).catch(() => {});
  return result;
}

// ── Who paused it ──────────────────────────────────────────────────────────────────────────────────────────────────

/** Who paused the project: the owner, or a Director (null name: cutex redacted a former Director). */
export type ProjectPauser = { kind: "owner" } | { kind: "director"; name: string | null };

/** The run control of one pause, as read: absent (the host has no run control), loading, unreadable, or read. */
export type RunControlView =
  | { state: "absent" | "loading" | "error" }
  | { state: "ok"; resume: boolean; by: ProjectPauser | null; /** Who the pause holds: members only, or everyone. */ scope?: "members" | "all" };

export const useRunControls = create<{ byKey: Readonly<Record<string, RunControlView>> }>(() => ({ byKey: {} }));
const reading = new Set<string>();
const runKey = (hostId: string, projectId: string, pauseId: string) => `${hostId}\n${projectId}\n${pauseId}`;

/** cutex's `requestedBy` as the desktop names it (pure; tests). `nameOf` finds a Director's name when cutex gave its id only. */
export function pauserOf(control: Pick<ProjectRunControl, "requestedBy">, nameOf?: (sessionId: string) => string | null): ProjectPauser | null {
  const by = control.requestedBy;
  if (!by) return null;
  if (by.kind === "owner") return { kind: "owner" };
  if (by.redacted) return { kind: "director", name: null };
  return { kind: "director", name: by.name || (by.sessionId ? (nameOf?.(by.sessionId) ?? by.sessionId) : null) };
}

/** Reads the run control of this pause once (again only after a failed read). */
export function readRunControl(hostId: string, projectId: string, pauseId: string): void {
  const key = runKey(hostId, projectId, pauseId);
  const known = useRunControls.getState().byKey[key];
  if (reading.has(key) || (known && known.state !== "error")) return;
  reading.add(key);
  const put = (v: RunControlView) => useRunControls.setState((s) => ({ byKey: { ...s.byKey, [key]: v } }));
  put({ state: "loading" });
  const nameOf = (id: string) => sidebarOf(useApp.getState(), hostId)?.active.find((r) => r.cutexSessionId === id)?.displayName ?? null;
  hostApi(hostId)
    .projectBatchRunControl(projectId)
    .then(
      (c) => put({ state: "ok", resume: !!c.allowedActions?.resume, by: pauserOf(c, nameOf), scope: c.scope === "members" || c.scope === "all" ? c.scope : undefined }),
      () => put({ state: "error" }),
    )
    .finally(() => reading.delete(key));
}

/** The run control of the pause (read on first use; the same pause keeps its answer). */
export function useRunControl(hostId: string | null | undefined, projectId: string | null | undefined, pauseId: string | null | undefined): RunControlView {
  const supported = useApp((s) => !!hostId && featuresOf(s, hostId).has(RUN_CONTROL_FEATURE));
  const key = hostId && projectId && pauseId ? runKey(hostId, projectId, pauseId) : "";
  const view = useRunControls((s) => (key ? s.byKey[key] : undefined));
  useEffect(() => {
    if (supported && hostId && projectId && pauseId) readRunControl(hostId, projectId, pauseId);
  }, [supported, hostId, projectId, pauseId]);
  if (!supported || !key) return { state: "absent" };
  return view ?? { state: "loading" };
}

/** 「你暂停了整个项目「X」」 / 「主管 Eva 暂停了…」 / 「整个项目「X」已暂停」 (who is not known yet / not said). */
export function pauserText(by: ProjectPauser | null, project: string): string {
  if (by?.kind === "owner") return translate("projectPause.who.owner", { project });
  if (by?.kind === "director") return by.name ? translate("projectPause.who.director", { project, name: by.name }) : translate("projectPause.who.directorUnnamed", { project });
  return translate("projectPause.who.unknown", { project });
}

export function useProjectPauser(hostId: string | null | undefined, projectId: string | null | undefined, pauseId: string | null | undefined): ProjectPauser | null {
  const view = useRunControl(hostId, projectId, pauseId);
  return view.state === "ok" ? view.by : null;
}

// ── The project itself ─────────────────────────────────────────────────────────────────────────────────────────────

export interface PausedProject extends ProjectPauseReason {
  name: string;
}

/** The project's pause as its members carry it (any member's project reason), or null (pure; tests). */
export function pausedProjectOf(s: Source, hostId: string | null | undefined, projectId: string | null | undefined): PausedProject | null {
  if (!hostId || !projectId) return null;
  const snapshot = sidebarOf(s, hostId);
  for (const r of snapshot?.active ?? []) {
    const reason = projectPauseReasons(r).find((x) => x.projectId === projectId);
    if (!reason) continue;
    const project = (snapshot?.projects?.projects ?? []).find((p) => p.project_id === projectId);
    return { ...reason, name: project?.presentation?.display_name || projectId };
  }
  return null;
}

export function usePausedProject(hostId: string | null | undefined, projectId: string | null | undefined): PausedProject | null {
  const key = useApp((s) => {
    const v = pausedProjectOf(s, hostId, projectId);
    return v ? JSON.stringify(v) : "";
  });
  return useMemo(() => (key ? (JSON.parse(key) as PausedProject) : null), [key]);
}
