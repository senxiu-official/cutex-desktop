// 构筑 › 流量's data (design §3.4, G5): the project's actual traffic as the host records it, read page by page from the
// newest, then only what is new (`after` the last read's seq). A read that says continuity broke (`gap`) drops what is
// kept and reads a fresh snapshot, and the page says some events may be missing. Counts are the host's; one it does not
// give is unknown (—), never 0. Nothing here decides an outcome.
//
// 接线后用真实接口验收 (to be checked against the real host once wired; the mock follows these assumptions):
// - ORDER: a snapshot page lists the newest first, and later pages (`cursor`) go back in time; `seq` is a decimal
//   string that grows with every event (compared as a number; another form falls back to the time, then the text).
// - GAP: `gap` is acted on for incremental reads (`after`); a snapshot saying gap only shows the note (reading it again
//   would say the same). More new events than one refresh reads (MAX_NEW_PAGES pages and a cursor left) is a gap too:
//   the rest would otherwise be skipped silently (review r49 G5 P2).
// - COUNTS (contract, Director 2026-12-19): keyed by disposition (TRAFFIC_DISPOSITIONS; other keys shown raw), the
//   whole count for the filters — never narrowed by `after` or `cursor`. Only a snapshot read (neither of them) sets
//   them here; after an incremental read that brought events, one snapshot page (limit 1) is read for them, and when
//   that read fails the kept counts stay, marked 可能已变化 (review r49 G5 P1). The time window starts anew (now minus
//   the span) at every snapshot read.
import { create } from "zustand";
import { hostApi } from "../../lib/hostLists";
import type { JobResult } from "../../../../shared/ipc";
import { TRAFFIC_DISPOSITIONS, type Traffic, type TrafficQuery, type TrafficRow } from "../../../../shared/workModes";

/** Events per page asked of the host. */
export const TRAFFIC_PAGE = 50;
/** Pages followed in one incremental read; a cursor left after them is a gap (GAP above). */
const MAX_NEW_PAGES = 10;

export type Span = "1h" | "24h" | "7d" | "all";
export const SPANS: readonly Span[] = ["1h", "24h", "7d", "all"];
const SPAN_MS: Record<Exclude<Span, "all">, number> = { "1h": 3_600_000, "24h": 86_400_000, "7d": 7 * 86_400_000 };

export interface TrafficFilters {
  channel: string | null;
  disposition: string | null;
  member: string | null;
  /** Only with a member: what it sent or what it received. */
  direction: "send" | "receive" | null;
  /** A reason code, exactly. */
  reason: string;
  span: Span;
}
export const ALL_TRAFFIC: TrafficFilters = { channel: null, disposition: null, member: null, direction: null, reason: "", span: "24h" };

/** The host query for the filters (the time window starts `now` minus the span). */
export function queryOf(f: TrafficFilters, now: number): TrafficQuery {
  const q: TrafficQuery = {};
  if (f.channel) q.channel = f.channel;
  if (f.disposition) q.disposition = f.disposition;
  if (f.member) { q.sessionId = f.member; if (f.direction) q.direction = f.direction; }
  if (f.reason.trim()) q.reason = f.reason.trim();
  if (f.span !== "all") q.from = new Date(now - SPAN_MS[f.span]).toISOString();
  return q;
}
export const filtersKey = (f: TrafficFilters): string => JSON.stringify([f.channel, f.disposition, f.member, f.member ? f.direction : null, f.reason.trim(), f.span]);

/** Newer first (ORDER above). */
export function newer(a: TrafficRow, b: TrafficRow): number {
  if (/^\d+$/.test(a.seq) && /^\d+$/.test(b.seq)) { const x = BigInt(a.seq), y = BigInt(b.seq); return x === y ? 0 : x > y ? -1 : 1; }
  const t = Date.parse(b.at) - Date.parse(a.at);
  return Number.isFinite(t) && t !== 0 ? t : b.seq.localeCompare(a.seq);
}
/** Kept rows with new ones: each event once (the newer read's copy wins), newest first. */
export function mergeRows(kept: readonly TrafficRow[], incoming: readonly TrafficRow[]): TrafficRow[] {
  const by = new Map<string, TrafficRow>();
  for (const r of kept) by.set(r.eventId, r);
  for (const r of incoming) by.set(r.eventId, r);
  return [...by.values()].sort(newer);
}

/** The counts line: every known disposition (— when the host gave none), then any other key the host gave, raw. */
export function countsLine(counts: Record<string, number> | null): { key: string; value: number | null; known: boolean }[] {
  const known = (TRAFFIC_DISPOSITIONS as readonly string[]).map((key) => ({ key, value: counts && Object.hasOwn(counts, key) ? counts[key]! : null, known: true }));
  const other = Object.entries(counts ?? {}).filter(([k]) => !(TRAFFIC_DISPOSITIONS as readonly string[]).includes(k)).map(([key, value]) => ({ key, value, known: false }));
  return [...known, ...other];
}

// ── The store ──

export interface TrafficRead {
  /** The filters these rows answer. */
  of: string;
  status: "loading" | "ok" | "error";
  rows: TrafficRow[];
  nextCursor: string | null;
  /** The last read's seq: the next incremental read starts after it (null: none read yet). */
  seq: string | null;
  counts: Record<string, number> | null;
  /** New events arrived since the counts were read and reading them again failed: they may have changed. */
  countsStale: boolean;
  /** When a read last said continuity broke (ms), until the owner closes the note. */
  gapAt: number | null;
  /** A page further back, or the new events, on their way. */
  busy: "more" | "new" | null;
  code?: string;
  message?: string;
  /** The time window's start as asked (kept for the next pages and incremental reads). */
  query: TrafficQuery;
}
const key = (hostId: string, projectId: string) => `${hostId}\n${projectId}`;
const turn = new Map<string, number>();
export const useTrafficStore = create<{ reads: Record<string, TrafficRead> }>(() => ({ reads: {} }));
export const useTraffic = (hostId: string, projectId: string): TrafficRead | undefined => useTrafficStore((s) => s.reads[key(hostId, projectId)]);
const set = (k: string, fn: (cur: TrafficRead | undefined) => TrafficRead | undefined) =>
  useTrafficStore.setState((s) => { const next = { ...s.reads }; const v = fn(next[k]); if (v) next[k] = v; else delete next[k]; return { reads: next }; });

async function ask(hostId: string, projectId: string, query: TrafficQuery): Promise<JobResult<Traffic>> {
  try {
    return await hostApi(hostId).workModesTraffic(projectId, query);
  } catch (e) {
    return { ok: false, code: "unreachable", message: e instanceof Error ? e.message : String(e) };
  }
}
const mine = (k: string) => { const n = (turn.get(k) ?? 0) + 1; turn.set(k, n); return n; };
const still = (k: string, n: number) => turn.get(k) === n;

/** Read the newest page for the filters (what was kept for other filters goes; a gap note stays). */
export async function loadTraffic(hostId: string, projectId: string, filters: TrafficFilters, now = Date.now()): Promise<void> {
  const k = key(hostId, projectId), n = mine(k), of = filtersKey(filters), query = queryOf(filters, now);
  set(k, (cur) => ({ of, status: "loading", rows: cur?.of === of ? cur.rows : [], nextCursor: null, seq: null, counts: cur?.of === of ? cur.counts : null, countsStale: false, gapAt: cur?.gapAt ?? null, busy: null, query }));
  const r = await ask(hostId, projectId, { ...query, limit: TRAFFIC_PAGE });
  if (!still(k, n)) return;
  set(k, (cur) => r.ok
    ? { of, status: "ok", rows: mergeRows([], r.value.items), nextCursor: r.value.nextCursor, seq: r.value.seq, counts: r.value.counts, countsStale: false, gapAt: r.value.gap ? Date.now() : (cur?.gapAt ?? null), busy: null, query }
    : { of, status: "error", rows: cur?.rows ?? [], nextCursor: null, seq: null, counts: cur?.counts ?? null, countsStale: cur?.countsStale ?? false, gapAt: cur?.gapAt ?? null, busy: null, code: r.code, message: r.message, query });
}

/** The next page back in time. */
export async function moreTraffic(hostId: string, projectId: string): Promise<JobResult<unknown> | null> {
  const k = key(hostId, projectId), cur = useTrafficStore.getState().reads[k];
  if (!cur || cur.status !== "ok" || !cur.nextCursor || cur.busy) return null;
  const n = mine(k);
  set(k, (c) => c && { ...c, busy: "more" });
  const r = await ask(hostId, projectId, { ...cur.query, cursor: cur.nextCursor, limit: TRAFFIC_PAGE });
  if (!still(k, n)) return null;
  // A page further back: its rows only (COUNTS above: only a snapshot read sets them).
  set(k, (c) => c && (r.ok ? { ...c, rows: mergeRows(c.rows, r.value.items), nextCursor: r.value.nextCursor, busy: null } : { ...c, busy: null }));
  return r;
}

/**
 * What is new since the last read (刷新, or the host's change cue). A gap (GAP above) drops the kept rows and reads a
 * fresh snapshot with the note; nothing read yet reads the snapshot.
 */
export async function refreshTraffic(hostId: string, projectId: string, filters: TrafficFilters): Promise<JobResult<unknown> | null> {
  const k = key(hostId, projectId), cur = useTrafficStore.getState().reads[k];
  if (!cur || cur.of !== filtersKey(filters) || cur.status !== "ok" || cur.seq === null) { await loadTraffic(hostId, projectId, filters); return null; }
  if (cur.busy) return null;
  const n = mine(k);
  set(k, (c) => c && { ...c, busy: "new" });
  let rows: TrafficRow[] = [], seq = cur.seq, cursor: string | null = null;
  for (let page = 0; page < MAX_NEW_PAGES; page++) {
    // The first incremental read takes `after`; its next pages only `cursor` (main/workModesApi checks).
    const r = await ask(hostId, projectId, cursor ? { ...cur.query, cursor, limit: TRAFFIC_PAGE } : { ...cur.query, after: cur.seq, limit: TRAFFIC_PAGE });
    if (!still(k, n)) return null;
    if (!r.ok) { set(k, (c) => c && { ...c, busy: null }); return r; }
    if (r.value.gap) {
      set(k, (c) => c && { ...c, gapAt: Date.now(), busy: null });
      await loadTraffic(hostId, projectId, filters);
      return r;
    }
    rows = [...rows, ...r.value.items];
    seq = r.value.seq;
    cursor = r.value.nextCursor;
    if (!cursor) break;
  }
  if (cursor) {
    // More new events than one refresh reads: the ones past it would be skipped silently — a gap (GAP above).
    set(k, (c) => c && { ...c, gapAt: Date.now(), busy: null });
    await loadTraffic(hostId, projectId, filters);
    return null;
  }
  if (!rows.length) { set(k, (c) => c && { ...c, seq, busy: null }); return null; }
  set(k, (c) => c && { ...c, rows: mergeRows(c.rows, rows), seq });
  // New events: the counts as the host has them now, from a snapshot page (COUNTS above).
  const counted = await ask(hostId, projectId, { ...queryOf(filters, Date.now()), limit: 1 });
  if (!still(k, n)) return null;
  set(k, (c) => c && (counted.ok ? { ...c, counts: counted.value.counts, countsStale: false, busy: null } : { ...c, countsStale: true, busy: null }));
  return null;
}

export const closeGapNote = (hostId: string, projectId: string): void => set(key(hostId, projectId), (c) => c && { ...c, gapAt: null });
