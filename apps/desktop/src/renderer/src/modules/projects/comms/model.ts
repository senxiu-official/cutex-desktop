// A host-local, read-only event projection shared by project communication views.
// Only actual directed events have endpoints. Agenda activity is never a message.
import type { AgendaEvent } from "../../../../../shared/agendas";
import type { AskSummary } from "../../../../../shared/ipc";
import { parseDelegationHeader, type DelegationHeader } from "../../../lib/delegationHeaders";
import { sameId } from "../../../lib/shortIds";

interface EventBase { id: string; at: number; text: string }
interface Directed extends EventBase { from: string; to: string }
/** A note or wake. `delegation`: the delegation system line its text starts with (a revision, an attempt, a reminder …:
 *  lib/delegationHeaders), shown as that delegation's row; `askId`: the listed delegation it names, once known. */
export interface BusEvent extends Directed { kind: "note" | "wake"; state: string; delegation?: DelegationHeader; askId?: string }
export interface Assignment extends Directed { kind: "assignment"; ask: AskSummary }
export interface Result extends Directed { kind: "result"; ask: AskSummary; answerId: string }
export interface Milestone extends EventBase { kind: "agenda"; event: AgendaEvent; agendaId: string }
export type Communication = BusEvent | Assignment | Result | Milestone;
export type KindFilter = "all" | "tasks" | BusEvent["kind"] | "agenda";

export function firstSentence(text: string): string {
  const trimmed = text.trim();
  const first = trimmed.match(/^.*?(?:[。！？!?]|\.(?=\s|$)|(?=[\r\n]))/u)?.[0] ?? trimmed;
  return first.length < trimmed.length ? first + "…" : first;
}

export function assignmentOf(ask: AskSummary, project: string, members: ReadonlySet<string>): Assignment | null {
  if (ask.projectId !== project || ask.remote || ask.requester.kind !== "agent") return null;
  const from = ask.requester.cutexSessionId ?? ask.requester.cutex_session_id;
  const at = Date.parse(ask.createdAt);
  if (!from || !members.has(from) || !members.has(ask.target) || !Number.isFinite(at)) return null;
  return { id: "ask:" + ask.askId, at, kind: "assignment", from, to: ask.target, text: ask.title, ask };
}

function fields(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function sentTime(value: unknown): number {
  const sent = fields(value)?.sentAt;
  return typeof sent === "string" ? Date.parse(sent) : NaN;
}

/** The sent page identifies the sender by its session, not by a display name in the body. */
export function busEvent(value: unknown, from: string, members: ReadonlySet<string>): BusEvent | null {
  const row = fields(value);
  if (!row || row.remote || row.crossHost || row.sourceKind === "service" || !members.has(from)) return null;
  const { toCutexSessionId: to, messageId, body, deliveryKind: kind } = row;
  const at = sentTime(row);
  if (typeof to !== "string" || !members.has(to) || !Number.isFinite(at) || !messageId || typeof messageId !== "string" || typeof body !== "string") return null;
  if (kind !== "note" && kind !== "wake") return null;
  const delegation = parseDelegationHeader(body);
  return { id: "bus:" + messageId, kind, at, from, to, text: body, state: typeof row.state === "string" ? row.state : "", ...(delegation ? { delegation } : {}) };
}

/**
 * The listed delegation a bus row's delegation line names (full id or its short display form), or undefined. Like the
 * timeline (lib/delegationRevisions), only a line from that delegation's requester to its target counts, and only one
 * delegation may match: a short id two listed delegations share, or a note going the other way, joins none.
 */
export function namedAsk(e: BusEvent, assignments: ReadonlyMap<string, Assignment>): string | undefined {
  const ref = e.delegation?.askRef;
  if (!ref) return undefined;
  const own = (a: Assignment) => a.from === e.from && a.to === e.to;
  const exact = assignments.get(ref);
  if (exact) return own(exact) ? ref : undefined;
  let hit: string | undefined;
  for (const [id, a] of assignments) {
    if (!sameId(ref, id)) continue;
    // Two delegations answer to this short id: it names neither (lib/shortIds findById).
    if (hit !== undefined) return undefined;
    hit = id;
  }
  return hit !== undefined && own(assignments.get(hit)!) ? hit : undefined;
}

/** Whether the row is about a delegation (its own row, its answer, or a delegation line in a note / wake). */
export function isTask(e: Communication): boolean {
  return "ask" in e || ((e.kind === "note" || e.kind === "wake") && !!e.delegation);
}

export function taskId(e: Communication): string | undefined {
  if ("ask" in e) return e.ask.askId;
  return e.kind === "note" || e.kind === "wake" ? e.askId : undefined;
}

export function matches(e: Communication, member: string, filter: KindFilter, askId: string): boolean {
  if (filter === "tasks" ? !isTask(e) : filter !== "all" && filter !== e.kind) return false;
  const ref = taskId(e);
  if (askId && ref !== askId) return false;
  if (!member) return true;
  if (e.kind !== "agenda") return member === e.from || member === e.to;
  return e.event.actor === member;
}

export function ordered(rows: Iterable<Communication>): Communication[] {
  return Array.from(rows).sort((a, b) =>
    a.at - b.at || (a.kind === "agenda" && b.kind === "agenda" && a.agendaId === b.agendaId
      ? a.event.seq - b.event.seq : a.id.localeCompare(b.id)));
}
