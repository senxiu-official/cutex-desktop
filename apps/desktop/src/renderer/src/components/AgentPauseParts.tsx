// 暂停智能体 in the UI (lib/agentPause; cutex agent-pause): the state tag (sidebar row, conversation header), the
// composer's queue-card row with 继续, and the note under the composer with 继续并发送. Nothing when the agent is
// running or the host lacks the capability. Wording stays apart from 暂停新委托 (delegations only).
import { agentPauseHint, agentPauseRequestedLine, agentPauseSourceLine, pausedRuntimeOf, type PausedRuntime } from "../lib/agentPausePresentation";
import { agentPauseSource, pausedAtTool } from "../../../shared/agentPause";
import { openIncoming, useReviewActive } from "../lib/incomingReview";
import { useClock } from "../lib/time";
import { useState } from "react";
import { useI18n } from "../i18n";
import type { AgentPause } from "../../../shared/agentPause";
import { agentPausingWords, resumeAgent, resumeAndSend, useAgentPause, useAgentPauseTiming } from "../lib/agentPause";
import { useRuntimeStartSince } from "../lib/runtimeStart";
import { useProjectPause } from "../lib/projectPause";
import { useQuotaGuardPauseWords } from "../lib/quotaGuard";
import { sidebarOf, useApp } from "../store";
import { Tag } from "./Tag";

/** The tooltip explains what is held and who placed the pause. */
export function useAgentPauseHint(hostId: string | null | undefined, pause: AgentPause | null, sessionId?: string): string {
  const { t, locale } = useI18n();
  const now = useClock(!!pause?.held?.length);
  const timing = useAgentPauseTiming(hostId, sessionId ?? pause?.cutexSessionId);
  const pauserId = pause?.byCutexSessionId;
  const pauser = useApp((s) => pauserId ? sidebarOf(s, hostId)?.active.find((row) => row.cutexSessionId === pauserId)?.displayName ?? null : null);
  const guard = useQuotaGuardPauseWords(hostId, pause);
  const hint = agentPauseHint(pause, t, locale, now, pauser, timing, guard?.lines);
  // 「你暂停了它」 (owner 2026-12-02): the agent's own pause, worded apart from 项目已暂停 (only the owner's own: not
  // maintenance, a 个人助理 or the system, which also come as `by: "owner"`).
  return pause && agentPauseSource(pause) === "owner" ? `${hint}\n${t("agentPause.byOwner")}` : hint;
}

/**
 * The pause as the agent's runtime will meet it: `notOnline` — paused while it is not online (lib/agentPausePresentation
 * pausedRuntimeOf: 离线 / 启动中 / another status; the pause is in effect at once: admission, auto-start and wakes are
 * held, and the runtime closes its tool gate when it starts), so it stays paused once it comes online; `atTool` — cutex
 * `runtime.pausedAtTool`: its open turn is held at a tool call. Both replace a 运行中 look (lib/sidebar agentStatus).
 * `requested`: who paused it and when; `source`: a system pause's 来源代码 line (hover only).
 */
export function useAgentPauseState(hostId: string | null | undefined, sessionId: string, pause: AgentPause | null): { notOnline: PausedRuntime | null; atTool: boolean; requested: string; source: string } {
  const { t, locale } = useI18n();
  const resource = useApp((s) => (hostId ? sidebarOf(s, hostId)?.active?.find((r) => r.cutexSessionId === sessionId) : undefined));
  // 启动运行时 from this desktop, not yet answered (lib/runtimeStart): cutex still says offline meanwhile.
  const startingHere = useRuntimeStartSince(hostId ?? "", hostId ? sessionId : null) !== null;
  const notOnline = pausedRuntimeOf(resource, pause, startingHere);
  const now = useClock(!!notOnline);
  const guard = useQuotaGuardPauseWords(hostId, pause);
  const requested = useApp((s) => {
    if (!notOnline || !pause) return "";
    const rows = sidebarOf(s, hostId)?.active;
    return agentPauseRequestedLine(pause, t, locale, now, (id) => rows?.find((r) => r.cutexSessionId === id)?.displayName ?? null);
  });
  return { notOnline, atTool: !!pause && !notOnline && pausedAtTool(resource), requested, source: guard ? guard.lines.join("\n") : agentPauseSourceLine(pause, t) };
}

/** The tag's words while not online: 已暂停 · 启动中 / 已暂停 · 离线 (plain 已暂停 where 离线 is already shown beside it). */
function notOnlineTag(state: PausedRuntime, runtimeShown: boolean) {
  return state === "starting" ? "agentPause.tag.starting" as const : state === "offline" && !runtimeShown ? "agentPause.tag.offline" as const : "agentPause.tag.paused" as const;
}

/**
 * 下个工具前暂停 / 回合结束后暂停 / 正在暂停 / 已暂停 beside the agent's name (only 已暂停 once it took effect);
 * 已暂停 · 离线 / 已暂停 · 启动中 while it is not online (who paused it and when on hover); 已暂停（回合被扣住） for a
 * held open turn. `runtimeShown`: the place already says 离线 (the conversation header's ● 离线), so the tag says 已暂停.
 */
export function AgentPauseTag({ hostId, sessionId, runtimeShown = false }: { hostId: string | null | undefined; sessionId: string; runtimeShown?: boolean }) {
  const { t } = useI18n();
  const pause = useAgentPause(hostId, sessionId);
  const hint = useAgentPauseHint(hostId, pause, sessionId);
  const pausing = agentPausingWords(useAgentPauseTiming(hostId, sessionId));
  const { notOnline, atTool, requested, source } = useAgentPauseState(hostId, sessionId, pause);
  // A project pause holds it too: 项目已暂停 shows instead (components/ProjectPauseParts), which says this pause as well,
  // so 继续 on the member never swaps one tag for another.
  const project = useProjectPause(hostId, sessionId);
  if (!pause || project) return null;
  if (notOnline) {
    const label = t(notOnlineTag(notOnline, runtimeShown));
    return (
      <Tag tone="attention" fit className="flex-1 max-w-max" data-tip={[label, t("agentPause.tagHint.offline"), requested, source].filter(Boolean).join("\n")} data-agent-pause={notOnline === "offline" ? "offline" : notOnline}>
        {label}
      </Tag>
    );
  }
  // 已暂停（回合被扣住） is long: it gives way to the agent's name in a crowded row (its full text on hover).
  if (atTool) {
    return (
      <Tag tone="attention" fit className="flex-1 max-w-max" data-tip={`${t("agentPause.tag.pausedAtTool")}\n${hint}`} data-agent-pause="atTool">
        {t("agentPause.tag.pausedAtTool")}
      </Tag>
    );
  }
  return (
    <Tag tone="attention" title={hint} data-agent-pause={pause.phase}>
      {t(pause.phase === "pausing" ? pausing.tag : "agentPause.tag.paused")}
    </Tag>
  );
}

/** The agent page header's line while the pause waits for the runtime: 上线后保持暂停 · who paused it and when. */
export function OfflinePauseNote({ hostId, sessionId }: { hostId: string; sessionId: string }) {
  const { t } = useI18n();
  const pause = useAgentPause(hostId, sessionId);
  const { notOnline, requested, source } = useAgentPauseState(hostId, sessionId, pause);
  const project = useProjectPause(hostId, sessionId);
  if (!notOnline || project) return null;
  return (
    <p className="mt-1 truncate text-caption/[inherit] text-warn-text" data-tip={[t("agentPause.tagHint.offline"), requested, source].filter(Boolean).join("\n")} data-agent-pause-offline="">
      {t("agentPause.offlineNote", { requested })}
    </p>
  );
}

/** The queue card's row (like 新委托已暂停): ❚❚ 已暂停 · what waits, and 继续. */
export function AgentPausedSection({ hostId, sessionId, railed = false, revertPause, resumeBoth }: { hostId: string; sessionId: string; railed?: boolean; revertPause?: "pending" | "committed"; resumeBoth?: () => Promise<void> }) {
  // Next Up registry panel control `agentPaused` (1.8; 2.0 button 继续这个{{agent}} = resume the whole agent).
  const { t } = useI18n();
  const pause = useAgentPause(hostId, sessionId);
  const hint = useAgentPauseHint(hostId, pause, sessionId);
  const pausing = agentPausingWords(useAgentPauseTiming(hostId, sessionId));
  const review = useReviewActive(hostId, sessionId);
  const guard = useQuotaGuardPauseWords(hostId, pause);
  const [busy, setBusy] = useState(false);
  if (!pause) return null;
  const combined = review || revertPause ? undefined : resumeBoth;
  // A quota guard pause says when it resumes and what resuming now does (the guard stays out of this window).
  const resumeTip = [combined ? t("agentPause.resumeBothHint") : t("agentPause.resumeHint"), guard?.resumeHint].filter(Boolean).join("\n");
  return (
    <div className={`flex min-w-0 ${railed ? "" : "pl-0.5"}`} data-testid="agent-paused" data-agent-pause={pause.phase}>
      <div data-revert-pause={revertPause} className={`flex min-w-0 flex-1 items-center gap-1.5 pr-1 text-caption/[inherit] text-warn-text ${revertPause ? "min-h-6 flex-wrap py-1" : "h-6"}`}>
        <span className="flex w-4 shrink-0 items-center justify-center self-stretch text-[8px] leading-none" aria-hidden>
          ❚❚
        </span>
        <span className={revertPause ? "min-w-0 flex-1" : "min-w-0 flex-1 truncate"} title={combined ? `${hint}\n${resumeTip}` : hint}>
          {revertPause ? t(pause.phase === "pausing" ? "conversation.incoming.pausing" : revertPause === "committed" ? "conversation.incoming.awaitResume" : "conversation.incoming.pausedForRevert")
            : guard && pause.phase !== "pausing" ? guard.section
            : pause.held?.length ? t("agentPause.section.held", { tool: pause.held[0]!.tool }) : t(pause.phase === "pausing" ? pausing.section : combined ? "agentPause.section.both" : "agentPause.section.paused")}
        </span>
        <button
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void (review ? openIncoming(hostId, sessionId).catch(err => useApp.getState().notify(String(err), "error", { hostId, sessionId }))
              : combined ? combined() : resumeAgent(hostId, sessionId)).finally(() => setBusy(false));
          }}
          title={review ? t(revertPause === "committed" ? "conversation.incoming.awaitResume" : "conversation.incoming.manage")
            : pause.held?.length ? [t("agentPause.resumeHeldHint"), combined && resumeTip].filter(Boolean).join("\n") : resumeTip}
          className="rounded-md bg-surface-2 px-2 py-0.5 text-xs text-foreground hover:text-accent disabled:opacity-50"
          data-testid="agent-resume"
        >
          {/* Registry 2.18: review replaces resume while the revert is open. */}
          {t(review ? "conversation.incoming.open" : "agentPause.resumeButton")}
        </button>
      </div>
    </div>
  );
}

/**
 * Under the input while the agent is paused and there is a draft: sending queues it (cutex holds it), or
 * 继续并发送 = resume first, then this send (two steps; nothing is sent if resuming fails).
 */
export function AgentPausedSendHint({ hostId, sessionId, send }: { hostId: string; sessionId: string; send: () => Promise<void> }) {
  const { t } = useI18n();
  const pause = useAgentPause(hostId, sessionId);
  const review = useReviewActive(hostId, sessionId);
  const [busy, setBusy] = useState(false);
  if (!pause || review) return null;
  return (
    <div className="mb-1.5 flex min-w-0 items-center gap-2 text-caption/[inherit] text-warn-text" data-testid="agent-paused-send" data-agent-pause={pause.phase}>
      <span className="min-w-0 flex-1 truncate" title={t("agentPause.sendHint")}>
        {t("agentPause.sendHint")}
      </span>
      <button
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void resumeAndSend(hostId, sessionId, send).finally(() => setBusy(false));
        }}
        title={t("agentPause.resumeAndSendHint")}
        className="shrink-0 rounded-md bg-accent px-2 py-0.5 text-xs text-on-accent hover:opacity-90 disabled:opacity-50"
        data-testid="agent-resume-send"
      >
        {t("agentPause.resumeAndSend")}
      </button>
    </div>
  );
}
