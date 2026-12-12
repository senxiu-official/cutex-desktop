// Store-backed answering-model badge of the composer's model chip (pure parts in observedModel.ts).
import { useEffect, useState } from "react";
import { convApi, useConvScope } from "./conversationScope";
import { observesModel, type AgentFeatures } from "./agentFeatures";
import { observedModelOf, type ClaudeModelStatus } from "./observedModel";
import type { TimelineState } from "./timeline";

/**
 * The model that answered this Claude agent for the current selection: the live `claude/model/observed`
 * status when one arrived, else `claude/model/status` read once per thread while online. Null for Codex
 * agents, adapters without `modelObservation`, offline runtimes and selections not yet observed.
 */
export function useObservedModel(sessionId: string, agent: AgentFeatures, online: boolean, timeline: TimelineState | null | undefined, currentModel: string | null): string | null {
  return observedModelOf(useClaudeModelStatus(sessionId, agent, online, timeline), currentModel);
}

/**
 * The Claude adapter's model status (`claude/model/status`): the live one in the timeline (claude/model/observed,
 * claude/runtime/statusChanged) when one arrived, else read once per thread while online. Null where the adapter has
 * no modelObservation or the runtime is offline. Also says whether a model / effort switch is pending (lib/pendingSettings).
 */
export function useClaudeModelStatus(sessionId: string, agent: AgentFeatures, online: boolean, timeline: TimelineState | null | undefined): ClaudeModelStatus | null {
  const enabled = observesModel(agent) && online;
  const threadId = timeline?.threadId ?? null;
  const key = `${sessionId}\u0000${threadId ?? ""}`;
  const [fetched, setFetched] = useState<{ key: string; status: ClaudeModelStatus | null } | null>(null);
  const conv = useConvScope();
  useEffect(() => {
    if (!enabled || !threadId) return;
    let cancelled = false;
    convApi(conv, sessionId)
      .claudeModelStatus(sessionId, threadId)
      .then(
        (status) => !cancelled && setFetched({ key, status: (status as ClaudeModelStatus | null) ?? null }),
        () => {},
      );
    return () => {
      cancelled = true;
    };
  }, [enabled, sessionId, threadId, key]);
  if (!enabled) return null;
  return timeline?.modelObservation ?? (fetched?.key === key ? fetched.status : null);
}
