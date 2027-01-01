// React hooks for sidebar v2 status and the 需要你 strip (kept out of components/*.tsx for Fast Refresh).
import { isFoldedConversation } from "./foldedTest";
import { keyFocus } from "./hostKeys";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { MessageKey } from "../i18n";
import { useApp, type AgentAddress } from "../store";
import { subscribeTick } from "./ticker";
import { sessionsMetaOf, viewsOfHost } from "./sessionsMeta";
import { taskTag } from "./tasks";
import { agentSignal, needsYouByAgent, type AgentSignal, type NeedsYou } from "./agentAttention";
import { ASKS_FEATURE } from "./delegations";
import { useFocusDelegations } from "./delegationStore";
import { useOwnerNotify } from "./ownerNotifyStore";
import { OWNER_NOTIFY_FEATURE } from "../../../shared/ownerNotify";
import { pendingByAgent, type AgentRow, type MethodViews } from "./sidebar";
import { useSidebarModel } from "./sidebarView";
import { getTurnMarks, markSeenTogether, pruneTurnMarks, settleStartedTurnsOn, subscribeTurnMarks, useTurnMarks, type TurnMarks } from "./turnUnread";
import { appWindowOfKey, onEveryAppWindow } from "./appWindowSet";
import { shownInActiveWindow, useActiveWindow } from "./windowScope";
import { viewKey } from "./viewKey";
import { bridge } from "../bridge";
import { attentionChangedOn, attentionFeedOn, pruneHostAttention, refreshHostAttention, syncHostAttention } from "./hostAttention";
import { ATTENTION_FEATURE } from "../../../shared/attention";
import { hostEpoch } from "../../../shared/hosts";
import { directorProjects } from "./approvalTier";
import { settle } from "./resumeGate";

export interface Attention {
  /** Every agent row of the sidebar (groups + quick chats). */
  rows: AgentRow[];
  signals: Map<string, AgentSignal>;
  needs: Map<string, NeedsYou>;
  marks: TurnMarks;
}

/**
 * The sidebar's attention as a stable source (perf §9): the value changes with any agent's status, and a context
 * value that changes re-renders every row. Each row selects its own signal / needs-you (useRowSignal) and only
 * re-renders when those change.
 */
export interface AttentionSource {
  get(): Attention;
  subscribe(listener: () => void): () => void;
}

/** Provided by the sidebar so its rows share one computation; rows elsewhere fall back to their own. */
export const AttentionContext = createContext<AttentionSource | null>(null);

/** A stable AttentionSource for `attention` (null = none); its rows are told in the commit that changed it. */
export function useAttentionSource(attention: Attention | null): AttentionSource | null {
  const [holder] = useState(() => {
    const listeners = new Set<() => void>();
    const box: { current: Attention | null } = { current: null };
    const source: AttentionSource = {
      get: () => box.current!,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    return { box, listeners, source };
  });
  // Written during render: rows rendered in the same pass read the new value (no second render for them).
  holder.box.current = attention;
  useLayoutEffect(() => {
    for (const l of [...holder.listeners]) l();
  }, [attention, holder]);
  return attention ? holder.source : null;
}

const noSubscribe = () => () => {};

/** One row's signal + needs-you: from the sidebar's context, else from its status and turn mark. */
export function useRowSignal(row: AgentRow): { signal: AgentSignal; needs: NeedsYou | undefined } {
  const source = useContext(AttentionContext);
  const mark = useSyncExternalStore(subscribeTurnMarks, () => getTurnMarks()[row.id]);
  // Rows of the multi-host sidebar carry host keys (its context is keyed by them); others their id.
  const key = row.key ?? row.id;
  // The row's own entries; the same object while they read the same (needs-you records are rebuilt per change).
  const last = useRef<{ key: string; signal: AgentSignal | undefined; needsKey: string; picked: { signal: AgentSignal | undefined; needs: NeedsYou | undefined } } | null>(null);
  const picked = useSyncExternalStore(source?.subscribe ?? noSubscribe, () => {
    if (!source) return null;
    const attention = source.get();
    const signal = attention.signals.get(key);
    const needs = attention.needs.get(key);
    const needsKey = needs ? JSON.stringify(needs) : "";
    const l = last.current;
    if (l && l.key === key && l.signal === signal && l.needsKey === needsKey) return l.picked;
    const next = { signal, needs };
    last.current = { key, signal, needsKey, picked: next };
    return next;
  });
  if (picked) return { signal: picked.signal ?? agentSignal(row, undefined, mark), needs: picked.needs };
  return { signal: agentSignal(row, undefined, mark), needs: undefined };
}

/** Signals / needs-you of every agent in the sidebar. */
export function useAttention(): Attention {
  const model = useSidebarModel();
  // What rows show of the agent views only, not every streamed token (lib/sessionsMeta).
  const allSessions = useApp((s) => sessionsMetaOf(s.sessions));
  const focus = useApp((s) => s.hosts?.active ?? "local");
  // The focus host's agents (`sessions` may also hold an open agent of another host).
  const sessions = useMemo(() => viewsOfHost(allSessions, focus), [focus, allSessions]);
  const approvals = useApp((s) => s.approvals);
  // Requests seen on the host feed: agents not open here wait for the owner too.
  const hostWaiting = useApp((s) => s.hostWaiting);
  const asks = useApp((s) => s.features.has(ASKS_FEATURE));
  // The focus host's records (the store may also hold the open agent's host's).
  const byId = useFocusDelegations();
  const ownerNotify = useApp((s) => s.features.has(OWNER_NOTIFY_FEATURE));
  const notes = useOwnerNotify((s) => s.byId);
  const marks = useTurnMarks();
  const projects = useApp((s) => s.sidebar?.projects);
  const rows = useMemo(() => [...model.groups.flatMap((g) => [...g.online, ...g.offline]), ...model.chats], [model]);
  const needs = useMemo(() => {
    const pending = pendingByAgent(sessions, hostWaiting);
    return needsYouByAgent({ pending, approvals, delegations: asks ? Object.values(byId) : null, ownerNotes: ownerNotify ? Object.values(notes) : null, directorProjects: directorProjects({ projects: projects ?? null }) });
  }, [sessions, hostWaiting, approvals, asks, byId, ownerNotify, notes, projects]);
  const signals = useMemo(() => new Map(rows.map((r) => [r.id, agentSignal(r, needs.get(r.id), marks[r.id])])), [rows, needs, marks]);
  return useMemo(() => ({ rows, signals, needs, marks }), [rows, signals, needs, marks]);
}

/**
 * App-level upkeep: the open agents' marks (the focused conversation and every other one on screen) clear when the window gets focus again (it ended while
 * the window was in the background), and marks of agents that no longer exist are dropped.
 */
export function useTurnMarkUpkeep(): void {
  useEffect(() => {
    const onFocus = (win: Window) => {
      if (win.closed || appWindowOfKey(useActiveWindow.getState().key) !== win || win.document.hidden || !win.document.hasFocus()) return;
      const s = useApp.getState();
      if (s.view.kind !== "conversation") return;
      const seen: AgentAddress[] = [];
      const include = (hostId: string, sessionId: string) => {
        if (shownInActiveWindow(viewKey(hostId, sessionId)) && !isFoldedConversation(hostId, sessionId)) seen.push({ hostId, sessionId });
      };
      if (s.selectedId) include(s.selectedHost ?? s.hosts?.active ?? "local", s.selectedId);
      for (const v of Object.values(s.views)) if (v.visible) include(v.hostId, v.sessionId);
      markSeenTogether(seen);
    };
    // Any app window getting the focus (a desk window too, multi-window).
    return onEveryAppWindow((win) => {
      // Window routing can run later in the same focus event. Wait for it even when the resume gate is idle.
      let attached = true;
      const focused = () => setTimeout(() => {
        if (attached) settle("turnMarks:focus", () => { if (attached) onFocus(win); });
      }, 0);
      win.addEventListener("focus", focused);
      return () => {
        attached = false;
        win.removeEventListener("focus", focused);
      };
    });
  }, []);
  // Not a render subscription (perf §9): App would re-render, with the whole tree under it, on every sidebar refresh.
  useEffect(() => {
    let last: ReturnType<typeof useApp.getState>["sidebar"] | undefined;
    const seen = new Map<string, unknown>();
    const prune = (state: ReturnType<typeof useApp.getState>) => {
      // Marks restored after a restart whose agent already runs a later turn (every host's snapshot).
      for (const [hostId, slice] of Object.entries(state.byHost)) {
        if (!slice.sidebar || seen.get(hostId) === slice.sidebar) continue;
        seen.set(hostId, slice.sidebar);
        settleStartedTurnsOn(hostId, slice.sidebar.active);
      }
      const sidebar = state.sidebar;
      if (sidebar === last) return;
      last = sidebar;
      if (sidebar) {
        settleStartedTurnsOn(keyFocus(), sidebar.active);
        // A cache or a first page can confirm a later turn, but cannot disprove a missing agent.
        // Archives load on demand and may still be pending after all active agents arrived.
        if (!sidebar.cached && !sidebar.loading && (!sidebar.partial || sidebar.activeComplete)) {
          pruneTurnMarks(new Set(sidebar.active.map((s) => s.cutexSessionId)));
        }
      }
    };
    prune(useApp.getState());
    return useApp.subscribe(prune);
  }, []);
}

/**
 * Design 061: follow every connected host with cross-device read state (`attention-state-v1`): its snapshot is read
 * when it connects (again on a new connection or daemon instance), and again on its `attentionChanged` events and feed
 * resyncs. Hosts without it, or not connected, use the device-local marks.
 */
export function useHostAttentionUpkeep(): void {
  useEffect(() => {
    const sync = (state: ReturnType<typeof useApp.getState>) => {
      const focus = state.hosts?.active ?? "local";
      const hosts: [string, ReturnType<typeof useApp.getState>["daemon"], ReadonlySet<string>, boolean][] = [[focus, state.daemon, state.features, state.featuresKnown]];
      for (const [id, slice] of Object.entries(state.byHost)) if (id !== focus) hosts.push([id, slice.daemon, slice.features, slice.featuresKnown]);
      // Hosts taken off the list go (a host merely away keeps its state below).
      if (state.hosts) pruneHostAttention(new Set([focus, ...state.hosts.hosts.map((h) => h.id)]));
      for (const [id, daemon, features, known] of hosts) {
        // Away or its capabilities still loading: keep whatever state the host had (no flicker to local marks).
        if (daemon.kind !== "connected" || !known) continue;
        syncHostAttention(id, features.has(ATTENTION_FEATURE), `${hostEpoch(state.hosts, id) ?? ""}|${daemon.instanceId ?? daemon.baseUrl}`);
      }
    };
    sync(useApp.getState());
    const offStore = useApp.subscribe(sync);
    const offChanged = bridge.on("attentionChanged", ({ hostId }) => attentionChangedOn(hostId));
    const offResync = bridge.on("hostResync", ({ hostId }) => refreshHostAttention(hostId));
    // While main's feed is live no slow re-read runs (lib/hostAttention).
    const offFeed = bridge.on("attentionFeed", ({ hostId, live }) => attentionFeedOn(hostId, live));
    return () => {
      offStore();
      offChanged();
      offResync();
      offFeed();
    };
  }, []);
}

type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** Pill text for a row / chip: 「完成」, 「出错」, a needs-you reason (+ #N of its delegation), 「需要你 ×N」. */
export function signalLabel(t: Translate, signal: AgentSignal, needs: NeedsYou | undefined): string | null {
  if (signal === "done") return t("agentStatus.done");
  if (signal === "error") return t("agentStatus.error");
  if (signal !== "needsYou") return null;
  if (!needs) return t("agentStatus.reason.confirm");
  if (needs.count > 1) return t("agentStatus.needsYouN", { n: needs.count });
  const reason = needs.reasons[0] ?? "confirm";
  const tag = needs.askIds[0] ? ` ${taskTag(needs.askIds[0]).label}` : "";
  return `${t(`agentStatus.reason.${reason}` as MessageKey)}${tag}`;
}

/** Current time, re-rendered every `ms` while `active` (running elapsed times). */
export function useNow(ms: number, active = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    return subscribeTick(ms, setNow);
  }, [ms, active]);
  return now;
}

/**
 * One agent's needs-you as the sidebar counts it (useAttention: its requests, approvals, delegations and owner notes),
 * for a site outside the sidebar's context (the agent card, components/AgentHoverCard). The focus host's records only
 * (the sidebar's); another host's agent: undefined. `view`: the agent's open conversation, if any (its requests).
 * Mounted only while such a site is shown.
 */
export function useAgentNeeds(hostId: string, id: string, view: MethodViews[string] | undefined): NeedsYou | undefined {
  const focus = useApp((s) => s.hosts?.active ?? "local");
  const waiting = useApp((s) => s.hostWaiting?.[id]);
  const approvals = useApp((s) => s.approvals);
  const asks = useApp((s) => s.features.has(ASKS_FEATURE));
  const byId = useFocusDelegations();
  const ownerNotify = useApp((s) => s.features.has(OWNER_NOTIFY_FEATURE));
  const notes = useOwnerNotify((s) => s.byId);
  const projects = useApp((s) => s.sidebar?.projects);
  const requests = view?.timeline.pending;
  return useMemo(() => {
    if (hostId !== focus) return undefined;
    const pending = pendingByAgent(view ? { [id]: view } : {}, waiting ? { [id]: waiting } : undefined);
    return needsYouByAgent({ pending, approvals, delegations: asks ? Object.values(byId) : null, ownerNotes: ownerNotify ? Object.values(notes) : null, directorProjects: directorProjects({ projects: projects ?? null }) }).get(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `requests` stands for the view (its requests are all that is read)
  }, [hostId, id, focus, requests, waiting, approvals, asks, byId, ownerNotify, notes, projects]);
}
