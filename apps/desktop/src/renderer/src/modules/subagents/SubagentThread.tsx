// A Codex sub-agent's own thread, read-only, as a right-side card (subagents.thread; DESIGN §4.16).
// cute-codex rejects direct user input to multi-agent v2 sub-agents, so there is no composer — only
// the parent agent can steer it. Data: cutex `thread/read` on the child thread (`subagent-threads`);
// the sub-agent list comes from the bound agent's own timeline (the card lives outside the conversation).
import { useEffect, useMemo, useState } from "react";
import { knownOr } from "../../lib/unknownCode";

import { TimelineBody } from "../../components/Timeline";
import { useI18n, type MessageKey } from "../../i18n";
import { useAgentRuntimeGeneration } from "../../lib/background";
import { openSubagentThread } from "../../lib/sideOpen";
import { childStatusFromThreadRead, SubAgentContext, subAgentMetaFromThreadRead, subAgentModel, subAgentName, subAgentTooltip } from "../../lib/subagents";
import { subAgentModelText, subAgentModelTip } from "../../lib/subagentModel";
import { readIssue, type ReadIssue } from "../../lib/transientError";
import { useIssueRetry } from "../../lib/useIssueRetry";
import { ReadIssueLine } from "../../components/ReadIssueLine";
import { olderTurnsOmitted, SUBAGENT_CARD_TURNS } from "../../../../shared/subagentRead";
import { recordSubAgentMeta, recordSubAgentSpan, useSubAgentMeta } from "../../lib/subagentMetaStore";
import { subAgentSpanFromThreadRead } from "../../lib/finishedSubagents";
import { timelineFromThreadRead } from "../../lib/timeline";
import { CLAUDE_SUBAGENT_TRANSCRIPTS_CAPABILITY } from "../../lib/agentFeatures";
import { isClaudeTaskRef } from "../../lib/claudeTasks";
import { sessionApi, selectedFeatures, useApp } from "../../store";
import type { SideBodyProps } from "../slots";
import { useBoundSubAgents, type ThreadState } from "./threadState";
import { SubagentIcon } from "../../components/AgentIcons";

const STATUS_TONE: Record<string, string> = {
  running: "text-accent",
  pendingInit: "text-accent",
  completed: "text-ok-text",
  errored: "text-danger",
  interrupted: "text-warn",
};

export function SubagentThreadBody({ instance, sessionId }: SideBodyProps<ThreadState>) {
  const { t } = useI18n();
  const threadId = instance.state.threadId;
  const agents = useBoundSubAgents(sessionId);
  const info = agents.get(threadId);
  const sub = useApp((s) => s.subTimelines[threadId]);
  const setSubTimeline = useApp((s) => s.setSubTimeline);
  const generation = useAgentRuntimeGeneration(sessionId);
  const [issue, setIssue] = useState<ReadIssue | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [omitted, setOmitted] = useState(false);
  const [read, setRead] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const timeline = sub?.timeline ?? null;
  const claude = isClaudeTaskRef(threadId);
  // A Claude transcript's live frames need cutex `claude-subagent-transcripts`; an older cutex: re-read while it runs.
  const poll = useApp((s) => claude && !selectedFeatures(s).has(CLAUDE_SUBAGENT_TRANSCRIPTS_CAPABILITY));
  const [tick, setTick] = useState(0);

  // Read once on open (and to settle when the parent sees the subagent finish, or its runtime
  // restarted). After that the store applies this thread's live events, which cutex forwards on the
  // parent's stream.
  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    sessionApi(sessionId).subAgentThread(sessionId, threadId).then(
      (r) => {
        if (cancelled) return;
        setSubTimeline(threadId, timelineFromThreadRead(r));
        setIssue(null);
        setRead(r);
        setTruncated((r as { thread?: { transcriptTruncated?: unknown } } | null)?.thread?.transcriptTruncated === true);
        setOmitted(olderTurnsOmitted(r));
        recordSubAgentMeta(threadId, subAgentMetaFromThreadRead(r));
        recordSubAgentSpan(threadId, subAgentSpanFromThreadRead(r));
        const settled = childStatusFromThreadRead(r);
        if (settled) useApp.getState().setSubAgentStatus(threadId, settled, generation);
      },
      (e: unknown) => {
        if (cancelled) return;
        const found = readIssue(e);
        // A read is safe to repeat: cutex's lost answer to it (request_outcome_unknown) is retried too.
        setIssue(found.code === "request_outcome_unknown" ? { ...found, retrying: true } : found);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [sessionId, threadId, info?.status, generation, setSubTimeline, tick, attempt]);
  const reload = useIssueRetry(issue, () => setAttempt((n) => n + 1));

  const running = (info?.status ?? "running") === "running" || info?.status === "pendingInit";
  useEffect(() => {
    if (!poll || !running) return;
    const timer = setInterval(() => setTick((n) => n + 1), 5000);
    return () => clearInterval(timer);
  }, [poll, running]);

  const nameOf = (id: string) => agents.get(id)?.name ?? id;
  const meta = useSubAgentMeta();
  const status = info?.status ?? "running";
  const context = useMemo(() => ({ agents, open: (id: string) => void openSubagentThread(id) }), [agents]);
  const model = subAgentModel(info, read);
  const modelText = subAgentModelText(t, model);

  return (
    <SubAgentContext.Provider value={context}>
      <div className="flex h-full min-h-0 flex-col">
        <div className="shrink-0 border-b border-border/60 px-3 py-2">
          <div className="flex items-center gap-1.5 text-sm">
            <SubagentIcon size={15} className="shrink-0 text-subtle" />
            <span className="min-w-0 truncate font-semibold" title={subAgentTooltip(threadId, info)}>
              {subAgentName(threadId, agents, meta)}
            </span>
            <span className={`shrink-0 text-xs ${STATUS_TONE[status] ?? "text-muted"}`}>{knownOr(t, "sub.status", status, "sub.status.other")}</span>
            {modelText && <span data-subagent-model="" title={subAgentModelTip(t, model)} className="ml-auto min-w-0 truncate text-xs text-subtle">{modelText}</span>}
          </div>
          <p className="mt-1 text-caption/[inherit] text-subtle">{t(claude ? "subagents.claude.readOnly" : "sub.readOnly")}</p>
          {truncated && <p className="mt-0.5 text-caption/[inherit] text-warn-text">{t("subagents.claude.truncated")}</p>}
          {omitted && <p className="mt-0.5 text-caption/[inherit] text-subtle">{t("subagents.card.olderOmitted", { n: SUBAGENT_CARD_TURNS })}</p>}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2 text-ui/[inherit]">
          {issue && <ReadIssueLine className="mb-1.5" issue={issue} retryingText={t("subagents.card.readRetrying")} failedText={t("subagents.card.readFailed")} onReload={reload} />}
          {!timeline && !issue && <p className="text-xs text-subtle">…</p>}
          {timeline && sessionId && <TimelineBody timeline={timeline} version={sub?.version} sessionId={sessionId} nameOf={nameOf} thread="subagent" readOnly />}
        </div>
      </div>
    </SubAgentContext.Provider>
  );
}
