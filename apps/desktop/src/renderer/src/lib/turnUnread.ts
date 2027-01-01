// Finished / failed turns the owner hasn't looked at yet (sidebar 「完成」 / 「出错」 pills, the 需要你
// strip). cutex's session resource has no "last completed turn" (id / status / time), so the desktop
// records the `turn/completed` events it sees on the host feed while the owner isn't looking at that
// agent, persisted in localStorage; opening the agent clears its mark. Turns that end while the
// desktop isn't running are not known (cutex gap, see PROGRESS.md). Persisted per host (host keys,
// lib/hostKeys); readers see the focus host's marks by agent id.
// Hosts with cross-device read state (design 061, lib/hostAttention): their marks are the host's (the person's unread
// replies on every device); nothing is recorded or cleared here for them — opening an agent is not reading it (a reply
// is read once it was on screen, lib/readOnSight), and the device-local marks of such a host go when its state comes in.
import { useSyncExternalStore } from "react";
import type { AgentAddress } from "../store";
import { hostKey, keyFocus, onKeyFocus, parseHostKey, projectRecord, registerHostKeyed } from "./hostKeys";
import { attentionOn, marksOf, onAttentionReady, readReplies, readReply, subscribeHostAttention, type HostAttention } from "./hostAttention";

export interface TurnMark {
  /** When the turn ended (ms). */
  at: number;
  /** The turn failed (red 「出错」) rather than completed (blue 「完成」). */
  failed: boolean;
  turnId: string | null;
  /** Unseen finished turns of this agent (the sidebar's unread count; absent in older stored marks = 1). */
  count?: number;
  /**
   * How many of them the owner started (attention-turn-origin-v1 hosts only; absent = unknown, all someone else's).
   * The sidebar shows these as the numbered bubble and the rest as a plain dot (owner 2026-12-21).
   */
  owner?: number;
}

/** Unseen turns the owner started (0 unless the host says, `originOn`: it declares attention-turn-origin-v1). */
export function ownerUnreadCount(mark: TurnMark | undefined, originOn: boolean): number {
  if (!mark || !originOn || typeof mark.owner !== "number") return 0;
  return Math.min(Math.max(0, mark.owner), unreadCount(mark));
}

/** How many finished turns the owner has not seen (the row's unread badge). */
export function unreadCount(mark: TurnMark | undefined): number {
  return mark ? Math.max(1, mark.count ?? 1) : 0;
}

export type TurnMarks = Readonly<Record<string, TurnMark>>;

export interface TurnEnd {
  turnId: string | null;
  status: string;
}

/** The turn id / status of a native `turn/completed` notification's params; null otherwise. */
export function turnEndOf(method: string | undefined, params: unknown): TurnEnd | null {
  if (method !== "turn/completed") return null;
  const turn = (params as { turn?: { id?: unknown; status?: unknown } } | null)?.turn;
  return { turnId: typeof turn?.id === "string" ? turn.id : null, status: typeof turn?.status === "string" ? turn.status : "completed" };
}

/**
 * Marks after a turn of `id` ended. Seen while it ended (`viewing`: the window has focus and shows
 * this agent): no mark (an older one goes too). Interrupted turns (the owner's stop) leave the marks
 * as they were.
 */
export function applyTurnEnd(marks: TurnMarks, id: string, end: TurnEnd, at: number, viewing: boolean): TurnMarks {
  if (viewing) return clearMark(marks, id);
  if (end.status === "interrupted") return marks;
  return { ...marks, [id]: { at, failed: end.status === "failed", turnId: end.turnId, count: unreadCount(marks[id]) + 1 } };
}

/** The turn id of a native `turn/started` notification's params ("" when it has none); null otherwise. */
export function turnStartOf(method: string | undefined, params: unknown): string | null {
  if (method !== "turn/started") return null;
  const id = (params as { turn?: { id?: unknown } } | null)?.turn?.id;
  return typeof id === "string" ? id : "";
}

/**
 * A later turn of `id` started (owner decision 2026-11-05): a failed mark only asks for a look until the
 * agent moved on, so it turns into a plain unseen-turn mark (count unchanged). A later failure marks it again.
 */
export function applyTurnStart(marks: TurnMarks, id: string, turnId: string): TurnMarks {
  const mark = marks[id];
  if (!mark?.failed || (turnId && turnId === mark.turnId)) return marks;
  return { ...marks, [id]: { ...mark, failed: false } };
}

/** What a running session tells about a mark, e.g. one restored from storage after a restart. */
export interface RunningTurn {
  cutexSessionId: string;
  runtime: { activeTurnId: string | null; activeTurnObservedAt: string | null };
}

/**
 * Failed marks of agents now running a later turn (seen in a snapshot, not as an event: the app was closed
 * when it started). Only when the snapshot says the turn started after the failure: an older snapshot never
 * clears a fresh failure; a mark without a turn id is left alone.
 */
export function settleStartedTurns(marks: TurnMarks, sessions: readonly RunningTurn[]): TurnMarks {
  let next = marks;
  for (const session of sessions) {
    const mark = next[session.cutexSessionId];
    const active = session.runtime.activeTurnId;
    if (!mark?.failed || !mark.turnId || !active || active === mark.turnId) continue;
    const observed = session.runtime.activeTurnObservedAt ? Date.parse(session.runtime.activeTurnObservedAt) : NaN;
    if (!(observed > mark.at)) continue;
    next = applyTurnStart(next, session.cutexSessionId, active);
  }
  return next;
}

/** Without `id`'s mark (the same object when there is none). */
export function clearMark(marks: TurnMarks, id: string): TurnMarks {
  if (!(id in marks)) return marks;
  const next = { ...marks };
  delete next[id];
  return next;
}

/** Only the marks of agents that still exist (retired / deleted ones are dropped). */
export function pruneMarks(marks: TurnMarks, alive: ReadonlySet<string>): TurnMarks {
  const dead = Object.keys(marks).filter((id) => !alive.has(id));
  if (dead.length === 0) return marks;
  const next = { ...marks };
  for (const id of dead) delete next[id];
  return next;
}

// ---------- persisted store ----------

const KEY = "cutex-desktop.turnMarks";
const listeners = new Set<() => void>();
/** Persisted marks by host key (legacy bare agent ids until claimed); `current`: the focus host's by agent id. */
let stored: TurnMarks = load();
/** Marks of a host's state (by state object: the same object while the state is the same). */
const overlayMarks = new WeakMap<HostAttention, TurnMarks>();
function marksOfState(state: HostAttention): TurnMarks {
  let marks = overlayMarks.get(state);
  if (!marks) overlayMarks.set(state, (marks = marksOf(state)));
  return marks;
}

function focusMarks(): TurnMarks {
  const state = attentionOn(keyFocus());
  return state ? marksOfState(state) : projectRecord(stored);
}
let current: TurnMarks = focusMarks();

function load(): TurnMarks {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Partial<TurnMark>>;
    const out: Record<string, TurnMark> = {};
    for (const [id, m] of Object.entries(raw)) if (m && typeof m.at === "number") out[id] = { at: m.at, failed: !!m.failed, turnId: m.turnId ?? null, ...(typeof m.count === "number" && m.count > 1 ? { count: m.count } : {}) };
    return out;
  } catch {
    return {};
  }
}

function save(next: TurnMarks): void {
  if (next === stored) return;
  stored = next;
  current = focusMarks();
  try {
    localStorage.setItem(KEY, JSON.stringify(stored));
  } catch {
    // not persisted
  }
  for (const l of listeners) l();
}

/**
 * Apply a change to one host's marks (by agent id). `touched`: agents of that host this change is
 * about — their legacy bare entries are that host's (claimed: replaced or dropped with the change).
 */
function updateHost(hostId: string, change: (marks: TurnMarks) => TurnMarks, touched: readonly string[] = []): void {
  const mine: Record<string, TurnMark> = {};
  const rest: Record<string, TurnMark> = {};
  for (const [entry, mark] of Object.entries(stored)) {
    const key = parseHostKey(entry);
    if (key && key[0] === hostId) mine[key[1]] = mark;
    else rest[entry] = mark;
  }
  const next = change(mine);
  const legacy = touched.filter((id) => id in rest && !parseHostKey(id));
  if (next === mine && !legacy.length) return;
  for (const id of legacy) delete rest[id];
  const out: Record<string, TurnMark> = { ...rest };
  for (const [id, mark] of Object.entries(next)) out[hostKey(hostId, id)] = mark;
  save(out);
}

registerHostKeyed({
  claim(hostId, ids) {
    const legacy = Object.keys(stored).filter((entry) => !parseHostKey(entry) && ids.has(entry));
    if (!legacy.length) return;
    const out = { ...stored };
    for (const id of legacy) {
      const key = hostKey(hostId, id);
      if (!(key in out)) out[key] = out[id]!;
      delete out[id];
    }
    save(out);
  },
  dropLegacy() {
    if (Object.keys(stored).every((entry) => parseHostKey(entry))) return;
    save(Object.fromEntries(Object.entries(stored).filter(([entry]) => parseHostKey(entry))));
  },
});
onKeyFocus(() => {
  focusState = attentionOn(keyFocus());
  current = focusMarks();
  for (const l of listeners) l();
});
let focusState = attentionOn(keyFocus());
subscribeHostAttention(() => {
  // The focus host's marks change with its state; other hosts' are read on demand (turnMarksOn), listeners hear every change.
  const state = attentionOn(keyFocus());
  if (state !== focusState) {
    focusState = state;
    current = focusMarks();
  }
  for (const l of listeners) l();
});
// The one-time clean start of a host with cross-device read state: its device-local marks go.
onAttentionReady((hostId) => dropHost(hostId));

/** Forget every device-local mark of `hostId` (its host keys; legacy bare entries only when it is the focus host). */
function dropHost(hostId: string): void {
  const out: Record<string, TurnMark> = {};
  for (const [entry, mark] of Object.entries(stored)) {
    const key = parseHostKey(entry);
    if (key ? key[0] === hostId : hostId === keyFocus()) continue;
    out[entry] = mark;
  }
  if (Object.keys(out).length !== Object.keys(stored).length) save(out);
}

/** The focus host's marks by agent id. */
export function getTurnMarks(): TurnMarks {
  return current;
}

/** A turn of the focus host's agent `id` ended. */
export function recordTurnEnd(id: string, end: TurnEnd, viewing: boolean, at = Date.now()): void {
  recordTurnEndOn(keyFocus(), id, end, viewing, at);
}

/** A turn of `hostId`'s agent `id` ended (hosts outside the scope keep their marks too). */
export function recordTurnEndOn(hostId: string, id: string, end: TurnEnd, viewing: boolean, at = Date.now()): void {
  if (attentionOn(hostId)) return; // the host keeps the person's unread replies
  if (!viewing && end.status === "interrupted") return; // marks stay as they were
  updateHost(hostId, (marks) => applyTurnEnd(marks, id, end, at, viewing), [id]);
}

/** A turn of `hostId`'s agent `id` started. */
export function recordTurnStartOn(hostId: string, id: string, turnId: string): void {
  if (attentionOn(hostId)) return;
  updateHost(hostId, (marks) => applyTurnStart(marks, id, turnId), [id]);
}

/** `hostId`'s agents in a sidebar snapshot: failed marks of those already running a later turn settle. */
export function settleStartedTurnsOn(hostId: string, sessions: readonly RunningTurn[]): void {
  if (attentionOn(hostId)) return;
  updateHost(hostId, (marks) => settleStartedTurns(marks, sessions));
}

/** The owner opened / is looking at the focus host's agent (a host with cross-device read state: nothing, see readOnSight). */
export function markSeen(id: string): void {
  if (attentionOn(keyFocus()) || !(id in current)) return;
  updateHost(keyFocus(), (marks) => clearMark(marks, id), [id]);
}

/** The owner opened / is looking at `hostId`'s agent (multi-host: an agent of another host in the scope). */
export function markSeenOn(hostId: string, id: string): void {
  if (hostId === keyFocus()) return markSeen(id);
  if (attentionOn(hostId) || !(hostKey(hostId, id) in stored)) return;
  updateHost(hostId, (marks) => clearMark(marks, id), [id]);
}

/** A focus change can reveal several hosts' columns at once. Persist and notify once, only for local marks. */
export function markSeenTogether(agents: readonly AgentAddress[]): void {
  let next: Record<string, TurnMark> | undefined;
  const remove = (key: string) => {
    if (!Object.hasOwn(stored, key)) return;
    next ??= { ...stored };
    delete next[key];
  };
  for (const { hostId, sessionId } of agents) {
    if (attentionOn(hostId)) continue;
    remove(hostKey(hostId, sessionId));
    // Only the focus host projects unclaimed, pre-multi-host marks.
    if (hostId === keyFocus() && !parseHostKey(sessionId)) remove(sessionId);
  }
  if (next) save(next);
}

/**
 * The owner marks `hostId`'s agent read on purpose (menu 标为已读, × on its 出错 item): on a host with cross-device
 * read state, its newest reply as the host's state holds it (that exact reply, on every device); else markSeenOn.
 */
export function markReadOn(hostId: string, id: string): void {
  if (attentionOn(hostId)) readReply(hostId, id);
  else markSeenOn(hostId, id);
}

/** markReadOn for several agents of `hostId` (a project's 标为已读): one batched read on a host with cross-device read state. */
export function markReadManyOn(hostId: string, ids: readonly string[]): void {
  if (attentionOn(hostId)) readReplies(hostId, ids);
  else for (const id of ids) markSeenOn(hostId, id);
}

/** `hostId`'s marks by agent id (the focus host's = getTurnMarks; legacy entries only for the focus). */
export function turnMarksOn(hostId: string): TurnMarks {
  if (hostId === keyFocus()) return current;
  const state = attentionOn(hostId);
  if (state) return marksOfState(state);
  return hostId === keyFocus() ? current : projectRecord(Object.fromEntries(Object.entries(stored).filter(([entry]) => parseHostKey(entry) !== null)), hostId);
}

/** Only the focus host's agents that still exist keep marks (other hosts' and unclaimed legacy marks stay). */
export function pruneTurnMarks(alive: ReadonlySet<string>): void {
  updateHost(keyFocus(), (marks) => pruneMarks(marks, alive));
}

/** Called after any change of the marks (any host's). */
export function subscribeTurnMarks(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTurnMarks(): TurnMarks {
  return useSyncExternalStore(subscribeTurnMarks, () => current);
}
