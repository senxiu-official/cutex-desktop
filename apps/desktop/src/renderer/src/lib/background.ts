// Background work of the owning agent (DESIGN §4.14): long-running runtime terminals from
// `thread/backgroundTerminals/list`, and sub-agents derived from collabAgentToolCall items.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { agentHost, hostApi, useApp, viewOf } from "../store";
import { convViewHostOf, useConvScope, type ConversationScopeValue } from "./conversationScope";
import { viewRow } from "./viewHost";
import { childStatusFromThreadRead, liveAtGeneration, subAgentMetaFromThreadRead, takeSubAgentReads, timelineLoad, type SubAgentInfo, type SubAgentLive, type SubAgentReadLog } from "./subagents";
import { recordSubAgentMeta, recordSubAgentSpan, useSubAgentMeta } from "./subagentMetaStore";
import { subAgentSpanFromThreadRead } from "./finishedSubagents";
import { lacks, opensClaudeSubagents } from "./agentFeatures";
import { agentFeaturesFor, useAgentFeatures } from "./agentFeaturesView";
import type { TimelineState } from "./timeline";
import { terminalsRefreshKey } from "./terminalsFetch";
import { EMPTY_TERMINALS, terminalRows } from "./terminalRowsStore";

export { activeSubAgents } from "./subagents";

/** Sub-agent thread reads asked for in this app session (lib/subagents `takeSubAgentReads`). */
const subAgentReads: SubAgentReadLog = { settle: new Set(), name: new Map() };

/** The agent's current cutex `runtimeGeneration`: the newer of the sidebar resource's and the
 *  session view's (bootstrap / event correlation); 0 = unknown. */
export function useAgentRuntimeGeneration(sessionId: string | null): number {
  const scope = useConvScope();
  return useApp((s) => {
    if (!sessionId) return 0;
    const host = hostIn(scope, s, sessionId);
    const resource = viewRow(s, host, sessionId)?.runtime.runtimeGeneration ?? 0;
    return Math.max(resource, viewOf(s, host, sessionId)?.runtimeGeneration ?? 0);
  });
}

/** The agent's host as seen from the enclosing conversation (outside one: the selected agent's host, as before). */
function hostIn(scope: ConversationScopeValue | null, s: ReturnType<typeof useApp.getState>, sessionId: string): string {
  return scope ? convViewHostOf(scope, s, sessionId) : agentHost(s);
}

/** Child-thread statuses as of the agent's current runtime generation (lib/subagents `liveAtGeneration`):
 *  a sub-agent seen working under a runtime that has since been stopped shows as interrupted. */
export function useSubAgentLive(sessionId: string | null): SubAgentLive {
  const live = useApp((s) => s.subAgentLive);
  const seenAt = useApp((s) => s.subAgentLiveGen);
  const generation = useAgentRuntimeGeneration(sessionId);
  return useMemo(() => liveAtGeneration(live, seenAt, generation), [live, seenAt, generation]);
}

/** The parent's timeline only has call-time snapshots (a spawn says `pendingInit`), and a child
 *  that finished before this window loaded sent its events before we listened. While the parent
 *  is online, read each sub-agent that still looks active and has no child-thread status yet once
 *  per runtime generation (`thread/read` on the child) and record the settled status. The same read
 *  gives the child's nickname / role. Failed reads retry with a bounded number of light reads
 *  (no turns). A Claude task is read only when its adapter keeps subagent transcripts
 *  (lib/claudeTasks); otherwise the adapter's own `subAgentActivity` items say when it ends. */
export function useSettleSubAgents(sessionId: string | null, timeline: TimelineState | null, snapshots: ReadonlyMap<string, SubAgentInfo>, online: boolean): void {
  const [attempt, setAttempt] = useState(0);
  const live = useSubAgentLive(sessionId);
  const generation = useAgentRuntimeGeneration(sessionId);
  const meta = useSubAgentMeta();
  const scope = useConvScope();
  const hostId = useApp((s) => (sessionId ? hostIn(scope, s, sessionId) : null));
  useEffect(() => {
    if (!sessionId || !online || !hostId) return;
    const claudeReads = opensClaudeSubagents(agentFeaturesFor(sessionId, hostId));
    // Text deltas leave snapshots stable. Wake once at the earliest outstanding name
    // deadline and recheck the shared budget, including reads made by another pane.
    let deadline = Infinity;
    const waiting: Set<() => void>[] = [];
    const wake = () => setAttempt(n => n + 1);
    const retry = (when: number | Set<() => void>) => {
      if (typeof when === "number") deadline = Math.min(deadline, when);
      else {
        when.add(wake);
        waiting.push(when);
      }
    };
    for (const { threadId, settle } of takeSubAgentReads(sessionId, snapshots.values(), live, meta, subAgentReads, Date.now(), generation, claudeReads, timelineLoad(timeline), retry)) {
      const entry = subAgentReads.name.get(`${sessionId}:${threadId}`)!;
      const listeners = new Set<() => void>();
      entry.pending = listeners;
      void hostApi(hostId).subAgentThread(sessionId, threadId, { mode: settle ? "settle" : "light" }).then(
        (result) => {
          recordSubAgentMeta(threadId, subAgentMetaFromThreadRead(result));
          recordSubAgentSpan(threadId, subAgentSpanFromThreadRead(result));
          const status = settle ? childStatusFromThreadRead(result) : null;
          if (status) useApp.getState().setSubAgentStatus(threadId, status, generation);
        },
        () => {},
      ).finally(() => {
        delete entry.pending;
        for (const listener of listeners) listener();
      });
    }
    const timer = Number.isFinite(deadline) ? setTimeout(wake, Math.max(0, deadline - Date.now())) : undefined;
    return () => {
      clearTimeout(timer);
      for (const listeners of waiting) listeners.delete(wake);
    };
  }, [sessionId, hostId, online, timeline, snapshots, live, meta, generation, attempt]);
}

/** Whether the agent's runtime is online (sidebar snapshot). */
export function useAgentOnline(sessionId: string | null): boolean {
  const scope = useConvScope();
  return useApp((s) => !!sessionId && viewRow(s, hostIn(scope, s, sessionId), sessionId)?.runtime.status === "online");
}

/** Shared by the status capsule and the status bar (lib/terminalsFetch). */

/**
 * Background terminals of the agent's thread: re-read when a command starts / finishes or the turn
 * changes (`terminalsRefreshKey`, not on every streamed event), polled lightly while any run.
 */
export function useBackgroundTerminals(sessionId: string | null, threadId: string | null, timeline: TimelineState | null) {
  const [tick, setTick] = useState(0);
  const refreshKey = terminalsRefreshKey(timeline);
  // The agent's host as seen from here (panes step 2: two conversations may show agents of two hosts).
  const scope = useConvScope();
  const hostId = useApp((s) => (sessionId ? hostIn(scope, s, sessionId) : null));
  const generation = useAgentRuntimeGeneration(sessionId);
  const features = useAgentFeatures(sessionId);
  const enabled = !!sessionId && !!threadId && !!hostId && !lacks(features, "backgroundTerminals");
  const key = enabled ? `${hostId}\n${sessionId}\n${threadId}\n${generation}` : null;
  const terminals = useSyncExternalStore(
    useCallback(listener => key ? terminalRows.subscribe(key, listener) : () => {}, [key]),
    useCallback(() => key ? terminalRows.get(key) : EMPTY_TERMINALS, [key]),
    () => EMPTY_TERMINALS,
  );
  useEffect(() => {
    if (!key || !sessionId || !threadId || !hostId) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void terminalRows.read(key, refreshKey, () => hostApi(hostId).backgroundTerminals(sessionId, threadId)).then(
        (list) => {
          if (cancelled || list === null) return;
          useApp.getState().setBackgroundItems(sessionId, list.map((x) => x.itemId), hostId);
        },
      );
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [sessionId, threadId, hostId, key, refreshKey, tick]);
  // Light polling only while something is running (CPU / memory figures change).
  useEffect(() => {
    if (terminals.length === 0) return;
    const id = setInterval(() => setTick((n) => n + 1), 10_000);
    return () => clearInterval(id);
  }, [terminals.length]);
  const refresh = () => {
    // After a terminate: read again, not the shared result from just before it.
    if (key) terminalRows.invalidate(key);
    setTick((n) => n + 1);
  };
  return { terminals, refresh };
}
