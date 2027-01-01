// Which child delegations a yielded wait (continuationWait kind "children") is bound to (orca study, owner-approved
// 2026-12-11): the handler's declared wake `{kind: "children", children: [{kind, id}], until: "all" | "any"}`.
// Read from cutex as it is, no new backend fields: the full record (`GET /v2/asks/{id}`, owner view) carries
// `boundedContinuation.current.declaration.wake`; the project tree snapshot (delegation-tree-stop-v1) carries the same
// value as `continuation.waitingFor` (null when one of the children is not visible to the reader). Each child's state
// comes from its own live record, never from the parent's `childFacts` snapshot. Pure, so tests and the views agree.
import type { AskDetail, AskSummary } from "../../../shared/ipc";

/** One declared child: `kind` is "delegation" today (cutex refuses native children); another kind is shown raw. */
export interface ChildRef {
  kind: string;
  id: string;
}

/** A declared children wait: `until` is "all" | "any" (another value is shown raw). */
export interface ChildWait {
  until: string;
  children: ChildRef[];
}

/** How many children the line names before 「+N」 (all of them when only one more would hide). */
export const CHILD_WAIT_SHOWN = 4;

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** A wire wake value as a children wait; null for a timed wake, a malformed value or no children. */
export function childWaitOfWake(raw: unknown): ChildWait | null {
  const wake = obj(raw);
  if (!wake || wake.kind !== "children" || !Array.isArray(wake.children)) return null;
  const children: ChildRef[] = [];
  const seen = new Set<string>();
  for (const c of wake.children) {
    const child = obj(c);
    const id = typeof child?.id === "string" ? child.id : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    children.push({ kind: typeof child?.kind === "string" && child.kind ? child.kind : "delegation", id });
  }
  if (!children.length) return null;
  return { until: typeof wake.until === "string" && wake.until ? wake.until : "all", children };
}

/**
 * The children an open yielded wait of this full record is bound to. Only while the record's own `continuationWait`
 * says it waits for children: a declaration that has already woken (or a timed one) shows nothing.
 */
export function childWaitOfDetail(detail: AskDetail | null | undefined): ChildWait | null {
  if (!detail) return null;
  const wait = obj(detail.continuationWait);
  if (!wait || wait.kind !== "children") return null;
  const current = obj(obj(detail.boundedContinuation)?.current);
  return childWaitOfWake(obj(current?.declaration)?.wake);
}

/** The tree snapshot's `continuation` (delegation-tree-stop-v1) as a children wait, while it still waits. */
export function childWaitOfTreeContinuation(cont: { state?: string; waitingFor?: unknown } | null | undefined): ChildWait | null {
  if (!cont || (cont.state !== "waiting" && cont.state !== "ready")) return null;
  return childWaitOfWake(cont.waitingFor);
}

/** A child's state for the line: 已交回 once cutex counts it as returned (an answer exists; not acceptance). */
export type ChildState =
  | { kind: "returned" }
  | { kind: "record"; record: AskSummary }
  | { kind: "loading" }
  | { kind: "unreadable" }
  /** A child kind this app has no reader for (cutex's own kind name shown raw). */
  | { kind: "unsupported"; raw: string };

/**
 * The state of `child` from its live record (`record`) or, failing that, what loading its detail gave:
 * `detail` undefined = not loaded yet, null = it could not be read (not found / not visible here).
 */
export function childStateOf(child: ChildRef, record: AskSummary | undefined, detail: AskDetail | null | undefined): ChildState {
  if (child.kind !== "delegation") return { kind: "unsupported", raw: child.kind };
  if (record) return isReturned(record) ? { kind: "returned" } : { kind: "record", record };
  if (detail === undefined) return { kind: "loading" };
  if (detail === null) return { kind: "unreadable" };
  return isReturned(detail) ? { kind: "returned" } : { kind: "unreadable" };
}

/** cutex's own test (asks/continuation/delegation_children.rs): execution answered with an answer recorded. */
export function isReturned(d: { execution: string; answerId?: unknown; answer?: unknown }): boolean {
  if (d.execution !== "answered") return false;
  const answer = obj(d.answer);
  return typeof d.answerId === "string" ? !!d.answerId : typeof answer?.answerId === "string" && !!answer.answerId;
}

/** Shown order: the ones still holding the wait first (not returned, not ended), then ended ones, then returned ones. */
export function childOrder(state: ChildState, ended: boolean): number {
  if (state.kind === "returned") return 2;
  if (state.kind === "record" && ended) return 1;
  return 0;
}

/** The children to name and how many more there are: all when they fit, else `CHILD_WAIT_SHOWN - 1` and 「+N」. */
export function childWaitSlice<T>(items: readonly T[], shown = CHILD_WAIT_SHOWN): { named: T[]; more: number } {
  if (items.length <= shown) return { named: [...items], more: 0 };
  return { named: items.slice(0, shown - 1), more: items.length - (shown - 1) };
}
