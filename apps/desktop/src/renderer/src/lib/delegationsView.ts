// React hooks for the delegation components (kept out of components/*.tsx for Fast Refresh).
import { useEffect, useMemo } from "react";
import { joinStalled, useContinuationReads } from "./continuationReads";
import { statusWords } from "./delegationStatusWords";
import type { AskSummary } from "../../../shared/ipc";
import { useI18n, type MessageKey } from "../i18n";
import { useApp } from "../store";
import { convSidebarOf, useConvFeatures, useConvHost, useConvScope, useConvView } from "./conversationScope";
import { useViewRows, viewRow } from "./viewHost";
import { agentDelegations, ASKS_FEATURE, awaitingDelegation, fallbackSummary, inferDelegations, needsYouCount, ownerSteeredOf, pendingForAgent, stalledForAgent, type ContextOf, type DelegateCall, type DelegationStatus } from "./delegations";
import { hostDelegations, loadCardDelegation, loadDelegationDetail, useDelegation, useDelegations, useFocusDelegations, useHostRecords } from "./delegationStore";
import { currentDelegationTurn, type DelegationTurn, type HostTurn } from "./delegationTurn";
import { hostKey } from "./hostKeys";
import { findById, isShortId, parseIdRef, resolveId, sameId } from "./shortIds";
import { sessionResolver } from "./sessionRefIndex";
import { orderedEntries, type TimelineState } from "./timeline";


export { statusWords };

/** The status word with `{name}` / `{n}` filled in. */
export function useStatusWord(): (status: DelegationStatus, name: string) => string {
  const { t } = useI18n();
  return (status, name) => statusWords(t, status, name);
}


/** Display name of an agent id (sidebar), else the id. */
export function useAgentNames(): (id: string) => string {
  const rows = useViewRows();
  return useMemo(() => {
    const names = new Map(rows.map((s) => [s.cutexSessionId, s.displayName]));
    return (id: string) => names.get(id) ?? id;
  }, [rows]);
}

/**
 * The status derivations' context of a delegation (lib/delegations `DelegationContext`): whether
 * the sidebar knows its target and that target's runtime is not online (archived ones included).
 * An unknown target counts as online: the record alone decides.
 */
export function useDelegationContext(): ContextOf {
  const rows = useViewRows();
  return useMemo(() => {
    const status = new Map<string, string>();
    for (const s of rows) status.set(s.cutexSessionId, s.runtime?.status ?? "offline");
    return (d) => {
      const st = status.get(d.target);
      return st !== undefined && st !== "online" ? { targetOffline: true } : {};
    };
  }, [rows]);
}

/** The target's profile (model fallback when the attempt has no model snapshot). */
export function useAgentProfile(id: string | null): string | null {
  const host = useAgentHost();
  return useApp((s) => (id ? (viewRow(s, host, id)?.profile ?? null) : null));
}

/**
 * The host of the open agent (its timeline, composer, queue): delegation lookups of those views use its
 * records. The enclosing conversation's host (lib/conversationScope; outside one: the selected agent's).
 */
export const useAgentHost = (): string => useConvHost();

// The timeline mutates in place. Its structural version advances for history pages
// and tool results, but not for streamed reply, plan or reasoning text.
const inferredByTimeline = new WeakMap<TimelineState, { version: number; rows: ReturnType<typeof inferDelegations> }>();
function transcriptDelegation(timeline: TimelineState, version: number, askId: string) {
  let cached = inferredByTimeline.get(timeline);
  if (!cached || cached.version !== version) {
    cached = { version, rows: inferDelegations(orderedEntries(timeline)) };
    inferredByTimeline.set(timeline, cached);
  }
  return findById(cached.rows, askId);
}

/**
 * A requester card's delegation: the live record (store; the open agent's host's), else what this
 * agent's transcript says (the call, later waits and closes). `live` false = transcript only.
 */
export function useCardDelegation(askId: string, call: DelegateCall, sessionId: string): { d: AskSummary; live: boolean } {
  const host = useAgentHost();
  const record = useDelegation(host, askId);
  const enabled = useConvFeatures().has(ASKS_FEATURE);
  useEffect(() => {
    if (!record && enabled) void loadCardDelegation(host, askId, sessionId);
  }, [host, askId, sessionId, record, enabled]);
  // Only scanned while there is no record (purged > 30 days, or before the first load), or to see
  // whether the requester's tool results offered resuming a wait (owner rows don't say).
  const scan = !record || record.hold?.reason === "waitingForEvent";
  const version = useConvView(sessionId, (v) => (scan && v ? v.version - (v.textVersion ?? 0) : 0));
  const timeline = useConvView(sessionId, (v) => (scan ? (v?.timeline ?? null) : null));
  // A short target from the call result (`cutex.…3f9a1c`): the sidebar's full id, else no link.
  const targetId = useResolvedSessionId(record ? null : call.targetId);
  const fallback = useMemo(() => {
    if (record) return null;
    const inferred = timeline ? transcriptDelegation(timeline, version, askId) : undefined;
    const summary = fallbackSummary(askId, call, inferred, sessionId);
    if (!isShortId(summary.target)) return summary;
    const full = targetId && sameId(targetId, summary.target) ? targetId : null;
    return { ...summary, target: full ?? "", targetName: summary.targetName ?? (full ? null : summary.target) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record, askId, call, sessionId, timeline, version, targetId]);
  const live = useMemo(() => {
    if (!record || !timeline) return record;
    return transcriptDelegation(timeline, version, askId)?.canResume ? { ...record, canResume: true } : record;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record, askId, timeline, version]);
  return live ? { d: live, live: true } : { d: fallback!, live: false };
}

/**
 * The delegation store's full id for an id from agent-facing tool text, which since cutex task 06
 * is short (`ask-123456`); the input itself when it is full, unknown or ambiguous. Resolved against
 * `hostId`'s records (default: the open agent's host).
 */
export function useResolvedAskId(ref: string, hostId?: string): string {
  const agentHostId = useAgentHost();
  const host = hostId ?? agentHostId;
  // A string selector (not the host's whole table): a change to any other delegation re-renders nothing here, which
  // matters for the hundreds of history rows that each resolve one id (components/DelegationRowRef).
  return useDelegations((s) => {
    const parsed = parseIdRef(ref);
    if (parsed?.kind === "ask" && parsed.mode === "full") return `ask-${parsed.hex}`;
    if (!isShortId(ref) || s.byKey[hostKey(host, ref)]) return ref;
    return resolveId(ref, Object.keys(hostDelegations(s.byKey, host))) ?? ref;
  });
}

/** The sidebar's full session id for a (possibly short) session reference; null when unknown or ambiguous. */
export function useResolvedSessionId(ref: string | null | undefined): string | null {
  const scope = useConvScope();
  const resolve = useMemo(() => sessionResolver(ref), [ref]);
  return useApp((s) => ref ? resolve(s.sidebar, convSidebarOf(scope, s)) : null);
}

/** Sidebar 委托 badge: delegations that need the owner; null without cutex asks (no badge). */
export function useNeedsYouCount(): number | null {
  const enabled = useApp((s) => s.features.has(ASKS_FEATURE));
  const focusRecords = useFocusDelegations();
  const count = useMemo(() => needsYouCount(Object.values(focusRecords)), [focusRecords]);
  return enabled ? count : null;
}

/** An agent's unfinished delegations by direction + finished count (capsule / status row). */
export function useAgentDelegations(sessionId: string) {
  const enabled = useConvFeatures().has(ASKS_FEATURE);
  const byId = useHostRecords(useAgentHost());
  const ctxOf = useDelegationContext();
  return useMemo(() => (enabled ? agentDelegations(byId, sessionId, undefined, ctxOf) : { mine: [], toMe: [], done: [], finished: 0 }), [enabled, byId, sessionId, ctxOf]);
}

/** The queue panel's 待处理委托 of an agent. */
export function usePendingDelegations(sessionId: string) {
  const enabled = useConvFeatures().has(ASKS_FEATURE);
  const host = useAgentHost();
  const byId = useHostRecords(host);
  const base = useMemo(() => (enabled ? pendingForAgent(byId, sessionId) : []), [enabled, byId, sessionId]);
  // r357 (registry 2.24): a stalled delegation joins 接下来 when the viewer may continue it — the tree node allows it
  // (canResume) and the card lets this viewer approve. An older host's (no facts) never does.
  const stalled = useMemo(() => (enabled ? stalledForAgent(byId, sessionId) : []), [enabled, byId, sessionId]);
  const reads = useContinuationReads(host, stalled);
  return useMemo(() => joinStalled(base, stalled, reads), [base, stalled, reads]);
}

/**
 * 主人插话过: whether the owner steered into a delegation's turn. Only the full record says so, so
 * with `load` (an answer exists) the record is fetched once (the same fetch the card body and
 * 查看完整 use).
 */
export function useOwnerSteered(askId: string, load: boolean): boolean {
  const enabled = useConvFeatures().has(ASKS_FEATURE);
  const hostId = useAgentHost();
  const detail = useDelegations((s) => s.details[hostKey(hostId, askId)]);
  useEffect(() => {
    if (enabled && load && detail === undefined) void loadDelegationDetail(hostId, askId);
  }, [enabled, load, detail, hostId, askId]);
  return enabled && ownerSteeredOf(detail);
}

/**
 * The delegation this agent's running turn handles (composer), or null. Not memoized: the timeline
 * is updated in place; the scan covers only the running turn's entries.
 */
export function useDelegationTurn(timeline: TimelineState | null, hostTurn?: HostTurn | null, sessionId?: string): DelegationTurn | null {
  const features = useConvFeatures();
  const byId = useHostRecords(useAgentHost());
  return currentDelegationTurn(timeline, byId, features, hostTurn, sessionId);
}

export function useAwaitingDelegation(sessionId: string): AskSummary | null {
  const byId = useHostRecords(useAgentHost());
  return useMemo(() => awaitingDelegation(byId, sessionId), [byId, sessionId]);
}
