// 项目议程's pure rules (design docs/design/agenda-module.md §五, §六, §七): list order, the one-line status's marks, the
// counts shown, a reference's place, the switch's state. The host decides the facts; these only choose what to show.
import type { AgendaCounts, AgendaEvent, AgendaRef, AgendaSettings, AgendaSummary } from "../../../../shared/agendas";

/** Pinned first in the host's order, then the latest work, then the ID (§四 GET /). */
export function sortAgendas<T extends Pick<AgendaSummary, "agendaId" | "pinOrder" | "lastActivityAt" | "updatedAt">>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.pinOrder !== null || b.pinOrder !== null) {
      if (a.pinOrder === null) return 1;
      if (b.pinOrder === null) return -1;
      if (a.pinOrder !== b.pinOrder) return a.pinOrder - b.pinOrder;
    }
    const at = (b.lastActivityAt ?? b.updatedAt ?? "").localeCompare(a.lastActivityAt ?? a.updatedAt ?? "");
    return at || a.agendaId.localeCompare(b.agendaId);
  });
}

export type CountKey = keyof Omit<AgendaCounts, "unknown">;
/** The order the counts read in (排队 → 处理中 → 待验收 → 已结束 → 已中断 → 其他状态). */
export const COUNT_KEYS: readonly CountKey[] = ["queued", "running", "awaiting", "ended", "interrupted", "other"];

/** The non-zero counts in reading order, unknown source states last with their raw codes. Nothing: no work yet. */
export function countParts(c: AgendaCounts): ({ key: CountKey; n: number } | { code: string; n: number })[] {
  return [
    ...COUNT_KEYS.filter((k) => c[k] > 0).map((key) => ({ key, n: c[key] })),
    ...Object.entries(c.unknown).filter(([, n]) => n > 0).sort(([a], [b]) => a.localeCompare(b)).map(([code, n]) => ({ code, n })),
  ];
}

export const totalCount = (c: AgendaCounts): number => COUNT_KEYS.reduce((n, k) => n + c[k], 0) + Object.values(c.unknown).reduce((n, x) => n + x, 0);

/** The marks after a status line (§六): two independent ones, never a change of state. */
export function statusMarks(a: Pick<AgendaSummary, "statusLine" | "statusStale" | "newerActivity">): { none: boolean; stale: boolean; newer: boolean } {
  const none = !a.statusLine;
  return { none, stale: !none && a.statusStale, newer: a.newerActivity };
}

/** A pin order with `agendaId` pinned (at the end) or unpinned; the host's order of the rest kept. */
export function pinOrderWith(items: readonly Pick<AgendaSummary, "agendaId" | "pinOrder">[], agendaId: string, pinned: boolean): string[] {
  const order = items.filter((a) => a.pinOrder !== null && a.agendaId !== agendaId).sort((a, b) => a.pinOrder! - b.pinOrder!).map((a) => a.agendaId);
  return pinned ? [...order, agendaId] : order;
}

/** The pin order with `agendaId` moved one place up (-1) or down (+1); unchanged at an end or when not pinned. */
export function pinOrderMoved(items: readonly Pick<AgendaSummary, "agendaId" | "pinOrder">[], agendaId: string, by: -1 | 1): string[] | null {
  const order = items.filter((a) => a.pinOrder !== null).sort((a, b) => a.pinOrder! - b.pinOrder!).map((a) => a.agendaId);
  const i = order.indexOf(agendaId);
  const j = i + by;
  if (i < 0 || j < 0 || j >= order.length) return null;
  [order[i], order[j]] = [order[j]!, order[i]!];
  return order;
}

/**
 * The items with their pin state from the host's whole pin order (project-agenda-pin-ops-v1): its place there, or
 * not pinned. Without that order (an older host) the items keep the host's own pinOrder.
 */
export function withPinned<T extends Pick<AgendaSummary, "agendaId" | "pinOrder">>(items: readonly T[], pinned: readonly string[] | null): T[] {
  if (!pinned) return [...items];
  const rank = new Map(pinned.map((id, i) => [id, i]));
  return items.map((a) => { const pinOrder = rank.get(a.agendaId) ?? null; return pinOrder === a.pinOrder ? a : { ...a, pinOrder }; });
}

/** The pinned agenda shown just above (-1) or below (+1) `agendaId` among `shown` (a move's anchor), or null. */
export function pinNeighbour(shown: readonly Pick<AgendaSummary, "agendaId" | "pinOrder">[], agendaId: string, by: -1 | 1): string | null {
  const order = shown.filter((a) => a.pinOrder !== null).sort((a, b) => a.pinOrder! - b.pinOrder!).map((a) => a.agendaId);
  const i = order.indexOf(agendaId);
  return i < 0 ? null : order[i + by] ?? null;
}

/** Swap visible neighbours while preserving the positions of hidden references.
 * The host requires the complete order, even in the owner-only view. */
export function refsMoved(refs: readonly AgendaRef[], refId: string, by: -1 | 1, visible = refs): string[] | null {
  const index = visible.findIndex(r => r.refId === refId);
  const neighbour = visible[index + by];
  if (index < 0 || !neighbour) return null;
  const ids = refs.map((r) => r.refId);
  const i = ids.indexOf(refId);
  const j = ids.indexOf(neighbour.refId);
  if (i < 0 || j < 0) return null;
  [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  return ids;
}

/** 「主机名 · 路径」: what a file reference shows and copies when this desktop cannot open it (§五). */
export const filePlace = (hostName: string, absolutePath: string): string => `${hostName} · ${absolutePath}`;

/** Notes over the soft size (§二): a hint to pin a long text as a reference; still saved whole. */
export const notesBytes = (notes: string): number => new TextEncoder().encode(notes).length;

/**
 * The switch's state (§七): on / off by the owner, off as the trial default (never changed), unknown (offline or
 * not read), or the host lacks the capability (its raw state shown).
 */
export type SwitchState = { kind: "on"; byDefault: boolean } | { kind: "off"; byDefault: boolean } | { kind: "absent" } | { kind: "unknown"; code: string | null };
export function switchState(s: AgendaSettings | null | undefined, opts: { capability: boolean; code?: string | null }): SwitchState {
  if (!opts.capability) return { kind: "absent" };
  if (!s) return { kind: "unknown", code: opts.code ?? null };
  const byDefault = s.choice === "inherit";
  return s.effectiveEnabled ? { kind: "on", byDefault } : { kind: "off", byDefault };
}

/** One delegation of an agenda's history, gathered from its events (most recent first). */
export interface TimelineRow {
  hostId: string;
  askId: string;
  title: string;
  /** Its latest event. */
  at: string;
  /** returned / accepted / reviewed / activated (the latest of each; an unknown one keeps its code). */
  milestones: { kind: string; at: string }[];
  /** How it is filed here: explicit (attached), approval (chosen on the approval), inherited (follows its root), detached (taken out). */
  source: "explicit" | "approval" | "inherited" | "detached";
  /** Event kinds this version does not know, raw. */
  unknownKinds: string[];
}
const WORK_KINDS = new Set(["delegationChanged", "delegationAccepted", "delegationReturned", "delegationReviewed", "delegationActivated"]);
const BINDING_SOURCE: Record<string, TimelineRow["source"]> = { attach: "explicit", approvalSelection: "approval", detach: "detached" };
const OTHER_KINDS = new Set(["create", "update", "setState", "refs", "undo", "setPinOrder", "choiceChanged"]);
export function timelineRows(events: readonly AgendaEvent[]): TimelineRow[] {
  const rows = new Map<string, TimelineRow & { bound: boolean }>();
  for (const e of events) {
    if (!e.askRef) continue;
    const key = `${e.askRef.hostId}
${e.askRef.askId}`;
    let row = rows.get(key);
    if (!row) rows.set(key, (row = { hostId: e.askRef.hostId, askId: e.askRef.askId, title: "", at: e.at, milestones: [], source: "inherited", unknownKinds: [], bound: false }));
    if (!row.title && e.title) row.title = e.title;
    if (e.milestone && !row.milestones.some((m) => m.kind === e.milestone)) row.milestones.push({ kind: e.milestone, at: e.at });
    const source = BINDING_SOURCE[e.kind];
    if (source && !row.bound) { row.source = source; row.bound = true; }
    if (!source && !WORK_KINDS.has(e.kind) && !OTHER_KINDS.has(e.kind) && !row.unknownKinds.includes(e.kind)) row.unknownKinds.push(e.kind);
  }
  return [...rows.values()].map(({ bound: _bound, ...row }) => ({ ...row, milestones: [...row.milestones].reverse() }));
}

/** A one-line field (title, goal, status): newlines folded, trimmed, at most `max` characters. */
export const oneLine = (s: string, max: number): string => [...s.replace(/[\r\n]+/g, " ").trim()].slice(0, max).join("");

/** A short date: 「12-08」 this year, else 「2025-12-08」 (local time); the tooltip carries the full time and zone. */
export function shortDate(iso: string | null | undefined, now = Date.now()): string | null {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  const md = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return d.getFullYear() === new Date(now).getFullYear() ? md : `${d.getFullYear()}-${md}`;
}

/** The full local time with its UTC offset (§五: an absolute time whose zone is clear). */
export function fullTime(iso: string | null | undefined): string {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return iso ?? "";
  const d = new Date(ms);
  const pad = (n: number) => String(Math.abs(n)).padStart(2, "0");
  const off = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())} UTC${off >= 0 ? "+" : "-"}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`;
}

/** 概览's card row icon tone (Card.tsx): stale status (warn), work under way (accent: queued, running, awaiting), else quiet. */
export function agendaRowTone(a: Pick<AgendaSummary, "statusLine" | "statusStale" | "counts" | "limited">): "warn" | "active" | "quiet" {
  if (a.statusLine && a.statusStale) return "warn";
  if (!a.limited && a.counts.queued + a.counts.running + a.counts.awaiting > 0) return "active";
  return "quiet";
}


/** A read failed: an empty list or timeline then says nothing about there being none (review P1-11 P2-1). */
export const readFailed = (read: { status: string } | undefined): boolean => read?.status === "error";
