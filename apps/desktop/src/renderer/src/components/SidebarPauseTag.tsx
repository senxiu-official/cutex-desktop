// All holds on one row share a mark. Membership, online status and an open conversation are not pause evidence.
import type { SessionResource } from "@cutex-desktop/protocol";
import { Icon } from "@cutex-desktop/ui-icons";
import { agentPauseOf, agentPauseSource, type AgentPause } from "../../../shared/agentPause";
import { projectPauseReasons, turnRunning, type ProjectPauseReason } from "../../../shared/projectPause";
import { useI18n } from "../i18n";
import { useAgentPauseTiming, useRowPause } from "../lib/agentPause";
import { agentHeldCallHint, agentPauseRequestedLine, agentPauseSourceLine, agentPausingWords, maintenanceRequestedLine } from "../lib/agentPausePresentation";
import { pauserText, useProjectPauser } from "../lib/projectPause";
import { useClock } from "../lib/time";
import { sidebarOf, useApp } from "../store";
import { useAgentPauseState } from "./AgentPauseParts";
import { useQuotaGuardPauseWords } from "../lib/quotaGuard";
import { Tag } from "./Tag";

type Row = { hostId: string | null | undefined; session: SessionResource; corner?: boolean };

interface Hold {
  kind: "agent" | "maintenance";
  pauseId?: unknown;
  source?: unknown;
  phase?: unknown;
  maintenanceActive?: unknown;
  since?: unknown;
  requestedAt?: unknown;
}

export function SidebarPauseTag(props: Row) {
  const { session, hostId } = props;
  const { pause, superseded } = useRowPause(hostId, session);
  const raw = (session as { pauseReasons?: unknown }).pauseReasons;
  const reasons = Array.isArray(raw) ? raw : [];
  const asks = reasons.find((r) => r?.kind === "asks") as { origin?: unknown } | undefined;
  // The same hold can occur in both projections. A newer pauseChanged overrides only the old agentPause.
  const prior = superseded ? agentPauseOf(session) : pause;
  const fromMaintenance = !!pause && agentPauseSource(pause) === "maintenance";
  const maintenance = pause && reasons.find((r): r is Hold => r?.kind === "maintenance"
    && (r.pauseId ? r.pauseId === pause.pauseId : fromMaintenance && !superseded));
  const projectedMaintenance = fromMaintenance || !!maintenance || !!(pause?.pauseId && reasons.some(r =>
    r?.kind === "agent" && r.source === "maintenance" && r.pauseId === pause.pauseId));
  const holds = reasons.filter((r): r is Hold => {
    if (r?.kind !== "agent" && r?.kind !== "maintenance") return false;
    if (r.pauseId && (r.pauseId === prior?.pauseId || r.pauseId === pause?.pauseId)) return false;
    if (r.kind === "maintenance") return !!r.pauseId || !prior || agentPauseSource(prior) !== "maintenance";
    return !(superseded || pause) || !!(prior?.pauseId && r.pauseId && prior.pauseId !== r.pauseId);
  });
  const projects = projectPauseReasons(session);
  if (!asks && !pause && !holds.length && !projects.length) return null;
  return <PauseMark {...props} pause={pause} projectedMaintenance={projectedMaintenance} maintenanceActive={maintenance?.maintenanceActive} holds={holds} projects={projects} asks={asks} />;
}

// Only mounted for a paused row. In particular, no queue read per agent just to find an asks pause.
function PauseMark({ hostId, session, corner, pause, projectedMaintenance, maintenanceActive, holds, projects, asks }: Row & {
  pause: AgentPause | null; projectedMaintenance: boolean; maintenanceActive?: unknown; holds: Hold[]; projects: ProjectPauseReason[]; asks?: { origin?: unknown };
}) {
  const { t, locale } = useI18n();
  const first = projects[0];
  const by = useProjectPauser(hostId, first?.projectId, first?.pauseId);
  const { notOnline, atTool } = useAgentPauseState(hostId, session.cutexSessionId, pause);
  const guard = useQuotaGuardPauseWords(hostId, pause);
  const pausing = agentPausingWords(useAgentPauseTiming(hostId, session.cutexSessionId));
  const now = useClock(!!pause || holds.some(r => !!(r.requestedAt ?? r.since)));
  const who = useApp((s) => pause?.byCutexSessionId
    ? sidebarOf(s, hostId)?.active.find((row) => row.cutexSessionId === pause.byCutexSessionId)?.displayName : undefined);
  const summaries = useApp((s) => first ? sidebarOf(s, hostId)?.projects?.projects : undefined);
  const lines = projects.map(({ projectId }, i) => {
    const name = summaries?.find((p) => p.project_id === projectId)?.presentation?.display_name || projectId;
    return t("sidebar.pause.project", { source: pauserText(i === 0 ? by : null, name) });
  });
  if (first && turnRunning(session)) lines.push(t("projectPause.tagHint.pausing"));
  // A missing signal (including older hosts) cannot establish the end of an external upgrade.
  const leftover = maintenanceActive === false || holds.some(r => r.kind === "maintenance" && r.maintenanceActive === false);
  const maintenanceLine = (source: string, active: unknown) => active === false ? source
    : t(active === true ? "sidebar.pause.maintenance" : "sidebar.pause.maintenanceUnknown", { source });
  const resumeAgent = first ? "sidebar.pause.agentAfterProject" : "sidebar.pause.agent";
  if (pause) {
    const source = projectedMaintenance ? maintenanceRequestedLine(pause.requestedAt, t, locale, now)
      : agentPauseRequestedLine(pause, t, locale, now, () => who ?? null);
    lines.push(projectedMaintenance ? maintenanceLine(source, maintenanceActive) : t(resumeAgent, { source }));
    const code = agentPauseSourceLine(pause, t);
    if (code && !projectedMaintenance) lines.push(code);
    // A quota guard pause: when it resumes (a maintenance layer under it is its own hold below).
    if (guard && !projectedMaintenance) lines.push(guard.lines[0]!);
    if (notOnline && !projectedMaintenance) lines.push(t("agentPause.tagHint.offline"));
    if (pause.held?.length) lines.push(agentHeldCallHint(pause, t, locale, now));
  }
  for (const hold of holds) {
    const maintenance = hold.kind === "maintenance" || hold.source === "maintenance";
    const source = maintenance ? maintenanceRequestedLine(hold.requestedAt ?? hold.since, t, locale, now)
      : hold.source === "director" ? t("sidebar.pause.director")
      : hold.source === "quotaGuard" ? t("agentPause.requestedBy", { who: t("quotaGuard.who") })
      : hold.source === "assistant" || hold.source === "personalAssistant" ? t("agentPause.requestedBy", { who: t("agentPause.who.assistantUnnamed") })
      : hold.source === "owner" ? t("agentPause.requestedBy", { who: t("agentPause.who.owner") })
      : t("agentPause.tag.paused");
    lines.push(maintenance ? maintenanceLine(source, hold.kind === "maintenance" ? hold.maintenanceActive : undefined) : t(resumeAgent, { source }));
  }
  const phase = pause?.phase ?? (holds.length ? holds.some((r) => r.phase === "pausing") ? "pausing" : "paused" : null);
  if (!notOnline && phase === "pausing") lines.push(t(pausing.hint));
  // The conversation shows the host's specific release control, even on hosts with only kind and since.
  const asksTitle = asks?.origin === "ownerStop" ? "asksPause.stopTitle" : asks?.origin === "runtimeGate" ? "asksPause.gateTitle" : "asksPause.title";
  if (asks) {
    // A pending approval can hide the composer. Name the action in the agent menu instead.
    const button = asks.origin === "ownerPause" ? "menu.asksResume" : asks.origin === "ownerStop" ? "paused.resume"
      : asks.origin === "runtimeGate" ? "asksPause.gateResumeMenu" : null;
    const source = asks.origin === "ownerPause" ? t("sidebar.pause.asksOwner") : t(asksTitle);
    if (first) lines.push(t("sidebar.pause.asksAfterProject"));
    lines.push(button ? t("sidebar.pause.asksAction", { source, action: t(button) }) : t("sidebar.pause.asks"));
  }
  if (leftover) lines.unshift(t("sidebar.pause.leftoverHint"));
  const asksOnly = !first && !phase;
  const asksLabel = asks?.origin === "runtimeGate" ? "sidebar.pause.input" : asksTitle;
  const label = t(leftover ? "sidebar.pause.leftover" : first ? "projectPause.tag.project" : asksOnly ? asksLabel
    : notOnline === "starting" ? "agentPause.tag.starting" : notOnline === "offline" ? "agentPause.tag.offline"
    : atTool ? "agentPause.tag.pausedAtTool" : !notOnline && phase === "pausing" ? pausing.tag : "agentPause.tag.paused");
  // For a single hold the action already names the source, including the full runtime-gate reason.
  const hint = (asksOnly && asks?.origin !== "ownerPause" ? lines : [label, ...lines]).join("\n");
  const mark = <Icon name="paused" size="xs" className="inline shrink-0" />;
  if (corner) return (
    <span role="img" className={`absolute -bottom-1 -left-1 flex rounded-full ${leftover ? "bg-danger-soft text-danger-text" : "bg-attention-soft text-warn-text"}`} data-sidebar-pause="" data-tip={hint} aria-label={hint}>
      {mark}
    </span>
  );
  // Keep the single online agent pause's title (the app's tooltip system promotes it on hover).
  const title = pause && !atTool && !notOnline && !first && !asks && !holds.length ? hint : undefined;
  return (
    <Tag fit className="flex-1 max-w-max" tone={leftover ? "danger" : "attention"} data-sidebar-pause="" title={title} data-tip={title ? undefined : hint} aria-label={hint}
      data-agent-pause={first || !phase ? undefined : notOnline ?? (atTool ? "atTool" : phase ?? undefined)}
      data-project-pause={first ? turnRunning(session) ? "pausing" : "paused" : undefined} data-project-pause-by={by?.kind}>
      <span className="flex items-center gap-0.5">{mark}<span className="truncate">{label}</span></span>
    </Tag>
  );
}
