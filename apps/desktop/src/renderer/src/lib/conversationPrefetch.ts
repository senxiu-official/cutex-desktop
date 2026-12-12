// 对话预加载 (owner 2026-12-10 「我感觉桌面端有时候有点卡……哪些情况下可以考虑提前加载？」): conversations the owner is
// likely to open next are read before the click, so the open shows them at once.
//   - hover (~100 ms) or keyboard focus on a sidebar row, an agent link / mention hovered, a delegation card or
//     「委托 N」 opened: the agent read into memory (store warmAgent, as below: an offline runtime's stored history too,
//     the slow part of its open); without room for it, its bootstrap alone (store prefetchAgent, used by an open
//     within its freshness);
//   - idle time: Directors (the current project's first), agents that need the owner (需要你, an owner notification)
//     and agents with unseen finished turns are read into memory (store warmAgent: kept among the recent views while
//     there is room or they outrank one).
// Data only, nothing rendered ahead. At most PREFETCH_CONCURRENCY reads at once, HOST_GAP_MS between two starts on a
// host; remote (SSH) hosts get only the hover / link reads, offline ones none (the store checks the connection).
import { useEffect, useMemo, useRef, type FocusEvent as ReactFocusEvent, type PointerEvent as ReactPointerEvent } from "react";
import { sidebarOf, useApp } from "../store";
import type { AgentRow } from "./sidebar";
import type { AgentSignal } from "./agentSignal";
import type { NeedsYou } from "./agentAttention";
import { LOCAL_HOST_ID } from "../../../shared/hosts";
import { viewKey } from "./viewKey";
import { onEveryAppWindow } from "./appWindowSet";

export type PrefetchWhy = "hover" | "link" | "idle";

export const PREFETCH_CONCURRENCY = 2;
/** Least time between two reads started on one host (ms). */
export const HOST_GAP_MS = 250;
/** Hover / focus this long before a read (ms): a pointer passing over rows reads nothing. */
export const HOVER_DELAY_MS = 100;
/** Idle reads wait for this long without the owner's input (ms). */
export const IDLE_QUIET_MS = 3000;
/** Idle reads per sweep, at most (the recent views' limit decides what stays). */
export const IDLE_BATCH = 4;
/** An idle read is not tried again for this long (ms), whatever it did. */
export const IDLE_COOLDOWN_MS = 5 * 60_000;
/** Conversations read in idle time and still held in memory, at most: half the recent views stay for the owner's own
 *  (a fresh profile marks every agent unread: without it idle time would fill all of them). */
export const IDLE_HELD_MAX = 6;

export interface PrefetchJob {
  hostId: string;
  sessionId: string;
  why: PrefetchWhy;
}

/**
 * The read queue (pure apart from its clock and timer, unit-tested): hover / link reads go before idle ones; a key
 * queued or running is not added twice; idle reads wait while `idleNow()` is false.
 */
export class PrefetchQueue {
  private queue: PrefetchJob[] = [];
  private running = new Set<string>();
  private lastStart = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(
    private readonly run: (job: PrefetchJob) => Promise<unknown> | null,
    private readonly opts: { now?: () => number; idleNow?: () => boolean; concurrency?: number; hostGapMs?: number; setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>; clearTimer?: (t: ReturnType<typeof setTimeout>) => void } = {},
  ) {}
  private now() { return (this.opts.now ?? Date.now)(); }
  get size(): number { return this.queue.length; }
  get active(): number { return this.running.size; }
  add(job: PrefetchJob): void {
    const key = viewKey(job.hostId, job.sessionId);
    if (this.running.has(key)) return;
    const at = this.queue.findIndex((j) => viewKey(j.hostId, j.sessionId) === key);
    if (at >= 0) {
      // A hover / link for a queued idle read moves it ahead.
      if (job.why === "idle" || this.queue[at]!.why !== "idle") return;
      this.queue.splice(at, 1);
    }
    if (job.why === "idle") this.queue.push(job);
    else {
      const firstIdle = this.queue.findIndex((j) => j.why === "idle");
      this.queue.splice(firstIdle < 0 ? this.queue.length : firstIdle, 0, job);
    }
    this.pump();
  }
  /** Drops queued reads (not running ones) matching `test`. */
  drop(test: (job: PrefetchJob) => boolean): void {
    this.queue = this.queue.filter((j) => !test(j));
  }
  pump(): void {
    if (this.timer) { (this.opts.clearTimer ?? clearTimeout)(this.timer); this.timer = null; }
    const limit = this.opts.concurrency ?? PREFETCH_CONCURRENCY, gap = this.opts.hostGapMs ?? HOST_GAP_MS;
    let wait = Infinity;
    for (let i = 0; i < this.queue.length && this.running.size < limit;) {
      const job = this.queue[i]!;
      if (job.why === "idle" && this.opts.idleNow && !this.opts.idleNow()) { wait = Math.min(wait, IDLE_QUIET_MS); i++; continue; }
      const since = this.now() - (this.lastStart.get(job.hostId) ?? -Infinity);
      if (since < gap) { wait = Math.min(wait, gap - since); i++; continue; }
      this.queue.splice(i, 1);
      this.start(job);
    }
    if (this.queue.length && wait < Infinity) this.timer = (this.opts.setTimer ?? setTimeout)(() => { this.timer = null; this.pump(); }, wait);
  }
  private start(job: PrefetchJob): void {
    const key = viewKey(job.hostId, job.sessionId);
    this.lastStart.set(job.hostId, this.now());
    let read: Promise<unknown> | null = null;
    try { read = this.run(job); } catch { read = null; }
    if (!read) return;
    this.running.add(key);
    void read.catch(() => {}).finally(() => { this.running.delete(key); this.pump(); });
  }
}

/** Whether the store reads this host's agents ahead of time for `why`: remote (SSH) hosts only on hover / links. */
export function prefetchAllowed(hostKind: "local" | "ssh" | "dev-direct" | null, why: PrefetchWhy): boolean {
  if (why !== "idle") return true;
  return hostKind === "local" || hostKind === "dev-direct";
}

export interface IdleCandidate {
  hostId: string;
  sessionId: string;
  isDirector: boolean;
  /** Director of the owner's current project (the selected agent's). */
  currentDirector: boolean;
  needsYou: boolean;
  unread: boolean;
  offline: boolean;
}

/** The idle reads in order: the current project's Director, other Directors, agents needing the owner, unread ones. */
export function idleOrder(candidates: readonly IdleCandidate[], skip: (c: IdleCandidate) => boolean, max = IDLE_BATCH): IdleCandidate[] {
  const score = (c: IdleCandidate) => (c.currentDirector ? 0 : c.isDirector ? 1 : c.needsYou ? 2 : c.unread ? 3 : 9);
  return candidates
    .filter((c) => !c.offline && score(c) < 9 && !skip(c))
    .map((c, i) => ({ c, i }))
    .sort((a, b) => score(a.c) - score(b.c) || a.i - b.i)
    .slice(0, max)
    .map(({ c }) => c);
}

/** The sidebar's rows as idle candidates: the current project is the selected agent's (its host's project list). */
export function idleCandidatesOf(attention: { rows: readonly AgentRow[]; signals: ReadonlyMap<string, AgentSignal>; needs: ReadonlyMap<string, NeedsYou> }): IdleCandidate[] {
  const state = useApp.getState();
  const focus = state.hosts?.active ?? LOCAL_HOST_ID;
  const selHost = state.selectedHost ?? focus;
  const selSidebar = sidebarOf(state, selHost);
  const project = state.selectedId ? selSidebar?.hostRows[state.selectedId]?.projectId : undefined;
  const director = project ? selSidebar?.projects?.projects.find((p) => p.project_id === project)?.director_cutex_session_id ?? null : null;
  return attention.rows.map((row) => {
    const key = row.key ?? row.id;
    const hostId = row.hostId ?? focus;
    const signal = attention.signals.get(key);
    return {
      hostId,
      sessionId: row.session.cutexSessionId,
      isDirector: row.isDirector,
      currentDirector: !!director && hostId === selHost && row.session.cutexSessionId === director,
      needsYou: signal === "needsYou" || !!attention.needs.get(key)?.count,
      unread: signal === "done" || signal === "error",
      offline: signal === "offline" || signal === "unknown",
    };
  });
}

// ---- The app's queue -------------------------------------------------------------------------------------------

let lastInput = 0;
let inputWatched = false;
/** The owner's input in any app window (desks too) postpones idle reads. */
const watchInput = () => {
  if (inputWatched) return;
  inputWatched = true;
  const note = () => { lastInput = Date.now(); };
  const types = ["pointerdown", "keydown", "wheel"] as const;
  try {
    onEveryAppWindow((win) => {
      for (const type of types) win.addEventListener(type, note, { capture: true, passive: true });
      return () => { for (const type of types) win.removeEventListener(type, note, { capture: true }); };
    });
  } catch {
    // No app window (tests): idle reads only wait for the window to be visible.
  }
};
const ownerIdle = () => Date.now() - lastInput >= IDLE_QUIET_MS && (typeof document === "undefined" || document.visibilityState === "visible");

const hostKind = (hostId: string): "local" | "ssh" | "dev-direct" | null => {
  const hosts = useApp.getState().hosts;
  const view = hosts?.hosts.find((h) => h.id === hostId);
  return view?.kind ?? (hostId === LOCAL_HOST_ID ? "local" : null);
};

const idleTried = new Map<string, number>();

const queue = new PrefetchQueue((job) => {
  const store = useApp.getState();
  if (!prefetchAllowed(hostKind(job.hostId), job.why)) return null;
  if (job.why === "idle") {
    idleTried.set(viewKey(job.hostId, job.sessionId), Date.now());
    return store.warmAgent(job.sessionId, job.hostId);
  }
  return store.warmAgent(job.sessionId, job.hostId).then((kept) => (kept ? null : useApp.getState().prefetchAgent(job.sessionId, job.hostId)));
}, { idleNow: ownerIdle });

/** Reads `sessionId` of `hostId` ahead of its open (see the file head for when). */
export function requestPrefetch(hostId: string, sessionId: string, why: PrefetchWhy): void {
  // A read ahead is a hint: whatever goes wrong, the control that asked for it works as before.
  try {
    readAhead(hostId, sessionId, why);
  } catch {
    // nothing read ahead
  }
}

function readAhead(hostId: string, sessionId: string, why: PrefetchWhy): void {
  if (!sessionId) return;
  const store = useApp.getState();
  if (store.selectedId === sessionId && (store.selectedHost ?? store.hosts?.active ?? LOCAL_HOST_ID) === hostId) return;
  if (!prefetchAllowed(hostKind(hostId), why)) return;
  if (why === "idle") {
    watchInput();
    const tried = idleTried.get(viewKey(hostId, sessionId));
    if (tried !== undefined && Date.now() - tried < IDLE_COOLDOWN_MS) return;
    const selected = store.selectedId ? viewKey(store.selectedHost ?? store.hosts?.active ?? LOCAL_HOST_ID, store.selectedId) : null;
    const held = [...idleTried.keys()].filter((k) => k !== selected && !!store.sessions[k] && !store.views[k]).length;
    if (held >= IDLE_HELD_MAX) return;
  }
  queue.add({ hostId, sessionId, why });
}

/** Test hook: the app's queue and the idle bookkeeping start empty. */
export function resetPrefetchForTests(): void {
  queue.drop(() => true);
  idleTried.clear();
  lastInput = 0;
}

/**
 * Hover / keyboard-focus handlers reading an agent ahead (HOVER_DELAY_MS): spread on a row or link, merged with its
 * own handlers (lib/foretell withHandlers). `target` null: nothing to read.
 */
export function usePrefetchIntent(target: { hostId: string; sessionId: string } | null, why: "hover" | "link" = "hover") {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ref = useRef(target);
  ref.current = target;
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return useMemo(() => {
    const cancel = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
    const arm = () => {
      cancel();
      timer.current = setTimeout(() => {
        timer.current = null;
        const t = ref.current;
        if (t) requestPrefetch(t.hostId, t.sessionId, why);
      }, HOVER_DELAY_MS);
    };
    return {
      onPointerEnter: (_e: ReactPointerEvent) => arm(),
      onPointerLeave: () => cancel(),
      onFocus: (_e: ReactFocusEvent) => arm(),
      onBlur: () => cancel(),
    };
  }, [why]);
}

/** Idle reads for the sidebar's rows (Sidebar): a short while after its attention changes, the likely next opens. */
export function useIdlePrefetch(candidates: () => IdleCandidate[], deps: readonly unknown[]): void {
  const get = useRef(candidates);
  get.current = candidates;
  useEffect(() => {
    const at = setTimeout(() => {
      const sessions = useApp.getState().sessions;
      for (const c of idleOrder(get.current(), (c) => !!sessions[viewKey(c.hostId, c.sessionId)])) requestPrefetch(c.hostId, c.sessionId, "idle");
    }, 2000);
    return () => clearTimeout(at);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
