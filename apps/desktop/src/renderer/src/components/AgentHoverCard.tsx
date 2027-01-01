// The agent card (owner 2026-12-28): what hovering an agent's tag (components/Parties Who) shows, in the app's hover card
// (lib/hoverCard) instead of a native tooltip with its name and id. Small and read at a glance: its state and for how
// long (the sidebar's own status and time: lib/sidebar agentStatus incl. workShownRunning, its words and tail times);
// model · 思考强度 · Fast; the account (Profile chip); queued messages when there are any; project and 职责 (one line);
// the session id last, small. Only what this window already holds: no read is made for it, so it opens at once.
import type { SessionResource } from "@cutex-desktop/protocol";
import { useI18n } from "../i18n";
import { viewOf, sidebarOf, useApp } from "../store";
import { agentStatus, conversationActivity, rowStatusWords } from "../lib/sidebar";
import { agentSignal, formatElapsed, runningSince, type NeedsYou } from "../lib/agentAttention";
import { relativeTime } from "../lib/sidebarView";
import { batchAgent } from "../lib/batchModel";
import { effortName } from "../lib/effortDisplay";
import { useModelName } from "../lib/modelDisplay";
import { useAgentSpeed } from "../lib/agentSpeed";
import { useMemberScope } from "../lib/memberScopes";
import { signalLabel, useAgentNeeds, useNow } from "../lib/attentionView";
import { Avatar } from "./Avatar";
import { AgentProfileChip } from "./AgentProfileChip";
import { SpeedMark } from "./SpeedMark";
import { ProjectRef } from "./Parties";

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * The status and its time, as the sidebar row shows them: 「运行中 · 6m」 (since the turn started), else 「空闲 · 6m」 (last
 * activity). What the sidebar shows first shows first here too (review 2026-12-28 P3): its 需要你 (the same words:
 * lib/attentionView signalLabel) and 出错; an archived agent says 已归档 (since when), not 离线.
 */
export function agentStateLine(t: Parameters<typeof rowStatusWords>[0], session: SessionResource, needsInput: boolean, now: number, needs?: NeedsYou): { text: string; warn: boolean } {
  if (session.lifecycle === "retired") {
    const at = session.retiredAt ? Date.parse(session.retiredAt) : NaN;
    const words = t("agentCard.archived");
    return { text: Number.isFinite(at) ? `${words} · ${relativeTime(at)}` : words, warn: false };
  }
  const status = agentStatus(session, needsInput);
  const signal = agentSignal({ status }, needs, undefined);
  const attention = signalLabel(t as never, signal, needs);
  const words = attention ?? rowStatusWords(t, { status, session });
  const since = status === "running" ? runningSince({ session } as Parameters<typeof runningSince>[0]) : null;
  const time = since !== null ? formatElapsed(now - since) : status === "running" ? null : relativeTime(conversationActivity(session));
  return { text: time ? `${words} · ${time}` : words, warn: !!attention };
}

function Row({ label, children, testId }: { label: string; children: React.ReactNode; testId: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2" data-agent-card-row={testId}>
      <span className="w-[4.5em] shrink-0 text-subtle">{label}</span>
      <span className="flex min-w-0 flex-1 items-center gap-1 text-foreground">{children}</span>
    </div>
  );
}

export function AgentHoverCard({ session, hostId }: { session: SessionResource; hostId: string }) {
  const { t } = useI18n();
  const id = session.cutexSessionId;
  const now = useNow(15_000);
  const view = useApp((s) => viewOf(s, hostId, id));
  const waiting = useApp((s) => (s.hostWaiting?.[id]?.length ?? 0) > 0);
  const hostRow = useApp((s) => sidebarOf(s, hostId)?.hostRows?.[id]);
  const projectId = text(hostRow?.projectId);
  const director = useApp((s) => !!projectId && sidebarOf(s, hostId)?.projects?.projects.find((p) => p.project_id === projectId)?.director_cutex_session_id === id);
  const { scope } = useMemberScope(hostId, projectId, id);
  const modelName = useModelName();
  const speed = useAgentSpeed(hostId, session);
  const needsInput = (view?.timeline.pending.size ?? 0) > 0 || waiting;
  const needs = useAgentNeeds(hostId, id, view ?? undefined);
  const state = agentStateLine(t, session, needsInput, now, needs);
  const agent = batchAgent(session, projectId);
  // The open conversation's live settings first (this window follows them), else what cutex keeps for the session.
  const live = view?.timeline.settings as { model?: unknown; effort?: unknown } | null | undefined;
  const model = text(live?.model) ?? agent.model;
  const effort = text(live?.effort) ?? agent.effort;
  const queued = view?.queue?.length ?? 0;
  const name = session.displayName || session.formalAgentName || id;
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-agent-card={id}>
      <div className="flex min-w-0 items-center gap-2">
        <Avatar name={name} avatar={session.avatar} seed={id} hostId={hostId} size={20} />
        <span className="min-w-0 truncate text-sm font-medium text-foreground">{name}</span>
        {director && <span className="shrink-0 rounded bg-surface-2 px-1 text-caption text-muted">{t("sidebar.director")}</span>}
        <span className={`ml-auto shrink-0 tabular-nums ${state.warn ? "font-medium text-warn-text" : "text-muted"}`} data-agent-card-state="">{state.text}</span>
      </div>
      {(model || effort || speed) && (
        <Row label={t("agentCard.model")} testId="model">
          {model && <span className="min-w-0 truncate">{modelName(model, null, agent.profile)}</span>}
          {effort && <span className="shrink-0 text-muted">· {effortName(t, effort)}</span>}
          {speed && <span className="inline-flex shrink-0 items-center gap-0.5 text-muted">· <SpeedMark speed={speed} size={12} />{t(speed.kind === "ultrafast" ? "speed.ultrafast" : "speed.fast")}</span>}
        </Row>
      )}
      {agent.profile && (
        <Row label={t("agentCard.account")} testId="account">
          <AgentProfileChip profile={agent.profile} hostId={hostId} />
        </Row>
      )}
      {queued > 0 && <Row label={t("agentCard.queue")} testId="queue"><span>{t("agentCard.queued", { count: queued })}</span></Row>}
      {projectId && (
        <Row label={t("agentCard.project")} testId="project">
          <span className="inline-flex min-w-0 shrink-0 max-w-[50%]"><ProjectRef hostId={hostId} projectId={projectId} name={text(hostRow?.projectName)} quiet /></span>
          {scope && <span className="min-w-0 truncate text-muted" data-agent-card-scope="">· {scope.replace(/\s+/g, " ")}</span>}
        </Row>
      )}
      <span className="selectable truncate font-mono text-caption leading-tight text-subtle" data-agent-card-id="">{id}</span>
    </div>
  );
}
