// One project, one local connection, one visible roster. Each pass reads at most
// one page per member. A fast source can paint before slower members return.
import { PROJECT_AGENDAS_FEATURE, type AgendaSummary } from "../../../../../shared/agendas";
import { BOUNDED_BUS_FEATURE } from "../../../../../shared/boundedBus";
import type { DaemonApi } from "../../../../../shared/ipc";
import { ASKS_FEATURE } from "../../../lib/delegations";
import { assignmentOf, busEvent, namedAsk, ordered, sentTime, type Assignment, type Communication } from "./model";

type Api = Pick<DaemonApi, "asks" | "ask" | "busMessages" | "agendas" | "agendaEvents">;
export const COMMUNICATION_BATCH = 32;
const ASK_LIMIT = 1000;
export interface CommunicationWindow {
  rows: Communication[];
  assignments: ReadonlyMap<string, Assignment>;
  /** Latest possible timestamp among pending pages. Infinity means unknown. */
  earlier: number | null;
  truncated: boolean;
  issues: string[];
}
interface Source {
  upper: number;
  cursor?: string;
  seen?: Set<string>;
  read(cursor?: string): Promise<{ next?: string | null; upper?: number }>;
}

function oldest(times: number[]) {
  return Math.min(...times.filter(Number.isFinite));
}

export class CommunicationReader {
  private readonly rows = new Map<string, Communication>();
  private readonly assignments = new Map<string, Assignment>();
  private readonly pending: Source[] = [];
  private readonly details: Source[] = [];
  private readonly issues = new Set<string>();
  private truncated = false;

  constructor(private api: Api, private project: string, private members: ReadonlySet<string>, features: ReadonlySet<string>) {
    if (features.has(ASKS_FEATURE)) this.pending.push({ upper: Infinity, read: cursor => this.delegates(cursor) });
    else this.issues.add(ASKS_FEATURE);
    if (features.has(PROJECT_AGENDAS_FEATURE)) this.pending.push({ upper: Infinity, read: cursor => this.agendas(cursor) });
    if (features.has(BOUNDED_BUS_FEATURE)) for (const id of members) this.pending.push(this.sent(id));
    else this.issues.add(BOUNDED_BUS_FEATURE);
  }

  // The existing asks API returns the newest prefix only. Grow it geometrically
  // on demand and retain previous rows if newer delegations shifted that prefix.
  private async delegates(cursor?: string) {
    const limit = cursor ? Number(cursor) : COMMUNICATION_BATCH;
    const list = await this.api.asks({ project: this.project, limit, background: true });
    if (!list) throw Error(ASKS_FEATURE);
    this.truncated = list.length >= ASK_LIMIT;
    for (const ask of list) {
      const row = assignmentOf(ask, this.project, this.members);
      const previous = this.assignments.get(ask.askId);
      if (!row || (previous && previous.ask.revision === ask.revision)) continue;
      this.assignments.set(ask.askId, row);
      this.rows.set(row.id, row);
      if (ask.execution !== "answered" || !ask.answerId) continue;
      const at = ask.attempt?.state === "answered" ? Date.parse(ask.attempt.endedAt ?? "") : NaN;
      if (Number.isFinite(at)) this.answer(row, at);
      else this.details.push({ upper: Date.parse(ask.updatedAt) || Infinity, read: async () => {
        const detail = await this.api.ask(ask.askId);
        const answer = detail?.answer;
        if (detail?.askId === ask.askId && answer?.answerId === ask.answerId) this.answer(row, Date.parse(answer?.createdAt ?? ""));
        return {};
      } });
    }
    return {
      next: list.length < limit || this.truncated ? null : String(Math.min(limit * 2, ASK_LIMIT)),
      upper: oldest(list.map(a => Date.parse(a.createdAt))),
    };
  }

  private answer(row: Assignment, at: number) {
    const { ask, to, from } = row;
    if (ask.answerId && Number.isFinite(at)) this.rows.set("answer:" + ask.answerId, {
      kind: "result", id: "answer:" + ask.answerId, ask, answerId: ask.answerId,
      at, from: to, to: from, text: ask.answerPreview ?? "",
    });
  }

  private sent(from: string): Source {
    return { upper: Infinity, read: async cursor => {
      const page = await this.api.busMessages(from, { direction: "sent", cursor, limit: COMMUNICATION_BATCH });
      if (!page || page.cutexSessionId !== from || page.direction !== "sent") throw Error(BOUNDED_BUS_FEATURE);
      for (const raw of page.messages) {
        const event = busEvent(raw, from, this.members);
        if (event) this.rows.set(event.id, event);
      }
      if (page.page.hasMore && !page.page.nextCursor) throw Error("bus_cursor_missing");
      return { next: page.page.hasMore ? page.page.nextCursor : null, upper: oldest(page.messages.map(sentTime)) };
    } };
  }

  private async agendas(cursor?: string) {
    const page = await this.api.agendas(this.project, { state: "all", limit: 12, cursor });
    if (!page.ok) {
      if (page.code === "agenda_disabled") return {};
      throw Error(page.code);
    }
    for (const a of page.value.items) if (!a.limited) this.details.push(this.agenda(a));
    return { next: page.value.nextCursor };
  }

  private agenda(a: AgendaSummary): Source {
    const at = Math.max(Date.parse(a.updatedAt), Date.parse(a.lastActivityAt || a.updatedAt));
    return { upper: Number.isFinite(at) ? at : Infinity, read: async cursor => {
      const response = await this.api.agendaEvents(this.project, a.agendaId, cursor);
      if (!response.ok) throw Error(response.code);
      for (const event of response.value.events) {
        // Delegation activity is represented by the original bubble's current
        // status and its actual answer. Keep independent agenda edits only.
        if (event.askRef || event.milestone || event.kind.startsWith("delegation")) continue;
        const at = Date.parse(event.at);
        if (!Number.isFinite(at)) continue;
        const id = "agenda:" + a.agendaId + ":" + event.seq;
        this.rows.set(id, { kind: "agenda", id, agendaId: a.agendaId, event, at, text: a.title });
      }
      return { next: response.value.nextCursor, upper: oldest(response.value.events.map(e => Date.parse(e.at))) };
    } };
  }

  private snapshot(): CommunicationWindow {
    // A note / wake that names a delegation (a revision …) joins it while that delegation is listed and the name is
    // unambiguous: its jump, the delegation filter. Judged again on every snapshot: the delegations may arrive after the
    // member's sent page, and a later one can make a short id ambiguous (the row then leaves the delegation).
    for (const row of this.rows.values()) {
      if ((row.kind === "note" || row.kind === "wake") && row.delegation) {
        const askId = namedAsk(row, this.assignments);
        if (askId === row.askId) continue;
        const { askId: _, ...rest } = row;
        this.rows.set(row.id, askId ? { ...rest, askId } : rest);
      }
    }
    let earlier: number | null = null;
    for (const s of [...this.pending, ...this.details]) earlier = Math.max(earlier ?? -Infinity, s.upper);
    return { rows: ordered(this.rows.values()), assignments: new Map(this.assignments),
      earlier, issues: [...this.issues], truncated: this.truncated };
  }

  /** Flush the first non-empty page immediately. Coalesce later paints for large rosters.
   * On scroll, only advance sources that can contribute to the next visible batch. */
  async read(valid: () => boolean, cutoff?: number, preview?: (value: CommunicationWindow) => void): Promise<CommunicationWindow> {
    let lastPaint = -Infinity;
    const consume = async (sources: Source[]) => {
      let index = 0;
      const worker = async () => {
        while (valid() && index < sources.length) {
          const source = sources[index++]!;
          try {
            const { next, upper } = await source.read(source.cursor);
            if (!valid()) return;
            if (next) {
              const seen = source.seen ??= new Set<string>();
              if (seen.has(next)) throw Error("history_cursor_repeated");
              seen.add(next);
              source.cursor = next;
              source.upper = upper ?? Infinity;
              this.pending.push(source);
            }
          } catch (e) {
            this.issues.add(e instanceof Error ? e.message : String(e));
          }
          if (valid() && preview && this.rows.size && Date.now() - lastPaint >= 80) {
            lastPaint = Date.now();
            preview(this.snapshot());
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(sources.length, 4) }, worker));
    };
    const page: Source[] = [];
    for (const s of this.pending.splice(0)) (cutoff === undefined || s.upper >= cutoff ? page : this.pending).push(s);
    await consume(page);
    // An old agenda and a legacy answer detail are separate RPCs. Defer both
    // when the newest page already has a full batch ahead of them.
    const threshold = cutoff ?? ordered(this.rows.values()).at(-COMMUNICATION_BATCH)?.at ?? -Infinity;
    const detail: Source[] = [];
    for (const s of this.details.splice(0).sort((a, b) => b.upper - a.upper)) {
      (s.upper >= threshold && detail.length < COMMUNICATION_BATCH ? detail : this.details).push(s);
    }
    await consume(detail);
    return this.snapshot();
  }
}
