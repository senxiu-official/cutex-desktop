import { paAgendaQuery, paId, readPaRequestReply, type PaRequest } from "./personalAssistants";
import { readPaBrief, type PaBriefView } from "./personalAssistantsPhase1";

export const PA_OVERVIEW_FEATURE = "personal-assistants-overview-v1";
export interface PaOverviewQuery {
  assistantId?: string;
  date?: string;
  timezone?: string;
  limit?: number;
  awaitingOwnerCursor?: string;
  inProgressCursor?: string;
  agendaCursor?: string;
  briefCursor?: string;
}

export interface PaOverviewPage<T> { items: T[]; nextCursor: string | null }
export interface PaOverviewAgendaItem {
  assistantId: string; id: string; kind: string; at: string; until: string | null; text: string;
}
export interface PaOverviewResult {
  homeInstanceId: string;
  date: string;
  timezone: string;
  awaitingOwner: PaOverviewPage<PaRequest>;
  inProgress: PaOverviewPage<PaRequest>;
  agenda: PaOverviewPage<PaOverviewAgendaItem>;
  brief: PaOverviewPage<{ assistantId: string; brief: PaBriefView }>;
}

// r305 owner_views.rs caps agenda and brief cursor bytes. Request cursors have no text length limit.
const agendaCursorBytes = 800;
const briefCursorBytes = 160;
function cursor(value: unknown, maxBytes?: number) {
  if (typeof value !== "string" || !value || (maxBytes !== undefined && new TextEncoder().encode(value).length > maxBytes)) throw new Error("Invalid overview cursor");
  return value;
}
export function paOverviewQuery(q: PaOverviewQuery = {}) {
  const { date, displayTimezone: timezone, limit } = paAgendaQuery({ date: q.date, displayTimezone: q.timezone, limit: q.limit });
  return {
    assistantId: q.assistantId === undefined ? undefined : paId(q.assistantId), date, timezone, limit,
    awaitingOwnerCursor: q.awaitingOwnerCursor === undefined ? undefined : cursor(q.awaitingOwnerCursor),
    inProgressCursor: q.inProgressCursor === undefined ? undefined : cursor(q.inProgressCursor),
    agendaCursor: q.agendaCursor === undefined ? undefined : cursor(q.agendaCursor, agendaCursorBytes),
    briefCursor: q.briefCursor === undefined ? undefined : cursor(q.briefCursor, briefCursorBytes),
  };
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid overview object");
  return value as Record<string, unknown>;
}
function str(value: unknown) {
  if (typeof value !== "string") throw new Error("Invalid overview field");
  return value;
}
function page<T>(raw: unknown, read: (item: Record<string, unknown>) => T, maxBytes?: number): PaOverviewPage<T> {
  const { items, nextCursor } = record(raw);
  if (!Array.isArray(items) || items.length > 100) throw new Error("Invalid overview items");
  return { items: items.map(item => read(record(item))), nextCursor: nextCursor === null ? null : cursor(nextCursor, maxBytes) };
}
export function readPaOverview(raw: unknown): PaOverviewResult {
  const r = record(raw);
  const request = (item: Record<string, unknown>) => {
    paId(item.assistantId);
    return readPaRequestReply({ request: item });
  };
  return {
    homeInstanceId: str(r.homeInstanceId), date: str(r.date), timezone: str(r.timezone),
    awaitingOwner: page(r.awaitingOwner, request), inProgress: page(r.inProgress, request),
    agenda: page(r.agenda, a => ({
      assistantId: paId(a.assistantId), id: str(a.id), kind: str(a.kind),
      at: str(a.at), until: a.until === null ? null : str(a.until), text: str(a.text),
    }), agendaCursorBytes),
    brief: page(r.brief, b => ({ assistantId: paId(b.assistantId), brief: readPaBrief(b.brief) }), briefCursorBytes),
  };
}
