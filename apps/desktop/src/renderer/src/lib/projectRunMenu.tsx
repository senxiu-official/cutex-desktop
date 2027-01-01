// 运行 › of the sidebar project menu (owner 2026-12-26, pause report §2.2 / menu audit §3.1): the project's run control
// (`project-run-control-v1`) and 下线空闲的{{agent}} in one place.
//
// Running: 暂停成员（N） (members only: not the Director and operators) and 暂停全部（M） pause after the current 回合 on one
// click with 撤销 in the toast; 中断并暂停… interrupts the running 回合 after a confirmation that says interrupted
// delegations do not go on by themselves. Paused: what is paused and by whom, then 恢复项目 (the same action as the menu's
// top row, for the pause the owner saw). Counts come from the host's whole member list (offline and individually
// paused members included: cutex holds them too), never the sidebar's filter. The menu never waits on a read: the
// write reads the run control again first (lib/projectPause pauseProject / resumeProject).
import { Icon } from "@cutex-desktop/ui-icons";
import type { MessageKey } from "../i18n";
import { featuresOf, sidebarOf, useApp } from "../store";
import { confirmDialog, type MenuAction, type MenuEntry } from "./contextMenu";
import { deferWithUndo } from "./undoToast";
import { buildSidebar, type AgentRow, type SidebarGroup } from "./sidebar";
import { projectPauseReasons, turnRunning } from "../../../shared/projectPause";
import { pausedAtTool } from "../../../shared/agentPause";

/** A turn that is working: running and not held at a tool call (cutex runtime.pausedAtTool; as lib/sidebar agentStatus). */
const working = (session: unknown) => turnRunning(session) && !pausedAtTool(session);
import { agentPauseNow } from "./agentPause";
import { pauseProject, readRunControl, resumeProject, RUN_CONTROL_FEATURE, useRunControls, type PausedProject, type ProjectPauser } from "./projectPause";
import { isOwnerFeatures } from "../../../shared/users";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Who a project pause would hold, from the host's whole member list (pure; tests). */
export interface ProjectRunCounts {
  /** Members only (not the Director, not operators). */
  members: AgentRow[];
  /** Everyone: members, the Director and operators. */
  all: AgentRow[];
  /** The project has a Director or operators (else 暂停成员 and 暂停全部 hold the same agents). */
  leads: boolean;
}

export function projectRunCounts(group: Pick<SidebarGroup, "online" | "offline">): ProjectRunCounts {
  const all = [...group.online, ...group.offline];
  const members = all.filter((r) => !r.isDirector && !r.isOperator);
  return { members, all, leads: members.length < all.length };
}

/** 「2 个正在运行，回合结束后暂停 · 1 个离线 · 1 个已单独暂停（恢复项目后仍暂停）」 (only the parts that apply). */
export function runSpread(rows: readonly AgentRow[], hostId: string, t: T): string {
  const running = rows.filter((r) => working(r.session)).length;
  const offline = rows.filter((r) => r.session.runtime.status !== "online").length;
  const own = rows.filter((r) => agentPauseNow(hostId, r.id) !== null).length;
  return [
    running > 0 && t("projectRun.spread.running", { n: running }),
    offline > 0 && t("projectRun.spread.offline", { n: offline }),
    own > 0 && t("projectRun.spread.own", { n: own }),
  ].filter(Boolean).join(" · ");
}

// A pause clicked, its toast still up: the rows say so until it is sent or undone (one per project).
const deferred = new Set<string>();
const keyOf = (hostId: string, projectId: string) => `${hostId}\n${projectId}`;

function pauseAfterTurn(hostId: string, projectId: string, name: string, scope: "members" | "all", t: T): void {
  const key = keyOf(hostId, projectId);
  if (deferred.has(key)) return;
  deferred.add(key);
  deferWithUndo(t("undoToast.pauseAfterTurn"), async () => {
    deferred.delete(key);
    await pauseProject(hostId, projectId, name, "afterTurn", scope);
  }, () => deferred.delete(key));
}

async function interruptAndPause(hostId: string, projectId: string, name: string, counts: ProjectRunCounts, t: T): Promise<void> {
  const runningMembers = counts.members.filter((r) => turnRunning(r.session)).length;
  const runningAll = counts.all.filter((r) => turnRunning(r.session)).length;
  // Members only would leave nobody to stop (or hold the same agents as everyone): no choice to offer.
  const choose = counts.leads && counts.members.length > 0;
  const check = choose ? { label: t("projectRun.interruptAlsoLeads"), detail: t("projectRun.interruptAlsoLeadsDetail", { n: runningAll - runningMembers }), checked: false } : undefined;
  const ok = await confirmDialog(
    t("projectRun.interruptConfirm", { project: name, n: choose ? runningMembers : runningAll }),
    true,
    { ok: t("projectRun.interruptOk"), cancel: t("projectRun.cancel") },
    check,
  );
  if (!ok) return;
  await pauseProject(hostId, projectId, name, "interrupt", !choose || check?.checked ? "all" : "members");
}

function whoShort(by: ProjectPauser | null | undefined, t: T): string | null {
  if (!by) return null;
  if (by.kind === "owner") return t("projectRun.by.owner");
  return by.name ? t("projectRun.by.director", { name: by.name }) : t("projectRun.by.directorUnnamed");
}

/**
 * The 运行 › row, or null where it does not apply (another host without run control, a connection that is not the
 * owner's, 独立智能体): the caller then keeps 下线空闲的{{agent}} as it was. `idle`: the 下线 entries to keep inside.
 */
export function projectRunMenuItem(o: { group: SidebarGroup; hostId: string; name: string; paused: PausedProject | null; rotating: boolean; idle: MenuEntry[]; t: T }): MenuAction | null {
  const { group, hostId, name, paused, rotating, idle, t } = o;
  const app = useApp.getState();
  const features = featuresOf(app, hostId);
  if (group.kind !== "project" || !features.has(RUN_CONTROL_FEATURE) || !isOwnerFeatures(features)) return null;
  const snapshot = sidebarOf(app, hostId);
  const whole = snapshot ? buildSidebar(snapshot, { hostId }).groups.find((g) => g.kind === "project" && g.id === group.id) : undefined;
  const counts = projectRunCounts(whole ?? group);
  const projectId = group.id;
  const pending = deferred.has(keyOf(hostId, projectId));
  // Why a pause cannot be made now (rotation takes the Director's seat; a pause already clicked waits for its toast).
  const blocked = rotating ? t("projectRun.rotating") : pending ? t("projectRun.pending") : null;
  const items: MenuEntry[] = [];
  if (paused) {
    readRunControl(hostId, projectId, paused.pauseId);
    const control = useRunControls.getState().byKey[`${hostId}\n${projectId}\n${paused.pauseId}`];
    const read = control?.state === "ok" ? control : null;
    const scope = read?.scope === "members" ? t("projectRun.scope.members") : read?.scope === "all" ? t("projectRun.scope.all") : null;
    const who = whoShort(read?.by, t);
    // Still finishing a 回合 under this pause: the members that carry it (cutex's pauseReasons) with a turn running.
    const running = counts.all.filter((r) => working(r.session) && projectPauseReasons(r.session).some((x) => x.pauseId === paused.pauseId)).length;
    items.push(
      { label: [scope ? t("projectRun.status", { scope }) : t("projectRun.statusUnread"), who].filter(Boolean).join(" · "), note: true, disabled: true, onSelect: () => {} },
      running > 0 && { label: t("projectRun.stillRunning", { n: running }), note: true, disabled: true, onSelect: () => {} },
      read && !read.resume
        ? { label: t("projectPause.resume"), icon: <Icon name="play" />, disabled: true, title: t("projectPause.cannotResume", { project: name }), onSelect: () => {} }
        : {
            label: t("projectPause.resume"),
            icon: <Icon name="play" />,
            info: t("projectPause.menuInfo"),
            armed: t("projectPause.resumeArmed", { project: name }),
            armedTone: "accent",
            onSelect: () => void resumeProject(hostId, projectId, name, paused.pauseId),
          },
      // A members-only pause cannot be widened (cutex keeps one pause per project): say how to get there.
      read?.scope === "members" && counts.leads && {
        label: t(counts.all.some((r) => r.isDirector) ? "projectRun.pauseAllDirector" : "projectRun.pauseAll", { n: counts.all.length }),
        icon: <Icon name="pause" />,
        disabled: true,
        title: t("projectRun.resumeFirst"),
        onSelect: () => {},
      },
    );
  } else {
    const anyRunning = counts.all.some((r) => turnRunning(r.session));
    if (counts.leads && counts.members.length > 0) {
      items.push({
        label: t("projectRun.pauseMembers", { n: counts.members.length }),
        icon: <Icon name="pause" />,
        disabled: !!blocked,
        title: blocked ?? undefined,
        info: [t("projectRun.pauseMembersInfo"), runSpread(counts.members, hostId, t)].filter(Boolean).join("\n"),
        onSelect: () => pauseAfterTurn(hostId, projectId, name, "members", t),
      });
    }
    if (counts.all.length > 0) {
      const director = counts.all.some((r) => r.isDirector);
      items.push({
        label: t(director ? "projectRun.pauseAllDirector" : "projectRun.pauseAll", { n: counts.all.length }),
        icon: <Icon name="pause" />,
        disabled: !!blocked,
        title: blocked ?? undefined,
        info: [t(counts.leads ? "projectRun.pauseAllInfo" : "projectRun.pauseAllInfoNoLeads"), runSpread(counts.all, hostId, t)].filter(Boolean).join("\n"),
        onSelect: () => pauseAfterTurn(hostId, projectId, name, "all", t),
      });
    }
    if (anyRunning) {
      items.push({
        label: t("projectRun.interrupt"),
        icon: <Icon name="stop" />,
        danger: true,
        disabled: !!blocked,
        title: blocked ?? undefined,
        info: t("projectRun.interruptInfo"),
        onSelect: () => void interruptAndPause(hostId, projectId, name, counts, t),
      });
    }
  }
  const body = [...items, idle.some(Boolean) && items.some(Boolean) && "separator", ...idle].filter(Boolean) as MenuEntry[];
  if (!body.some((x) => x && x !== "separator")) return null;
  return { label: t("projectRun.menu"), icon: <Icon name="pause" />, onSelect: () => {}, submenu: body };
}
